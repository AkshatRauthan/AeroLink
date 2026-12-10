import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
    await knex.schema.createTable('airplanes', (table) => {
        table.binary('id', 16).primary();
        table.string('tail_number', 12).notNullable().unique();

        table.binary('airline_id', 16).notNullable()
            .references('id').inTable('airlines').onDelete('RESTRICT');

        table.binary('airplane_model_id', 16).notNullable()
            .references('id').inTable('airplane_models').onDelete('RESTRICT');

        table.binary('cabin_layout_id', 16).notNullable()
            .references('id').inTable('cabin_layouts').onDelete('RESTRICT');

        table.enum('status', ['ACTIVE', 'MAINTENANCE', 'RETIRED']).notNullable().defaultTo('ACTIVE');
        table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
        table.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
    });
}


export async function down(knex: Knex): Promise<void> {
    await knex.schema.dropTableIfExists('airplanes');
}