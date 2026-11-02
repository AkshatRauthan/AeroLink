import type { Knex } from 'knex';
import { uuidToBinary } from '@aerolink/shared';
import { toFlightRow, toInsertRow } from './flight.mapper';
import type {
    CreateFlightInput,
    Flight,
    FlightRow,
    UpdateFlightStatusInput,
} from './flight.types';

/**
 * Callers pass the handle: the shard primary pool or an open transaction.
 * Shard resolution (hash of flight id) is the caller's job, not the repository's.
 */
export type DbHandle = Knex | Knex.Transaction;

const TABLE = 'flights';

export const FlightRepository = {
    /** Insert-then-select. Must run on the primary / inside the transaction, never a replica. */
    async create(db: DbHandle, input: CreateFlightInput): Promise<Flight> {
        const row = toInsertRow(input);
        await db(TABLE).insert(row);

        const created = await db<FlightRow>(TABLE).where({ id: row.id }).first();
        if (!created) {
            throw new Error(`Flight ${input.id} not found after insert`);
        }
        return toFlightRow(created);
    },

    async findById(db: DbHandle, id: string): Promise<Flight | null> {
        const row = await db<FlightRow>(TABLE).where({ id: uuidToBinary(id) }).first();
        return row ? toFlightRow(row) : null;
    },

    async updateStatus(
        db: DbHandle,
        id: string,
        input: UpdateFlightStatusInput,
    ): Promise<Flight | null> {
        const update: Record<string, unknown> = { status: input.status };
        if (input.delayReason !== undefined) {
            update.delay_reason =
                input.delayReason === null ? null : JSON.stringify(input.delayReason);
        }

        await db(TABLE).where({ id: uuidToBinary(id) }).update(update);
        return FlightRepository.findById(db, id);
    },
};