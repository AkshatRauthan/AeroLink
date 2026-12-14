import { binaryToUuid, uuidToBinary } from '@aerolink/shared';
import type {
    CreateFlightInput,
    Flight,
    FlightDelayReason,
    FlightInsertRow,
    FlightRow,
} from './flight.types';

const parseDelayReason = (value: FlightRow['delay_reason']): FlightDelayReason | null => {
    if (value === null || value === undefined) return null;
    // mysql2 parses JSON columns already; guard for drivers that return a string.
    return typeof value === 'string' ? (JSON.parse(value) as FlightDelayReason) : value;
};

export const toFlightRow = (row: FlightRow): Flight => {
    return {
        id: binaryToUuid(row.id),
        flightNumber: row.flight_number,
        airlineId: binaryToUuid(row.airline_id),
        airplaneId: binaryToUuid(row.airplane_id),
        originAirportId: binaryToUuid(row.origin_airport_id),
        destinationAirportId: binaryToUuid(row.destination_airport_id),
        scheduledDepartureUtc: row.scheduled_departure_utc,
        scheduledArrivalUtc: row.scheduled_arrival_utc,
        actualDepartureUtc: row.actual_departure_utc,
        actualArrivalUtc: row.actual_arrival_utc,
        durationMinutes: row.duration_minutes,
        status: row.status,
        delayReason: parseDelayReason(row.delay_reason),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

export const toInsertRow = (input: CreateFlightInput): FlightInsertRow => {
    return {
        id: uuidToBinary(input.id),
        flight_number: input.flightNumber,
        airline_id: uuidToBinary(input.airlineId),
        airplane_id: uuidToBinary(input.airplaneId),
        origin_airport_id: uuidToBinary(input.originAirportId),
        destination_airport_id: uuidToBinary(input.destinationAirportId),
        scheduled_departure_utc: input.scheduledDepartureUtc,
        scheduled_arrival_utc: input.scheduledArrivalUtc,
    };
}