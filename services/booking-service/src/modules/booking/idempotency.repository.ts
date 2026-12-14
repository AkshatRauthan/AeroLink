import type { Knex } from 'knex';
import { binaryToUuid, uuidToBinary } from '@aerolink/shared';
import type { IdempotencyStatus } from './booking.types';

const TABLE = 'idempotency_keys';

export interface IdempotencyRecord {
    key: string;
    userId: string;
    bookingId: string | null;
    status: IdempotencyStatus;
    responseBody: Record<string, unknown> | null;
}

interface IdempotencyRow {
    key: string;
    user_id: Buffer;
    booking_id: Buffer | null;
    status: IdempotencyStatus;
    response_body: string | Record<string, unknown> | null;
}

export const IdempotencyRepository = {
    async findByKey(
        db: Knex | Knex.Transaction,
        userId: string,
        key: string,
    ): Promise<IdempotencyRecord | null> {
        const row = await db<IdempotencyRow>(TABLE)
            .where({ user_id: uuidToBinary(userId), key })
            .first();
        if (!row) return null;
        const parsedBody =
            row.response_body == null
                ? null
                : typeof row.response_body === 'string'
                  ? JSON.parse(row.response_body)
                  : row.response_body;
        return {
            key: row.key,
            userId: binaryToUuid(row.user_id),
            bookingId: row.booking_id ? binaryToUuid(row.booking_id) : null,
            status: row.status,
            responseBody: parsedBody,
        };
    },

    async claimOrLock(
        trx: Knex.Transaction,
        userId: string,
        key: string,
    ): Promise<{ isNew: boolean; record: IdempotencyRecord }> {
        const userBin = uuidToBinary(userId);
        const result = await trx.raw(
            `INSERT IGNORE INTO ${TABLE} (\`key\`, user_id, status) VALUES (?, ?, 'PROCESSING')`,
            [key, userBin],
        );
        const affected = Array.isArray(result) ? result[0]?.affectedRows ?? 0 : 0;

        const row = await trx<IdempotencyRow>(TABLE)
            .where({ user_id: userBin, key })
            .forUpdate()
            .first();

        const parsedBody =
            row?.response_body == null
                ? null
                : typeof row.response_body === 'string'
                  ? JSON.parse(row.response_body)
                  : row.response_body;

        return {
            isNew: affected > 0,
            record: {
                key: row!.key,
                userId: binaryToUuid(row!.user_id),
                bookingId: row!.booking_id ? binaryToUuid(row!.booking_id) : null,
                status: row!.status,
                responseBody: parsedBody,
            },
        };
    },

    async markCompleted(
        trx: Knex.Transaction,
        userId: string,
        key: string,
        bookingId: string,
        responseBody: Record<string, unknown>,
    ): Promise<void> {
        await trx(TABLE)
            .where({ user_id: uuidToBinary(userId), key })
            .update({
                status: 'COMPLETED',
                booking_id: uuidToBinary(bookingId),
                response_body: JSON.stringify(responseBody),
                updated_at: trx.fn.now(),
            });
    },

    async markFailed(
        trx: Knex.Transaction,
        userId: string,
        key: string,
        responseBody: Record<string, unknown>,
    ): Promise<void> {
        await trx(TABLE)
            .where({ user_id: uuidToBinary(userId), key })
            .update({
                status: 'FAILED',
                response_body: JSON.stringify(responseBody),
                updated_at: trx.fn.now(),
            });
    },
};
