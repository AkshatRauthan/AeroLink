import { createHash } from 'crypto';
import type { Knex } from 'knex';
import { runTransaction } from '@aerolink/shared/db';
import { BOOKING_SHARD_COUNT } from './booking-shard.config';
import { getBookingReadPool, getBookingShardPool } from './booking-db.manager';

/** All booking data for a flight maps to one shard and one locking domain. */
export const getBookingShardIndex = (flightId: string): number => {
    const hash = createHash('md5').update(flightId).digest('hex');
    return parseInt(hash.slice(0, 8), 16) % BOOKING_SHARD_COUNT;
};

export const getBookingShard = (flightId: string) =>
    getBookingShardPool(getBookingShardIndex(flightId));

/** Use only for stale-tolerant Booking reads such as booking history. */
export const getBookingReadDatabase = (flightId: string) =>
    getBookingReadPool(getBookingShardIndex(flightId));

/** Runs work inside an ACID transaction on the primary pool for flightId's shard. */
export const runBookingShardTransaction = <T>(
    flightId: string,
    work: (trx: Knex.Transaction) => Promise<T>,
): Promise<T> => runTransaction(getBookingShard(flightId).primary, work);
