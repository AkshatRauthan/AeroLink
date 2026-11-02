import { binaryToUuid, uuidToBinary } from '@aerolink/shared';
import type { FlightSeat, FlightSeatInsertRow, FlightSeatRow } from './flight-seats.types';

export const toFlightSeats = (row: FlightSeatRow): FlightSeat => {
    return {
        id: binaryToUuid(row.id),
        flightId: binaryToUuid(row.flight_id),
        seatDefinitionId: binaryToUuid(row.seat_definition_id),
        status: row.status,
        heldUntil: row.held_until,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}


export const toInsertRow = (params: {
    id: string;
    flightId: string;
    seatDefinitionId: string;
}): FlightSeatInsertRow => {
    return {
        id: uuidToBinary(params.id),
        flight_id: uuidToBinary(params.flightId),
        seat_definition_id: uuidToBinary(params.seatDefinitionId),
    };
}