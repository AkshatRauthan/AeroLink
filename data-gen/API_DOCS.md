# AeroLink Data Generator (`./data-gen`) — API Documentation

- **Base URL**: `http://127.0.0.1:7900` (configured via `HOST` and `PORT`)
- **Authentication**: All `/admin/*` endpoints require the `X-Admin-Key` header matching `ADMIN_API_KEY`.
- **Content-Type**: `application/json`

---

## 1. Health & Simulation Control

### `GET /health` *(Public)*
Returns PostgreSQL/Kafka connectivity and current engine state.
```json
{
  "success": true,
  "postgres": true,
  "kafka": true,
  "engine": {
    "mode": "normal",
    "eventsPerSecond": 5,
    "paused": false,
    "seed": 42
  }
}
```

### `POST /admin/scenarios`
Switch simulation mode, event rate, burst duration, or PRNG seed.
- **Body**:
  ```json
  {
    "mode": "seed | normal | burst | chaos",
    "rate": 60,
    "burstDurationSeconds": 45,
    "seed": 42
  }
  ```

### `POST /admin/pause`
Pause the live simulation tick loop.

### `POST /admin/resume`
Resume the live simulation tick loop.

### `POST /admin/inject-delay` *(alias: `POST /admin/inject`)*
Inject a targeted event (`flightId` is optional; picks a random active flight if omitted).
- **Body**:
  ```json
  {
    "flightId": "uuid-optional",
    "action": "delay | cancel | price_surge | duplicate",
    "delayMinutes": 45,
    "reason": "air traffic control delay"
  }
  ```

### `POST /admin/replay`
Replay all emitted events between `[from, to]` in strict topological foreign-key order (`cities` → `airports` → `airplane_models` → `airlines` → `cabin_layouts` → `airplanes` → `flight.created` → `flight.schedule.updated` → `flight.status.updated` → `flight.price.updated`).
- **Body**:
  ```json
  {
    "from": "2026-12-08T00:00:00Z",
    "to": "2026-12-09T00:00:00Z",
    "dryRun": false
  }
  ```

### `POST /admin/reset`
Truncate all simulation tables, optionally reseed `RNG`, and run a fresh seed + horizon materialization.
- **Body** *(optional)*: `{ "seed": 42 }`

---

## 2. Cities

- **`GET /admin/cities`** — List all cities.
- **`POST /admin/cities`** — Create a city (publishes `reference.cities.upserted` to `flight.reference.updated`).
  ```json
  { "name": "Delhi", "timezone": "Asia/Kolkata", "cityCode": "DEL", "countryCode": "IN" }
  ```
- **`POST /admin/cities/bulk`** — Bulk upsert cities on `cityCode`.
  ```json
  [
    { "name": "Delhi", "timezone": "Asia/Kolkata", "cityCode": "DEL", "countryCode": "IN" }
  ]
  ```
- **`DELETE /admin/cities/{id}`** — Delete city by UUID.

---

## 3. Airports

- **`GET /admin/airports`** — List all airports.
- **`POST /admin/airports`** — Create an airport (publishes `reference.airports.upserted` to `flight.reference.updated`).
  ```json
  { "cityId": "uuid", "name": "Indira Gandhi Intl", "timezone": "Asia/Kolkata", "iataCode": "DEL", "latitude": 28.5562, "longitude": 77.1000 }
  ```
- **`POST /admin/airports/bulk`** — Bulk upsert airports on `iataCode`.
- **`DELETE /admin/airports/{id}`** — Delete airport by UUID.

---

## 4. Airlines

- **`GET /admin/airlines`** — List all airlines.
- **`POST /admin/airlines`** — Create an airline (publishes `reference.airlines.upserted` to `airline.config.updated`).
  ```json
  { "name": "Air India", "icaoCode": "AIC", "iataCode": "AI", "countryCode": "IN", "status": "ACTIVE" }
  ```
- **`POST /admin/airlines/bulk`** — Bulk upsert airlines on `iataCode`.
- **`PATCH /admin/airlines/{id}`** — Update `status` (`ACTIVE` | `DEFUNCT`) and/or `name`.
- **`DELETE /admin/airlines/{id}`** — Delete airline by UUID.

---

## 5. Airplane Models & Airplanes

- **`GET /admin/airplane-models`** — List all airplane models.
- **`POST /admin/airplane-models`** — Create an airplane model (publishes `reference.airplane_models.upserted` to `flight.reference.updated`).
  ```json
  { "modelName": "Boeing 787-9", "manufacturer": "Boeing", "maxDecks": 1, "maxCapacity": 290 }
  ```
- **`POST /admin/airplane-models/bulk`** — Bulk upsert airplane models on `modelName`.

- **`GET /admin/airplanes`** — List all airplanes.
- **`POST /admin/airplanes`** — Create an airplane (publishes `reference.airplanes.upserted` to `flight.reference.updated`).
  ```json
  { "tailNumber": "VT-ANB", "airlineId": "uuid", "airplaneModelId": "uuid", "cabinLayoutId": "uuid", "status": "ACTIVE" }
  ```
- **`POST /admin/airplanes/bulk`** — Bulk upsert airplanes on `tailNumber`.
- **`PATCH /admin/airplanes/{id}`** — Update `status` (`ACTIVE` | `MAINTENANCE` | `RETIRED`).
- **`DELETE /admin/airplanes/{id}`** — Delete airplane by UUID.

---

## 6. Periodic Multi-Leg Flight Schedules

- **`GET /admin/schedules`** — List all flight schedules.
- **`POST /admin/schedules`** — Create a single schedule and materialize upcoming flights within `FLIGHT_HORIZON_DAYS`.
- **`POST /admin/schedules/bulk`** — Bulk-create schedules in one transaction and immediately materialize upcoming flights.
  ```json
  [
    {
      "flightNumber": "AI-303",
      "returnFlightNumber": "AI-304",
      "airlineId": "uuid",
      "airplaneId": "uuid",
      "firstDepartureUtc": "2026-12-10T06:00:00Z",
      "periodHours": 72,
      "hasReturn": true,
      "returnAfterHours": 10,
      "defaultCurrency": "INR",
      "defaultCabinFares": { "ECONOMY": "12500.00", "BUSINESS": "45000.00" },
      "defaultSeatAddons": { "WINDOW": "400.00", "AISLE": "300.00", "MIDDLE": "0.00", "EXIT_ROW": "900.00", "EXTRA_LEGROOM": "650.00" },
      "legs": [
        { "originAirportId": "uuid-del", "destinationAirportId": "uuid-bom", "durationMinutes": 120, "layoverAfterMinutes": 360, "distanceKm": 1150 },
        { "originAirportId": "uuid-bom", "destinationAirportId": "uuid-sin", "durationMinutes": 330, "layoverAfterMinutes": 600, "distanceKm": 3900 },
        { "originAirportId": "uuid-sin", "destinationAirportId": "uuid-jfk", "durationMinutes": 1080, "layoverAfterMinutes": 0, "distanceKm": 15300 }
      ]
    }
  ]
  ```
- **`POST /admin/schedules/materialize`** — Trigger horizon materialization on demand.
- **`DELETE /admin/schedules/{id}`** — Delete schedule by UUID.

---

## 7. Flights

- **`GET /admin/flights?status=scheduled&limit=50`** — List flights (optional `status` filter and `limit` up to `200`).
- **`DELETE /admin/flights/{id}`** — Delete flight by UUID.
