// airplane-model.mapper.ts
import { binaryToUuid, uuidToBinary } from '@aerolink/shared';
import type { IAirplaneModel, IAirplaneModelRow, ICreateAirplaneModel, IAirplaneModelWriteRow } from './airplane-model.types';

export const toAirplaneModel = (row: IAirplaneModelRow): IAirplaneModel => ({
    id: binaryToUuid(row.id),
    modelName: row.model_name,
    manufacturer: row.manufacturer,
    maxDecks: row.max_decks,
    maxCapacity: row.max_capacity,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
});

export const toAirplaneModelRow = (m: ICreateAirplaneModel): IAirplaneModelWriteRow => ({
    id: uuidToBinary(m.id),
    model_name: m.modelName,
    manufacturer: m.manufacturer,
    max_decks: m.maxDecks,
    max_capacity: m.maxCapacity,
});