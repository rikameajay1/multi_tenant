# Observability: Prometheus + Grafana

The tenant Helm chart already emits Prometheus metrics (`/metrics` on each pod) and
ships a `ServiceMonitor` per tenant. To collect and visualize them, install the
kube-prometheus-stack (Prometheus Operator + Prometheus + Grafana + node exporters).

## 1. Install the stack

```bash
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
helm repo update

helm install prometheus prometheus-community/kube-prometheus-stack \
  -n monitoring --create-namespace \
  -f k8s/monitoring/values-kube-prometheus-stack.yaml
```

The `release: prometheus` label on each tenant `ServiceMonitor` matches the
operator's default `serviceMonitorSelector`, so tenant metrics are scraped
automatically with no extra config.

## 2. Access Grafana

```bash
kubectl -n monitoring get secret prometheus-grafana \
  -o jsonpath='{.data.admin-password}' | base64 -d ; echo
kubectl -n monitoring port-forward svc/prometheus-grafana 3000:80
# open http://localhost:3000  (user: admin)
```

## 3. Useful dashboards

Import these community dashboard IDs in Grafana (Dashboards -> Import):

- **315**  – Kubernetes cluster monitoring
- **6417** – Kubernetes pods
- **11074** – Node exporter full

## 4. Useful PromQL for tenant websites

Per-tenant request rate:

```promql
sum(rate(http_requests_total[1m])) by (tenant)
```

Per-tenant p95 latency:

```promql
histogram_quantile(0.95, sum(rate(http_request_duration_seconds_bucket[5m])) by (le, tenant))
```

CPU usage vs. HPA target (drives autoscaling):

```promql
sum(rate(container_cpu_usage_seconds_total{namespace=~"user.*"}[2m])) by (namespace)
```

Current replicas per tenant (watch this climb during a load test):

```promql
kube_deployment_status_replicas{namespace=~"user.*"}
```
