export const AIRLINE_STATUSES = ['ACTIVE', 'DEFUNCT'] as const;
export type AirlineStatusType = (typeof AIRLINE_STATUSES)[number];
export enum AIRLINE_STATUS_ENUM {
    ACTIVE = 'ACTIVE',
    DEFUNCT = 'DEFUNCT',
}

export interface IAirlineRow {
    id: Buffer;
    name: string;
    icao_code: string | null;
    iata_code: string;
    country_code: string;
    status: AirlineStatusType;
    created_at: Date;
    updated_at: Date;
}

export interface IAirline {
    id: string;
    name: string;
    icaoCode: string | null;
    iataCode: string;
    countryCode: string;
    status: AirlineStatusType;
    createdAt: Date;
    updatedAt: Date;
}

// id comes from DataGen so every shard shares the same UUID
export type ICreateAirline = Omit<IAirline, 'createdAt' | 'updatedAt'>;

export type IAirlineWriteRow = Pick<IAirlineRow, 'id' | 'name' | 'icao_code' | 'iata_code' | 'country_code' | 'status'>;