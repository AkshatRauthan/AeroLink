# AeroLink Data Generator (`data-gen`)

`data-gen` is an independent Go microservice (`:7900`) that simulates an upstream airline reservation & global distribution inventory system (GDS), dynamic pricing engine, rival OTA traffic generator, and real-time flight radar stream.

![Data-Gen Architecture](../assets/datagen-architecture.jpg)

---

## 1. Tech Stack & Why

| Component | Choice | Architectural Decision |
| :--- | :--- | :--- |
| Language & Runtime | **Go 1.24** | High-throughput ticker loops, low memory footprint, trivial static binary deployment in Docker/K3s. |
| Relational Store | **PostgreSQL 16 + `pgx/v5`** | Strong relational modeling for airports, multi-zone cabin layouts, periodic schedules, and `emitted_events` audit log. |
| Event Streaming | **Kafka (`franz-go`)** | Partitioned by `flightId` so inventory, schedule, and flexi-price updates for a flight are ordered and replayable. |
| Real-time UI Feed | **Server-Sent Events (`text/event-stream`)** | Lightweight HTTP push of compact airborne aircraft coordinates to `data-gen-ui` with ETag polling fallback. |
| HTTP Server | **Go stdlib `net/http` `ServeMux`** | Zero framework overhead with fail-closed `requireAPIKeyForMutations` middleware on all write routes. |
| Observability | **Prometheus (`client_golang`)** | Exposes HTTP RED histograms, Kafka emission counters, active flights, and `AEROLINK` vs `RIVAL` seat splits at `GET /metrics` ([Observability Docs](../monitoring/README.md)). |

---

## 2. Architecture Decisions & Responsibilities

![Data-Gen Event Flow](../assets/datagen-event-flow.jpg)

### Responsibilities
1. **Master Reference Catalog & Seeding (`internal/simulator/seeder.go`, `seed_loader.go`):**
   - Loads JSON catalogs (`seed/cities.json`, `seed/airports.json`, `seed/airlines.json`, `seed/airplane_models.json`, `seed/cabin_layouts.json`, `seed/airplanes.json`, `seed/schedules.json`) covering Indian cities/airports and major international hubs.
   - Publishes `flight.reference.updated` and `airline.config.updated` to Kafka for `flight-service`.
2. **Schedule Materialization (`internal/simulator/scheduler.go`):**
   - Automatically materializes periodic flight schedules into concrete dated flight legs across a configurable `FLIGHT_HORIZON_DAYS` (default `14` days) rolling window (generating 4+ daily flights on routes).
3. **Rival OTA Traffic & Flexi Pricing (`internal/simulator/pricing.go`):**
   - Simulates external rival bookings targeting 25–40% occupancy per flight in realistic time-distributed waves (`source: "rival-platform"`).
   - Evaluates dynamic **Flexi Pricing Tiers** (load-factor multipliers across Economy, Premium Economy, Business, First + seat add-ons for Window, Extra Legroom, Exit Row) and emits `price.updated` + `booking.events`.
4. **Authoritative Live Verification:**
   - Exposes `GET /internal/flights/{id}/verify?seatDefinitionId=...` so `flight-service` & `booking-service` verify live seat availability and exact current flexi fares before locking a seat.
5. **Bidirectional Kafka Booking Sync (`internal/kafka/consumer.go`):**
   - Consumes `booking.confirmed`, `booking.cancelled`, and `booking.expired` from AeroLink's `booking-service` (supporting both `seatDefinitionId` and multi-seat `seatDefinitionIds[]` arrays), updates `flight_seat_bookings` and `booked_seats` atomically, and triggers flexi-price recalculation.
6. **Fail-Closed Admin Security (`internal/admin/server.go`, `internal/config/config.go`):**
   - Requires non-empty `ADMIN_API_KEY` at startup (refuses to boot without it).
   - Wraps the HTTP `mux` with `requireAPIKeyForMutations`, mandating `X-Admin-Key` or `Authorization: Bearer <key>` (`subtle.ConstantTimeCompare`) on **every** `POST`, `PUT`, `PATCH`, and `DELETE` route.

---

## 3. Data Model Overview (`aerolink_datagen`)

- **Geography & Network:** `cities`, `airports` (with `latitude`, `longitude`, `timezone`, `iata_code`)
- **Fleet & Cabins:** `airlines`, `airplane_models`, `cabin_layouts`, `cabin_zones` (`columns`, `aisles_after_columns`, `row_start..row_end`), `seat_definitions` (`is_exit_row`, `has_extra_legroom`, `seat_type`), `airplanes`
- **Operations:** `flight_schedules`, `flights` (`booked_seats`, `total_seats`, `cabin_fares`, `seat_addons`, `last_flexi_tier`), `flight_seat_bookings` (`booked_by`: `AEROLINK` vs `RIVAL`)
- **Reliability & Replay:** `processed_booking_events` (consumer deduplication), `emitted_events` (topological replay store)

---

## 4. API & Event Contracts

See **[Data-Gen Complete API Reference](api-reference.md)** for every HTTP endpoint, query parameter, SSE payload, and Kafka topic schema.
