# Microservices & Data-Gen Reference

## `gateway-service` (`:7000`)
- Reverse proxy, correlation IDs, Redis rate limiting, and gRPC JWT verification.
- Public webhook passthrough: `POST /api/v1/payments/razorpay/webhook` (authenticated by `X-Razorpay-Signature` HMAC).

## `auth-service` (`:7001`)
- User registration, login, JWT access/refresh tokens, profile management, and 6-digit **Email OTP verification** (`auth.email.otp` → RabbitMQ → `notification-service`).
- Exposes gRPC `ValidateToken` and `GetUser` for internal service-to-service lookups.

## `flight-service` (`:7002`)
- Serves airport autocomplete, direct & 1-stop connecting flight search, cabin layouts, and enriched seat maps (`isExitRow`, `hasExtraLegroom`, `seatType`, `cabinClass`).
- `POST /api/v1/flights/:id/seats/verify` queries `data-gen` for authoritative live availability and flexi fares.

## `booking-service` (`:7003`)
- Supports **1–6 seats per booking** (`POST /api/v1/bookings` with `seats[]` or single `seatDefinitionId`).
- `PATCH /api/v1/bookings/:id/passengers` persists per-seat traveler details (`passengerName`, `passengerAge`, `passengerGender`, `passengerPhone`, `passengerEmail`) in `booking_seats`.
- `POST /api/v1/bookings/:id/reminder` queues a `booking.reminder` outbox event.

## `payment-service` (`:7004`)
- **Razorpay Sandbox + Dev Fallback:**
  - `GET /api/v1/payments/config` — reports active provider & whether `RAZORPAY_KEY_ID` is configured.
  - `POST /api/v1/payments/razorpay/order` — creates a Razorpay order (or `order_dev_*` fallback in non-production).
  - `POST /api/v1/payments/razorpay/verify` — verifies `HMAC-SHA256(orderId|paymentId)` and confirms/compensates booking.
  - `POST /api/v1/payments/razorpay/webhook` — verifies `X-Razorpay-Signature`.
- **Simulated Dev Gateway:** `POST /api/v1/payments` supports `success`, `decline`, `timeout`, and `flaky` modes.

## `notification-service` (`:7005`)
- Consumes RabbitMQ queues (`bookingConfirmed`, `bookingCancelled`, `authEmailOtp`) and sends HTML + plain-text emails via SMTP (`Nodemailer`):
  - **E-Ticket & Seat Tickets** (`booking.confirmed`) with per-passenger manifest table.
  - **Flight & Check-in Reminder** (`booking.reminder`).
  - **Cancellation / Hold Expiry** (`booking.cancelled`, `booking.expired`).
  - **Email OTP** (`auth.email.otp`).

## `data-gen` (`:7900`, Go)
- Generates seeded cities, airports, airlines, cabin layouts, periodic schedules, and live flight telemetry.
- Exposes `/admin/*` (protected by `requireAPIKeyForMutations` middleware requiring `X-Admin-Key` or `Authorization: Bearer <key>` on all `POST`/`PUT`/`PATCH`/`DELETE` requests) and `/admin/globe/stream` (SSE).
