// modules/airline/airline.mapper.ts
import { binaryToUuid, uuidToBinary } from '@aerolink/shared';
import type { IAirline, IAirlineRow, ICreateAirline, IAirlineWriteRow } from './airline.types';

export const toAirline = (row: IAirlineRow): IAirline => ({
    id: binaryToUuid(row.id),
    name: row.name,
    icaoCode: row.icao_code,
    iataCode: row.iata_code,
    countryCode: row.country_code,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
});

export const toAirlineRow = (airline: ICreateAirline): IAirlineWriteRow => ({
    id: uuidToBinary(airline.id),
    name: airline.name,
    icao_code: airline.icaoCode,
    iata_code: airline.iataCode,
    country_code: airline.countryCode,
    status: airline.status,
});