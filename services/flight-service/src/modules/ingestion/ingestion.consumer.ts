import { z } from 'zod';
import { Logger } from '@aerolink/shared';
import { KafkaConsumer, KafkaTopics } from '@aerolink/shared/messaging';
import { CityRepository } from '@root/modules/airport/city.repository';
import { AirportRepository } from '@root/modules/airport/airport.repository';
import { AirlineRepository } from '@root/modules/airline/airline.repository';
import { AirplaneModelRepository } from '@root/modules/airplane/airplane-model.repository';
import { AirplaneRepository } from '@root/modules/airplane/airplane.repository';
import { CabinLayoutRepository } from '@root/modules/cabin-layout/cabin-layout.repository';
import { FlightService } from '@root/modules/flight/flight.service';

const GROUP_ID = process.env.KAFKA_CONSUMER_GROUP || 'flight-service-group';

const EnvelopeSchema = z.object({
    eventId: z.string().min(1),
    eventType: z.string().min(1),
    schemaVersion: z.number().int().optional(),
    occurredAt: z.string().min(1),
    correlationId: z.string().optional(),
    flightId: z.string().optional(),
    payload: z.unknown(),
});

async function handleReferenceMessage(raw: unknown): Promise<void> {
    const env = EnvelopeSchema.parse(raw);
    switch (env.eventType) {
        case 'reference.cities.upserted':
            await CityRepository.upsertMany(env.payload as never);
            break;
        case 'reference.airports.upserted':
            await AirportRepository.upsertMany(env.payload as never);
            break;
        case 'reference.airplane_models.upserted':
            await AirplaneModelRepository.upsertMany(env.payload as never);
            break;
        case 'reference.airplanes.upserted':
            await AirplaneRepository.upsertMany(env.payload as never);
            break;
        default:
            Logger.warn(`[ingestion] unknown reference eventType: ${env.eventType}`);
    }
}

async function handleAirlineConfigMessage(raw: unknown): Promise<void> {
    const env = EnvelopeSchema.parse(raw);
    switch (env.eventType) {
        case 'reference.airlines.upserted':
            await AirlineRepository.upsertMany(env.payload as never);
            break;
        case 'reference.cabin_layout.created':
            await CabinLayoutRepository.insert(env.payload as never);
            break;
        default:
            Logger.warn(`[ingestion] unknown airline config eventType: ${env.eventType}`);
    }
}

async function handleFlightMessage(raw: unknown): Promise<void> {
    const env = EnvelopeSchema.parse(raw);
    const occurredAt = new Date(env.occurredAt);
    switch (env.eventType) {
        case 'flight.created':
            await FlightService.ingestFlightCreated(env.eventId, env.payload as never, occurredAt);
            break;
        case 'flight.schedule.updated':
            if (!env.flightId) return;
            await FlightService.ingestScheduleUpdated(env.eventId, env.flightId, env.payload as never);
            break;
        case 'flight.status.updated':
            if (!env.flightId) return;
            await FlightService.ingestStatusUpdated(env.eventId, env.flightId, env.payload as never);
            break;
        default:
            Logger.warn(`[ingestion] unknown flight eventType: ${env.eventType}`);
    }
}

async function handlePriceMessage(raw: unknown): Promise<void> {
    const env = EnvelopeSchema.parse(raw);
    if (env.eventType !== 'flight.price.updated' || !env.flightId) return;
    await FlightService.ingestPriceUpdated(env.eventId, env.flightId, env.payload as never, new Date(env.occurredAt));
}

async function handleBookingEventMessage(raw: unknown): Promise<void> {
    const env = EnvelopeSchema.parse(raw);
    const payload = (env.payload && typeof env.payload === 'object' ? env.payload : {}) as {
        flightId?: string;
        seatId?: string;
        seatIds?: string[];
        seatDefinitionId?: string;
        seatDefinitionIds?: string[];
    };
    const flightId = env.flightId || payload.flightId;
    const seatIds = Array.from(
        new Set([
            ...(Array.isArray(payload.seatDefinitionIds) ? payload.seatDefinitionIds : []),
            ...(payload.seatDefinitionId ? [payload.seatDefinitionId] : []),
            ...(!payload.seatDefinitionIds?.length && !payload.seatDefinitionId && payload.seatId
                ? [payload.seatId]
                : []),
        ]),
    );
    if (!flightId || seatIds.length === 0) return;

    if (
        env.eventType === 'booking.confirmed' ||
        env.eventType === 'booking.cancelled' ||
        env.eventType === 'booking.expired'
    ) {
        await FlightService.ingestBookingSeatEvent(env.eventId, env.eventType, flightId, seatIds);
    }
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 5, baseDelayMs = 150): Promise<T> {
    let lastErr: unknown;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            return await fn();
        } catch (err) {
            lastErr = err;
            if (attempt < maxAttempts) {
                const delay = baseDelayMs * 2 ** (attempt - 1);
                await new Promise((resolve) => setTimeout(resolve, delay));
            }
        }
    }
    throw lastErr;
}

export async function startIngestionConsumers(): Promise<void> {
    const { Topics } = KafkaTopics;
    await Promise.all([
        KafkaConsumer.consumeTopic(Topics.referenceData, `${GROUP_ID}-reference`, (msg) => withRetry(() => handleReferenceMessage(msg))),
        KafkaConsumer.consumeTopic(Topics.airlineConfig, `${GROUP_ID}-airline`, (msg) => withRetry(() => handleAirlineConfigMessage(msg))),
        KafkaConsumer.consumeTopic(Topics.flightDataGenerated, `${GROUP_ID}-flights`, (msg) => withRetry(() => handleFlightMessage(msg))),
        KafkaConsumer.consumeTopic(Topics.priceUpdated, `${GROUP_ID}-prices`, (msg) => withRetry(() => handlePriceMessage(msg))),
        KafkaConsumer.consumeTopic(Topics.bookingEvents, `${GROUP_ID}-bookings`, (msg) => withRetry(() => handleBookingEventMessage(msg))),
    ]);
}
