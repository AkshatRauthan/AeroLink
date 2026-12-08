import { uuidToBinary } from '@aerolink/shared';
import { flightCache, FlightCacheKeys, FlightCacheTTL } from '@root/infrastructure/cache';
import { getFlightReadPool, runFlightAllShardsTransaction } from '@root/infrastructure/db';

import {
    toCabinLayout, toCabinZone, toSeatDefinition, toCabinLayoutRow, toCabinZoneRow, toSeatDefinitionRow
} from './cabin-layout.mapper';
import type {
    ICabinLayout, ICabinLayoutFull, ICabinLayoutRow, ICabinZoneRow, ISeatDefinitionRow, ICreateCabinLayout,
} from './cabin-layout.types';

const ZONE_TABLE = 'cabin_zones';
const SEAT_TABLE = 'seat_definitions';
const LAYOUT_TABLE = 'cabin_layouts';
const SEAT_INSERT_CHUNK = 500;

export const CabinLayoutRepository = {

    async findById(id: string): Promise<ICabinLayout | null> {
        const row = await getFlightReadPool(0)<ICabinLayoutRow>(LAYOUT_TABLE)
            .where({ id: uuidToBinary(id) })
            .first();
        return row ? toCabinLayout(row) : null;
    },


    /** Layout + zones + seats: three plain queries on one pool, no joins. Cached in Redis. */
    async findFullById(id: string): Promise<ICabinLayoutFull | null> {
        const cacheKey = FlightCacheKeys.cabinLayoutFull(id);
        const cached = await flightCache.get<ICabinLayoutFull>(cacheKey);
        if (cached) return cached;

        const db = getFlightReadPool(0);
        const layoutId = uuidToBinary(id);

        const [layout, zones, seats] = await Promise.all([
            db<ICabinLayoutRow>(LAYOUT_TABLE).where({ id: layoutId }).first(),
            db<ICabinZoneRow>(ZONE_TABLE).where({ cabin_layout_id: layoutId }).orderBy('display_order'),
            db<ISeatDefinitionRow>(SEAT_TABLE).where({ cabin_layout_id: layoutId }).orderBy(['row_number', 'column_order']),
        ]);

        if (!layout) return null;
        const full: ICabinLayoutFull = {
            ...toCabinLayout(layout),
            zones: zones.map(toCabinZone),
            seats: seats.map(toSeatDefinition),
        };
        await flightCache.set(cacheKey, full, FlightCacheTTL.referenceData);
        return full;
    },


    /**
     * One transaction per shard, so no shard ever holds a layout without its
     * zones and seats. Layouts are immutable, so conflicts are ignored and a
     * retry after a partial failure is a no-op on shards that succeeded.
     */
    async insert(layout: ICreateCabinLayout): Promise<void> {
        const layoutRow = toCabinLayoutRow(layout);
        const zoneRows = layout.zones.map(toCabinZoneRow);
        const seatRows = layout.seats.map(toSeatDefinitionRow);

        await runFlightAllShardsTransaction(async (trx) => {
            await trx(LAYOUT_TABLE).insert(layoutRow).onConflict('id').ignore();
            if (zoneRows.length > 0) {
                await trx(ZONE_TABLE).insert(zoneRows).onConflict('id').ignore();
            }
            for (let i = 0; i < seatRows.length; i += SEAT_INSERT_CHUNK) {
                await trx(SEAT_TABLE)
                    .insert(seatRows.slice(i, i + SEAT_INSERT_CHUNK))
                    .onConflict('id')
                    .ignore();
            }
        });

        await flightCache.invalidate(FlightCacheKeys.cabinLayoutFull(layout.id));
    },
}