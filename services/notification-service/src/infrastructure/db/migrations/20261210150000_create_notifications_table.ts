import type { Knex } from "knex";

const TABLE = "notifications";

export async function up(knex: Knex): Promise<void> {
    await knex.schema.createTable(TABLE, (table) => {
        table.binary("id", 16).primary();
        table.string("event_id", 64).notNullable().unique();
        table.string("event_type", 80).notNullable();
        table.string("user_id", 36).notNullable();
        table.enum("channel", ["EMAIL"]).notNullable().defaultTo("EMAIL");
        table.string("recipient", 255).notNullable();
        table.string("subject", 255).notNullable();
        table.enum("status", ["SENT", "FAILED"]).notNullable();
        table.string("provider_message_id", 255).nullable();
        table.string("error_message", 500).nullable();
        table.timestamp("created_at").notNullable().defaultTo(knex.fn.now());

        table.index(["user_id", "created_at"], "idx_notifications_user_created");
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.schema.dropTableIfExists(TABLE);
}
