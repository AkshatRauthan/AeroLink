-- Add default currency, cabin fares, and seat addons to periodic flight schedules.

ALTER TABLE flight_schedules
    ADD COLUMN IF NOT EXISTS default_currency CHAR(3) NOT NULL DEFAULT 'INR',
    ADD COLUMN IF NOT EXISTS default_cabin_fares JSONB,
    ADD COLUMN IF NOT EXISTS default_seat_addons JSONB;
