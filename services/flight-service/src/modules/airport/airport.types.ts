export interface IAirportRow {
    id: Buffer;
    city_id: Buffer;
    name: string;
    timezone: string;
    iata_code: string;
    latitude: number;   // ST_Latitude(coordinates), selected in the query
    longitude: number;  // ST_Longitude(coordinates), selected in the query
    created_at: Date;
    updated_at: Date;
}

export interface IAirport {
    id: string;
    cityId: string;
    name: string;
    timezone: string;
    iataCode: string;
    latitude: number;
    longitude: number;
    createdAt: Date;
    updatedAt: Date;
}

// id comes from DataGen so every shard shares the same UUID
export type ICreateAirport = Omit<IAirport, 'createdAt' | 'updatedAt'>;

// Writable columns minus `coordinates`, which the repository builds per shard with db.raw
export type IAirportWriteRow = Pick<IAirportRow, 'id' | 'city_id' | 'name' | 'timezone' | 'iata_code' | 'latitude' | 'longitude'>;