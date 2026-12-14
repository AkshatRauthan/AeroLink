#!/usr/bin/env bash
set -euo pipefail

KUBECTL="kubectl"
if ! kubectl cluster-info >/dev/null 2>&1 && command -v k3s >/dev/null 2>&1; then
  KUBECTL="sudo k3s kubectl"
fi

$KUBECTL delete namespace aerolink --ignore-not-found
echo "[aerolink-k3s] Namespace aerolink deleted."
