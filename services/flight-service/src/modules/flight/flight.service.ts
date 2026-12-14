import { StatusCodes } from 'http-status-codes';
import { CustomError, Logger } from '@aerolink/shared';
import { ServerConfig } from '@root/config';
import { flightCache, FlightCacheKeys, FlightCacheTTL } from '@root/infrastructure/cache';
import {
    FLIGHT_SHARD_COUNT,
    getFlightReadPool,
    resolveDatabase,
    runFlightShardTransaction,
} from '@root/infrastructure/db';
import { AirportRepository } from '@root/modules/airport/airport.repository';
import { AirplaneRepository } from '@root/modules/airplane/airplane.repository';
import { CabinLayoutRepository } from '@root/modules/cabin-layout/cabin-layout.repository';
import type { ICabinZone } from '@root/modules/cabin-layout/cabin-layout.types';
import { ProcessedEventRepository } from '@root/modules/ingestion/processed-event.repository';
import { FlightRepository } from './flight.repository';
import { FlightSeatRepository } from './flight-seats.repository';
import { FlightFareRepository, type FlightFare } from './flight-fares.repository';
import type { Flight, FlightStatus } from './flight.types';
import { FlightSeatStatus, type EnrichedFlightSeat } from './flight-seats.types';

export interface FlightCreatedEventPayload {
    id: string;
    flightNumber: string;
    airlineId: string;
    airplaneId: string;
    cabinLayoutId: string;
    originAirportId: string;
    destinationAirportId: string;
    scheduledDepartureUtc: string;
    scheduledArrivalUtc: string;
    currency: string;
    cabinFares: Record<string, string>;
    seatAddons: Record<string, string>;
}

export interface FlightScheduleUpdatedEventPayload {
    scheduledDepartureUtc: string;
    scheduledArrivalUtc: string;
}

export interface FlightStatusUpdatedEventPayload {
    status: FlightStatus;
    delayReason?: Record<string, unknown> | null;
    actualDepartureUtc?: string | null;
    actualArrivalUtc?: string | null;
}

export interface FlightPriceUpdatedEventPayload {
    currency: string;
    cabinFares: Record<string, string>;
    seatAddons: Record<string, string>;
}

export interface FlightWithFare extends Flight {
    fare: FlightFare | null;
}

export interface ConnectingItinerary {
    legs: [FlightWithFare, FlightWithFare];
    layoverMinutes: number;
    totalDurationMinutes: number;
}

export interface SearchFlightsInput {
    fromIata: string;
    toIata: string;
    date: string; // YYYY-MM-DD (UTC)
    includeConnections?: boolean;
}

const MIN_LAYOVER_MINUTES = 60;
const MAX_LAYOVER_MINUTES = 720;

const getAllReadPools = () =>
    Array.from({ length: FLIGHT_SHARD_COUNT }, (_, idx) => getFlightReadPool(idx));

async function attachFare(flight: Flight): Promise<FlightWithFare> {
    const db = resolveDatabase(flight.id, true);
    let fare = await FlightFareRepository.findByFlightId(db, flight.id);
    if (!fare) {
        fare = await flightCache.get<FlightFare>(FlightCacheKeys.priceFeedSnapshot(flight.id));
    }
    return { ...flight, fare };
}

export const FlightService = {
    async searchFlights(input: SearchFlightsInput): Promise<{
        direct: FlightWithFare[];
        connecting: ConnectingItinerary[];
    }> {
        const fromCode = input.fromIata.toUpperCase();
        const toCode = input.toIata.toUpperCase();
        const includeConnections = Boolean(input.includeConnections);
        const searchCacheKey = FlightCacheKeys.searchResults(fromCode, toCode, input.date, includeConnections);

        const cached = await flightCache.get<{
            direct: FlightWithFare[];
            connecting: ConnectingItinerary[];
        }>(searchCacheKey);
        if (cached) return cached;

        const [origin, destination] = await Promise.all([
            AirportRepository.findByIataCode(fromCode),
            AirportRepository.findByIataCode(toCode),
        ]);

        if (!origin) {
            throw new CustomError(`Unknown origin airport: ${input.fromIata}`, StatusCodes.NOT_FOUND);
        }
        if (!destination) {
            throw new CustomError(`Unknown destination airport: ${input.toIata}`, StatusCodes.NOT_FOUND);
        }
        if (origin.id === destination.id) {
            throw new CustomError('Origin and destination airports must differ', StatusCodes.BAD_REQUEST);
        }

        const dayStart = new Date(`${input.date}T00:00:00.000Z`);
        const dayEnd = new Date(`${input.date}T23:59:59.999Z`);
        const pools = getAllReadPools();

        const directBatches = await Promise.all(
            pools.map((db) => FlightRepository.searchByRoute(db, origin.id, destination.id, dayStart, dayEnd)),
        );
        const directFlights = directBatches.flat().sort(
            (a, b) => a.scheduledDepartureUtc.getTime() - b.scheduledDepartureUtc.getTime(),
        );
        const direct = await Promise.all(directFlights.map(attachFare));

        let connecting: ConnectingItinerary[] = [];
        if (input.includeConnections) {
            const nextDayEnd = new Date(dayEnd.getTime() + MAX_LAYOVER_MINUTES * 60_000);
            const [firstLegBatches, secondLegBatches] = await Promise.all([
                Promise.all(pools.map((db) => FlightRepository.findByOriginBetween(db, origin.id, dayStart, dayEnd))),
                Promise.all(pools.map((db) => FlightRepository.findByDestinationBetween(db, destination.id, dayStart, nextDayEnd))),
            ]);

            const firstLegs = firstLegBatches.flat().filter((f) => f.destinationAirportId !== destination.id);
            const secondLegs = secondLegBatches.flat().filter((f) => f.originAirportId !== origin.id);

            const pairs: Array<{ l1: Flight; l2: Flight; layoverMinutes: number }> = [];
            for (const l1 of firstLegs) {
                for (const l2 of secondLegs) {
                    if (l1.destinationAirportId !== l2.originAirportId) continue;
                    const layover = Math.round(
                        (l2.scheduledDepartureUtc.getTime() - l1.scheduledArrivalUtc.getTime()) / 60_000,
                    );
                    if (layover >= MIN_LAYOVER_MINUTES && layover <= MAX_LAYOVER_MINUTES) {
                        pairs.push({ l1, l2, layoverMinutes: layover });
                    }
                }
            }

            connecting = await Promise.all(
                pairs.slice(0, 25).map(async ({ l1, l2, layoverMinutes }) => {
                    const [f1, f2] = await Promise.all([attachFare(l1), attachFare(l2)]);
                    const totalDurationMinutes = Math.round(
                        (l2.scheduledArrivalUtc.getTime() - l1.scheduledDepartureUtc.getTime()) / 60_000,
                    );
                    return {
                        legs: [f1, f2] as [FlightWithFare, FlightWithFare],
                        layoverMinutes,
                        totalDurationMinutes,
                    };
                }),
            );
        }

        const response = { direct, connecting };
        await flightCache.set(searchCacheKey, response, FlightCacheTTL.searchResults);
        return response;
    },

    async getFlightDetails(flightId: string): Promise<FlightWithFare> {
        const cacheKey = FlightCacheKeys.flightDetails(flightId);
        const cached = await flightCache.get<FlightWithFare>(cacheKey);
        if (cached) return cached;

        const db = resolveDatabase(flightId, true);
        const flight = await FlightRepository.findById(db, flightId);
        if (!flight) {
            throw new CustomError(`Flight ${flightId} not found`, StatusCodes.NOT_FOUND);
        }

        const withFare = await attachFare(flight);
        await flightCache.set(cacheKey, withFare, FlightCacheTTL.flightDetails);
        return withFare;
    },

    async getFlightSeats(flightId: string): Promise<{
        flightId: string;
        layout: { id: string; name: string; totalSeats: number } | null;
        zones: ICabinZone[];
        seats: EnrichedFlightSeat[];
        fare: FlightFare | null;
    }> {
        const cacheKey = FlightCacheKeys.seatAvailability(flightId);
        const cached = await flightCache.get<{
            flightId: string;
            layout: { id: string; name: string; totalSeats: number } | null;
            zones: ICabinZone[];
            seats: EnrichedFlightSeat[];
            fare: FlightFare | null;
        }>(cacheKey);
        if (cached) return cached;

        const db = resolveDatabase(flightId, true);
        const flight = await FlightRepository.findById(db, flightId);
        if (!flight) {
            throw new CustomError(`Flight ${flightId} not found`, StatusCodes.NOT_FOUND);
        }

        const [seats, fare, airplane] = await Promise.all([
            FlightSeatRepository.findByFlightId(db, flightId),
            FlightFareRepository.findByFlightId(db, flightId),
            AirplaneRepository.findById(flight.airplaneId),
        ]);

        const layoutFull = airplane?.cabinLayoutId
            ? await CabinLayoutRepository.findFullById(airplane.cabinLayoutId)
            : null;

        const zoneById = new Map((layoutFull?.zones ?? []).map((z) => [z.id, z]));
        const defById = new Map((layoutFull?.seats ?? []).map((s) => [s.id, s]));

        const enrichedSeats: EnrichedFlightSeat[] = seats
            .map((seat) => {
                const def = defById.get(seat.seatDefinitionId);
                const zone = def ? zoneById.get(def.cabinZoneId) : undefined;
                return {
                    ...seat,
                    cabinZoneId: def?.cabinZoneId ?? null,
                    zoneName: zone?.name ?? null,
                    cabinClass: zone?.class ?? null,
                    deck: zone?.deck ?? null,
                    seatNumber: def?.seatNumber ?? null,
                    rowNumber: def?.rowNumber ?? null,
                    columnLetter: def?.columnLetter ?? null,
                    columnOrder: def?.columnOrder ?? null,
                    seatType: def?.seatType ?? null,
                    isBlocked: def?.isBlocked ?? false,
                    isExitRow: def?.isExitRow ?? false,
                    hasExtraLegroom: def?.hasExtraLegroom ?? false,
                };
            })
            .sort((a, b) => {
                const rowDiff = (a.rowNumber ?? 9999) - (b.rowNumber ?? 9999);
                if (rowDiff !== 0) return rowDiff;
                return (a.columnOrder ?? 9999) - (b.columnOrder ?? 9999);
            });

        const result = {
            flightId,
            layout: layoutFull
                ? { id: layoutFull.id, name: layoutFull.name, totalSeats: layoutFull.totalSeats }
                : null,
            zones: layoutFull?.zones ?? [],
            seats: enrichedSeats,
            fare,
        };
        await flightCache.set(cacheKey, result, FlightCacheTTL.seatAvailability);
        return result;
    },

    async ingestFlightCreated(
        eventId: string,
        payload: FlightCreatedEventPayload,
        occurredAt: Date,
    ): Promise<void> {
        const layout = await CabinLayoutRepository.findFullById(payload.cabinLayoutId);
        const seatDefIds = layout ? layout.seats.map((s) => s.id) : [];

        await runFlightShardTransaction(payload.id, async (trx) => {
            const firstTime = await ProcessedEventRepository.markProcessed(trx, eventId, 'flight.created');
            if (!firstTime) return;

            const existing = await FlightRepository.findById(trx, payload.id);
            if (!existing) {
                await FlightRepository.create(trx, {
                    id: payload.id,
                    flightNumber: payload.flightNumber,
                    airlineId: payload.airlineId,
                    airplaneId: payload.airplaneId,
                    originAirportId: payload.originAirportId,
                    destinationAirportId: payload.destinationAirportId,
                    scheduledDepartureUtc: new Date(payload.scheduledDepartureUtc),
                    scheduledArrivalUtc: new Date(payload.scheduledArrivalUtc),
                });

                if (seatDefIds.length > 0) {
                    await FlightSeatRepository.stampSeats(trx, payload.id, seatDefIds);
                } else {
                    Logger.warn(`Cabin layout ${payload.cabinLayoutId} not found when creating flight ${payload.id}`);
                }
            }

            if (payload.cabinFares && Object.keys(payload.cabinFares).length > 0) {
                await FlightFareRepository.upsertIfFresher(trx, {
                    flightId: payload.id,
                    currency: payload.currency || 'INR',
                    cabinFares: payload.cabinFares,
                    seatAddons: payload.seatAddons ?? {},
                    occurredAt,
                });
            }
        });

        if (payload.cabinFares && Object.keys(payload.cabinFares).length > 0) {
            await flightCache.set(
                FlightCacheKeys.priceFeedSnapshot(payload.id),
                {
                    flightId: payload.id,
                    currency: payload.currency || 'INR',
                    cabinFares: payload.cabinFares,
                    seatAddons: payload.seatAddons ?? {},
                    priceUpdatedAt: occurredAt,
                },
                FlightCacheTTL.priceFeedSnapshot,
            );
        }
    },

    async ingestScheduleUpdated(
        eventId: string,
        flightId: string,
        payload: FlightScheduleUpdatedEventPayload,
    ): Promise<void> {
        await runFlightShardTransaction(flightId, async (trx) => {
            const firstTime = await ProcessedEventRepository.markProcessed(trx, eventId, 'flight.schedule.updated');
            if (!firstTime) return;

            await FlightRepository.updateSchedule(trx, flightId, {
                scheduledDepartureUtc: new Date(payload.scheduledDepartureUtc),
                scheduledArrivalUtc: new Date(payload.scheduledArrivalUtc),
            });
        });

        await flightCache.invalidate(FlightCacheKeys.flightDetails(flightId));
    },

    async ingestStatusUpdated(
        eventId: string,
        flightId: string,
        payload: FlightStatusUpdatedEventPayload,
    ): Promise<void> {
        await runFlightShardTransaction(flightId, async (trx) => {
            const firstTime = await ProcessedEventRepository.markProcessed(trx, eventId, 'flight.status.updated');
            if (!firstTime) return;

            await FlightRepository.updateStatus(trx, flightId, {
                status: payload.status,
                ...(payload.delayReason !== undefined ? { delayReason: payload.delayReason } : {}),
                ...(payload.actualDepartureUtc ? { actualDepartureUtc: new Date(payload.actualDepartureUtc) } : {}),
                ...(payload.actualArrivalUtc ? { actualArrivalUtc: new Date(payload.actualArrivalUtc) } : {}),
            });
        });

        await flightCache.invalidate(FlightCacheKeys.flightDetails(flightId));
    },

    async ingestPriceUpdated(
        eventId: string,
        flightId: string,
        payload: FlightPriceUpdatedEventPayload,
        occurredAt: Date,
    ): Promise<void> {
        let updated = false;
        await runFlightShardTransaction(flightId, async (trx) => {
            const firstTime = await ProcessedEventRepository.markProcessed(trx, eventId, 'flight.price.updated');
            if (!firstTime) return;

            updated = await FlightFareRepository.upsertIfFresher(trx, {
                flightId,
                currency: payload.currency || 'INR',
                cabinFares: payload.cabinFares,
                seatAddons: payload.seatAddons ?? {},
                occurredAt,
            });
        });

        if (updated) {
            await Promise.all([
                flightCache.set(
                    FlightCacheKeys.priceFeedSnapshot(flightId),
                    {
                        flightId,
                        currency: payload.currency || 'INR',
                        cabinFares: payload.cabinFares,
                        seatAddons: payload.seatAddons ?? {},
                        priceUpdatedAt: occurredAt,
                    },
                    FlightCacheTTL.priceFeedSnapshot,
                ),
                flightCache.invalidate(FlightCacheKeys.flightDetails(flightId)),
                flightCache.invalidate(FlightCacheKeys.seatAvailability(flightId)),
            ]);
        }
    },

    async ingestBookingSeatEvent(
        eventId: string,
        eventType: 'booking.confirmed' | 'booking.cancelled' | 'booking.expired',
        flightId: string,
        seatIdsInput: string | string[],
    ): Promise<void> {
        const seatIds = Array.isArray(seatIdsInput) ? seatIdsInput : [seatIdsInput];
        if (seatIds.length === 0) return;

        const nextStatus =
            eventType === 'booking.confirmed' ? FlightSeatStatus.BOOKED : FlightSeatStatus.AVAILABLE;

        let updatedCount = 0;
        await runFlightShardTransaction(flightId, async (trx) => {
            const firstTime = await ProcessedEventRepository.markProcessed(trx, eventId, eventType);
            if (!firstTime) return;

            for (const seatId of seatIds) {
                updatedCount += await FlightSeatRepository.updateSeatStatus(trx, flightId, seatId, nextStatus);
            }
        });

        if (updatedCount > 0) {
            await flightCache.invalidate(FlightCacheKeys.seatAvailability(flightId));
        }
    },

    /**
     * Authoritatively verifies seat availability & live flexi pricing back from data-gen
     * before a booking locks/claims the seat, syncing any upstream changes to MySQL & Redis.
     */
    async verifySeatWithDataGen(
        flightId: string,
        seatDefinitionId: string,
    ): Promise<{
        flightId: string;
        seat: {
            id: string;
            seatDefinitionId: string;
            seatNumber: string;
            seatType: string;
            cabinClass: string;
            isExitRow: boolean;
            hasExtraLegroom: boolean;
            status: 'available';
        };
        fare: FlightFare;
    }> {
        const db = resolveDatabase(flightId, false);
        const flight = await FlightRepository.findById(db, flightId);
        if (!flight) {
            throw new CustomError(`Flight ${flightId} not found`, StatusCodes.NOT_FOUND);
        }

        const localSeats = await FlightSeatRepository.findByFlightId(db, flightId);
        const localSeat = localSeats.find((s) => s.seatDefinitionId === seatDefinitionId);
        if (!localSeat) {
            throw new CustomError(`Seat ${seatDefinitionId} not found on flight ${flightId}`, StatusCodes.NOT_FOUND);
        }
        if (localSeat.status !== FlightSeatStatus.AVAILABLE) {
            throw new CustomError(`Seat ${seatDefinitionId} is not available`, StatusCodes.CONFLICT);
        }

        const url = `${ServerConfig.DATA_GEN_URL}/internal/flights/${flightId}/verify?seatDefinitionId=${encodeURIComponent(seatDefinitionId)}`;
        let res: Response;
        try {
            res = await fetch(url, { signal: AbortSignal.timeout(3000) });
        } catch (err) {
            throw new CustomError(
                `Upstream inventory (data-gen) unreachable: ${err instanceof Error ? err.message : String(err)}`,
                StatusCodes.SERVICE_UNAVAILABLE,
            );
        }

        if (res.status === StatusCodes.NOT_FOUND) {
            throw new CustomError(`Flight or seat not found on upstream inventory`, StatusCodes.NOT_FOUND);
        }
        if (!res.ok) {
            throw new CustomError(`Upstream inventory returned ${res.status}`, StatusCodes.BAD_GATEWAY);
        }

        const body = (await res.json()) as {
            success: boolean;
            data?: {
                flightId: string;
                status: string;
                currency: string;
                cabinFares: Record<string, string>;
                seatAddons: Record<string, string>;
                seat?: {
                    seatDefinitionId: string;
                    seatNumber: string;
                    seatType: string;
                    isBlocked: boolean;
                    isExitRow: boolean;
                    hasExtraLegroom: boolean;
                    cabinClass: string;
                    available: boolean;
                };
            };
        };

        if (!body.success || !body.data || !body.data.seat) {
            throw new CustomError('Invalid verification payload from data-gen', StatusCodes.BAD_GATEWAY);
        }

        const upstream = body.data;
        const upstreamSeat = upstream.seat;
        if (!upstreamSeat) {
            throw new CustomError('Invalid seat verification payload from data-gen', StatusCodes.BAD_GATEWAY);
        }
        const now = new Date();

        // Sync authoritative live flexi fares into MySQL & Redis
        await runFlightShardTransaction(flightId, async (trx) => {
            await FlightFareRepository.upsertIfFresher(trx, {
                flightId,
                currency: upstream.currency || 'INR',
                cabinFares: upstream.cabinFares,
                seatAddons: upstream.seatAddons ?? {},
                occurredAt: now,
            });
            if (!upstreamSeat.available) {
                await FlightSeatRepository.updateSeatStatus(trx, flightId, seatDefinitionId, FlightSeatStatus.BOOKED);
            }
        });

        await Promise.all([
            flightCache.set(
                FlightCacheKeys.priceFeedSnapshot(flightId),
                {
                    flightId,
                    currency: upstream.currency || 'INR',
                    cabinFares: upstream.cabinFares,
                    seatAddons: upstream.seatAddons ?? {},
                    priceUpdatedAt: now,
                },
                FlightCacheTTL.priceFeedSnapshot,
            ),
            flightCache.invalidate(FlightCacheKeys.flightDetails(flightId)),
            flightCache.invalidate(FlightCacheKeys.seatAvailability(flightId)),
        ]);

        if (!upstreamSeat.available) {
            throw new CustomError(
                `Seat ${upstreamSeat.seatNumber} is no longer available on upstream inventory`,
                StatusCodes.CONFLICT,
            );
        }

        return {
            flightId,
            seat: {
                id: localSeat.id,
                seatDefinitionId,
                seatNumber: upstreamSeat.seatNumber,
                seatType: upstreamSeat.seatType,
                cabinClass: upstreamSeat.cabinClass,
                isExitRow: upstreamSeat.isExitRow,
                hasExtraLegroom: upstreamSeat.hasExtraLegroom,
                status: 'available',
            },
            fare: {
                flightId,
                currency: upstream.currency || 'INR',
                cabinFares: upstream.cabinFares,
                seatAddons: upstream.seatAddons ?? {},
                priceUpdatedAt: now,
            },
        };
    },
};
