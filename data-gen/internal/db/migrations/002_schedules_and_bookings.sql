-- Multi-leg periodic flight schedules, load-factor tracking, and booking event deduplication.

CREATE TABLE IF NOT EXISTS flight_schedules (
    id UUID PRIMARY KEY,
    flight_number VARCHAR(16) NOT NULL,
    return_flight_number VARCHAR(16),
    airline_id UUID NOT NULL REFERENCES airlines(id) ON DELETE RESTRICT,
    airplane_id UUID NOT NULL REFERENCES airplanes(id) ON DELETE RESTRICT,
    first_departure_utc TIMESTAMPTZ NOT NULL,
    period_hours INTEGER NOT NULL CHECK (period_hours > 0),
    has_return BOOLEAN NOT NULL DEFAULT FALSE,
    return_after_hours INTEGER NOT NULL DEFAULT 0 CHECK (return_after_hours >= 0),
    legs JSONB NOT NULL, -- Ordered array of {originAirportId, destinationAirportId, durationMinutes, layoverAfterMinutes, distanceKm}
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE flights
    ADD COLUMN IF NOT EXISTS schedule_id UUID REFERENCES flight_schedules(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS cycle_index INTEGER,
    ADD COLUMN IF NOT EXISTS leg_index SMALLINT,
    ADD COLUMN IF NOT EXISTS is_return BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS total_seats INTEGER NOT NULL DEFAULT 180,
    ADD COLUMN IF NOT EXISTS booked_seats INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_flexi_tier SMALLINT NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS uq_flights_schedule_cycle_leg
    ON flights (schedule_id, cycle_index, leg_index, is_return)
    WHERE schedule_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS processed_booking_events (
    event_id UUID PRIMARY KEY,
    flight_id UUID NOT NULL,
    event_type VARCHAR(64) NOT NULL,
    seat_delta INTEGER NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
