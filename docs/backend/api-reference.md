# Backend Services Full API Reference

All external passenger calls target `gateway-service` (`http://127.0.0.1:7000/api/v1`). Protected endpoints require `Authorization: Bearer <accessToken>`, from which the Gateway resolves and injects `x-user-id`.

---

## 1. Auth Service (`:7001` HTTP, `:6001` gRPC)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/register` | Public | Register user `{ email, phoneNo, password }`; returns `{ user, accessToken, refreshToken }`. |
| `POST` | `/api/v1/auth/login` | Public | Authenticate `{ email, password }`; returns tokens and active session. |
| `POST` | `/api/v1/auth/refresh` | Public | Rotate refresh token `{ refreshToken }`. |
| `POST` | `/api/v1/auth/logout` | Bearer | Revoke current session/refresh token. |
| `GET` | `/api/v1/auth/me` | Bearer | Current authenticated user & profile metadata. |
| `PUT` | `/api/v1/auth/profile` | Bearer | Update `{ firstName, middleName, lastName, address }`. |
| `POST` | `/api/v1/auth/otp/email/request` | Bearer | Generate 6-digit OTP & publish `auth.email.otp` to RabbitMQ. |
| `POST` | `/api/v1/auth/otp/email/verify` | Bearer | Verify `{ otp }` against Argon2 hash + mark email verified. |
| **gRPC** | `AuthService/ValidateToken` | Internal | Validates JWT / Redis blacklist & returns `{ valid, userId, role }`. |
| **gRPC** | `AuthService/GetUser` | Internal | Resolves `{ userId, email, phoneNo }` for Notification emails. |

---

## 2. Flight Service (`:7002`)

| Method | Path | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/flights/airports` | Public | Query `?q=<text>&limit=<n>`. Returns matching airports with city & timezone metadata. |
| `GET` | `/api/v1/flights/search` | Public | Query `?from=DEL&to=BOM&date=YYYY-MM-DD&connections=true`. Returns `{ direct: Flight[], connecting: Itinerary[] }` with live `fare`. |
| `GET` | `/api/v1/flights/:id` | Public | Single flight schedule & fare details. |
| `GET` | `/api/v1/flights/:id/seats` | Public | Full aircraft layout (`zones`, `columns`, `aislesAfterColumns`), enriched seats (`status`, `isExitRow`, `hasExtraLegroom`, `seatType`), and current `fare`. |
| `POST` | `/api/v1/flights/:id/seats/verify` | Public | Body `{ seatDefinitionId }`. Authoritatively verifies availability & live flexi pricing against `data-gen` (`/internal/flights/:id/verify`), syncing MySQL & Redis on drift. |

---

## 3. Booking Service (`:7003`)

| Method | Path | Auth | Headers | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/bookings` | Bearer | — | List user's bookings across all shards (optional `?status=`). Includes `seats[]`. |
| `GET` | `/api/v1/bookings/:id` | Bearer | — | Query `?flightId=<uuid>`. Returns booking record + `seats[]` with traveler details. |
| `POST` | `/api/v1/bookings` | Bearer | `Idempotency-Key` | Lock `1–6` seats atomically (`{ flightId, seats: [{ seatDefinitionId, seatNo, cabinClass }] }` or legacy single `seatDefinitionId`). |
| `PATCH` | `/api/v1/bookings/:id/passengers` | Bearer | — | Save per-seat traveler details `{ flightId, passengers: [{ seatDefinitionId, passengerName, passengerAge, passengerGender, passengerPhone, passengerEmail? }] }`. |
| `POST` | `/api/v1/bookings/:id/confirm` | Internal/Bearer | — | Body `{ flightId }`. Transitions `PENDING` → `CONFIRMED` & emits `booking.confirmed` outbox event. |
| `POST` | `/api/v1/bookings/:id/cancel` | Bearer | — | Body `{ flightId }`. Releases all held seats & emits `booking.cancelled`. |
| `POST` | `/api/v1/bookings/:id/reminder` | Bearer | — | Body `{ flightId }`. Queues `booking.reminder` outbox event for flight/check-in email. |

---

## 4. Payment Service (`:7004`)

| Method | Path | Auth | Headers | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/payments/config` | Bearer | — | Public capabilities `{ activeProvider, razorpayConfigured, razorpayDevFallback, razorpayKeyId, devSimulatorEnabled }`. |
| `POST` | `/api/v1/payments/razorpay/order` | Bearer | — | Body `{ bookingId, flightId }`. Creates Razorpay Test Order (or `order_dev_*` when keys absent in non-production). |
| `POST` | `/api/v1/payments/razorpay/verify` | Bearer | `Idempotency-Key` | Verifies `{ bookingId, flightId, razorpayOrderId, razorpayPaymentId, razorpaySignature, isDevOrder? }` via HMAC-SHA256 & triggers Saga confirm/compensate. |
| `POST` | `/api/v1/payments/razorpay/webhook` | Public | `X-Razorpay-Signature` | Asynchronous Razorpay webhook verified via `RAZORPAY_WEBHOOK_SECRET`. |
| `POST` | `/api/v1/payments` | Bearer | `Idempotency-Key` | Simulated Dev Gateway (`{ bookingId, flightId, paymentMethod, simulate: 'success'|'decline'|'timeout'|'flaky' }`). |
| `GET` | `/api/v1/payments/:id` | Bearer | — | Query `?bookingId=<uuid>`. Inspect payment record & provider reference. |
| `POST` | `/api/v1/payments/:id/refund` | Bearer | — | Body `{ bookingId }`. Refunds via Razorpay API or Simulated provider and cancels booking. |

---

## 5. Health Checks & Metrics
- **`GET /health`:** Exposed by every service (`gateway`, `auth`, `flight`, `booking`, `payment`, `notification`) verifying database/broker connectivity for Kubernetes readiness probes.
- **`GET /metrics`:** Prometheus text exposition endpoint served by `@aerolink/shared` (`setupPrometheusMetrics`) exposing `aerolink_http_requests_total`, `aerolink_http_request_duration_seconds`, `aerolink_http_requests_in_flight`, `aerolink_domain_events_total`, and `aerolink_nodejs_*` runtime gauges.
