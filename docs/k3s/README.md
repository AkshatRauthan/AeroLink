# Docker & Automated K3s Deployment

AeroLink is fully containerized from the repository root context and includes single-command deployment into a local **K3s** cluster (`scripts/k3s-deploy.sh`), matching our declarative Kubernetes workflow.

---

## 1. Dockerization Architecture

All 9 services have dedicated Dockerfiles built from `.` (repo root) so `pnpm` workspace links to `@aerolink/shared` resolve identically in dev, Docker Compose, and K3s:

| Dockerfile | Image Tag (K3s) | Base Image | Internal Port |
| :--- | :--- | :--- | :--- |
| `data-gen/Dockerfile` | `aerolink/data-gen:local` | `golang:1.24-alpine` → `alpine:3.20` | `7900` |
| `services/gateway-service/Dockerfile` | `aerolink/gateway-service:local` | `node:20-slim` + pnpm | `7000` |
| `services/auth-service/Dockerfile` | `aerolink/auth-service:local` | `node:20-slim` + pnpm | `7001`, `6001` (gRPC) |
| `services/flight-service/Dockerfile` | `aerolink/flight-service:local` | `node:20-slim` + pnpm | `7002` |
| `services/booking-service/Dockerfile` | `aerolink/booking-service:local` | `node:20-slim` + pnpm | `7003` |
| `services/payment-service/Dockerfile` | `aerolink/payment-service:local` | `node:20-slim` + pnpm | `7004` |
| `services/notification-service/Dockerfile` | `aerolink/notification-service:local` | `node:20-slim` + pnpm | `7005` |
| `frontend/Dockerfile` | `aerolink/frontend:local` | `node:20-slim` + pnpm | `3000` |
| `data-gen-ui/Dockerfile` | `aerolink/data-gen-ui:local` | `node:20-slim` + pnpm | `3001` |

---

## 2. K3s Cluster Topology (`k8s/`)

```mermaid
flowchart TB
  Deploy["./scripts/k3s-deploy.sh"] --> Build["1. Docker Build 9 Images + Import to k3s containerd"]
  Build --> Config["2. k8s/00-namespace-and-config.yaml<br/>Namespace, ConfigMap, Secrets, MySQL Init SQL"]
  Config --> Infra["3. k8s/01-infra.yaml<br/>MySQL, Postgres, Redis, RabbitMQ, KRaft Kafka"]
  Infra --> Mig["4. k8s/02-migrations-job.yaml<br/>Migrate Auth, Flight, Booking Shards 0/1, Payment, Notification"]
  Mig --> Apps["5. k8s/03-services.yaml & 04-ingress.yaml<br/>All 9 Deployments + NodePorts + Traefik Ingress"]
  Apps --> Mon["6. k8s/05-monitoring.yaml<br/>Prometheus (:30900) & Grafana (:30305)"]
```

### Automated K3s Deployment
```bash
./scripts/k3s-deploy.sh
```
What it does automatically:
1. Checks `kubectl cluster-info` or uses `k3s` (installs K3s automatically if missing).
2. Builds all 9 container images (passing `NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:30700/api/v1` into `frontend` for NodePort access).
3. Streams every image directly into K3s containerd (`docker save ... | sudo k3s ctr images import -`) — no external registry needed.
4. Applies `k8s/00-namespace-and-config.yaml` and `k8s/01-infra.yaml`, then waits for `mysql`, `postgres`, and `kafka` StatefulSets.
5. Executes `k8s/02-migrations-job.yaml` to run Knex migrations on all MySQL databases/shards.
6. Deploys `k8s/03-services.yaml` and `k8s/04-ingress.yaml`, waiting for every rollout to finish cleanly.

### Access Endpoints
- **Passenger Frontend:** `http://localhost:30300` (or `http://aerolink.local`)
- **Data-Gen Ops Console:** `http://localhost:30301` (or `http://ops.aerolink.local`)
- **API Gateway:** `http://localhost:30700` (or `http://aerolink.local/api`)
- **Prometheus:** `http://localhost:30900` (Docker Compose: `http://localhost:9090`)
- **Grafana:** `http://localhost:30305` (Docker Compose: `http://localhost:3005`, login `admin` / `aerolink-grafana`)

### Published Release Containers (`v1.0.0`)
Prebuilt multi-service images are published to GitHub Container Registry via `.github/workflows/release-v1.yml`:
- `ghcr.io/akshatrauthan/aerolink-gateway-service:v1.0.0`
- `ghcr.io/akshatrauthan/aerolink-auth-service:v1.0.0`
- `ghcr.io/akshatrauthan/aerolink-flight-service:v1.0.0`
- `ghcr.io/akshatrauthan/aerolink-booking-service:v1.0.0`
- `ghcr.io/akshatrauthan/aerolink-payment-service:v1.0.0`
- `ghcr.io/akshatrauthan/aerolink-notification-service:v1.0.0`
- `ghcr.io/akshatrauthan/aerolink-data-gen:v1.0.0`
- `ghcr.io/akshatrauthan/aerolink-frontend:v1.0.0`
- `ghcr.io/akshatrauthan/aerolink-data-gen-ui:v1.0.0`

### Tear Down
```bash
./scripts/k3s-destroy.sh
```

---

## 3. Full Docker Compose (`docker-compose.yaml`)
To build & launch the complete stack (databases + brokers + all 9 apps) via Docker Compose:
```bash
docker compose up -d --build
```
