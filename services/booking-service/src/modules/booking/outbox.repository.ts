import { randomUUID } from 'crypto';
import type { Knex } from 'knex';
import { binaryToUuid, uuidToBinary } from '@aerolink/shared';

const TABLE = 'booking_outbox';

export interface OutboxRecord {
    id: string;
    eventType: string;
    aggregateId: string;
    payload: Record<string, unknown>;
    occurredAt: Date;
    publishAttempts: number;
}

interface OutboxRow {
    id: Buffer;
    event_type: string;
    aggregate_id: string;
    payload: string | Record<string, unknown>;
    occurred_at: Date;
    publish_attempts: number;
}

function toOutboxRecord(row: OutboxRow): OutboxRecord {
    return {
        id: binaryToUuid(row.id),
        eventType: row.event_type,
        aggregateId: row.aggregate_id,
        payload: typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload,
        occurredAt: row.occurred_at,
        publishAttempts: row.publish_attempts,
    };
}

export const OutboxRepository = {
    async insert(
        trx: Knex.Transaction,
        input: {
            eventType: string;
            aggregateId: string;
            payload: Record<string, unknown>;
        },
    ): Promise<void> {
        await trx(TABLE).insert({
            id: uuidToBinary(randomUUID()),
            event_type: input.eventType,
            aggregate_id: input.aggregateId,
            payload: JSON.stringify(input.payload),
        });
    },

    async claimPending(trx: Knex.Transaction, limit = 50): Promise<OutboxRecord[]> {
        const rows = await trx<OutboxRow>(TABLE)
            .whereNull('published_at')
            .where('publish_attempts', '<', 10)
            .orderBy('occurred_at', 'asc')
            .limit(limit)
            .forUpdate()
            .skipLocked();

        return rows.map(toOutboxRecord);
    },

    async markPublished(trx: Knex.Transaction, id: string): Promise<void> {
        await trx(TABLE)
            .where({ id: uuidToBinary(id) })
            .update({ published_at: trx.fn.now(), last_error: null });
    },

    async markFailedAttempt(trx: Knex.Transaction, id: string, errorMessage: string): Promise<void> {
        await trx(TABLE)
            .where({ id: uuidToBinary(id) })
            .update({
                publish_attempts: trx.raw('publish_attempts + 1'),
                last_error: errorMessage.slice(0, 1000),
            });
    },
};
