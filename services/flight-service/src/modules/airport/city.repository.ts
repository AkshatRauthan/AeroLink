import { CustomError } from '@aerolink/shared';
import { uuidToBinary, binaryToUuid } from '@aerolink/shared';
import { getFlightReadPool, getAllFlightPrimaryPools } from '@root/infrastructure/db';

import { toCity, toCityRow } from './city.mapper';
import type { ICity, ICityRow, ICreateCity } from './city.types';

const CITY_TABLE = 'cities';

export const CityRepository = {

    async findById(id: string): Promise<ICity | null> {
        const row = await getFlightReadPool(0)<ICityRow>(CITY_TABLE)
            .where({ id: uuidToBinary(id) })
            .first();

        return row ? toCity(row) : null;
    },


    async findByCode(cityCode: string): Promise<ICity | null> {
        const row = await getFlightReadPool(0)<ICityRow>(CITY_TABLE)
            .where({ city_code: cityCode })
            .first();

        return row ? toCity(row) : null;
    },


    /**
     * Reference data lives on every shard, so this writes to all primaries.
     * Idempotent upsert: if any shard fails we throw, Kafka redelivers, and
     * the retry is a no-op on shards that already have the rows.
     */
    async upsertMany(cities: ICreateCity[]): Promise<void> {
        if (cities.length === 0) return;

        const rows = cities.map(toCityRow);
        const pools = getAllFlightPrimaryPools();

        const results = await Promise.allSettled(
            pools.map((db) =>
                db<ICityRow>(CITY_TABLE)
                    .insert(rows)
                    .onConflict('id')
                    .merge(['name', 'timezone', 'city_code', 'country_code'])
            )
        );

        const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
        if (failed.length > 0) {
            const reasons = failed.map(({ reason }) => (reason instanceof Error ? reason.message : String(reason)));
            throw new CustomError(`City upsert failed on ${failed.length}/${pools.length} shards: ${reasons.join('; ')}`, 500);
        }
    },
}