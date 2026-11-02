import { binaryToUuid, uuidToBinary } from '@aerolink/shared';
import type {
    ICabinLayout, ICabinLayoutRow, ICabinZone, ICabinZoneRow, ISeatDefinition, ISeatDefinitionRow,
    ICreateCabinZone, ICreateSeatDefinition, ICreateCabinLayout,
} from './cabin-layout.types';

const parseJsonArray = (v: string[] | string): string[] => (typeof v === 'string' ? JSON.parse(v) : v);

export const toCabinLayout = (row: ICabinLayoutRow): ICabinLayout => ({
    id: binaryToUuid(row.id),
    airplaneModelId: binaryToUuid(row.airplane_model_id),
    airlineId: binaryToUuid(row.airline_id),
    name: row.name,
    totalSeats: row.total_seats,
    layoutVersion: row.layout_version,
    createdAt: row.created_at,
});

export const toCabinZone = (row: ICabinZoneRow): ICabinZone => ({
    id: binaryToUuid(row.id),
    cabinLayoutId: binaryToUuid(row.cabin_layout_id),
    name: row.name,
    class: row.class,
    deck: row.deck,
    rowStart: row.row_start,
    rowEnd: row.row_end,
    displayOrder: row.display_order,
    columns: parseJsonArray(row.columns),
    aislesAfterColumns: parseJsonArray(row.aisles_after_columns),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
});

export const toSeatDefinition = (row: ISeatDefinitionRow): ISeatDefinition => ({
    id: binaryToUuid(row.id),
    cabinLayoutId: binaryToUuid(row.cabin_layout_id),
    cabinZoneId: binaryToUuid(row.cabin_zone_id),
    seatNumber: row.seat_number,
    columnLetter: row.column_letter,
    rowNumber: row.row_number,
    columnOrder: row.column_order,
    seatType: row.seat_type,
    isBlocked: Boolean(row.is_blocked),
    isExitRow: Boolean(row.is_exit_row),
    hasExtraLegroom: Boolean(row.has_extra_legroom),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
});

/* ---- write side ---- */
export const toCabinLayoutRow = (l: ICreateCabinLayout) => ({
    id: uuidToBinary(l.id),
    airplane_model_id: uuidToBinary(l.airplaneModelId),
    airline_id: uuidToBinary(l.airlineId),
    name: l.name,
    total_seats: l.totalSeats,
    layout_version: l.layoutVersion,
});

// JSON columns must be stringified: knex expands raw arrays into a value list
export const toCabinZoneRow = (z: ICreateCabinZone) => ({
    id: uuidToBinary(z.id),
    cabin_layout_id: uuidToBinary(z.cabinLayoutId),
    name: z.name,
    class: z.class,
    deck: z.deck,
    row_start: z.rowStart,
    row_end: z.rowEnd,
    display_order: z.displayOrder,
    columns: JSON.stringify(z.columns),
    aisles_after_columns: JSON.stringify(z.aislesAfterColumns),
});

export const toSeatDefinitionRow = (s: ICreateSeatDefinition) => ({
    id: uuidToBinary(s.id),
    cabin_layout_id: uuidToBinary(s.cabinLayoutId),
    cabin_zone_id: uuidToBinary(s.cabinZoneId),
    seat_number: s.seatNumber,
    column_letter: s.columnLetter,
    row_number: s.rowNumber,
    column_order: s.columnOrder,
    seat_type: s.seatType,
    is_blocked: s.isBlocked,
    is_exit_row: s.isExitRow,
    has_extra_legroom: s.hasExtraLegroom,
});