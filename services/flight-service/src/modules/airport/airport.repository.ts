import type { Knex } from 'knex';

import { uuidToBinary } from '@aerolink/shared';
import { flightCache, FlightCacheKeys, FlightCacheTTL } from '@root/infrastructure/cache';
import { getFlightReadPool, onAllFlightShards } from '@root/infrastructure/db';

import { toAirport, toAirportRow } from './airport.mapper';
import type { IAirport, IAirportRow, ICreateAirport, IAirportWriteRow } from './airport.types';

const AIRPORT_TABLE = 'airports';

/** Explicit columns + POINT unpacked into lat/lng. Never select the raw POINT blob. */
const selectAirport = (db: Knex) =>
    db(AIRPORT_TABLE)
        .select('id', 'city_id', 'name', 'timezone', 'iata_code', 'created_at', 'updated_at')
        .select(db.raw('ST_Latitude(coordinates) AS latitude, ST_Longitude(coordinates) AS longitude'));

/** Axis order is stated explicitly: MySQL defaults to lat-long for SRID 4326, and mixing them silently flips coordinates. */
const toPoint = (db: Knex, { latitude, longitude }: Pick<IAirportWriteRow, 'latitude' | 'longitude'>) =>
    db.raw("ST_GeomFromText(?, 4326, 'axis-order=long-lat')", [`POINT(${longitude} ${latitude})`]);


export const AirportRepository = {

    async findById(id: string): Promise<IAirport | null> {
        const row = await selectAirport(getFlightReadPool(0))
            .where({ id: uuidToBinary(id) })
            .first<IAirportRow | undefined>();

        return row ? toAirport(row) : null;
    },


    async findByIataCode(iataCode: string): Promise<IAirport | null> {
        const cacheKey = FlightCacheKeys.airportByIata(iataCode);
        const cached = await flightCache.get<IAirport>(cacheKey);
        if (cached) return cached;

        const row = await selectAirport(getFlightReadPool(0))
            .where({ iata_code: iataCode })
            .first<IAirportRow | undefined>();

        if (!row) return null;
        const airport = toAirport(row);
        await flightCache.set(cacheKey, airport, FlightCacheTTL.referenceData);
        return airport;
    },


    async findByCityId(cityId: string): Promise<IAirport[]> {
        const rows = await selectAirport(getFlightReadPool(0))
            .where({ city_id: uuidToBinary(cityId) })
            .orderBy('name') as IAirportRow[];

        return rows.map(toAirport);
    },


    /**
     * Writes to every shard primary. Cities must already exist on each shard
     * (FK), so seed/upsert cities first. Idempotent: throw on any failed shard
     * so the caller retries; the retry is a no-op on shards that succeeded.
     */
    async upsertMany(airports: ICreateAirport[]): Promise<void> {
        if (airports.length === 0) return;

        const rows = airports.map(toAirportRow);
        await onAllFlightShards((db) =>
            db(AIRPORT_TABLE)
                .insert(
                    rows.map(({ latitude, longitude, ...rest }) => ({
                        ...rest,
                        coordinates: toPoint(db, { latitude, longitude }),
                    }))
                )
                .onConflict('id')
                .merge(['city_id', 'name', 'timezone', 'iata_code', 'coordinates'])
        );

        await Promise.allSettled(
            airports.map((a) => flightCache.invalidate(FlightCacheKeys.airportByIata(a.iataCode))),
        );
    },
}