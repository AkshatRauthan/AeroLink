#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

KUBECTL="kubectl"
if ! kubectl cluster-info >/dev/null 2>&1; then
  if command -v k3s >/dev/null 2>&1; then
    KUBECTL="sudo k3s kubectl"
  else
    echo "[aerolink-k3s] Installing K3s..."
    curl -sfL https://get.k3s.io | sh -
    KUBECTL="sudo k3s kubectl"
  fi
fi

K3S_API_URL="${K3S_API_URL:-http://127.0.0.1:30700/api/v1}"

echo "[aerolink-k3s] Building container images..."
docker build -t aerolink/data-gen:local        -f data-gen/Dockerfile .
docker build -t aerolink/auth-service:local    -f services/auth-service/Dockerfile .
docker build -t aerolink/flight-service:local  -f services/flight-service/Dockerfile .
docker build -t aerolink/booking-service:local -f services/booking-service/Dockerfile .
docker build -t aerolink/payment-service:local -f services/payment-service/Dockerfile .
docker build -t aerolink/notification-service:local -f services/notification-service/Dockerfile .
docker build -t aerolink/gateway-service:local -f services/gateway-service/Dockerfile .
docker build -t aerolink/frontend:local        --build-arg "NEXT_PUBLIC_API_BASE_URL=${K3S_API_URL}" -f frontend/Dockerfile .
docker build -t aerolink/data-gen-ui:local     -f data-gen-ui/Dockerfile .

IMAGES=(
  aerolink/data-gen:local
  aerolink/auth-service:local
  aerolink/flight-service:local
  aerolink/booking-service:local
  aerolink/payment-service:local
  aerolink/notification-service:local
  aerolink/gateway-service:local
  aerolink/frontend:local
  aerolink/data-gen-ui:local
)

echo "[aerolink-k3s] Importing images into K3s containerd..."
for img in "${IMAGES[@]}"; do
  docker save "$img" | sudo k3s ctr images import -
done

echo "[aerolink-k3s] Applying namespace, config, and infrastructure..."
$KUBECTL apply -f k8s/00-namespace-and-config.yaml
$KUBECTL apply -f k8s/01-infra.yaml

echo "[aerolink-k3s] Waiting for databases and brokers..."
$KUBECTL -n aerolink rollout status statefulset/mysql --timeout=180s
$KUBECTL -n aerolink rollout status statefulset/postgres --timeout=180s
$KUBECTL -n aerolink rollout status statefulset/kafka --timeout=180s

echo "[aerolink-k3s] Running database migrations..."
$KUBECTL -n aerolink delete job/aerolink-db-migrate --ignore-not-found
$KUBECTL apply -f k8s/02-migrations-job.yaml
$KUBECTL -n aerolink wait --for=condition=complete job/aerolink-db-migrate --timeout=180s

echo "[aerolink-k3s] Deploying application services, monitoring, and ingress..."
$KUBECTL -n aerolink create configmap grafana-dashboards-prov --from-file=monitoring/grafana/provisioning/dashboards/dashboards.yml --dry-run=client -o yaml | $KUBECTL apply -f -
$KUBECTL -n aerolink create configmap grafana-dashboards-json --from-file=monitoring/grafana/dashboards/aerolink-overview.json --dry-run=client -o yaml | $KUBECTL apply -f -
$KUBECTL apply -f k8s/03-services.yaml
$KUBECTL apply -f k8s/04-ingress.yaml
$KUBECTL apply -f k8s/05-monitoring.yaml

for dep in data-gen auth-service flight-service booking-service payment-service notification-service gateway-service frontend data-gen-ui prometheus grafana; do
  $KUBECTL -n aerolink rollout status "deployment/${dep}" --timeout=180s
done

echo ""
echo "[aerolink-k3s] All services deployed cleanly!"
echo "  Passenger Frontend : http://localhost:30300 (or http://aerolink.local)"
echo "  Ops Console        : http://localhost:30301 (or http://ops.aerolink.local)"
echo "  API Gateway        : http://localhost:30700"
echo "  Prometheus         : http://localhost:30900"
echo "  Grafana            : http://localhost:30305 (admin / aerolink-grafana)"
