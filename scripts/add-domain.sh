#!/usr/bin/env bash
# Dynamic domain mapping: attach a new custom domain to an existing tenant
# WITHOUT redeploying the cluster. This only patches the tenant's Ingress + TLS
# host, which the ingress controller and cert-manager pick up within seconds.
#
# Usage:
#   scripts/add-domain.sh <user> <domain>
# Example:
#   scripts/add-domain.sh user1 shop.customer.com
set -euo pipefail
cd "$(dirname "$0")/.."

USER="${1:?usage: add-domain.sh <user> <domain>}"
DOMAIN="${2:?usage: add-domain.sh <user> <domain>}"

echo "==> Mapping ${DOMAIN} -> ${USER}"
helm upgrade "${USER}" helm/tenant-website \
  -f "helm/tenant-website/values-${USER}.yaml" \
  --namespace "${USER}" \
  --reuse-values \
  --set ingress.host="${DOMAIN}"

echo "==> Ingress now serving:"
kubectl get ingress -n "${USER}"
echo
echo "Point your DNS (or /etc/hosts for a local demo) at the ingress controller IP:"
echo "  <INGRESS_IP>  ${DOMAIN}"
