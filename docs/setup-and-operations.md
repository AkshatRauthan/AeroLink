# Local Setup, Migrations & Operations

## Prerequisites
- Node.js 20+, `pnpm` 9+
- Go 1.23+
- Docker & Docker Compose (for Kafka, Redis, RabbitMQ)
- Local MySQL 8+ and PostgreSQL 15+

## 1. Environment Files
Copy each service's `.env.example` to `.env` (and `.env.local` for Next.js apps):
- `services/*/.env`
- `data-gen/.env` (requires `DATABASE_URL` and `ADMIN_API_KEY`)
- `data-gen-ui/.env.local` (`DATAGEN_URL=http://127.0.0.1:7900`, `DATAGEN_ADMIN_KEY=dev-admin-key`)
- `frontend/.env.local` (`NEXT_PUBLIC_API_URL=http://127.0.0.1:7000/api/v1`)

For Razorpay Test Mode, set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` in `services/payment-service/.env`. If left blank in development, `payment-service` automatically enables the interactive Razorpay Dev Sandbox fallback.

## 2. Infrastructure & Migrations
```bash
docker compose -f docker-compose.dev.yaml up -d

pnpm --filter @aerolink/auth-service db:migrate
pnpm --filter @aerolink/flight-service db:migrate
pnpm --filter @aerolink/booking-service db:migrate
pnpm --filter @aerolink/payment-service db:migrate
pnpm --filter @aerolink/notification-service db:migrate
```

## 3. Running & Verification
```bash
# Start all services
./scripts/dev-all.sh

# Typecheck & build
pnpm --filter @aerolink/frontend typecheck
pnpm --filter @aerolink/data-gen-ui typecheck
pnpm --filter @aerolink/booking-service build
pnpm --filter @aerolink/flight-service build
pnpm --filter @aerolink/payment-service build
pnpm --filter @aerolink/notification-service build
pnpm --filter @aerolink/gateway-service build
cd data-gen && go test ./...
```
