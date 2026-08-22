#!/usr/bin/env bash
# One-time local cluster bootstrap: ingress-nginx, cert-manager, metrics-server,
# ClusterIssuers, and (optionally) the Prometheus/Grafana stack.
#
# Prereqs: a running Kubernetes cluster (kind / minikube / Docker Desktop) and helm.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "==> Installing ingress-nginx"
helm repo add ingress-nginx https://kubernetes.github.io/ingress-nginx >/dev/null 2>&1 || true
helm repo update >/dev/null
helm upgrade --install ingress-nginx ingress-nginx/ingress-nginx \
  -n ingress-nginx --create-namespace \
  --set controller.ingressClassResource.default=true

echo "==> Labeling ingress-nginx namespace (used by tenant NetworkPolicies)"
kubectl label namespace ingress-nginx kubernetes.io/metadata.name=ingress-nginx --overwrite

echo "==> Installing cert-manager"
helm repo add jetstack https://charts.jetstack.io >/dev/null 2>&1 || true
helm repo update >/dev/null
helm upgrade --install cert-manager jetstack/cert-manager \
  -n cert-manager --create-namespace --set crds.enabled=true

echo "==> Waiting for cert-manager webhook to be ready"
kubectl -n cert-manager rollout status deploy/cert-manager-webhook --timeout=180s

echo "==> Installing metrics-server (required for HPA)"
helm repo add metrics-server https://kubernetes-sigs.github.io/metrics-server/ >/dev/null 2>&1 || true
helm repo update >/dev/null
# --kubelet-insecure-tls is needed on most local clusters (self-signed kubelet certs).
helm upgrade --install metrics-server metrics-server/metrics-server \
  -n kube-system --set "args={--kubelet-insecure-tls}"

echo "==> Applying ClusterIssuers"
kubectl apply -f k8s/cluster-issuer.yaml

echo "==> Deploying single-node Kafka into the cluster"
kubectl apply -f kafka/kafka-k8s.yaml

cat <<'EOF'

Cluster bootstrap complete.

Next:
  scripts/deploy-all.sh          # deploy user1, user2, user3
  helm install prometheus ...    # see k8s/monitoring/README.md for observability

For local clusters, prefer the self-signed issuer:
  set ingress.tls.clusterIssuer=selfsigned in the per-user values files.
EOF
