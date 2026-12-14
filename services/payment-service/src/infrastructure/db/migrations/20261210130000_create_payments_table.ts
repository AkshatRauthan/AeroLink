import type { Knex } from "knex";

export async function up(knex: Knex): Promise<void> {
    await knex.schema.createTable("payments", (table) => {
        table.binary("id", 16).primary();
        table.string("booking_id", 36).notNullable();
        table.string("flight_id", 36).notNullable();
        table.binary("user_id", 16).notNullable();

        table.decimal("amount", 10, 2).notNullable();
        table.string("currency", 3).notNullable().defaultTo("INR");
        table.enum("status", ["INITIATED", "PROCESSING", "CAPTURED", "FAILED", "REFUNDED"])
            .notNullable()
            .defaultTo("INITIATED");

        table.string("provider", 32).notNullable().defaultTo("mock");
        table.string("provider_ref", 128).nullable();
        table.string("failure_reason", 255).nullable();

        // Prevents two concurrent or duplicate PROCESSING/CAPTURED payments for the same booking.
        table.specificType(
            "active_booking_key",
            "VARCHAR(36) GENERATED ALWAYS AS (IF(status IN ('PROCESSING', 'CAPTURED'), booking_id, NULL)) STORED",
        );

        table.timestamp("created_at").notNullable().defaultTo(knex.fn.now());
        table.timestamp("updated_at").notNullable().defaultTo(knex.fn.now());

        table.unique(["active_booking_key"], { indexName: "uq_payments_active_booking" });
        table.index(["booking_id"], "idx_payments_booking_id");
        table.index(["user_id", "created_at"], "idx_payments_user_created");
    });

    await knex.schema.createTable("payment_attempts", (table) => {
        table.binary("id", 16).primary();
        table.binary("payment_id", 16).notNullable()
            .references("id").inTable("payments").onDelete("CASCADE");

        table.smallint("attempt_no").unsigned().notNullable().defaultTo(1);
        table.enum("status", ["PROCESSING", "CAPTURED", "FAILED", "REFUNDED"]).notNullable();
        table.string("provider_ref", 128).nullable();
        table.string("error_message", 255).nullable();
        table.timestamp("created_at").notNullable().defaultTo(knex.fn.now());

        table.index(["payment_id", "attempt_no"], "idx_payment_attempts_payment");
    });

    await knex.schema.createTable("idempotency_keys", (table) => {
        table.string("key", 255).notNullable();
        table.binary("user_id", 16).notNullable();
        table.binary("payment_id", 16).nullable();
        table.enum("status", ["PROCESSING", "COMPLETED", "FAILED"]).notNullable();
        table.json("response_body").nullable();

        table.timestamp("created_at").notNullable().defaultTo(knex.fn.now());
        table.timestamp("updated_at").notNullable().defaultTo(knex.fn.now());

        table.primary(["user_id", "key"]);
    });
}

export async function down(knex: Knex): Promise<void> {
    await knex.schema.dropTableIfExists("idempotency_keys");
    await knex.schema.dropTableIfExists("payment_attempts");
    await knex.schema.dropTableIfExists("payments");
}
