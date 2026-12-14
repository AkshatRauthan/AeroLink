# Changelog

All notable changes to **AeroLink** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.0.0] - 2026-12-15

First complete release of **AeroLink** (`v1.0.0`): a full-stack distributed airline search, multi-seat atomic reservation, dynamic flexi-pricing, dual-rail payment checkout, transactional email ticketing, live 3D radar simulation, Prometheus + Grafana observability, and automated Docker/K3s deployment platform.

### Architecture & Infrastructure
- **6 Node.js / TypeScript Microservices** (`gateway-service`, `auth-service`, `flight-service`, `booking-service`, `payment-service`, `notification-service`) sharing contracts, shard routing, errors, logging, messaging wrappers, gRPC protos, and Prometheus instrumentation via `@aerolink/shared`.
- **Sharded MySQL 8 Topology** with `flightId`-keyed Booking shards (`shard0`, `shard1`), domain-owned schemas (`aerolink_auth`, `aerolink_flight`, `aerolink_payment`, `aerolink_notification`), deterministic sorted `SELECT ... FOR UPDATE` multi-seat row locking, and `FOR UPDATE SKIP LOCKED` hold-expiry sweeping.
- **Transactional Outbox & Event Streaming** using MySQL `outbox` tables relayed to **RabbitMQ** (`auth.email.otp`, `booking.confirmed`, `booking.cancelled`, `booking.reminder`) and **Apache Kafka (KRaft)** (`flight.reference.updated`, `airline.config.updated`, `flight.data.generated`, `price.updated`, `booking.events`).
- **Internal gRPC Auth Verification** (`ValidateToken`, `GetUser`) over `@grpc/grpc-js` with Redis caching at the API Gateway (`:7000`).

### Passenger Booking & Payments
- **Direct & 1-Stop Connecting Search** across Indian and major international hubs with configurable ticket counts (`1–6`), cabin filters, and departure windows (`frontend`).
- **Interactive Fuselage Seat Map (Stitch Design)** rendering aircraft nose cone, multi-zone cabin columns/aisles (`3-3`, `2-2-2`, `3-3-3`, `2-4-2`), wings/overwing exits, lavatories, galleys, and extra-legroom/exit-row indicators.
- **Live Data-Gen Seat & Price Verification** before locking seats (`GET /internal/flights/:id/verify` proxied via `flight-service`), plus interactive "Fetch live price & availability" inspection.
- **Multi-Passenger Checkout & Reservation Holds**: Collects per-passenger details (`fullName`, `age`, `gender`, `mobileNo`, `email`, `documentNo`) stored per `booking_seats` row under a 10-minute atomic lock.
- **Dual-Rail Checkout (`payment-service`)**:
  - **Razorpay Test Mode** (`POST /api/v1/payments/razorpay/order`, HMAC-SHA256 `verify`, and public webhook `X-Razorpay-Signature`) with automatic **Dev Sandbox Fallback** when keys are unconfigured.
  - **Simulated Dev Gateway** with deterministic `success` / `decline` / `timeout` / `flaky` modes, strict `Idempotency-Key` protection, and automatic Saga booking confirmation or compensation cancellation.

### Notifications (`notification-service`)
- Event deduplication (`notifications.event_id`), Nodemailer SMTP transport, and responsive HTML/Text templates for:
  - **Flight Confirmation & E-Ticket + Individual Seat Tickets** (per-passenger manifest, seat allocations, gate/terminal times, PNR/booking reference).
  - **Flight Cancellation & Refund Confirmations**.
  - **Pre-Departure Flight Reminders** (`POST /api/v1/bookings/:id/reminder`).
  - **6-Digit Email OTP Verification**.

### Data Generator (`data-gen`) & Ops Console (`data-gen-ui`)
- **Go 1.24 + PostgreSQL 16 + Kafka Engine** seeded with Indian cities/airports and major international hubs, fleets, cabin layouts, and rolling `FLIGHT_HORIZON_DAYS` schedule materialization (4+ daily flights on routes).
- **Rival OTA Traffic & Flexi Pricing**: Automated rival booking waves targeting 25–40% occupancy with load-factor flexi pricing tiers (`price.updated`) and bidirectional Kafka sync with AeroLink bookings.
- **Live 3D Flight Radar Globe (`data-gen-ui`)**: High-FPS Canvas + SVG/world-boundary globe powered by compact SSE coordinates (`/admin/globe/stream`), smooth zoom controls (`1x–12x`), curved great-circle ground tracks, altitude telemetry, city airport panels, and **HMAC-signed Admin Mode** + fail-closed `ADMIN_API_KEY` API mutation enforcement.

### Monitoring & Observability (`monitoring/`)
- **Prometheus Instrumentation**: Shared HTTP RED metrics, in-flight counters, domain event counters, and Node.js runtime telemetry across all 6 Node.js services (`prom-client`) + Go HTTP/Kafka/DB gauges (`client_golang`) in `data-gen` on `GET /metrics`.
- **Alert Rules & Provisioned Dashboards**: `monitoring/prometheus/alerts.yml`, dual scrape configs (`prometheus.yml` for containers, `prometheus.dev.yml` for local dev), and auto-provisioned **Grafana (`11.3.1`)** dashboard (`AeroLink Platform Observability`).

### Containers, K3s & Documentation
- Multi-stage root-context **Dockerfiles** for all 9 services + full `docker-compose.yaml` + local infra `docker-compose.dev.yaml`.
- Automated local **K3s** cluster manifests (`k8s/00`–`05`) and `./scripts/k3s-deploy.sh` / `./scripts/k3s-destroy.sh`.
- **GHCR Release Automation** (`.github/workflows/release-v1.yml`) publishing all 9 container images (`ghcr.io/akshatrauthan/aerolink-*:v1.0.0`).
- Modular documentation across `docs/backend/`, `docs/datagen/`, `docs/frontend/`, `docs/monitoring/`, and `docs/k3s/` with system architecture diagrams in `docs/assets/`.
