import { binaryToUuid, uuidToBinary } from "@aerolink/shared";
import type { ICity, ICityRow, ICreateCity } from "./city.types";

export const toCity = (row: ICityRow): ICity => ({
    id: binaryToUuid(row.id),
    name: row.name,
    timezone: row.timezone,
    cityCode: row.city_code,
    countryCode: row.country_code,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
});

export const toCityRow = (city: ICreateCity): Pick<ICityRow, "id" | "name" | "timezone" | "city_code" | "country_code"> => ({
    id: uuidToBinary(city.id),
    name: city.name,
    timezone: city.timezone,
    city_code: city.cityCode,
    country_code: city.countryCode,
});