#!/usr/bin/env bash
# Deploy all three tenant websites, each into its own namespace.
# Usage:
#   scripts/deploy-all.sh [IMAGE_REPO] [IMAGE_TAG]
# Example:
#   scripts/deploy-all.sh ghcr.io/your-org/tenant-web-app main-abc1234
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE_REPO="${1:-ghcr.io/your-org/tenant-web-app}"
IMAGE_TAG="${2:-latest}"

for user in user1 user2 user3; do
  echo "==> Deploying ${user}"
  helm upgrade --install "${user}" helm/tenant-website \
    -f "helm/tenant-website/values-${user}.yaml" \
    --namespace "${user}" --create-namespace \
    --set image.repository="${IMAGE_REPO}" \
    --set image.tag="${IMAGE_TAG}" \
    --atomic --timeout 3m --wait
done

echo "==> Done. Verify with:"
for user in user1 user2 user3; do
  echo "   kubectl get all -n ${user}"
done
