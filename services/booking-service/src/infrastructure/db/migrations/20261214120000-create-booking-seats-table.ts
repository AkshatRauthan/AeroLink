import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
    const exists = await knex.schema.hasTable('booking_seats');
    if (exists) return;

    await knex.schema.createTable('booking_seats', (table) => {
        table.binary('booking_id', 16).notNullable();
        table.binary('seat_id', 16).notNullable();
        table.binary('seat_definition_id', 16).notNullable();
        table.string('seat_no', 16).notNullable();
        table.string('cabin_class', 32).notNullable().defaultTo('ECONOMY');
        table.decimal('price', 10, 2).notNullable();
        table.timestamp('created_at').defaultTo(knex.fn.now());
        table.primary(['booking_id', 'seat_id']);
        table.index(['booking_id']);
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.schema.dropTableIfExists('booking_seats');
}
