import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
    await knex.schema.createTable('airplane_models', (table) => {
        table.binary('id', 16).primary();
        table.string('tail_number', 12).notNullable().unique();

        table.string('airline_id', 100).notNullable()
            .references('id').inTable('airlines').onDelete('RESTRICT');

        table.binary('airplane_model_id', 16).notNullable()
            .references('id').inTable('airplane_models').onDelete('RESTRICT');

        table.binary('cabin_layout_id', 16).notNullable()
            .references('id').inTable('cabin_layouts').onDelete('RESTRICT');

        table.enum('status', []).defaultTo('');
        table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
        table.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
    });
}


export async function down(knex: Knex): Promise<void> {
    await knex.schema.dropTableIfExists('airplane_models');
}