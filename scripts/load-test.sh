#!/usr/bin/env bash
# Generate CPU load against a tenant website to demonstrate HPA autoscaling.
# The app's /load endpoint burns CPU for the requested duration, driving CPU
# utilization above the HPA target so replicas scale up.
#
# Usage:
#   scripts/load-test.sh <user> [host] [concurrency] [duration_seconds]
# Examples:
#   # In-cluster (no ingress/DNS needed): port-forward then hit localhost
#   kubectl -n user1 port-forward svc/user1-web 8080:80 &
#   scripts/load-test.sh user1 http://localhost:8080 50 180
#
#   # Via ingress hostname
#   scripts/load-test.sh user1 https://user1.example.com 50 180
set -euo pipefail

USER="${1:?usage: load-test.sh <user> [host] [concurrency] [duration]}"
HOST="${2:-http://localhost:8080}"
CONCURRENCY="${3:-50}"
DURATION="${4:-180}"

echo "==> Watch the HPA in another terminal:"
echo "    kubectl get hpa -n ${USER} -w"
echo "==> Sending load to ${HOST}/load for ${DURATION}s with ${CONCURRENCY} workers"

end=$(( $(date +%s) + DURATION ))
worker() {
  while [ "$(date +%s)" -lt "$end" ]; do
    curl -sk "${HOST}/load?ms=400" -o /dev/null || true
  done
}

for _ in $(seq 1 "$CONCURRENCY"); do worker & done
wait
echo "==> Load finished. Check scaling: kubectl get hpa,pods -n ${USER}"
