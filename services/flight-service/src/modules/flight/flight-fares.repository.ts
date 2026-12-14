import { uuidToBinary } from '@aerolink/shared';
import type { DbHandle } from './flight.repository';

const TABLE = 'flight_fares';

export interface UpsertFlightFareInput {
    flightId: string;
    currency: string;
    cabinFares: Record<string, string>;
    seatAddons: Record<string, string>;
    occurredAt: Date;
}

export interface FlightFare {
    flightId: string;
    currency: string;
    cabinFares: Record<string, string>;
    seatAddons: Record<string, string>;
    priceUpdatedAt: Date;
}

export const FlightFareRepository = {
    /**
     * Upserts fares only if the incoming event is at least as fresh as the
     * stored price_updated_at, guarding against stale/out-of-order price events.
     */
    async upsertIfFresher(db: DbHandle, input: UpsertFlightFareInput): Promise<boolean> {
        const flightIdBin = uuidToBinary(input.flightId);
        const cabinsJson = JSON.stringify(input.cabinFares);
        const addonsJson = JSON.stringify(input.seatAddons);

        const result = await db.raw(
            `
            INSERT INTO ${TABLE} (flight_id, currency, cabin_fares, seat_addons, price_updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON DUPLICATE KEY UPDATE
                currency = IF(VALUES(price_updated_at) >= price_updated_at, VALUES(currency), currency),
                cabin_fares = IF(VALUES(price_updated_at) >= price_updated_at, VALUES(cabin_fares), cabin_fares),
                seat_addons = IF(VALUES(price_updated_at) >= price_updated_at, VALUES(seat_addons), seat_addons),
                price_updated_at = IF(VALUES(price_updated_at) >= price_updated_at, VALUES(price_updated_at), price_updated_at),
                updated_at = IF(VALUES(price_updated_at) >= price_updated_at, NOW(), updated_at)
            `,
            [flightIdBin, input.currency, cabinsJson, addonsJson, input.occurredAt],
        );

        const affectedRows = Array.isArray(result) ? result[0]?.affectedRows ?? 0 : 0;
        return affectedRows > 0;
    },

    async findByFlightId(db: DbHandle, flightId: string): Promise<FlightFare | null> {
        const row = await db(TABLE).where({ flight_id: uuidToBinary(flightId) }).first();
        if (!row) return null;
        return {
            flightId,
            currency: row.currency,
            cabinFares: typeof row.cabin_fares === 'string' ? JSON.parse(row.cabin_fares) : row.cabin_fares,
            seatAddons: typeof row.seat_addons === 'string' ? JSON.parse(row.seat_addons) : row.seat_addons,
            priceUpdatedAt: row.price_updated_at,
        };
    },
};
