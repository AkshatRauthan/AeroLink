import { uuidToBinary } from '@aerolink/shared';
import { flightCache, FlightCacheKeys, FlightCacheTTL } from '@root/infrastructure/cache';
import { getFlightReadPool, onAllFlightShards } from '@root/infrastructure/db';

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
        const cacheKey = FlightCacheKeys.cityByCode(cityCode);
        const cached = await flightCache.get<ICity>(cacheKey);
        if (cached) return cached;

        const row = await getFlightReadPool(0)<ICityRow>(CITY_TABLE)
            .where({ city_code: cityCode })
            .first();

        if (!row) return null;
        const city = toCity(row);
        await flightCache.set(cacheKey, city, FlightCacheTTL.referenceData);
        return city;
    },


    /**
     * Reference data lives on every shard, so this writes to all primaries.
     * Idempotent upsert: if any shard fails we throw, Kafka redelivers, and
     * the retry is a no-op on shards that already have the rows.
     */
    async upsertMany(cities: ICreateCity[]): Promise<void> {
        if (cities.length === 0) return;

        const rows = cities.map(toCityRow);
        await onAllFlightShards((db) =>
            db<ICityRow>(CITY_TABLE)
                .insert(rows)
                .onConflict('id')
                .merge(['name', 'timezone', 'city_code', 'country_code'])
        );

        await Promise.allSettled(
            cities.map((c) => flightCache.invalidate(FlightCacheKeys.cityByCode(c.cityCode))),
        );
    },
}