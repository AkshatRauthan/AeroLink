export const AIRPLANE_STATUSES = ['ACTIVE', 'MAINTENANCE', 'RETIRED'] as const;
export type AirplaneStatusType = (typeof AIRPLANE_STATUSES)[number]
export enum AIRPLANE_STATUS_ENUM {
    ACTIVE = 'ACTIVE',
    MAINTENANCE = 'MAINTENANCE',
    RETIRED = 'RETIRED',
}

export interface IAirplaneRow {
    id: Buffer;
    tail_number: string;
    airline_id: Buffer;
    airplane_model_id: Buffer;
    cabin_layout_id: Buffer;
    status: AirplaneStatusType;
    created_at: Date;
    updated_at: Date;
}

export interface IAirplane {
    id: string;
    tailNumber: string;
    airlineId: string;
    airplaneModelId: string;
    cabinLayoutId: string;
    status: AirplaneStatusType;
    createdAt: Date;
    updatedAt: Date;
}

export type ICreateAirplane = Omit<IAirplane, 'createdAt' | 'updatedAt'>;
export type IAirplaneWriteRow = Pick<
    IAirplaneRow,
    'id' | 'tail_number' | 'airline_id' | 'airplane_model_id' | 'cabin_layout_id' | 'status'
>;