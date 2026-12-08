import type { Knex } from "knex";

const TABLE = "processed_events";

export async function up(knex: Knex): Promise<void> {
    await knex.schema.createTable(TABLE, (table) => {
        table.binary("event_id", 16).primary();
        table.string("event_type", 80).notNullable();
        table.datetime("processed_at").notNullable().defaultTo(knex.fn.now());
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.schema.dropTableIfExists(TABLE);
}
