import { uuidToBinary } from '@aerolink/shared';
import type { DbHandle } from '@root/modules/flight/flight.repository';

const TABLE = 'processed_events';

export const ProcessedEventRepository = {
    /**
     * Records an eventId idempotently inside the active transaction.
     * Returns true if this is the first time seeing eventId, false if duplicate.
     */
    async markProcessed(db: DbHandle, eventId: string, eventType: string): Promise<boolean> {
        const result = await db.raw(
            `INSERT IGNORE INTO ${TABLE} (event_id, event_type) VALUES (?, ?)`,
            [uuidToBinary(eventId), eventType],
        );

        const affectedRows = Array.isArray(result) ? result[0]?.affectedRows ?? 0 : 0;
        return affectedRows > 0;
    },
};
