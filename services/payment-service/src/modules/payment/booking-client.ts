import { StatusCodes } from 'http-status-codes';
import { CustomError } from '@aerolink/shared';
import { ServerConfig } from '@root/config';

export interface RemoteBooking {
    id: string;
    flightId: string;
    userId: string;
    seatId: string;
    status: 'PENDING' | 'PAYMENT_PROCESSING' | 'CONFIRMED' | 'FAILED' | 'EXPIRED' | 'CANCELLED';
    totalAmount: number;
    expiresAt: string | null;
}

export const BookingClient = {
    async getBooking(bookingId: string, flightId: string): Promise<RemoteBooking> {
        const url = `${ServerConfig.BOOKING_SERVICE_URL}/api/v1/bookings/${bookingId}?flightId=${encodeURIComponent(flightId)}`;
        let res: Response;
        try {
            res = await fetch(url, { signal: AbortSignal.timeout(3000) });
        } catch (err) {
            throw new CustomError(
                `Booking service unreachable: ${err instanceof Error ? err.message : String(err)}`,
                StatusCodes.SERVICE_UNAVAILABLE,
            );
        }

        if (res.status === StatusCodes.NOT_FOUND) {
            throw new CustomError(`Booking ${bookingId} not found`, StatusCodes.NOT_FOUND);
        }
        if (!res.ok) {
            throw new CustomError(`Booking service returned ${res.status}`, StatusCodes.BAD_GATEWAY);
        }

        const body = (await res.json()) as { success: boolean; data?: RemoteBooking };
        if (!body.success || !body.data) {
            throw new CustomError('Invalid response from booking service', StatusCodes.BAD_GATEWAY);
        }
        return body.data;
    },

    async confirmBooking(bookingId: string, flightId: string): Promise<void> {
        const url = `${ServerConfig.BOOKING_SERVICE_URL}/api/v1/bookings/${bookingId}/confirm`;
        const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ flightId }),
            signal: AbortSignal.timeout(3000),
        });
        if (!res.ok) {
            throw new CustomError(`Failed to confirm booking (${res.status})`, StatusCodes.BAD_GATEWAY);
        }
    },

    async cancelBooking(bookingId: string, flightId: string, userId: string): Promise<void> {
        const url = `${ServerConfig.BOOKING_SERVICE_URL}/api/v1/bookings/${bookingId}/cancel`;
        const res = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'x-user-id': userId,
            },
            body: JSON.stringify({ flightId }),
            signal: AbortSignal.timeout(3000),
        });
        if (!res.ok) {
            throw new CustomError(`Failed to compensate/cancel booking (${res.status})`, StatusCodes.BAD_GATEWAY);
        }
    },
};
