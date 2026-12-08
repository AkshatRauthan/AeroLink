-- AeroLink Data Generator PostgreSQL Schema
-- Mirrors flight-service domain entities + simulation state.

CREATE TABLE IF NOT EXISTS cities (
    id UUID PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    timezone VARCHAR(64) NOT NULL,
    city_code VARCHAR(10) NOT NULL UNIQUE,
    country_code CHAR(2) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS airports (
    id UUID PRIMARY KEY,
    city_id UUID NOT NULL REFERENCES cities(id) ON DELETE RESTRICT,
    name VARCHAR(150) NOT NULL,
    timezone VARCHAR(64) NOT NULL,
    iata_code CHAR(3) NOT NULL UNIQUE,
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS airlines (
    id UUID PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    icao_code VARCHAR(4),
    iata_code VARCHAR(3) NOT NULL UNIQUE,
    country_code CHAR(2) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'DEFUNCT')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS airplane_models (
    id UUID PRIMARY KEY,
    model_name VARCHAR(100) NOT NULL UNIQUE,
    manufacturer VARCHAR(80) NOT NULL,
    max_decks SMALLINT NOT NULL DEFAULT 1,
    max_capacity SMALLINT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cabin_layouts (
    id UUID PRIMARY KEY,
    airplane_model_id UUID NOT NULL REFERENCES airplane_models(id) ON DELETE RESTRICT,
    airline_id UUID NOT NULL REFERENCES airlines(id) ON DELETE RESTRICT,
    name VARCHAR(120) NOT NULL,
    total_seats SMALLINT NOT NULL,
    layout_version SMALLINT NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cabin_zones (
    id UUID PRIMARY KEY,
    cabin_layout_id UUID NOT NULL REFERENCES cabin_layouts(id) ON DELETE RESTRICT,
    name VARCHAR(100) NOT NULL,
    class VARCHAR(32) NOT NULL CHECK (class IN ('ECONOMY', 'PREMIUM_ECONOMY', 'BUSINESS', 'FIRST')),
    deck VARCHAR(16) NOT NULL CHECK (deck IN ('MAIN', 'UPPER')),
    row_start SMALLINT NOT NULL,
    row_end SMALLINT NOT NULL,
    display_order SMALLINT NOT NULL,
    columns JSONB NOT NULL,
    aisles_after_columns JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS seat_definitions (
    id UUID PRIMARY KEY,
    cabin_layout_id UUID NOT NULL REFERENCES cabin_layouts(id) ON DELETE RESTRICT,
    cabin_zone_id UUID NOT NULL REFERENCES cabin_zones(id) ON DELETE RESTRICT,
    seat_number VARCHAR(4) NOT NULL,
    column_letter CHAR(1) NOT NULL,
    row_number SMALLINT NOT NULL,
    column_order SMALLINT NOT NULL,
    seat_type VARCHAR(16) NOT NULL CHECK (seat_type IN ('WINDOW', 'MIDDLE', 'AISLE')),
    is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
    is_exit_row BOOLEAN NOT NULL DEFAULT FALSE,
    has_extra_legroom BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (cabin_layout_id, seat_number)
);

CREATE TABLE IF NOT EXISTS airplanes (
    id UUID PRIMARY KEY,
    tail_number VARCHAR(20) NOT NULL UNIQUE,
    airline_id UUID NOT NULL REFERENCES airlines(id) ON DELETE RESTRICT,
    airplane_model_id UUID NOT NULL REFERENCES airplane_models(id) ON DELETE RESTRICT,
    cabin_layout_id UUID NOT NULL REFERENCES cabin_layouts(id) ON DELETE RESTRICT,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'MAINTENANCE', 'RETIRED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS routes (
    id UUID PRIMARY KEY,
    origin_airport_id UUID NOT NULL REFERENCES airports(id) ON DELETE RESTRICT,
    destination_airport_id UUID NOT NULL REFERENCES airports(id) ON DELETE RESTRICT,
    distance_km INTEGER NOT NULL,
    typical_duration_min INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (origin_airport_id, destination_airport_id),
    CHECK (origin_airport_id <> destination_airport_id)
);

CREATE TABLE IF NOT EXISTS flights (
    id UUID PRIMARY KEY,
    flight_number VARCHAR(16) NOT NULL,
    airline_id UUID NOT NULL REFERENCES airlines(id) ON DELETE RESTRICT,
    airplane_id UUID NOT NULL REFERENCES airplanes(id) ON DELETE RESTRICT,
    origin_airport_id UUID NOT NULL REFERENCES airports(id) ON DELETE RESTRICT,
    destination_airport_id UUID NOT NULL REFERENCES airports(id) ON DELETE RESTRICT,
    scheduled_departure_utc TIMESTAMPTZ NOT NULL,
    scheduled_arrival_utc TIMESTAMPTZ NOT NULL,
    actual_departure_utc TIMESTAMPTZ,
    actual_arrival_utc TIMESTAMPTZ,
    status VARCHAR(20) NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'delayed', 'cancelled', 'departed', 'arrived')),
    delay_reason JSONB,
    currency CHAR(3) NOT NULL DEFAULT 'INR',
    cabin_fares JSONB NOT NULL,
    seat_addons JSONB NOT NULL,
    price_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (scheduled_arrival_utc > scheduled_departure_utc),
    CHECK (origin_airport_id <> destination_airport_id)
);

CREATE INDEX IF NOT EXISTS idx_flights_status_departure ON flights (status, scheduled_departure_utc);

CREATE TABLE IF NOT EXISTS emitted_events (
    event_id UUID PRIMARY KEY,
    event_type VARCHAR(80) NOT NULL,
    topic VARCHAR(80) NOT NULL,
    partition_key VARCHAR(64) NOT NULL,
    payload JSONB NOT NULL,
    occurred_at TIMESTAMPTZ NOT NULL,
    published_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_emitted_events_published_at ON emitted_events (published_at DESC);
