
export interface ICityRow {
    id: Buffer;
    name: string;
    timezone: string;
    city_code: string;
    country_code: string;
    created_at: Date;
    updated_at: Date;
}

export interface ICity {
    id: string;
    name: string;
    timezone: string;
    cityCode: string;
    countryCode: string;
    createdAt: Date;
    updatedAt: Date;
}

// id comes from DataGen so every service shares the same UUID
export type ICreateCity = Omit<ICity, "createdAt" | "updatedAt">;