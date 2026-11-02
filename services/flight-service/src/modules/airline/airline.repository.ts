// modules/airline/airline.repository.ts
import { CustomError, binaryToUuid, uuidToBinary } from '@aerolink/shared';
import { getFlightReadPool, getAllFlightPrimaryPools } from '@root/infrastructure/db';

import { toAirline, toAirlineRow } from './airline.mapper';
import type { IAirline, IAirlineRow, ICreateAirline } from './airline.types';

const AIRLINE_TABLE = 'airlines';

export const AirlineRepository = {

    async findById(id: string): Promise<IAirline | null> {
        const row = await getFlightReadPool(0)<IAirlineRow>(AIRLINE_TABLE)
            .where({ id: uuidToBinary(id) })
            .first();

        return row ? toAirline(row) : null;
    },


    async findByIataCode(iataCode: string): Promise<IAirline | null> {
        const row = await getFlightReadPool(0)<IAirlineRow>(AIRLINE_TABLE)
            .where({ iata_code: iataCode })
            .first();

        return row ? toAirline(row) : null;
    },


    /**
     * Reference data lives on every shard, so this writes to all primaries.
     * Idempotent: throw on any failed shard so the caller retries, and the
     * retry is a no-op on shards that already succeeded.
     */
    async upsertMany(airlines: ICreateAirline[]): Promise<void> {
        if (airlines.length === 0) return;

        const rows = airlines.map(toAirlineRow);
        const pools = getAllFlightPrimaryPools();

        const results = await Promise.allSettled(
            pools.map((db) =>
                db<IAirlineRow>(AIRLINE_TABLE)
                    .insert(rows)
                    .onConflict('id')
                    .merge(['name', 'icao_code', 'iata_code', 'country_code', 'status'])
            )
        );

        const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
        if (failed.length > 0) {
            const reasons = failed.map(({ reason }) => (reason instanceof Error ? reason.message : String(reason)));
            throw new CustomError(`Airline upsert failed on ${failed.length}/${airlines.length === 0 ? 0 : pools.length} shards: ${reasons.join('; ')}`, 500);
        }
    },
}