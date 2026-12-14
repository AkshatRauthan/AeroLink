import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
    await knex.schema.createTable('seat_definitions', (table) => {
        table.binary('id', 16).primary();

        table.binary('cabin_layout_id', 16).notNullable()
            .references('id').inTable('cabin_layouts').onDelete('RESTRICT');

        table.binary('cabin_zone_id', 16).notNullable()
            .references('id').inTable('cabin_zones').onDelete('RESTRICT');

        table.string('seat_number', 4).notNullable();
        table.string('column_letter', 1).notNullable();
        table.smallint('row_number').unsigned().notNullable();
        table.tinyint('column_order').unsigned().notNullable();

        table.boolean('is_blocked').notNullable().defaultTo(false);
        table.boolean('is_exit_row').notNullable().defaultTo(false);
        table.boolean('has_extra_legroom').notNullable().defaultTo(false);

        table.enum('seat_type', ['WINDOW', 'MIDDLE', 'AISLE']).notNullable().defaultTo('MIDDLE');

        table.timestamp('created_at').notNullable().defaultTo(knex.fn.now());
        table.timestamp('updated_at').notNullable().defaultTo(knex.fn.now());

        // Unique index on cabin_layout_id + seat_number
        table.unique(['cabin_layout_id', 'seat_number'], {
            indexName: 'uq_seat_definitions_layout_seat-number'
        });

        // Search index on cabin_layout_id + row_number + column_order
        table.index(['cabin_layout_id', 'row_number', 'column_order'],
            'idx_seat_definitions_row-number_column-order'
        );
    });
}


export async function down(knex: Knex): Promise<void> {
    await knex.schema.dropTableIfExists('seat_definitions');
}