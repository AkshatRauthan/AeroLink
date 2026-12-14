import type { Knex } from 'knex';
import { binaryToUuid, uuidToBinary } from '@aerolink/shared';
import type { BookingRecord, BookingSeatItem, BookingStatus, CabinClassType } from './booking.types';

const TABLE = 'bookings';
const SEATS_TABLE = 'booking_seats';

interface BookingRow {
    id: Buffer;
    flight_id: string;
    user_id: Buffer;
    seat_id: Buffer;
    status: BookingStatus;
    total_amount: string | number;
    expires_at: Date | null;
    created_at: Date;
    updated_at: Date;
}

interface BookingSeatRow {
    booking_id: Buffer;
    seat_id: Buffer;
    seat_definition_id: Buffer;
    seat_no: string;
    cabin_class: CabinClassType;
    price: string | number;
    passenger_name: string | null;
    passenger_age: number | null;
    passenger_gender: string | null;
    passenger_phone: string | null;
    passenger_email: string | null;
}

function toBookingRecord(row: BookingRow, seats?: BookingSeatItem[]): BookingRecord {
    return {
        id: binaryToUuid(row.id),
        flightId: row.flight_id,
        userId: binaryToUuid(row.user_id),
        seatId: binaryToUuid(row.seat_id),
        seats,
        status: row.status,
        totalAmount: Number(row.total_amount),
        expiresAt: row.expires_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

function toBookingSeatItem(row: BookingSeatRow): BookingSeatItem {
    return {
        seatId: binaryToUuid(row.seat_id),
        seatDefinitionId: binaryToUuid(row.seat_definition_id),
        seatNo: row.seat_no,
        cabinClass: row.cabin_class,
        price: Number(row.price),
        passengerName: row.passenger_name,
        passengerAge: row.passenger_age,
        passengerGender: row.passenger_gender,
        passengerPhone: row.passenger_phone,
        passengerEmail: row.passenger_email,
    };
}

async function loadSeatsByBookingIds(
    db: Knex | Knex.Transaction,
    bookingIds: Buffer[],
): Promise<Map<string, BookingSeatItem[]>> {
    const map = new Map<string, BookingSeatItem[]>();
    if (bookingIds.length === 0) return map;

    const rows = await db<BookingSeatRow>(SEATS_TABLE)
        .whereIn('booking_id', bookingIds)
        .orderBy('seat_no', 'asc');

    for (const row of rows) {
        const bId = binaryToUuid(row.booking_id);
        const list = map.get(bId) ?? [];
        list.push(toBookingSeatItem(row));
        map.set(bId, list);
    }
    return map;
}

export const BookingRepository = {
    async create(
        trx: Knex.Transaction,
        input: {
            id: string;
            flightId: string;
            userId: string;
            seatId: string;
            seats: BookingSeatItem[];
            totalAmount: number;
            expiresAt: Date;
        },
    ): Promise<BookingRecord> {
        const idBin = uuidToBinary(input.id);
        await trx(TABLE).insert({
            id: idBin,
            flight_id: input.flightId,
            user_id: uuidToBinary(input.userId),
            seat_id: uuidToBinary(input.seatId),
            status: 'PENDING',
            total_amount: input.totalAmount,
            expires_at: input.expiresAt,
        });

        if (input.seats.length > 0) {
            await trx(SEATS_TABLE).insert(
                input.seats.map((s) => ({
                    booking_id: idBin,
                    seat_id: uuidToBinary(s.seatId),
                    seat_definition_id: uuidToBinary(s.seatDefinitionId),
                    seat_no: s.seatNo,
                    cabin_class: s.cabinClass,
                    price: s.price,
                    passenger_name: s.passengerName ?? null,
                    passenger_age: s.passengerAge ?? null,
                    passenger_gender: s.passengerGender ?? null,
                    passenger_phone: s.passengerPhone ?? null,
                    passenger_email: s.passengerEmail ?? null,
                })),
            );
        }

        const row = await trx<BookingRow>(TABLE).where({ id: idBin }).first();
        return toBookingRecord(row!, input.seats);
    },

    async findById(
        db: Knex | Knex.Transaction,
        id: string,
        forUpdate = false,
    ): Promise<BookingRecord | null> {
        const idBin = uuidToBinary(id);
        const query = db<BookingRow>(TABLE).where({ id: idBin });
        if (forUpdate) query.forUpdate();
        const row = await query.first();
        if (!row) return null;
        const seatsMap = await loadSeatsByBookingIds(db, [idBin]);
        const record = toBookingRecord(row);
        record.seats = seatsMap.get(record.id) ?? [];
        return record;
    },

    async updateStatus(trx: Knex.Transaction, id: string, status: BookingStatus): Promise<void> {
        await trx(TABLE)
            .where({ id: uuidToBinary(id) })
            .update({ status, updated_at: trx.fn.now() });
    },

    async updatePassengers(
        trx: Knex.Transaction,
        bookingId: string,
        passengers: Array<{
            seatDefinitionId: string;
            passengerName: string;
            passengerAge: number;
            passengerGender?: string;
            passengerPhone: string;
            passengerEmail?: string;
        }>,
    ): Promise<void> {
        const bookingBin = uuidToBinary(bookingId);
        for (const p of passengers) {
            await trx(SEATS_TABLE)
                .where({
                    booking_id: bookingBin,
                    seat_definition_id: uuidToBinary(p.seatDefinitionId),
                })
                .update({
                    passenger_name: p.passengerName,
                    passenger_age: p.passengerAge,
                    passenger_gender: p.passengerGender ?? null,
                    passenger_phone: p.passengerPhone,
                    passenger_email: p.passengerEmail ?? null,
                });
        }
    },

    async findExpiredPending(trx: Knex.Transaction, now: Date, limit = 50): Promise<BookingRecord[]> {
        const rows = await trx<BookingRow>(TABLE)
            .where({ status: 'PENDING' })
            .where('expires_at', '<=', now)
            .limit(limit)
            .forUpdate()
            .skipLocked();

        const seatsMap = await loadSeatsByBookingIds(
            trx,
            rows.map((r) => r.id),
        );
        return rows.map((r) => {
            const rec = toBookingRecord(r);
            rec.seats = seatsMap.get(rec.id) ?? [];
            return rec;
        });
    },

    async findByUserId(
        db: Knex,
        userId: string,
        status?: BookingStatus,
        limit = 50,
    ): Promise<BookingRecord[]> {
        const query = db<BookingRow>(TABLE)
            .where({ user_id: uuidToBinary(userId) })
            .orderBy('created_at', 'desc')
            .limit(Math.min(Math.max(limit, 1), 100));

        if (status) {
            query.andWhere({ status });
        }

        const rows = await query;
        const seatsMap = await loadSeatsByBookingIds(
            db,
            rows.map((r) => r.id),
        );
        return rows.map((r) => {
            const rec = toBookingRecord(r);
            rec.seats = seatsMap.get(rec.id) ?? [];
            return rec;
        });
    },
};
