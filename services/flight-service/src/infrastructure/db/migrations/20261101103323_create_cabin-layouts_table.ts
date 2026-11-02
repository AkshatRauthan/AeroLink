import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
    await knex.schema.createTable('cabin_layouts', (table) => {
        table.binary('id', 16).primary();

        table.binary('airplane_model_id', 16).notNullable()
            .references('id').inTable('airplane_models').onDelete('RESTRICT');

        table.string('name', 100).notNullable();
        table.string('airline_id', 100).notNullable()
            .references('id').inTable('airlines').onDelete('RESTRICT');

        table.smallint('total_seats').unsigned().notNullable();
        table.smallint('layout_version').unsigned().notNullable().defaultTo(1);

        table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());

        // Unique constraint on airline_id + name + layout_version
        table.unique(['airline_id', 'name', 'layout_version'], {
            indexName: "uq_cabin_layouts_airline_name_version"
        });
    });
}


export async function down(knex: Knex): Promise<void> {
    await knex.schema.dropTableIfExists('cabin_layouts');
}