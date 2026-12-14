import { StatusCodes } from 'http-status-codes';
import type { Knex } from 'knex';
import { CustomError, binaryToUuid, uuidToBinary } from '@aerolink/shared';
import type { SeatRecord } from './booking.types';

const TABLE = 'seats';

interface SeatRow {
    id: Buffer;
    flight_id: string;
    seat_no: string;
    seat_class: number;
    price: string | number;
    available: number | boolean;
    version: number;
}

function toSeatRecord(row: SeatRow): SeatRecord {
    return {
        id: binaryToUuid(row.id),
        flightId: row.flight_id,
        seatNo: row.seat_no,
        seatClass: row.seat_class,
        price: Number(row.price),
        available: Boolean(row.available),
        version: row.version,
    };
}

export const SeatRepository = {
    /**
     * Lazily seeds the seat row if not yet present on this booking shard, then
     * locks it with SELECT ... FOR UPDATE inside the active shard transaction.
     */
    async lockAndClaimSeat(
        trx: Knex.Transaction,
        input: {
            seatId: string;
            flightId: string;
            seatNo: string;
            seatClass: number;
            price: number;
        },
    ): Promise<SeatRecord> {
        await trx.raw(
            `INSERT IGNORE INTO ${TABLE} (id, flight_id, seat_no, seat_class, price, available, version)
             VALUES (?, ?, ?, ?, ?, 1, 0)`,
            [uuidToBinary(input.seatId), input.flightId, input.seatNo, input.seatClass, input.price],
        );

        const row = await trx<SeatRow>(TABLE)
            .where({ flight_id: input.flightId, seat_no: input.seatNo })
            .forUpdate()
            .first();

        if (!row) {
            throw new CustomError('Seat record could not be locked', StatusCodes.INTERNAL_SERVER_ERROR, false);
        }

        if (!row.available) {
            throw new CustomError(`Seat ${input.seatNo} is already held or booked`, StatusCodes.CONFLICT);
        }

        await trx(TABLE)
            .where({ id: row.id })
            .update({
                available: false,
                price: input.price,
                version: row.version + 1,
                updated_at: trx.fn.now(),
            });

        return {
            ...toSeatRecord(row),
            available: false,
            price: input.price,
            version: row.version + 1,
        };
    },

    async releaseSeat(trx: Knex.Transaction, seatId: string): Promise<void> {
        await trx(TABLE)
            .where({ id: uuidToBinary(seatId) })
            .update({
                available: true,
                version: trx.raw('version + 1'),
                updated_at: trx.fn.now(),
            });
    },
};
