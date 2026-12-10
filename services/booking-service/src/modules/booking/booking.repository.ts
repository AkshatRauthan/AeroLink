import type { Knex } from 'knex';
import { binaryToUuid, uuidToBinary } from '@aerolink/shared';
import type { BookingRecord, BookingStatus } from './booking.types';

const TABLE = 'bookings';

interface BookingRow {
    id: Buffer;
    flight_id: string;
    user_id: Buffer;
    seat_id: Buffer;
    status: BookingStatus;
    total_amount: string | number;
    expires_at: Date | null;
    created_at: Date;
    updated_at: Date;
}

function toBookingRecord(row: BookingRow): BookingRecord {
    return {
        id: binaryToUuid(row.id),
        flightId: row.flight_id,
        userId: binaryToUuid(row.user_id),
        seatId: binaryToUuid(row.seat_id),
        status: row.status,
        totalAmount: Number(row.total_amount),
        expiresAt: row.expires_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

export const BookingRepository = {
    async create(
        trx: Knex.Transaction,
        input: {
            id: string;
            flightId: string;
            userId: string;
            seatId: string;
            totalAmount: number;
            expiresAt: Date;
        },
    ): Promise<BookingRecord> {
        const idBin = uuidToBinary(input.id);
        await trx(TABLE).insert({
            id: idBin,
            flight_id: input.flightId,
            user_id: uuidToBinary(input.userId),
            seat_id: uuidToBinary(input.seatId),
            status: 'PENDING',
            total_amount: input.totalAmount,
            expires_at: input.expiresAt,
        });

        const row = await trx<BookingRow>(TABLE).where({ id: idBin }).first();
        return toBookingRecord(row!);
    },

    async findById(db: Knex | Knex.Transaction, id: string, forUpdate = false): Promise<BookingRecord | null> {
        const query = db<BookingRow>(TABLE).where({ id: uuidToBinary(id) });
        if (forUpdate) query.forUpdate();
        const row = await query.first();
        return row ? toBookingRecord(row) : null;
    },

    async updateStatus(trx: Knex.Transaction, id: string, status: BookingStatus): Promise<void> {
        await trx(TABLE)
            .where({ id: uuidToBinary(id) })
            .update({ status, updated_at: trx.fn.now() });
    },

    async findExpiredPending(trx: Knex.Transaction, now: Date, limit = 50): Promise<BookingRecord[]> {
        const rows = await trx<BookingRow>(TABLE)
            .where({ status: 'PENDING' })
            .where('expires_at', '<=', now)
            .limit(limit)
            .forUpdate()
            .skipLocked();

        return rows.map(toBookingRecord);
    },

    async findByUserId(
        db: Knex,
        userId: string,
        status?: BookingStatus,
        limit = 50,
    ): Promise<BookingRecord[]> {
        const query = db<BookingRow>(TABLE)
            .where({ user_id: uuidToBinary(userId) })
            .orderBy('created_at', 'desc')
            .limit(Math.min(Math.max(limit, 1), 100));

        if (status) {
            query.andWhere({ status });
        }

        const rows = await query;
        return rows.map(toBookingRecord);
    },
};
