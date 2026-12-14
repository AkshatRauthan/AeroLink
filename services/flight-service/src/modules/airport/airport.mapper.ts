import { binaryToUuid, uuidToBinary } from '@aerolink/shared';
import type { IAirport, IAirportRow, ICreateAirport, IAirportWriteRow } from './airport.types';

export const toAirport = (row: IAirportRow): IAirport => ({
    id: binaryToUuid(row.id),
    cityId: binaryToUuid(row.city_id),
    name: row.name,
    timezone: row.timezone,
    iataCode: row.iata_code,
    latitude: row.latitude,
    longitude: row.longitude,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
});

export const toAirportRow = (airport: ICreateAirport): IAirportWriteRow => ({
    id: uuidToBinary(airport.id),
    city_id: uuidToBinary(airport.cityId),
    name: airport.name,
    timezone: airport.timezone,
    iata_code: airport.iataCode,
    latitude: airport.latitude,
    longitude: airport.longitude,
});