import type { Knex } from 'knex';
import { StatusCodes } from 'http-status-codes';
import CustomError from '../errors/customError.class';

/** Runs service-owned work inside a single database transaction. */
export async function runTransaction<T>(
    db: Knex,
    work: (trx: Knex.Transaction) => Promise<T>,
): Promise<T> {
    return db.transaction(work);
}

/**
 * Fans out an idempotent operation across all provided shard pools.
 *
 * Uses Promise.allSettled so every shard attempt completes before reporting
 * failures; partial failures throw an aggregated CustomError so the caller
 * (e.g. a Kafka consumer) can safely retry.
 */
export async function runOnAllShards<T>(
    pools: Knex[],
    work: (db: Knex) => Promise<T>,
): Promise<T[]> {
    const results = await Promise.allSettled(pools.map(work));
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');

    if (failed.length > 0) {
        const reasons = failed.map(({ reason }) => (reason instanceof Error ? reason.message : String(reason)));
        throw new CustomError(
            `Fan-out operation failed on ${failed.length}/${pools.length} shards: ${reasons.join('; ')}`,
            StatusCodes.INTERNAL_SERVER_ERROR,
            false,
        );
    }

    return (results as PromiseFulfilledResult<T>[]).map((r) => r.value);
}

/**
 * Runs a local ACID transaction on every shard in parallel.
 *
 * Cross-shard writes are NOT 2PC-atomic; callers must keep the work idempotent
 * (e.g. INSERT ... ON DUPLICATE KEY / onConflict().ignore() or merge()) so
 * retries after a partial shard failure converge cleanly.
 */
export async function runTransactionOnAllShards<T>(
    pools: Knex[],
    work: (trx: Knex.Transaction) => Promise<T>,
): Promise<T[]> {
    return runOnAllShards(pools, (db) => runTransaction(db, work));
}
