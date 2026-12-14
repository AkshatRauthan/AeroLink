export type BookingStatus =
    | 'PENDING'
    | 'PAYMENT_PROCESSING'
    | 'CONFIRMED'
    | 'FAILED'
    | 'EXPIRED'
    | 'CANCELLED';

export type IdempotencyStatus = 'PROCESSING' | 'COMPLETED' | 'FAILED';

export type CabinClassType = 'ECONOMY' | 'PREMIUM_ECONOMY' | 'BUSINESS' | 'FIRST';

export interface SeatRecord {
    id: string;
    flightId: string;
    seatNo: string;
    seatClass: number;
    price: number;
    available: boolean;
    version: number;
}

export interface BookingSeatItem {
    seatId: string;
    seatDefinitionId: string;
    seatNo: string;
    cabinClass: CabinClassType;
    price: number;
    passengerName?: string | null;
    passengerAge?: number | null;
    passengerGender?: string | null;
    passengerPhone?: string | null;
    passengerEmail?: string | null;
}

export interface BookingRecord {
    id: string;
    flightId: string;
    userId: string;
    seatId: string;
    seats?: BookingSeatItem[];
    status: BookingStatus;
    totalAmount: number;
    expiresAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
}

export interface CreateBookingSeatInput {
    seatDefinitionId: string;
    seatNo: string;
    cabinClass?: CabinClassType;
    passengerName?: string;
    passengerAge?: number;
    passengerGender?: string;
    passengerPhone?: string;
    passengerEmail?: string;
}

export interface PassengerDetailInput {
    seatDefinitionId: string;
    passengerName: string;
    passengerAge: number;
    passengerGender?: string;
    passengerPhone: string;
    passengerEmail?: string;
}

export interface CreateBookingInput {
    userId: string;
    flightId: string;
    seatDefinitionId?: string;
    seatNo?: string;
    cabinClass?: CabinClassType;
    seats?: CreateBookingSeatInput[];
    idempotencyKey: string;
}
