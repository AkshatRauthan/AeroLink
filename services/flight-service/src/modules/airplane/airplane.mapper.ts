// airplane.mapper.ts
import { binaryToUuid, uuidToBinary } from '@aerolink/shared';
import type { IAirplane, IAirplaneRow, ICreateAirplane, IAirplaneWriteRow } from './airplane.types';

export const toAirplane = (row: IAirplaneRow): IAirplane => ({
    id: binaryToUuid(row.id),
    tailNumber: row.tail_number,
    airlineId: binaryToUuid(row.airline_id),
    airplaneModelId: binaryToUuid(row.airplane_model_id),
    cabinLayoutId: binaryToUuid(row.cabin_layout_id),
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
});

export const toAirplaneRow = (a: ICreateAirplane): IAirplaneWriteRow => ({
    id: uuidToBinary(a.id),
    tail_number: a.tailNumber,
    airline_id: uuidToBinary(a.airlineId),
    airplane_model_id: uuidToBinary(a.airplaneModelId),
    cabin_layout_id: uuidToBinary(a.cabinLayoutId),
    status: a.status,
});