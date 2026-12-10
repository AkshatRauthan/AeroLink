import { createHash } from 'crypto';
import type { Knex } from 'knex';
import { runTransaction } from '@aerolink/shared/db';
import { getPaymentReadPool, getPaymentShardPool } from './payment-db.manager';
import { PAYMENT_SHARD_COUNT } from './payment-shard.config';

/**
 * Future-proof routing for Payment Service. With one shard every payment maps to
 * shard zero; increasing PAYMENT_SHARD_COUNT makes the same deterministic hash
 * route payments across the configured shard set.
 */
export const getPaymentShardIndex = (paymentId: string): number => {
    const hash = createHash('md5').update(paymentId).digest('hex');
    return parseInt(hash.slice(0, 8), 16) % PAYMENT_SHARD_COUNT;
};

export const getPaymentShard = (paymentId: string) =>
    getPaymentShardPool(getPaymentShardIndex(paymentId));

/** Use only for stale-tolerant Payment reads such as search or browse queries. */
export const getPaymentReadDatabase = (paymentId: string) =>
    getPaymentReadPool(getPaymentShardIndex(paymentId));

/** Runs work inside an ACID transaction on the primary pool for the given shard key (bookingId). */
export const runPaymentShardTransaction = <T>(
    shardKey: string,
    work: (trx: Knex.Transaction) => Promise<T>,
): Promise<T> => runTransaction(getPaymentShard(shardKey).primary, work);
