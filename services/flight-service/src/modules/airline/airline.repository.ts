// modules/airline/airline.repository.ts
import { uuidToBinary } from '@aerolink/shared';
import { flightCache, FlightCacheKeys, FlightCacheTTL } from '@root/infrastructure/cache';
import { getFlightReadPool, onAllFlightShards } from '@root/infrastructure/db';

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
        const cacheKey = FlightCacheKeys.airlineByIata(iataCode);
        const cached = await flightCache.get<IAirline>(cacheKey);
        if (cached) return cached;

        const row = await getFlightReadPool(0)<IAirlineRow>(AIRLINE_TABLE)
            .where({ iata_code: iataCode })
            .first();

        if (!row) return null;
        const airline = toAirline(row);
        await flightCache.set(cacheKey, airline, FlightCacheTTL.referenceData);
        return airline;
    },


    /**
     * Reference data lives on every shard, so this writes to all primaries.
     * Idempotent: throw on any failed shard so the caller retries, and the
     * retry is a no-op on shards that already succeeded.
     */
    async upsertMany(airlines: ICreateAirline[]): Promise<void> {
        if (airlines.length === 0) return;

        const rows = airlines.map(toAirlineRow);
        await onAllFlightShards((db) =>
            db<IAirlineRow>(AIRLINE_TABLE)
                .insert(rows)
                .onConflict('id')
                .merge(['name', 'icao_code', 'iata_code', 'country_code', 'status'])
        );

        await Promise.allSettled(
            airlines.map((a) => flightCache.invalidate(FlightCacheKeys.airlineByIata(a.iataCode))),
        );
    },
}