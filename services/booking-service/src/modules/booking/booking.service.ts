import { randomUUID } from 'crypto';
import { StatusCodes } from 'http-status-codes';
import { CustomError, Logger } from '@aerolink/shared';
import { ServerConfig } from '@root/config';
import {
    getBookingReadDatabase,
    onAllBookingShards,
    runBookingAllShardsTransaction,
    runBookingShardTransaction,
} from '@root/infrastructure/db';
import { BookingRepository } from './booking.repository';
import { SeatRepository } from './seat.repository';
import { IdempotencyRepository } from './idempotency.repository';
import { OutboxRepository } from './outbox.repository';
import { CABIN_CLASS_CODE, FlightClient } from './flight-client';
import type {
    BookingRecord,
    BookingSeatItem,
    BookingStatus,
    CabinClassType,
    CreateBookingInput,
    CreateBookingSeatInput,
    PassengerDetailInput,
} from './booking.types';

function normalizeRequestedSeats(input: CreateBookingInput): CreateBookingSeatInput[] {
    const raw =
        input.seats && input.seats.length > 0
            ? input.seats
            : input.seatDefinitionId && input.seatNo
              ? [
                    {
                        seatDefinitionId: input.seatDefinitionId,
                        seatNo: input.seatNo,
                        cabinClass: input.cabinClass,
                    },
                ]
              : [];

    const seen = new Set<string>();
    const deduped: CreateBookingSeatInput[] = [];
    for (const item of raw) {
        if (seen.has(item.seatDefinitionId)) {
            throw new CustomError(`Duplicate seat ${item.seatNo} in booking request`, StatusCodes.BAD_REQUEST);
        }
        seen.add(item.seatDefinitionId);
        deduped.push(item);
    }

    if (deduped.length === 0 || deduped.length > 6) {
        throw new CustomError('Select between 1 and 6 seats per booking', StatusCodes.BAD_REQUEST);
    }

    // Sort deterministically by seatNo so multi-seat row locks never deadlock
    return deduped.sort((a, b) => a.seatNo.localeCompare(b.seatNo));
}

function getSeatIdsToRelease(booking: BookingRecord): string[] {
    if (booking.seats && booking.seats.length > 0) {
        return booking.seats.map((s) => s.seatId);
    }
    return [booking.seatId];
}

export const BookingService = {
    async createBooking(input: CreateBookingInput): Promise<{ booking: BookingRecord; replayed: boolean }> {
        const readDb = getBookingReadDatabase(input.flightId);
        const existingIdemp = await IdempotencyRepository.findByKey(readDb, input.userId, input.idempotencyKey);
        if (existingIdemp?.status === 'COMPLETED' && existingIdemp.responseBody) {
            return {
                booking: existingIdemp.responseBody as unknown as BookingRecord,
                replayed: true,
            };
        }
        if (existingIdemp?.status === 'PROCESSING') {
            throw new CustomError(
                'A booking request with this Idempotency-Key is already in progress',
                StatusCodes.CONFLICT,
            );
        }

        const requestedSeats = normalizeRequestedSeats(input);

        // Verify authoritative seat availability & live flexi fares via flight-service -> data-gen
        // outside the DB transaction so we never hold a MySQL connection or row lock across HTTP.
        const verifiedSeats = await Promise.all(
            requestedSeats.map(async (item) => {
                const fallbackCabin: CabinClassType = item.cabinClass ?? 'ECONOMY';
                const { seat: remoteSeat, fare } = await FlightClient.verifySeatAndFare(
                    input.flightId,
                    item.seatDefinitionId,
                );
                const resolvedCabinClass = (remoteSeat.cabinClass || fallbackCabin) as CabinClassType;
                const resolvedSeatClass = CABIN_CLASS_CODE[resolvedCabinClass] ?? 1;
                const authoritativePrice = FlightClient.computeAuthoritativePrice(fare, resolvedCabinClass, {
                    seatType: remoteSeat.seatType,
                    isExitRow: remoteSeat.isExitRow,
                    hasExtraLegroom: remoteSeat.hasExtraLegroom,
                });
                return {
                    item,
                    remoteSeat,
                    resolvedCabinClass,
                    resolvedSeatClass,
                    authoritativePrice,
                };
            }),
        );

        const totalAmount = Number(
            verifiedSeats.reduce((sum, s) => sum + s.authoritativePrice, 0).toFixed(2),
        );
        const expiresAt = new Date(Date.now() + ServerConfig.BOOKING_HOLD_SECONDS * 1000);

        return runBookingShardTransaction(input.flightId, async (trx) => {
            const { isNew, record } = await IdempotencyRepository.claimOrLock(
                trx,
                input.userId,
                input.idempotencyKey,
            );

            if (!isNew) {
                if (record.status === 'COMPLETED' && record.responseBody) {
                    return {
                        booking: record.responseBody as unknown as BookingRecord,
                        replayed: true,
                    };
                }
                if (record.status === 'PROCESSING') {
                    throw new CustomError(
                        'A booking request with this Idempotency-Key is already in progress',
                        StatusCodes.CONFLICT,
                    );
                }
            }

            const claimedItems: BookingSeatItem[] = [];
            for (const v of verifiedSeats) {
                const claimedSeat = await SeatRepository.lockAndClaimSeat(trx, {
                    seatId: v.remoteSeat.id,
                    flightId: input.flightId,
                    seatNo: v.item.seatNo,
                    seatClass: v.resolvedSeatClass,
                    price: v.authoritativePrice,
                });
                claimedItems.push({
                    seatId: claimedSeat.id,
                    seatDefinitionId: v.item.seatDefinitionId,
                    seatNo: v.item.seatNo,
                    cabinClass: v.resolvedCabinClass,
                    price: v.authoritativePrice,
                    passengerName: v.item.passengerName ?? null,
                    passengerAge: v.item.passengerAge ?? null,
                    passengerGender: v.item.passengerGender ?? null,
                    passengerPhone: v.item.passengerPhone ?? null,
                    passengerEmail: v.item.passengerEmail ?? null,
                });
            }

            const booking = await BookingRepository.create(trx, {
                id: randomUUID(),
                flightId: input.flightId,
                userId: input.userId,
                seatId: claimedItems[0].seatId,
                seats: claimedItems,
                totalAmount,
                expiresAt,
            });

            await OutboxRepository.insert(trx, {
                eventType: 'booking.created',
                aggregateId: booking.id,
                payload: {
                    bookingId: booking.id,
                    flightId: booking.flightId,
                    userId: booking.userId,
                    seatId: claimedItems[0].seatId,
                    seatIds: claimedItems.map((s) => s.seatId),
                    seatDefinitionId: claimedItems[0].seatDefinitionId,
                    seatDefinitionIds: claimedItems.map((s) => s.seatDefinitionId),
                    seatNo: claimedItems[0].seatNo,
                    seatNos: claimedItems.map((s) => s.seatNo),
                    seatCount: claimedItems.length,
                    totalAmount,
                    expiresAt: booking.expiresAt,
                },
            });

            await IdempotencyRepository.markCompleted(
                trx,
                input.userId,
                input.idempotencyKey,
                booking.id,
                booking as unknown as Record<string, unknown>,
            );

            return { booking, replayed: false };
        });
    },

    async getBooking(bookingId: string, flightId: string): Promise<BookingRecord> {
        const db = getBookingReadDatabase(flightId);
        const booking = await BookingRepository.findById(db, bookingId);
        if (!booking) {
            throw new CustomError(`Booking ${bookingId} not found`, StatusCodes.NOT_FOUND);
        }
        return booking;
    },

    async listUserBookings(userId: string, status?: BookingStatus, limit = 50): Promise<BookingRecord[]> {
        const shardResults = await onAllBookingShards((db) =>
            BookingRepository.findByUserId(db, userId, status, limit),
        );
        return shardResults
            .flat()
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
            .slice(0, limit);
    },

    async confirmBooking(bookingId: string, flightId: string): Promise<BookingRecord> {
        return runBookingShardTransaction(flightId, async (trx) => {
            const booking = await BookingRepository.findById(trx, bookingId, true);
            if (!booking) {
                throw new CustomError(`Booking ${bookingId} not found`, StatusCodes.NOT_FOUND);
            }
            if (booking.status === 'CONFIRMED') {
                return booking;
            }
            if (booking.status !== 'PENDING' && booking.status !== 'PAYMENT_PROCESSING') {
                throw new CustomError(
                    `Cannot confirm booking in status ${booking.status}`,
                    StatusCodes.CONFLICT,
                );
            }

            const seatIds = getSeatIdsToRelease(booking);
            const seatDefinitionIds = booking.seats?.map((s) => s.seatDefinitionId) ?? [];
            const seatNos = booking.seats?.map((s) => s.seatNo) ?? [];

            await BookingRepository.updateStatus(trx, booking.id, 'CONFIRMED');
            await OutboxRepository.insert(trx, {
                eventType: 'booking.confirmed',
                aggregateId: booking.id,
                payload: {
                    bookingId: booking.id,
                    flightId: booking.flightId,
                    userId: booking.userId,
                    seatId: booking.seatId,
                    seatIds,
                    seatDefinitionId: seatDefinitionIds[0],
                    seatDefinitionIds,
                    seatNo: seatNos.join(', '),
                    seatNos,
                    seats: booking.seats ?? [],
                    seatCount: seatIds.length,
                    totalAmount: booking.totalAmount,
                },
            });

            return { ...booking, status: 'CONFIRMED' };
        });
    },

    async updatePassengers(
        bookingId: string,
        flightId: string,
        userId: string,
        passengers: PassengerDetailInput[],
    ): Promise<BookingRecord> {
        return runBookingShardTransaction(flightId, async (trx) => {
            const booking = await BookingRepository.findById(trx, bookingId, true);
            if (!booking) {
                throw new CustomError(`Booking ${bookingId} not found`, StatusCodes.NOT_FOUND);
            }
            if (booking.userId !== userId) {
                throw new CustomError('Forbidden', StatusCodes.FORBIDDEN);
            }
            if (booking.status !== 'PENDING' && booking.status !== 'CONFIRMED') {
                throw new CustomError(
                    `Cannot update passengers for booking in status ${booking.status}`,
                    StatusCodes.CONFLICT,
                );
            }
            await BookingRepository.updatePassengers(trx, bookingId, passengers);
            const updated = await BookingRepository.findById(trx, bookingId);
            return updated!;
        });
    },

    async sendReminder(bookingId: string, flightId: string, userId: string): Promise<void> {
        await runBookingShardTransaction(flightId, async (trx) => {
            const booking = await BookingRepository.findById(trx, bookingId);
            if (!booking) {
                throw new CustomError(`Booking ${bookingId} not found`, StatusCodes.NOT_FOUND);
            }
            if (booking.userId !== userId) {
                throw new CustomError('Forbidden', StatusCodes.FORBIDDEN);
            }
            if (booking.status !== 'CONFIRMED') {
                throw new CustomError('Only confirmed bookings can send flight reminders', StatusCodes.CONFLICT);
            }
            const seatNos = booking.seats?.map((s) => s.seatNo) ?? [];
            await OutboxRepository.insert(trx, {
                eventType: 'booking.reminder',
                aggregateId: booking.id,
                payload: {
                    bookingId: booking.id,
                    flightId: booking.flightId,
                    userId: booking.userId,
                    seatNo: seatNos.join(', '),
                    seatNos,
                    seats: booking.seats ?? [],
                    totalAmount: booking.totalAmount,
                },
            });
        });
    },

    async cancelBooking(bookingId: string, flightId: string, userId: string): Promise<BookingRecord> {
        return runBookingShardTransaction(flightId, async (trx) => {
            const booking = await BookingRepository.findById(trx, bookingId, true);
            if (!booking) {
                throw new CustomError(`Booking ${bookingId} not found`, StatusCodes.NOT_FOUND);
            }
            if (booking.userId !== userId) {
                throw new CustomError('Forbidden', StatusCodes.FORBIDDEN);
            }
            if (booking.status === 'CANCELLED' || booking.status === 'EXPIRED') {
                return booking;
            }

            const seatIds = getSeatIdsToRelease(booking);
            for (const sId of seatIds) {
                await SeatRepository.releaseSeat(trx, sId);
            }

            const seatDefinitionIds = booking.seats?.map((s) => s.seatDefinitionId) ?? [];
            const seatNos = booking.seats?.map((s) => s.seatNo) ?? [];

            await BookingRepository.updateStatus(trx, booking.id, 'CANCELLED');
            await OutboxRepository.insert(trx, {
                eventType: 'booking.cancelled',
                aggregateId: booking.id,
                payload: {
                    bookingId: booking.id,
                    flightId: booking.flightId,
                    userId: booking.userId,
                    seatId: booking.seatId,
                    seatIds,
                    seatDefinitionId: seatDefinitionIds[0],
                    seatDefinitionIds,
                    seatNos,
                    seatCount: seatIds.length,
                },
            });

            return { ...booking, status: 'CANCELLED' };
        });
    },

    async expirePendingBookings(): Promise<number> {
        const now = new Date();
        const counts = await runBookingAllShardsTransaction(async (trx) => {
            const expired = await BookingRepository.findExpiredPending(trx, now, 50);
            for (const booking of expired) {
                const seatIds = getSeatIdsToRelease(booking);
                for (const sId of seatIds) {
                    await SeatRepository.releaseSeat(trx, sId);
                }
                const seatDefinitionIds = booking.seats?.map((s) => s.seatDefinitionId) ?? [];
                const seatNos = booking.seats?.map((s) => s.seatNo) ?? [];

                await BookingRepository.updateStatus(trx, booking.id, 'EXPIRED');
                await OutboxRepository.insert(trx, {
                    eventType: 'booking.expired',
                    aggregateId: booking.id,
                    payload: {
                        bookingId: booking.id,
                        flightId: booking.flightId,
                        userId: booking.userId,
                        seatId: booking.seatId,
                        seatIds,
                        seatDefinitionId: seatDefinitionIds[0],
                        seatDefinitionIds,
                        seatNos,
                        seatCount: seatIds.length,
                    },
                });
            }
            return expired.length;
        });

        const total = counts.reduce((sum, n) => sum + n, 0);
        if (total > 0) {
            Logger.info(`[booking-reaper] expired ${total} unpaid booking holds`);
        }
        return total;
    },
};
