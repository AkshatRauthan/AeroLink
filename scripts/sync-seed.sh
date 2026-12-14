#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DATAGEN_URL="${DATAGEN_URL:-http://127.0.0.1:7900}"

ADMIN_KEY="${ADMIN_API_KEY:-}"
if [ -z "$ADMIN_KEY" ] && [ -f "$ROOT_DIR/data-gen/.env" ]; then
  ADMIN_KEY="$(grep -E '^ADMIN_API_KEY=' "$ROOT_DIR/data-gen/.env" | cut -d= -f2- | tr -d '"' | tr -d "'" || true)"
fi
ADMIN_KEY="${ADMIN_KEY:-dev-admin-key}"

echo "[sync-seed] Syncing all seed JSON files in $ROOT_DIR/data-gen/seed -> $DATAGEN_URL/admin/seed/sync ..."
curl -sS -f -X POST "$DATAGEN_URL/admin/seed/sync" \
  -H "Content-Type: application/json" \
  -H "X-Admin-Key: $ADMIN_KEY" \
  -d '{}'
echo ""
