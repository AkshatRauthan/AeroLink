import { uuidToBinary } from '@aerolink/shared';
import { getFlightReadPool, onAllFlightShards } from '@root/infrastructure/db';

import { toAirplane, toAirplaneRow } from './airplane.mapper';
import type { IAirplane, IAirplaneRow, ICreateAirplane } from './airplane.types';

const AIRPLANE_TABLE = 'airplanes';

export const AirplaneRepository = {

    async findById(id: string): Promise<IAirplane | null> {
        const row = await getFlightReadPool(0)<IAirplaneRow>(AIRPLANE_TABLE)
            .where({ id: uuidToBinary(id) })
            .first();
        return row ? toAirplane(row) : null;
    },


    async findByTailNumber(tailNumber: string): Promise<IAirplane | null> {
        const row = await getFlightReadPool(0)<IAirplaneRow>(AIRPLANE_TABLE)
            .where({ tail_number: tailNumber })
            .first();
        return row ? toAirplane(row) : null;
    },


    /** FK order on every shard: airlines, models, cabin layouts, then airplanes. */
    async upsertMany(airplanes: ICreateAirplane[]): Promise<void> {
        if (airplanes.length === 0) return;
        const rows = airplanes.map(toAirplaneRow);

        await onAllFlightShards((db) =>
            db<IAirplaneRow>(AIRPLANE_TABLE)
                .insert(rows)
                .onConflict('id')
                .merge(['tail_number', 'airline_id', 'airplane_model_id', 'cabin_layout_id', 'status'])
        );
    },
}