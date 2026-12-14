import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
    const hasTable = await knex.schema.hasTable('booking_seats');
    if (!hasTable) return;

    const hasName = await knex.schema.hasColumn('booking_seats', 'passenger_name');
    if (hasName) return;

    await knex.schema.alterTable('booking_seats', (table) => {
        table.string('passenger_name', 120).nullable();
        table.smallint('passenger_age').nullable();
        table.string('passenger_gender', 24).nullable();
        table.string('passenger_phone', 32).nullable();
        table.string('passenger_email', 255).nullable();
    });
}

export async function down(knex: Knex): Promise<void> {
    const hasTable = await knex.schema.hasTable('booking_seats');
    if (!hasTable) return;

    await knex.schema.alterTable('booking_seats', (table) => {
        table.dropColumn('passenger_name');
        table.dropColumn('passenger_age');
        table.dropColumn('passenger_gender');
        table.dropColumn('passenger_phone');
        table.dropColumn('passenger_email');
    });
}
