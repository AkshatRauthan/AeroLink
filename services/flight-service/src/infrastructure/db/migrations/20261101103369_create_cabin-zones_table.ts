import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
    await knex.schema.createTable('cabin_zones', (table) => {
        table.binary('id', 16).primary();
        table.string('name', 100).notNullable();

        table.binary('cabin_layout_id', 16).notNullable()
            .references('id').inTable('cabin_layouts').onDelete('RESTRICT');

        table.enum('deck', ['MAIN', 'UPPER']).notNullable().defaultTo('MAIN');
        table.enum('class', ['ECONOMY', 'PREMIUM_ECONOMY', 'BUSINESS', 'FIRST']).notNullable().defaultTo('ECONOMY');

        table.smallint('row_start').unsigned().notNullable();
        table.smallint('row_end').unsigned().notNullable();
        table.tinyint('display_order').unsigned().notNullable();

        table.json('columns').notNullable();
        table.json('aisles_after_columns').notNullable();

        table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
        table.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.schema.dropTableIfExists('cabin_zones');
}