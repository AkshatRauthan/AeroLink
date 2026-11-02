import type { Knex } from "knex";
import { AIRLINE_STATUSES, AIRLINE_STATUS_ENUM } from "@root/modules/airline"

export async function up(knex: Knex): Promise<void> {
    await knex.schema.createTable('airlines', (table) => {
        table.binary('id', 16).primary();
        table.string('name', 100).notNullable().unique();
        
        table.string("icao_code", 3).unique();
        table.string('iata_code', 2).notNullable().unique();
        table.string("country_code", 2).notNullable();
        
        table.enum("status", AIRLINE_STATUSES).defaultTo(AIRLINE_STATUS_ENUM.ACTIVE);
        table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
        table.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.schema.dropTableIfExists('airlines');
}