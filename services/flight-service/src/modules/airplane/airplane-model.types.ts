export interface IAirplaneModelRow {
    id: Buffer;
    model_name: string;
    manufacturer: string;
    max_decks: number;
    max_capacity: number;
    created_at: Date;
    updated_at: Date;
}

export interface IAirplaneModel {
    id: string;
    modelName: string;
    manufacturer: string;
    maxDecks: number;
    maxCapacity: number;
    createdAt: Date;
    updatedAt: Date;
}

export type ICreateAirplaneModel = Omit<IAirplaneModel, 'createdAt' | 'updatedAt'>;
export type IAirplaneModelWriteRow = Pick<IAirplaneModelRow, 'id' | 'model_name' | 'manufacturer' | 'max_decks' | 'max_capacity'>;