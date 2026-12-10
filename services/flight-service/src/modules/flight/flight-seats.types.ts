import type { CabinClassType, DeckType, SeatTypeType } from '@root/modules/cabin-layout/cabin-layout.types';

export enum FlightSeatStatus {
    AVAILABLE = 'available',
    HELD = 'held',
    BOOKED = 'booked',
}

export const FLIGHT_SEAT_STATUS_ENUM = [
    FlightSeatStatus.AVAILABLE,
    FlightSeatStatus.HELD,
    FlightSeatStatus.BOOKED,
] as const;

export interface FlightSeatRow {
    id: Buffer;
    flight_id: Buffer;
    seat_definition_id: Buffer;
    status: FlightSeatStatus;
    held_until: Date | null;
    created_at: Date;
    updated_at: Date;
}

/** Stamping always starts seats as `available` with no hold, so only these are written. */
export interface FlightSeatInsertRow {
    id: Buffer;
    flight_id: Buffer;
    seat_definition_id: Buffer;
}

export interface FlightSeat {
    id: string;
    flightId: string;
    seatDefinitionId: string;
    status: FlightSeatStatus;
    heldUntil: Date | null;
    createdAt: Date;
    updatedAt: Date;
}

export interface EnrichedFlightSeat extends FlightSeat {
    cabinZoneId: string | null;
    zoneName: string | null;
    cabinClass: CabinClassType | null;
    deck: DeckType | null;
    seatNumber: string | null;
    rowNumber: number | null;
    columnLetter: string | null;
    columnOrder: number | null;
    seatType: SeatTypeType | null;
    isBlocked: boolean;
    isExitRow: boolean;
    hasExtraLegroom: boolean;
}