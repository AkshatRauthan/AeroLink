-- Track per-seat bookings (both rival platform traffic & AeroLink bookings)
-- and store base fares + per-flight rival occupancy target (25%..40%) for Flexi Pricing.

CREATE TABLE IF NOT EXISTS flight_seat_bookings (
    flight_id UUID NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
    seat_definition_id UUID NOT NULL REFERENCES seat_definitions(id) ON DELETE CASCADE,
    booked_by VARCHAR(32) NOT NULL DEFAULT 'RIVAL_PLATFORM',
    booked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (flight_id, seat_definition_id)
);

CREATE INDEX IF NOT EXISTS idx_flight_seat_bookings_flight ON flight_seat_bookings (flight_id);

ALTER TABLE flights
    ADD COLUMN IF NOT EXISTS base_cabin_fares JSONB,
    ADD COLUMN IF NOT EXISTS base_seat_addons JSONB,
    ADD COLUMN IF NOT EXISTS rival_target_pct SMALLINT NOT NULL DEFAULT 32;

UPDATE flights
SET base_cabin_fares = cabin_fares,
    base_seat_addons = seat_addons
WHERE base_cabin_fares IS NULL;
