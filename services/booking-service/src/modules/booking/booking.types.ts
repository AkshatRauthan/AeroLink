export type BookingStatus =
    | 'PENDING'
    | 'PAYMENT_PROCESSING'
    | 'CONFIRMED'
    | 'FAILED'
    | 'EXPIRED'
    | 'CANCELLED';

export type IdempotencyStatus = 'PROCESSING' | 'COMPLETED' | 'FAILED';

export interface SeatRecord {
    id: string;
    flightId: string;
    seatNo: string;
    seatClass: number;
    price: number;
    available: boolean;
    version: number;
}

export interface BookingRecord {
    id: string;
    flightId: string;
    userId: string;
    seatId: string;
    status: BookingStatus;
    totalAmount: number;
    expiresAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
}

export interface CreateBookingInput {
    userId: string;
    flightId: string;
    seatDefinitionId: string;
    seatNo: string;
    cabinClass?: 'ECONOMY' | 'PREMIUM_ECONOMY' | 'BUSINESS' | 'FIRST';
    idempotencyKey: string;
}
