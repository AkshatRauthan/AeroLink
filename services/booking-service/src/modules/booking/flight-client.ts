import { StatusCodes } from 'http-status-codes';
import { CustomError } from '@aerolink/shared';
import { ServerConfig } from '@root/config';

export interface RemoteFlightSeat {
    id: string;
    flightId: string;
    seatDefinitionId: string;
    status: 'available' | 'held' | 'booked';
}

export interface RemoteFlightFare {
    flightId: string;
    currency: string;
    cabinFares: Record<string, string>;
    seatAddons: Record<string, string>;
}

export const CABIN_CLASS_CODE: Record<string, number> = {
    ECONOMY: 1,
    PREMIUM_ECONOMY: 2,
    BUSINESS: 3,
    FIRST: 4,
};

export const FlightClient = {
    async getFlightSeatsAndFare(flightId: string): Promise<{
        seats: RemoteFlightSeat[];
        fare: RemoteFlightFare | null;
    }> {
        const url = `${ServerConfig.FLIGHT_SERVICE_URL}/api/v1/flights/${flightId}/seats`;
        let res: Response;
        try {
            res = await fetch(url, { signal: AbortSignal.timeout(3000) });
        } catch (err) {
            throw new CustomError(
                `Flight service unreachable: ${err instanceof Error ? err.message : String(err)}`,
                StatusCodes.SERVICE_UNAVAILABLE,
            );
        }

        if (res.status === StatusCodes.NOT_FOUND) {
            throw new CustomError(`Flight ${flightId} not found`, StatusCodes.NOT_FOUND);
        }
        if (!res.ok) {
            throw new CustomError(`Flight service returned ${res.status}`, StatusCodes.BAD_GATEWAY);
        }

        const body = (await res.json()) as {
            success: boolean;
            data?: { flightId: string; seats: RemoteFlightSeat[]; fare: RemoteFlightFare | null };
        };
        if (!body.success || !body.data) {
            throw new CustomError('Invalid response from flight service', StatusCodes.BAD_GATEWAY);
        }

        return { seats: body.data.seats, fare: body.data.fare };
    },

    computeAuthoritativePrice(
        fare: RemoteFlightFare | null,
        cabinClass: string,
    ): number {
        if (!fare || !fare.cabinFares) {
            throw new CustomError('Authoritative fare unavailable for flight', StatusCodes.SERVICE_UNAVAILABLE);
        }
        const rawBase = fare.cabinFares[cabinClass] ?? fare.cabinFares.ECONOMY;
        const base = Number(rawBase);
        if (!Number.isFinite(base) || base <= 0) {
            throw new CustomError(`Invalid fare for cabin class ${cabinClass}`, StatusCodes.UNPROCESSABLE_ENTITY);
        }
        return base;
    },
};
