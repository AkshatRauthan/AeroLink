# AeroLink Backend Microservices

AeroLink's backend is a 6-service Node.js + TypeScript monorepo sharing types, logging, RabbitMQ/Kafka wrappers, MySQL shard routing, and gRPC protobufs through `@aerolink/shared`.

![Backend Architecture](../assets/backend-architecture.jpg)

---

## 1. Tech Stack & Design Decisions

| Concern | Technology | Why & Trade-Offs |
| :--- | :--- | :--- |
| Runtime & APIs | **Node.js 20 + TypeScript + Express 4 + Zod** | Rapid service iteration, shared schema types via `@aerolink/shared`, strict runtime validation at edges. |
| Storage | **MySQL 8 + Knex** (Sharded, optional Read Replicas) | Explicit transaction control (`SELECT ... FOR UPDATE`), deterministic multi-row locking, native shard hashing by domain key (`userId`, `flightId`, `bookingId`). |
| Internal RPC | **gRPC (`@grpc/grpc-js`)** | Low-latency typed binary contracts (`ValidateToken`, `GetUser`) between Gateway/Notification and Auth. |
| Caching & Limits | **Redis 7 (`ioredis`)** | Token validation cache, sliding-window rate limits on Gateway, seat availability caching on `flight-service`. |
| Messaging | **RabbitMQ + Kafka** | **RabbitMQ** for durable task queues (`auth.email.otp`, `booking.confirmed`, `booking.cancelled`) with retry/DLQ; **Kafka** for partitioned flight/inventory event streams. |
| Security | **JWT + Argon2id + HMAC-SHA256** | Argon2 password/OTP hashing, short-lived JWT access tokens + refresh rotation, Razorpay HMAC signature verification. |
| Observability | **Prometheus + Grafana (`prom-client`)** | Shared HTTP RED instrumentation, in-flight counters, Node runtime telemetry, and alert rules across every microservice ([Observability Docs](../monitoring/README.md)). |

---

## 2. Database Sharding, Outbox & Saga Pattern

![Database Sharding & Outbox](../assets/database-sharding-outbox.jpg)

### Key Architectural Patterns

1. **Pessimistic Multi-Seat Locking (`booking-service`):**
   - Booking claims (`1–6` seats in one transaction) sort seats deterministically by `seatNo` before locking rows with `SELECT ... FOR UPDATE`, preventing deadlocks under concurrent overlapping multi-seat requests.
2. **External Verification Outside Transactions:**
   - `booking-service` calls `flight-service` → `data-gen` (`GET /internal/flights/:id/verify`) **before** opening the MySQL shard transaction so slow network hops never hold row locks.
3. **Transactional Outbox (`outbox` table):**
   - `booking-service` writes events (`booking.created`, `booking.confirmed`, `booking.cancelled`, `booking.expired`, `booking.reminder`) inside the same shard commit as the `bookings` & `booking_seats` mutation, eliminating dual-write drift.
4. **Payment Saga & Compensation (`payment-service`):**
   - **Phase 1 Tx:** Claims `Idempotency-Key` and creates `PROCESSING` payment row.
   - **External Call (No DB Lock):** Charges Simulated Gateway or verifies Razorpay `HMAC-SHA256(orderId|paymentId)`.
   - **Phase 2 Tx:** Marks payment `CAPTURED` or `FAILED` + stores idempotent replay body.
   - **Saga Completion:** On `CAPTURED` confirms booking (`POST /bookings/:id/confirm`); on `FAILED` compensates by cancelling booking (`POST /bookings/:id/cancel`) so all held seats release immediately.
5. **Hold Expiration Reaper:**
   - Background worker sweeps expired `PENDING` bookings using `FOR UPDATE SKIP LOCKED`, releasing seats in `seats` and publishing `booking.expired`.

---

## 3. Service Responsibilities

- **`gateway-service` (`:7000`):** Single public API edge, CORS, correlation IDs (`x-request-id`), Redis rate limiting, gRPC JWT verification (`ValidateToken`), and public webhook passthrough (`POST /api/v1/payments/razorpay/webhook`).
- **`auth-service` (`:7001`, gRPC `:6001`):** Registration, login, Argon2id hashing, session/refresh token management, user profile CRUD, 6-digit Email OTP verification, and internal gRPC `ValidateToken` / `GetUser`.
- **`flight-service` (`:7002`):** Airport search, direct & 1-stop connecting flight itinerary search, multi-zone cabin layout + seat attribute enrichment (`isExitRow`, `hasExtraLegroom`, `seatType`), Kafka ingestion with `processed_events` idempotency, and live `data-gen` seat/price verification.
- **`booking-service` (`:7003`):** Multi-seat atomic holds (`1–6` seats), per-passenger details storage (`booking_seats`), idempotency keys, outbox publisher to RabbitMQ & Kafka, hold-expiry reaper, and reminder triggering.
- **`payment-service` (`:7004`):** Dual-rail checkout (**Razorpay Test Mode + Dev Sandbox Fallback** and **Simulated Dev Gateway**), idempotent charge verification, webhook signature verification (`X-Razorpay-Signature`), and provider-aware refunds.
- **`notification-service` (`:7005`):** RabbitMQ consumer with `notifications.event_id` deduplication, Nodemailer SMTP transport, and HTML/Text templates for **E-Ticket & Seat Tickets** (full traveler manifest), **Booking Cancellations**, **Flight Reminders**, and **Email OTPs**.

---

## 4. Complete API Reference

See **[Backend Full API Reference](api-reference.md)** for every REST, gRPC, and Webhook contract.
