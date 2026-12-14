import type { Knex } from 'knex';
import {
    FLIGHT_SEAT_STATUS_ENUM,
    FlightSeatStatus
} from '@root/modules/flight';

const TABLE = 'flight_seats';

export async function up(knex: Knex): Promise<void> {
    await knex.schema.createTable(TABLE, (table) => {
        table.binary('id', 16).primary();
        table.binary('flight_id', 16).notNullable();
        table.binary('seat_definition_id', 16).notNullable();

        table.enum('status', [...FLIGHT_SEAT_STATUS_ENUM]).notNullable().defaultTo(FlightSeatStatus.AVAILABLE);
        table.datetime('held_until').nullable();

        table.datetime('created_at').defaultTo(knex.fn.now());
        table.datetime('updated_at').defaultTo(knex.fn.now());

        table.foreign('flight_id', 'fk_flight_seats_flight_id').references('id').inTable('flights');
        table.foreign('seat_definition_id', 'fk_flight_seats_seat_definition_id').references('id').inTable('seat_definitions');

        // One seat per flight; also covers flight_id-prefixed lookups and the flight_id FK.
        table.unique(['flight_id', 'seat_definition_id'], { indexName: 'uq_flight_seats_flight_seat' });

        // "Available seats on this flight".
        table.index(['flight_id', 'status'], 'idx_flight_seats_flight_status');

        // Hold-expiry sweep: scans by held_until across flights.
        table.index(['status', 'held_until'], 'idx_flight_seats_status_held_until');
    });

    // held_until is set if and only if the seat is held.
    await knex.raw(
        `ALTER TABLE ${TABLE} ADD CONSTRAINT chk_flight_seats_hold_consistency CHECK (
      (status = 'held' AND held_until IS NOT NULL) OR (status <> 'held' AND held_until IS NULL)
    )`);
}

export async function down(knex: Knex): Promise<void> {
    await knex.schema.dropTableIfExists(TABLE);
}