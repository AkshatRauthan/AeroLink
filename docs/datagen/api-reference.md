# Data-Gen API & Event Reference (`:7900`)

All `/admin/*` endpoints require `X-Admin-Key: <ADMIN_API_KEY>` or `Authorization: Bearer <ADMIN_API_KEY>`. Additionally, all `POST`, `PUT`, `PATCH`, and `DELETE` requests anywhere on the server fail closed with `401 Unauthorized` without a valid API key.

---

## 1. Public & Internal Endpoints

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Checks PostgreSQL & Kafka ping and returns `{ success, postgres, kafka, engine }`. |
| `GET` | `/internal/flights/{id}/verify` | Internal | Query `?seatDefinitionId=<uuid>`. Returns authoritative seat availability, attributes, and live flexi `cabinFares` + `seatAddons`. |

---

## 2. Admin Telemetry, Control & Replay

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/admin/telemetry` | Live entity counts, load factor stats, downstream `flight-service` health/latency, and latest 25 `emitted_events`. |
| `POST` | `/admin/scenarios` | Switch engine traffic profile: `{ "mode": "seed|normal|burst|chaos", "eventsPerSecond": 25 }`. |
| `POST` | `/admin/pause` | Pause continuous event generation loop. |
| `POST` | `/admin/resume` | Resume event generation loop. |
| `POST` | `/admin/inject-delay` | Delay a flight (`{ "flightId": "<uuid>", "delayMinutes": 30 }` or random if blank) and emit update. |
| `POST` | `/admin/replay` | Replay persisted `emitted_events` between `{ "from": ISO, "to": ISO }` in topological dependency order. |
| `POST` | `/admin/reset` | Truncate/reseed catalog with optional `{ "seed": 42 }` for deterministic reproducibility. |
| `POST` | `/admin/seed/sync` | Re-sync JSON files from `SEED_DIR` into PostgreSQL and publish updates to Kafka. |

---

## 3. Live 3D Radar Endpoints

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/admin/globe/flights` | Compact radar array of airborne/scheduled flights with `ETag` (`304 Not Modified` support). Supports `?status=`, `?airline=`, `?q=`. |
| `GET` | `/admin/globe/stream` | Server-Sent Events (`text/event-stream`) pushing delta radar frames for the 3D globe at low bandwidth. |

---

## 4. Reference Catalog, Fleet, Schedules & Flights CRUD

| Resource | Endpoints |
| :--- | :--- |
| **Cities** | `GET /admin/cities`, `POST /admin/cities`, `POST /admin/cities/bulk`, `DELETE /admin/cities/{id}` |
| **Airports** | `GET /admin/airports`, `POST /admin/airports`, `POST /admin/airports/bulk`, `DELETE /admin/airports/{id}` |
| **Airlines** | `GET /admin/airlines`, `POST /admin/airlines`, `POST /admin/airlines/bulk`, `PATCH /admin/airlines/{id}`, `DELETE /admin/airlines/{id}` |
| **Models & Cabins** | `GET /admin/airplane-models`, `POST /admin/airplane-models`, `POST /admin/airplane-models/bulk`, `POST /admin/cabin-layouts/bulk` |
| **Airplanes** | `GET /admin/airplanes`, `POST /admin/airplanes`, `POST /admin/airplanes/bulk`, `PATCH /admin/airplanes/{id}`, `DELETE /admin/airplanes/{id}` |
| **Schedules** | `GET /admin/schedules`, `POST /admin/schedules`, `POST /admin/schedules/bulk`, `POST /admin/schedules/materialize`, `DELETE /admin/schedules/{id}` |
| **Flights** | `GET /admin/flights` (`?q=&origin=&destination=&airline=&status=&date=&limit=&offset=`), `GET /admin/flights/{id}`, `DELETE /admin/flights/{id}` |

---

## 5. Kafka Topics & Envelope Format

Every Kafka message uses a versioned JSON envelope partitioned by `flightId`:

```json
{
  "eventId": "uuid",
  "eventType": "price.updated",
  "flightId": "uuid",
  "occurredAt": "2026-12-15T00:00:00Z",
  "payload": { ... }
}
```

| Topic | Producer | Consumer | Key Events |
| :--- | :--- | :--- | :--- |
| `flight.reference.updated` | `data-gen` | `flight-service` | `city.upserted`, `airport.upserted`, `airline.upserted` |
| `airline.config.updated` | `data-gen` | `flight-service` | `cabin_layout.upserted`, `airplane.upserted` |
| `flight.data.generated` | `data-gen` | `flight-service` | `flight.scheduled`, `flight.delayed`, `flight.status.updated` |
| `price.updated` | `data-gen` | `flight-service` | `flight.price.updated` (flexi fare tiers + add-ons) |
| `booking.events` | `booking-service`, `data-gen` | `flight-service`, `data-gen` | `booking.confirmed`, `booking.cancelled`, `booking.expired` |

---

## 5. Observability (`GET /metrics`)
- Exposes Prometheus scrape metrics on `:7900/metrics`: `aerolink_datagen_http_requests_total`, `aerolink_datagen_http_request_duration_seconds`, `aerolink_datagen_kafka_events_total`, `aerolink_datagen_active_flights`, `aerolink_datagen_seats_booked{source}`, and `aerolink_datagen_emitted_events_stored`.
