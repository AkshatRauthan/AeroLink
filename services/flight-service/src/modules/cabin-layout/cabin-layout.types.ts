export const CABIN_CLASSES = ['ECONOMY', 'PREMIUM_ECONOMY', 'BUSINESS', 'FIRST'] as const;
export type CabinClassType = (typeof CABIN_CLASSES)[number];
export enum CABIN_CLASS_ENUM {
    ECONOMY = 'ECONOMY',
    PREMIUM_ECONOMY = 'PREMIUM_ECONOMY',
    BUSINESS = 'BUSINESS',
    FIRST = 'FIRST',
}

export const DECKS = ['MAIN', 'UPPER'] as const;
export type DeckType = (typeof DECKS)[number];
export enum DECK_ENUM {
    MAIN = 'MAIN',
    UPPER = 'UPPER'
}

export const SEAT_TYPE = ['WINDOW', 'MIDDLE', 'AISLE'] as const;
export type SeatTypeType = (typeof SEAT_TYPE)[number];
export enum SEAT_TYPE_ENUM {
    WINDOW = 'WINDOW',
    MIDDLE = 'MIDDLE',
    AISLE = 'AISLE'
}

/* ---- rows (DB shape) ---- */
export interface ICabinLayoutRow {
    id: Buffer;
    airplane_model_id: Buffer;
    airline_id: Buffer;
    name: string;
    total_seats: number;
    layout_version: number;
    created_at: Date;
}

export interface ICabinZoneRow {
    id: Buffer;
    cabin_layout_id: Buffer;
    name: string;
    class: CabinClassType;
    deck: DeckType;
    row_start: number;
    row_end: number;
    display_order: number;
    columns: string[] | string;               // JSON column
    aisles_after_columns: string[] | string;  // JSON column
    created_at: Date;
    updated_at: Date;
}

export interface ISeatDefinitionRow {
    id: Buffer;
    cabin_layout_id: Buffer;
    cabin_zone_id: Buffer;
    seat_number: string;
    column_letter: string;
    row_number: number;
    column_order: number;
    seat_type: SeatTypeType;
    is_blocked: number;
    is_exit_row: number;
    has_extra_legroom: number;
    created_at: Date;
    updated_at: Date;
}

/* ---- domain ---- */
export interface ICabinLayout {
    id: string;
    airplaneModelId: string;
    airlineId: string;
    name: string;
    totalSeats: number;
    layoutVersion: number;
    createdAt: Date;
}

export interface ICabinZone {
    id: string;
    cabinLayoutId: string;
    name: string;
    class: CabinClassType;
    deck: DeckType;
    rowStart: number;
    rowEnd: number;
    displayOrder: number;
    columns: string[];
    aislesAfterColumns: string[];
    createdAt: Date;
    updatedAt: Date;
}

export interface ISeatDefinition {
    id: string;
    cabinLayoutId: string;
    cabinZoneId: string;
    seatNumber: string;
    columnLetter: string;
    rowNumber: number;
    columnOrder: number;
    seatType: SeatTypeType;
    isBlocked: boolean;
    isExitRow: boolean;
    hasExtraLegroom: boolean;
    createdAt: Date;
    updatedAt: Date;
}

export interface ICabinLayoutFull extends ICabinLayout {
    zones: ICabinZone[];
    seats: ISeatDefinition[];
}

/* ---- create inputs (ids come from DataGen) ---- */
export type ICreateCabinZone = Omit<ICabinZone, 'createdAt' | 'updatedAt'>;
export type ICreateSeatDefinition = Omit<ISeatDefinition, 'createdAt' | 'updatedAt'>;
export type ICreateCabinLayout = Omit<ICabinLayout, 'createdAt'> & {
    zones: ICreateCabinZone[];
    seats: ICreateSeatDefinition[];
};