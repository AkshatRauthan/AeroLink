# AeroLink Observability & Monitoring (`Prometheus + Grafana`)

AeroLink instruments every backend microservice (`Node.js` + `TypeScript`) and the upstream simulation engine (`Go data-gen`) with native Prometheus exporters, preconfigured alert rules, and auto-provisioned Grafana dashboards.

![AeroLink Observability Architecture](../assets/observability-architecture.jpg)

---

## 1. Architecture & Components

| Component | Port (Docker Compose) | Port (K3s NodePort) | Purpose |
| :--- | :--- | :--- | :--- |
| **Prometheus (`v2.55.1`)** | `9090` | `30900` | Scrapes `GET /metrics` from all 7 services every `15s` and evaluates `alerts.yml`. |
| **Grafana (`11.3.1`)** | `3005` | `30305` | Serves the auto-provisioned **AeroLink Platform Observability** dashboard (`admin` / `aerolink-grafana`). |
| **Node Exporters (`prom-client`)** | `7000–7005` | Internal `ClusterIP` | Shared middleware in `@aerolink/shared` (`setupPrometheusMetrics`) exposing HTTP RED + Node.js runtime metrics. |
| **Go Exporter (`client_golang`)** | `7900` | Internal `ClusterIP` | Middleware & collector in `data-gen/internal/metrics` exposing HTTP latency, Kafka publish rates, active flights, and seat splits. |

---

## 2. Exported Metrics Catalog

### Node.js Microservices (`gateway`, `auth`, `flight`, `booking`, `payment`, `notification`)
- `aerolink_http_requests_total{service, method, route, status_code}` — Total HTTP requests with UUID/numeric path normalization.
- `aerolink_http_request_duration_seconds_bucket{service, method, route, status_code, le}` — Latency histogram (`5ms` to `10s`).
- `aerolink_http_requests_in_flight{service}` — Active concurrent requests.
- `aerolink_domain_events_total{service, channel, event_type, status}` — Domain and broker counter helper.
- `aerolink_nodejs_*` — Default Node.js GC, heap, RSS, CPU, and event loop lag metrics.

### Go Data Generator (`data-gen`)
- `aerolink_datagen_http_requests_total{method, route, status_code}` — Admin and internal API request counter.
- `aerolink_datagen_http_request_duration_seconds_bucket{method, route, status_code, le}` — API latency distribution.
- `aerolink_datagen_kafka_events_total{topic, event_type, status}` — Live Kafka producer throughput and error counter.
- `aerolink_datagen_active_flights` — Total flights currently stored in `aerolink_datagen`.
- `aerolink_datagen_seats_booked{source}` — Live booked seat count split by `AEROLINK` vs `RIVAL` platform traffic.
- `aerolink_datagen_emitted_events_stored` — Total replayable events persisted in `emitted_events`.

---

## 3. Alert Rules (`monitoring/prometheus/alerts.yml`)

| Alert | Severity | Condition |
| :--- | :--- | :--- |
| `AeroLinkServiceDown` | `critical` | Any scrape target `up == 0` for `1m`. |
| `HighHTTP5xxErrorRate` | `warning` | Service 5xx ratio exceeds `5%` over `5m`. |
| `HighHTTPLatencyP95` | `warning` | Service P95 HTTP latency exceeds `1.0s` over `5m`. |
| `DataGenKafkaPublishErrors` | `critical` | Non-zero Kafka publish failures in `data-gen` over `5m`. |

---

## 4. Running Monitoring Locally & in K3s

- **With `pnpm dev:env:up` (Local dev):** Starts Prometheus (`:9090`) and Grafana (`:3005`) using `monitoring/prometheus/prometheus.dev.yml` to scrape host dev processes via `host.docker.internal`.
- **With `docker compose up -d --build`:** Scrapes internal container hostnames automatically.
- **With `./scripts/k3s-deploy.sh`:** Deploys `k8s/05-monitoring.yaml` alongside Grafana ConfigMaps so Prometheus is live at `http://localhost:30900` and Grafana at `http://localhost:30305`.
