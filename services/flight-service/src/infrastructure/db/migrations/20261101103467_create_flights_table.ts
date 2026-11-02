import type { Knex } from "knex";
import {
    FLIGHT_STATUS_ENUM,
    FlightStatus,
} from '@root/modules/flight';

const TABLE = "flights";

export async function up(knex: Knex): Promise<void> {
    await knex.schema.createTable(TABLE, (table) => {
        table.binary("id", 16).primary();
        table.string("flight_number", 10).notNullable();

        table.binary("airline_id", 16).notNullable();
        table.binary("airplane_id", 16).notNullable();
        table.binary("origin_airport_id", 16).notNullable();
        table.binary("destination_airport_id", 16).notNullable();

        // All times UTC; local time is derived at read from the airport's timezone.
        table.datetime("scheduled_departure_utc").notNullable();
        table.datetime("scheduled_arrival_utc").notNullable();
        table.datetime("actual_departure_utc").nullable();
        table.datetime("actual_arrival_utc").nullable();

        // Generated from the scheduled times so it can never drift from them.
        table.specificType(
            "duration_minutes",
            "INT GENERATED ALWAYS AS (TIMESTAMPDIFF(MINUTE, scheduled_departure_utc, scheduled_arrival_utc)) STORED",
        );

        table.json("delay_reason").nullable();
        table.enum("status", [...FLIGHT_STATUS_ENUM]).notNullable().defaultTo(FlightStatus.SCHEDULED);

        table.datetime("created_at").defaultTo(knex.fn.now());
        table.datetime("updated_at").defaultTo(knex.fn.now());

        table
            .foreign("airline_id", "fk_flights_airline_id")
            .references("id")
            .inTable("airlines");
        table
            .foreign("airplane_id", "fk_flights_airplane_id")
            .references("id")
            .inTable("airplanes");
        table
            .foreign("origin_airport_id", "fk_flights_origin_airport_id")
            .references("id")
            .inTable("airports");
        table
            .foreign(
                "destination_airport_id",
                "fk_flights_destination_airport_id",
            )
            .references("id")
            .inTable("airports");

        // Route search: "Delhi to Mumbai on Nov 5".
        table.index(
            [
                "origin_airport_id",
                "destination_airport_id",
                "scheduled_departure_utc",
            ],
            "idx_flights_route_departure",
        );

        // Lookup of one specific flight on a date.
        table.index(
            ["airline_id", "flight_number", "scheduled_departure_utc"],
            "idx_flights_airline_number_departure",
        );
    });

    await knex.raw(
        `ALTER TABLE ${TABLE} ADD CONSTRAINT chk_flights_route CHECK (origin_airport_id <> destination_airport_id)`,
    );
    await knex.raw(
        `ALTER TABLE ${TABLE} ADD CONSTRAINT chk_flights_times CHECK (scheduled_arrival_utc > scheduled_departure_utc)`,
    );
}

export async function down(knex: Knex): Promise<void> {
    await knex.schema.dropTableIfExists(TABLE);
}
