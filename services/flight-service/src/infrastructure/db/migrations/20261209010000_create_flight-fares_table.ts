import type { Knex } from "knex";

const TABLE = "flight_fares";

export async function up(knex: Knex): Promise<void> {
    await knex.schema.createTable(TABLE, (table) => {
        table.binary("flight_id", 16).primary()
            .references("id").inTable("flights").onDelete("CASCADE");

        table.string("currency", 3).notNullable().defaultTo("INR");
        table.json("cabin_fares").notNullable();
        table.json("seat_addons").notNullable();
        table.datetime("price_updated_at", { precision: 3 }).notNullable();

        table.datetime("created_at").defaultTo(knex.fn.now());
        table.datetime("updated_at").defaultTo(knex.fn.now());
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.schema.dropTableIfExists(TABLE);
}
