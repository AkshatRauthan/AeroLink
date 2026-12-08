# AeroLink Data Generator (`./data-gen`) ✈️

> A standalone Go + PostgreSQL simulator that models an external airline
> inventory, schedule, and dynamic-pricing feed for AeroLink.

## What It Is (and Is Not)

`data-gen` acts as AeroLink's synthetic airline provider so `flight-service` can
develop and stress-test Kafka ingestion without depending on paid or rate-limited
third-party airline APIs.

- **Owns**: its own PostgreSQL state (`aerolink_datagen`) for reference
  catalogue, multi-leg periodic schedules, active flights, flexi-fare snapshots,
  and an `emitted_events` log.
- **Does NOT**: handle customer requests, create bookings/payments, decide seat
  availability, or write directly to any AeroLink service database.

## Architecture

![AeroLink Data-Gen Architecture](docs/datagen-architecture.jpg)

## Key Features

- **JSON Pre-Seeding (`SEED_DIR=./seed`)**: Loads `cities.json`, `airports.json`,
  `airlines.json`, `airplane_models.json`, `cabin_layouts.json`, `airplanes.json`,
  and `flight_schedules.json` using natural keys (`iataCode`, `cityCode`,
  `modelName`, `tailNumber`) and resolves deterministic UUIDs.
- **Multi-Leg Periodic Schedules + Return Trips**: Each `flight_schedules` entry
  has its own `periodHours`, ordered `legs[]` with layovers, optional `hasReturn` +
  `returnAfterHours`, and `defaultCurrency` / `defaultCabinFares` /
  `defaultSeatAddons`. Upcoming flights are materialized up to
  `FLIGHT_HORIZON_DAYS`.
- **Dynamic Flexi-Fare Pricing**: Per-flight `cabinFares` (`ECONOMY`,
  `PREMIUM_ECONOMY`, `BUSINESS`, `FIRST`) + `seatAddons` (`WINDOW`, `AISLE`,
  `MIDDLE`, `EXIT_ROW`, `EXTRA_LEGROOM`). Fares climb automatically as departure
  approaches (`168h` → `72h` → `24h` → `6h`) and as `booking.events` increase
  the flight's load factor.
- **Traffic Modes & Chaos**: `seed`, `normal` (`EVENTS_PER_SECOND`), `burst`, and
  `chaos` (duplicate `eventId` replays and backdated `occurredAt` events).
- **Topological Timestamp Replay**: `POST /admin/replay` replays all events
  between `[from, to]` in strict foreign-key dependency order.

## Local Setup

1. Create the `aerolink_datagen` database in your local PostgreSQL instance.
2. Copy the environment template:
   ```bash
   cp data-gen/.env.example data-gen/.env
   ```
3. Start Kafka (from repo root):
   ```bash
   pnpm dev:env:up
   ```
4. Run `data-gen` (migrations run automatically on startup):
   ```bash
   cd data-gen && go run ./cmd/datagen
   ```

## Tests

```bash
cd data-gen && go test -v ./...
```

## API Reference

See [API_DOCS.md](API_DOCS.md) for all health, simulation control, replay,
CRUD, bulk upsert, and bulk schedule endpoints.
