# Frontends, Seat Map & Admin Mode

## 1. Passenger Booking App (`frontend/`, `:3000`)
Built with Next.js 15 App Router, SSR, and a unified 4-step booking flow (`BookingJourneyBar`):
1. **Search (`/`) & Results (`/flights`):**
   - Airport IATA/city autocomplete, cabin filter, 1-stop connections toggle, and writable `− [ 1 ] +` seat/ticket stepper (`1–6`).
2. **Stitch-Inspired Seat Selection (`/flights/[id]/seats`):**
   - Curved aircraft fuselage (`cockpit-curve` / `tail-curve`), lavatory/galley bulkheads, over-wing `EXIT` & `WING` markers, and centered row numbers.
   - **4-Card Sticky Sidebar:** Seat Legend, Passenger Seat Slots (`Passenger 1..N`), Selected Seat Inspector (`Pitch`, `Power`, `Wi-Fi`), and Price Breakdown with **Fetch live price & availability** (`data-gen` verification).
   - Grouped Filters panel (Features, Position segmented control, Cabin segmented control).
3. **Checkout (`/checkout/[bookingId]`):**
   - Per-traveler details form (Full Name, Age, Gender, Mobile Number, Email) saved to `booking_seats` before payment.
   - Urgent hold countdown timer, **Razorpay Checkout** (live `checkout.js` or interactive Dev Sandbox modal), and **Simulated Dev Gateway**.
4. **My Trips (`/bookings`) & Electronic Boarding Pass (`/bookings/[id]`):**
   - Trip KPIs, status filters, printable Boarding Pass (`@media print`), **Email Reminder** trigger, and **Cancel & Refund** action.
5. **Live Flight Status (`/status`):**
   - Route/date and Flight UUID status lookup.

## 2. Ops & Telemetry Console (`data-gen-ui/`, `:3001`)
- **Telemetry & Controls (`/`):** Live stream metrics, scenario presets (`normal`, `burst`, `chaos`), delay injection, and topological event replay.
- **Live 3D Radar Globe (`/globe`):** 60fps Canvas globe with SSE streaming, inertial drag, airport inspector, and flight telemetry.
- **Schedules & Flights (`/schedules`), Catalog (`/catalog`), Bulk Import (`/bulk`).**
- **Authenticated Admin Mode:**
  - Defaults to **Monitor** (read-only). Unlocking **Admin** prompts for `DATAGEN_ADMIN_KEY`, verified server-side via `POST /api/admin/session` (`HMAC-SHA256` signed `httpOnly` cookie). All mutating proxy calls (`POST`/`PATCH`/`DELETE` to `/api/datagen/*`) return `401` without a valid admin session.
