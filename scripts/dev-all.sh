#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_DIR="/tmp/aerolink-dev"
mkdir -p "$RUN_DIR"

SERVICES=(
  "auth-service|http://127.0.0.1:7001/api/health|pnpm --filter @aerolink/auth-service dev"
  "flight-service|http://127.0.0.1:7002/health|pnpm --filter @aerolink/flight-service dev"
  "booking-service|http://127.0.0.1:7003/health|pnpm --filter @aerolink/booking-service dev"
  "payment-service|http://127.0.0.1:7004/health|pnpm --filter @aerolink/payment-service dev"
  "notification-service|http://127.0.0.1:7005/health|pnpm --filter @aerolink/notification-service dev"
  "gateway-service|http://127.0.0.1:7000/health|pnpm --filter @aerolink/gateway-service dev"
  "data-gen|http://127.0.0.1:7900/health|cd $ROOT_DIR/data-gen && go run ./cmd/datagen"
  "frontend|http://127.0.0.1:3000|pnpm --filter @aerolink/frontend dev"
  "data-gen-ui|http://127.0.0.1:3001|pnpm --filter @aerolink/data-gen-ui dev"
)

cmd="${1:-health}"

case "$cmd" in
  start)
    for entry in "${SERVICES[@]}"; do
      IFS="|" read -r name url start_cmd <<< "$entry"
      pid_file="$RUN_DIR/$name.pid"
      log_file="$RUN_DIR/$name.log"
      if [[ -f "$pid_file" ]] && kill -0 "$(cat "$pid_file")" 2>/dev/null; then
        echo "[skip] $name already running (pid $(cat "$pid_file"))"
        continue
      fi
      echo "[start] $name -> $log_file"
      nohup bash -c "cd '$ROOT_DIR' && $start_cmd" > "$log_file" 2>&1 &
      echo $! > "$pid_file"
    done
    ;;
  stop)
    for entry in "${SERVICES[@]}"; do
      IFS="|" read -r name _ _ <<< "$entry"
      pid_file="$RUN_DIR/$name.pid"
      if [[ -f "$pid_file" ]]; then
        pid="$(cat "$pid_file")"
        if kill -0 "$pid" 2>/dev/null; then
          echo "[stop] $name (pid $pid)"
          kill "$pid" 2>/dev/null || true
        fi
        rm -f "$pid_file"
      fi
    done
    ;;
  status)
    for entry in "${SERVICES[@]}"; do
      IFS="|" read -r name _ _ <<< "$entry"
      pid_file="$RUN_DIR/$name.pid"
      if [[ -f "$pid_file" ]] && kill -0 "$(cat "$pid_file")" 2>/dev/null; then
        echo "[UP]   $name (pid $(cat "$pid_file"))"
      else
        echo "[DOWN] $name"
      fi
    done
    ;;
  health)
    failed=0
    for entry in "${SERVICES[@]}"; do
      IFS="|" read -r name url _ <<< "$entry"
      code="$(curl -s -o /dev/null -w "%{http_code}" --max-time 2 "$url" || echo "000")"
      if [[ "$code" == "200" ]]; then
        echo "[OK]   $name ($url)"
      else
        echo "[DOWN] $name ($url) -> HTTP $code"
        failed=1
      fi
    done
    exit "$failed"
    ;;
  *)
    echo "Usage: $0 {start|stop|status|health}"
    exit 1
    ;;
esac
