# System Architecture & Data Flows

AeroLink is designed as an event-driven, horizontally shardable airline reservation platform.

## 1. Request & Auth Flow
1. All passenger traffic enters through `gateway-service` (`:7000`), which applies correlation IDs, Redis-backed rate limiting, and JWT validation via `auth-service` gRPC (`ValidateToken`).
2. Public edge routes (`/api/v1/auth/*`, `/api/v1/flights/*`, `/api/v1/payments/razorpay/webhook`) bypass JWT middleware; protected routes (`/api/v1/bookings/*`, `/api/v1/payments/*`) inject `x-user-id` after token verification.

## 2. Atomic Multi-Seat Booking & Saga Flow
1. **Live Verification:** Before locking seats, `booking-service` calls `flight-service` → `data-gen` (`GET /internal/flights/:id/verify`) outside any DB transaction to confirm live availability and flexi pricing.
2. **Deadlock-Free Shard Locking:** `booking-service` shards by `flightId` (`shard 0` / `shard 1`). Requested seats (`1–6`) are sorted deterministically by `seatNo` and locked via `SELECT ... FOR UPDATE` inside a single shard transaction (`bookings` + `booking_seats` + `seats`).
3. **Outbox Pattern:** Every state transition (`booking.created`, `booking.confirmed`, `booking.cancelled`, `booking.expired`, `booking.reminder`) writes to an `outbox` table in the same transaction, then relays reliably to RabbitMQ and Kafka.
4. **Payment Saga & Compensation:**
   - `payment-service` creates a `PROCESSING` record, calls **Razorpay** (or **Simulated** provider) *outside* the DB transaction, and finalizes `CAPTURED` or `FAILED` with idempotency keys.
   - On `CAPTURED`, `payment-service` confirms the booking (`POST /api/v1/bookings/:id/confirm`), triggering E-Ticket email delivery.
   - On `FAILED` or hold expiration (`booking-reaper`), `booking-service` releases all held seats in `booking_seats` and emits `booking.cancelled` / `booking.expired`.

## 3. Real-Time Inventory & Flexi Pricing
- `data-gen` simulates flight schedules, rival platform bookings (25–40% load), and dynamic flexi pricing tiers.
- Changes are published to Kafka (`flight.data.generated`, `price.updated`, `booking.events`) and ingested idempotently by `flight-service` (`processed_events` table + Redis cache invalidation).
