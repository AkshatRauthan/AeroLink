import { uuidToBinary } from '@aerolink/shared';
import { getFlightReadPool, onAllFlightShards } from '@root/infrastructure/db';

import { toAirplaneModel, toAirplaneModelRow } from './airplane-model.mapper';
import type { IAirplaneModel, IAirplaneModelRow, ICreateAirplaneModel } from './airplane-model.types';

const AIRPLANE_MODEL_TABLE = 'airplane_models';

export const AirplaneModelRepository = {

    async findById(id: string): Promise<IAirplaneModel | null> {
        const row = await getFlightReadPool(0)<IAirplaneModelRow>(AIRPLANE_MODEL_TABLE)
            .where({ id: uuidToBinary(id) })
            .first();
        return row ? toAirplaneModel(row) : null;
    },


    async upsertMany(models: ICreateAirplaneModel[]): Promise<void> {
        if (models.length === 0) return;
        const rows = models.map(toAirplaneModelRow);

        await onAllFlightShards((db) =>
            db<IAirplaneModelRow>(AIRPLANE_MODEL_TABLE)
                .insert(rows)
                .onConflict('id')
                .merge(['model_name', 'manufacturer', 'max_decks', 'max_capacity'])
        );
    },
}