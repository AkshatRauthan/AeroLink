# AeroLink

Distributed flight search, atomic multi-seat reservation, real-time telemetry, and payment platform built with TypeScript microservices, Go (`data-gen`), Next.js 15, MySQL (sharded), PostgreSQL, Redis, Kafka, and RabbitMQ.

## Architecture Overview

```mermaid
flowchart LR
  User["Passenger Browser (:3000)"] --> GW["API Gateway (:7000)"]
  Ops["Ops Console (:3001)"] --> DG["data-gen Go (:7900)"]

  GW --> Auth["auth-service (:7001 / gRPC)"]
  GW --> Flight["flight-service (:7002)"]
  GW --> Booking["booking-service (:7003)"]
  GW --> Payment["payment-service (:7004)"]

  DG -- "Kafka (flights, prices, rival bookings)" --> Flight
  Flight -- "Verify live seat & flexi fare" --> DG
  Booking -- "Verify seat & fare" --> Flight
  Booking -- "Outbox -> RabbitMQ / Kafka" --> Notif["notification-service (:7005)"]
  Booking -- "Outbox -> Kafka" --> DG
  Payment -- "Confirm / Compensate Saga" --> Booking
```

## Service Map

| Service | Stack | Port | Database / Broker |
| :--- | :--- | :--- | :--- |
| `gateway-service` | Node.js / Express | `7000` | Redis (rate limiting), gRPC Auth |
| `auth-service` | Node.js / Express / gRPC | `7001` | MySQL (sharded), Redis, RabbitMQ |
| `flight-service` | Node.js / Express | `7002` | MySQL (sharded), Redis, Kafka |
| `booking-service` | Node.js / Express | `7003` | MySQL (sharded), Outbox → RabbitMQ & Kafka |
| `payment-service` | Node.js / Express | `7004` | MySQL (sharded), Razorpay Sandbox + Simulated |
| `notification-service` | Node.js / Express | `7005` | MySQL, RabbitMQ, Nodemailer SMTP |
| `data-gen` | Go 1.23+ | `7900` | PostgreSQL, Kafka, SSE Stream |
| `frontend` | Next.js 15 (App Router) | `3000` | Passenger Booking Web App |
| `data-gen-ui` | Next.js 15 (App Router) | `3001` | Ops Console & 3D Live Radar Globe |

## Documentation

- [System Architecture & Data Flows](docs/architecture.md)
- [Microservices & Data-Gen Reference](docs/services.md)
- [Frontends, Seat Map & Admin Mode](docs/frontends.md)
- [Local Setup, Migrations & Operations](docs/setup-and-operations.md)

## Quick Start

```bash
# 1. Start infrastructure (Kafka, Redis, RabbitMQ)
docker compose -f docker-compose.dev.yaml up -d

# 2. Install workspace dependencies
pnpm install

# 3. Run database migrations
pnpm --filter @aerolink/auth-service db:migrate
pnpm --filter @aerolink/flight-service db:migrate
pnpm --filter @aerolink/booking-service db:migrate
pnpm --filter @aerolink/payment-service db:migrate
pnpm --filter @aerolink/notification-service db:migrate

# 4. Start all services
./scripts/dev-all.sh
```
