# AeroLink Frontends (`frontend` & `data-gen-ui`)

AeroLink features two Next.js 15 App Router web applications tailored for **Passengers (`:3000`)** and **Platform Operators (`:3001`)**.

![Frontend & Ops Architecture](../assets/frontend-architecture.jpg)

---

## 1. Tech Stack & UI Engineering Decisions

| Decision | Choice | Why |
| :--- | :--- | :--- |
| Framework | **Next.js 15 (App Router + SSR)** | Fast server-rendered initial airport/flight/seat payloads (`serverApi`) paired with rich client interactivity (`SeatMapClient`, `FlightGlobe`). |
| Typography | **`DM Sans` + `Space Grotesk` + `JetBrains Mono`** | Readable body copy paired with geometric headings and `tabular-nums` alignment for fares, PNR codes, coordinates, and countdown timers. |
| Theme Support | **System-aware Light & Dark mode** | Pre-hydration `<script>` + `localStorage` sync + `color-scheme` meta prevents light-flash on page load. |
| Globe Rendering | **HTML5 Canvas 2D (`FlightGlobe.tsx`)** | 60fps orthographic projection, official India + world TopoJSON borders, great-circle covered trails, and inertial drag without heavy WebGL bundle size. |
| Admin Security | **Next.js Route Handler + HMAC Cookie** | `DATAGEN_ADMIN_KEY` never leaves the server; `/api/datagen/*` blocks all mutating methods unless a valid signed `httpOnly` `datagen_admin_session` cookie is present. |

---

## 2. Passenger Booking App (`frontend/`, `:3000`)

```mermaid
flowchart LR
  A["/ (Landing Search)<br/>Airports + 1-6 Tickets"] --> B["/flights (Results)<br/>Stops, Window & Cabin Filters"]
  B --> C["/flights/[id]/seats (Stitch Seat Map)<br/>Fuselage, Wings, Exits + Live Verify"]
  C --> D["/checkout/[bookingId]<br/>Per-Traveler Details + Razorpay"]
  D --> E["/bookings/[id]<br/>Electronic Boarding Pass + Email"]
```

### Routes & Responsibilities
- **`/` (`LandingSearchClient.tsx`):** Hero route arc card, live airport autocomplete (`DEL`, `BOM`, `DXB`, etc.), writable `− [ 1 ] +` ticket stepper (`1–6`), cabin filter, 1-stop connecting toggle, and popular route shortcuts.
- **`/flights` (`FlightResultsClient.tsx`):** Guided `BookingJourneyBar` (`1. Select Flight`), inline search modifier with writable ticket count, time-window/cabin/stops filters, sort (`Earliest`, `Cheapest`, `Fastest`), and per-ticket + total fare cards.
- **`/flights/[id]/seats` (`SeatMapClient.tsx`):**
  - Stitch-inspired rounded aircraft fuselage (`cockpit-curve`, `tail-curve`), lavatory/galley bulkheads, over-wing `EXIT` & vertical `WING` markers, centered row numbers, and Extra Legroom amber seat styling.
  - **4-Card Sticky Sidebar:** Seat Legend (2×2), Passenger Seat Slots (`Passenger 1..N`), Selected Seat Inspector (Pitch, Power, Wi-Fi, live fee), and Price Breakdown with **"Fetch live price & availability"** (`POST /flights/:id/seats/verify`).
  - Grouped Filters bar (Features + Position & Cabin segmented controls).
- **`/checkout/[bookingId]` (`checkout/[bookingId]/page.tsx`):**
  - Per-traveler details form for every held seat (`Full Name`, `Age`, `Gender`, `Mobile Number`, `Email`) persisted to `booking-service` (`PATCH /bookings/:id/passengers`) prior to payment.
  - Live hold expiry badge, **Razorpay Checkout** (`checkout.js` or Dev Sandbox modal), and **Simulated Dev Gateway**.
- **`/bookings` & `/bookings/[id]`:** Trip KPIs, status filters, printable **Electronic Boarding Pass** (`@media print`) with tear-off stub & barcode, **Email Reminder** button (`POST /bookings/:id/reminder`), and **Cancel & Refund**.
- **`/status` (`status/page.tsx`):** Live Flight Status lookup by route/date or Flight UUID.
- **`/auth` & `/account`:** Sign in / Register, profile editor, and 6-digit **Email OTP verification**.

---

## 3. Data-Gen Ops Console (`data-gen-ui/`, `:3001`)

For complete BFF API route details, see **[Frontend & Ops API Routes](api-and-routes.md)**.

- **`/` (Telemetry & Command Center):** Real-time engine telemetry, PostgreSQL/Kafka/`flight-service` health, scenario switching (`normal`, `burst`, `chaos`), delay injection, topological event replay, and live event table.
- **`/globe` (`FlightGlobe.tsx`):** Live 3D radar tracking airborne flights with SSE delta updates, zoom (`0.85x–30x`), region presets, airport telemetry inspector, and flight follow camera.
- **`/schedules`:** Periodic schedules & flight inventory explorer with delay injection & deletion (Admin-gated).
- **`/catalog` & `/bulk`:** Reference catalog browser and bulk JSON upsert tool (`BulkInsertPanel.tsx`).
- **Admin Mode (`lib/admin-mode.tsx`):** Locked in **Monitor** mode by default; clicking **Admin** authenticates via `POST /api/admin/session`.
