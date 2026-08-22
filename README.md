# Multi-Tenant Website Hosting Platform

A simple DevOps setup for a multi-tenant website hosting platform on Kubernetes.
Three user websites run in isolated namespaces (`user1`, `user2`, `user3`), each
with TLS ingress, health probes, autoscaling, resource quotas, network policies,
and a CI/CD pipeline that builds, deploys, rolls back on failure, and emits
Kafka deployment events.

The sample web app is a small Node.js (Express) service. The same image serves
every tenant; behaviour is driven entirely by environment variables.

## Repository layout

```
app/                      Node.js sample web app (+ Kafka producer, /metrics, /load)
  server.js               web server, health probes, event publish on boot
  consumer.js             Kafka consumer to verify WebsiteCreated events
  Dockerfile              multi-stage, non-root image
helm/tenant-website/      Helm chart deploying one tenant into its own namespace
  templates/              deployment, service, ingress(TLS), hpa, quota, pdb, netpol, servicemonitor
  values.yaml             defaults
  values-user1|2|3.yaml   per-tenant overrides (namespace + domain)
k8s/
  cluster-issuer.yaml     cert-manager ClusterIssuers (staging / prod / selfsigned)
  monitoring/             Prometheus + Grafana install notes and values
kafka/
  docker-compose.yaml     single-node Kafka (KRaft) + kafka-ui for local demo
  kafka-k8s.yaml          single-node Kafka for in-cluster use
scripts/
  setup-cluster.sh        install ingress-nginx, cert-manager, metrics-server, issuers, kafka
  deploy-all.sh           deploy user1/2/3
  add-domain.sh           dynamic domain mapping (no cluster redeploy)
  load-test.sh            generate load to demonstrate HPA
  publish-event.js        CI/CD Kafka notification producer
.github/workflows/
  ci-cd.yaml              build -> push -> deploy per user -> rollback on fail -> Kafka event
```

## Prerequisites

- A Kubernetes cluster (kind, minikube, or Docker Desktop)
- `kubectl`, `helm` v3, `docker`
- `node` 20+ (only if running the app/consumer locally)

## Quick start

```bash
# 1. Bootstrap the cluster (ingress, cert-manager, metrics-server, issuers, kafka)
scripts/setup-cluster.sh

# 2. Build and push the app image (or let CI do it). For a local cluster you can
#    load a locally built image instead of pushing to a registry.
docker build -t ghcr.io/your-org/tenant-web-app:latest ./app

# 3. Deploy all three tenants
scripts/deploy-all.sh ghcr.io/your-org/tenant-web-app latest

# 4. Verify (deliverable: kubectl get all per namespace)
kubectl get all -n user1
kubectl get all -n user2
kubectl get all -n user3
```

> On a local cluster, set `ingress.tls.clusterIssuer=selfsigned` in the
> `values-userN.yaml` files, since Let's Encrypt HTTP-01 challenges can't be
> solved without a public DNS name.

---

## 1. Multi-tenant deployment & dynamic domain mapping

Each tenant is a separate Helm release in its own namespace, giving isolation
for network policies, resource quotas, and RBAC. The chart renders per tenant:

- **Deployment** with liveness (`/healthz`) and readiness (`/readyz`) probes,
  CPU/memory **requests and limits**, and a hardened `securityContext`
  (non-root, read-only root filesystem, dropped capabilities).
- **Service** (ClusterIP) + **Ingress** with **TLS** issued automatically by
  cert-manager via the `cert-manager.io/cluster-issuer` annotation.
- **NetworkPolicy** allowing ingress only from the `ingress-nginx` namespace and
  egress only for DNS + Kafka.

### Proof of access

```bash
# Get the ingress controller IP
kubectl -n ingress-nginx get svc ingress-nginx-controller

# Map hosts locally for the demo (replace <INGRESS_IP>)
echo "<INGRESS_IP> user1.example.com user2.example.com user3.example.com" | sudo tee -a /etc/hosts

# Access each site (‑k because staging/self-signed certs are untrusted)
curl -k https://user1.example.com
curl -k https://user2.example.com
curl -k https://user3.example.com
```

### Dynamic domain mapping approach

Domains are **data, not deployments**. Each tenant's hostname lives in its Helm
values (`ingress.host`, or derived as `<tenant>.<domainSuffix>`). Adding or
changing a custom domain only patches that tenant's `Ingress` object:

```bash
scripts/add-domain.sh user1 shop.customer.com
```

Under the hood this runs `helm upgrade --reuse-values --set ingress.host=...`,
which updates a single Ingress resource. The ingress controller reloads its
routing within seconds and cert-manager requests a certificate for the new host
automatically. No pods are restarted and nothing about the cluster is
redeployed. New tenants are onboarded the same way: a new values file and one
`helm install`, with no change to existing tenants.

---

## 2. CI/CD pipeline with rollback & event trigger

`.github/workflows/ci-cd.yaml` runs on pushes to `main`/`develop`
(multi-branch) and via manual dispatch:

1. **build** – builds the Docker image from `app/` and pushes it to GHCR tagged
   `<branch>-<sha>` and `latest`.
2. **deploy** – a matrix over `user1`, `user2`, `user3` (multi-user). Each runs
   `helm upgrade --install --atomic --wait`. The `--atomic` flag **automatically
   rolls back** to the last good revision if the release fails or times out.
3. **rollback** – an explicit `helm rollback` safety net that runs only if the
   deploy step failed (demonstrates the rollback deliverable clearly in logs).
4. **notify** – on success, publishes a `WebsiteDeployed` event to Kafka via
   `scripts/publish-event.js`.

Required repo secrets:

- `KUBE_CONFIG` – base64-encoded kubeconfig for the target cluster
- `KAFKA_BROKERS` – reachable broker list for the notification step (optional;
  the notify step no-ops if unset)

Manual rollback at any time:

```bash
helm history user1 -n user1
helm rollback user1 <REVISION> -n user1
```

---

## 3. Scaling, resource optimization & observability

- **HPA** per tenant scales on CPU (60%) and memory (70%), `minReplicas: 2`,
  `maxReplicas: 6`. Requires metrics-server (installed by `setup-cluster.sh`).
- **ResourceQuota** per namespace caps each user's total CPU/memory/pods so one
  tenant can't starve the others.
- **PodDisruptionBudget** (`minAvailable: 1`) keeps each site up during node
  drains and rolling updates.

### Demonstrate autoscaling under load

```bash
# terminal 1
kubectl get hpa -n user1 -w

# terminal 2
kubectl -n user1 port-forward svc/user1-web 8080:80 &
scripts/load-test.sh user1 http://localhost:8080 50 180
```

Watch `REPLICAS` climb from 2 toward 6 as CPU passes the target, then scale back
down after the load stops.

### Observability

The app exposes Prometheus metrics at `/metrics` and the chart ships a
`ServiceMonitor` per tenant. Install Prometheus + Grafana and import dashboards
per `k8s/monitoring/README.md`. Useful queries (request rate, p95 latency, CPU,
replica count) are listed there.

### Scaling strategy notes

Requests are set low enough for tight bin-packing but high enough that the HPA
reacts before latency degrades; limits cap burst so a noisy tenant is contained.
The namespace quota is the hard ceiling, the HPA `maxReplicas` is the soft
ceiling, and the PDB protects availability during voluntary disruptions. These
three together give predictable per-tenant capacity.

---

## 4. Kafka event-driven pipeline

Single-node Kafka (KRaft mode, no ZooKeeper).

### Local demo

```bash
# Start Kafka + web UI (http://localhost:8081)
docker compose -f kafka/docker-compose.yaml up -d

# Run the app pointed at local Kafka; it publishes WebsiteCreated on boot
cd app && npm install
KAFKA_BROKERS=localhost:9092 TENANT=user1 npm start

# In another terminal, consume to verify
cd app
KAFKA_BROKERS=localhost:9092 npm run consumer
# -> [consumer] key=user1 value={"eventType":"WebsiteCreated","tenant":"user1",...}
```

### How events flow

- On startup each website publishes a `WebsiteCreated` event to the
  `website-events` topic (tenant, website name, version, timestamp).
- The CI/CD pipeline publishes a `WebsiteDeployed` event after a successful
  deploy (see section 2), integrating notifications into automation.
- In-cluster, apply `kafka/kafka-k8s.yaml`; the broker is reachable at
  `kafka.kafka.svc.cluster.local:9092`, which is the chart's default.

---

## Deliverables checklist

| Deliverable | Where |
|---|---|
| Dockerfile | `app/Dockerfile` |
| Helm / K8s manifests | `helm/tenant-website/`, `k8s/`, `kafka/` |
| CI/CD config | `.github/workflows/ci-cd.yaml` |
| Multi-tenant deploy proof | `kubectl get all -n user1|user2|user3` |
| Dynamic domain mapping | `scripts/add-domain.sh` + section 1 |
| Rollback | `--atomic` + `helm rollback` (section 2) |
| Scaling under load | `scripts/load-test.sh` + HPA (section 3) |
| Observability | `k8s/monitoring/` |
| Kafka integration | `kafka/`, `app/consumer.js`, `scripts/publish-event.js` |

## Notes

- The web app is intentionally minimal. A Python/Flask equivalent would drop in
  the same way: same env vars, same probe paths, same chart.
- Kafka failures never crash the web server; event publishing is best-effort.
- For production, switch the ClusterIssuer to `letsencrypt-prod`, use a real
  registry, and back Kafka with a multi-node cluster.
