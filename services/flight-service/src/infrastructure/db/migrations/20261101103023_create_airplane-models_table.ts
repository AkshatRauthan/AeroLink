import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
    await knex.schema.createTable('airplane_models', (table) => {
        table.binary('id', 16).primary();
        table.string('model_name', 20).notNullable();
        table.string('manufacturer', 25).notNullable();

        table.smallint('max_decks').defaultTo(1);
        table.smallint('max_capacity').notNullable();

        table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
        table.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
    });
}


export async function down(knex: Knex): Promise<void> {
    await knex.schema.dropTableIfExists('airplane_models');
}