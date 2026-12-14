# Frontend & Ops Console API Contracts

## 1. Passenger App (`frontend/`) → API Gateway (`:7000`)

`frontend` configures two base URLs:
- `NEXT_PUBLIC_API_BASE_URL` (browser client requests in `src/lib/api.ts`, default `http://127.0.0.1:7000/api/v1`)
- `INTERNAL_API_BASE_URL` (Next.js SSR requests in `src/lib/server-api.ts`, e.g. `http://gateway-service:7000/api/v1` inside Docker/K3s)

| UI Action | Target Endpoint |
| :--- | :--- |
| Airport autocomplete & Flight search | `GET /flights/airports`, `GET /flights/search` |
| Seat map & live flexi verify | `GET /flights/:id/seats`, `POST /flights/:id/seats/verify` |
| Hold `1–6` seats atomically | `POST /bookings` (`Idempotency-Key`, `{ flightId, seats[] }`) |
| Save traveler details per seat | `PATCH /bookings/:id/passengers` |
| Razorpay Order + HMAC Verify | `GET /payments/config`, `POST /payments/razorpay/order`, `POST /payments/razorpay/verify` |
| Simulated Dev Payment & Refund | `POST /payments`, `POST /payments/:id/refund` |
| Reminder Email & Cancellation | `POST /bookings/:id/reminder`, `POST /bookings/:id/cancel` |

---

## 2. Ops Console (`data-gen-ui/`) Server Routes

All requests from the browser go through Next.js App Router API routes so `DATAGEN_ADMIN_KEY` is never exposed to the client:

| Method | Route | Behavior |
| :--- | :--- | :--- |
| `GET` | `/api/admin/session` | Validates `datagen_admin_session` cookie (`HMAC-SHA256` + expiry) and returns `{ authenticated: boolean }`. |
| `POST` | `/api/admin/session` | Verifies `{ key }` against `DATAGEN_ADMIN_KEY` via `crypto.timingSafeEqual`; sets `httpOnly`, `SameSite=Lax` cookie. |
| `DELETE` | `/api/admin/session` | Clears `datagen_admin_session` cookie (returns to Monitor-only mode). |
| `GET`, `HEAD` | `/api/datagen/[...path]` | Proxies read-only telemetry, radar SSE streams, schedules, and catalog queries to `DATAGEN_URL`. |
| `POST`, `PATCH`, `DELETE` | `/api/datagen/[...path]` | **Requires valid `datagen_admin_session` cookie** (`401 Unauthorized` otherwise); attaches `X-Admin-Key` server-side and forwards to `data-gen`. |
