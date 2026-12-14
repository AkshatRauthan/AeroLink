import { uuidv7 } from 'uuidv7';
import { uuidToBinary } from '@aerolink/shared';
import { toFlightSeats, toInsertRow } from './flight-seats.mapper';
import type { DbHandle } from './flight.repository';
import type { FlightSeat, FlightSeatRow, FlightSeatStatus } from './flight-seats.types';

const TABLE = 'flight_seats';
const STAMP_CHUNK_SIZE = 500;

export const FlightSeatRepository = {
    /**
     * Bulk-inserts one `available` row per seat definition for a flight.
     * Run inside the same transaction as the flight insert.
     */
    async stampSeats(
        db: DbHandle,
        flightId: string,
        seatDefinitionIds: string[],
    ): Promise<number> {
        if (seatDefinitionIds.length === 0) return 0;

        const rows = seatDefinitionIds.map((seatDefinitionId) =>
            toInsertRow({ id: uuidv7(), flightId, seatDefinitionId }),
        );

        for (let i = 0; i < rows.length; i += STAMP_CHUNK_SIZE) {
            await db(TABLE).insert(rows.slice(i, i + STAMP_CHUNK_SIZE));
        }
        return rows.length;
    },

    async findByFlightId(
        db: DbHandle,
        flightId: string,
        status?: FlightSeatStatus,
    ): Promise<FlightSeat[]> {
        const query = db<FlightSeatRow>(TABLE).where({ flight_id: uuidToBinary(flightId) });
        if (status) query.andWhere({ status });

        const rows = await query.orderBy('id');
        return rows.map(toFlightSeats);
    },

    async updateSeatStatus(
        db: DbHandle,
        flightId: string,
        seatIdOrDefId: string,
        status: FlightSeatStatus,
    ): Promise<number> {
        const seatBin = uuidToBinary(seatIdOrDefId);
        return db(TABLE)
            .where({ flight_id: uuidToBinary(flightId) })
            .andWhere((qb) => {
                qb.where({ seat_definition_id: seatBin }).orWhere({ id: seatBin });
            })
            .update({
                status,
                held_until: null,
                updated_at: db.fn.now(),
            });
    },
};