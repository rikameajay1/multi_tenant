import express from "express";
import { Kafka, logLevel } from "kafkajs";
import client from "prom-client";

// ----------------------------------------------------------------------------
// Configuration (all via env so the same image works for every tenant)
// ----------------------------------------------------------------------------
const PORT = process.env.PORT || 8080;
const TENANT = process.env.TENANT || "unknown";
const WEBSITE_NAME = process.env.WEBSITE_NAME || `${TENANT}-site`;
const APP_VERSION = process.env.APP_VERSION || "1.0.0";
const KAFKA_BROKERS = (process.env.KAFKA_BROKERS || "").split(",").filter(Boolean);
const KAFKA_TOPIC = process.env.KAFKA_TOPIC || "website-events";
const KAFKA_ENABLED = KAFKA_BROKERS.length > 0;

// ----------------------------------------------------------------------------
// Prometheus metrics
// ----------------------------------------------------------------------------
const register = new client.Registry();
client.collectDefaultMetrics({ register, labels: { tenant: TENANT } });

const httpRequests = new client.Counter({
  name: "http_requests_total",
  help: "Total HTTP requests",
  labelNames: ["method", "route", "status", "tenant"],
  registers: [register],
});

const httpDuration = new client.Histogram({
  name: "http_request_duration_seconds",
  help: "HTTP request duration in seconds",
  labelNames: ["method", "route", "tenant"],
  registers: [register],
});

// ----------------------------------------------------------------------------
// Kafka producer  (publishes a WebsiteCreated event when the app boots)
// ----------------------------------------------------------------------------
let producer = null;

async function initKafka() {
  if (!KAFKA_ENABLED) {
    console.log("[kafka] no brokers configured, skipping producer init");
    return;
  }
  const kafka = new Kafka({
    clientId: `${TENANT}-web-app`,
    brokers: KAFKA_BROKERS,
    logLevel: logLevel.ERROR,
    retry: { retries: 5 },
  });
  producer = kafka.producer();
  await producer.connect();
  console.log(`[kafka] producer connected to ${KAFKA_BROKERS.join(",")}`);
}

async function publishWebsiteCreated() {
  const event = {
    eventType: "WebsiteCreated",
    tenant: TENANT,
    website: WEBSITE_NAME,
    version: APP_VERSION,
    timestamp: new Date().toISOString(),
  };

  if (!producer) {
    console.log("[kafka] producer unavailable, event logged only:", JSON.stringify(event));
    return;
  }

  await producer.send({
    topic: KAFKA_TOPIC,
    messages: [{ key: TENANT, value: JSON.stringify(event) }],
  });
  console.log("[kafka] published WebsiteCreated:", JSON.stringify(event));
}

// ----------------------------------------------------------------------------
// Express app
// ----------------------------------------------------------------------------
const app = express();

app.use((req, res, next) => {
  const end = httpDuration.startTimer({ method: req.method, route: req.path, tenant: TENANT });
  res.on("finish", () => {
    httpRequests.inc({ method: req.method, route: req.path, status: res.statusCode, tenant: TENANT });
    end();
  });
  next();
});

app.get("/", (req, res) => {
  res.send(`<!doctype html>
<html>
  <head><title>${WEBSITE_NAME}</title></head>
  <body style="font-family: sans-serif; text-align:center; margin-top:10%;">
    <h1>Welcome to ${WEBSITE_NAME}</h1>
    <p>Tenant: <strong>${TENANT}</strong></p>
    <p>Version: <strong>${APP_VERSION}</strong></p>
    <p>Served by pod: <strong>${process.env.HOSTNAME || "local"}</strong></p>
  </body>
</html>`);
});

// Liveness: process is up and the event loop responds.
app.get("/healthz", (req, res) => res.status(200).json({ status: "alive", tenant: TENANT }));

// Readiness: ready to serve traffic.
app.get("/readyz", (req, res) => res.status(200).json({ status: "ready", tenant: TENANT }));

// Prometheus scrape endpoint.
app.get("/metrics", async (req, res) => {
  res.set("Content-Type", register.contentType);
  res.end(await register.metrics());
});

// CPU burn endpoint to demonstrate HPA autoscaling under load.
app.get("/load", (req, res) => {
  const ms = Math.min(parseInt(req.query.ms || "200", 10), 5000);
  const end = Date.now() + ms;
  while (Date.now() < end) {
    Math.sqrt(Math.random() * Math.random());
  }
  res.json({ burnedMs: ms, tenant: TENANT });
});

// ----------------------------------------------------------------------------
// Boot
// ----------------------------------------------------------------------------
const server = app.listen(PORT, async () => {
  console.log(`[web] ${WEBSITE_NAME} (tenant=${TENANT}) listening on :${PORT}`);
  try {
    await initKafka();
    await publishWebsiteCreated();
  } catch (err) {
    // Kafka issues must not crash the web server.
    console.error("[kafka] error during init/publish:", err.message);
  }
});

async function shutdown(signal) {
  console.log(`[web] received ${signal}, shutting down`);
  server.close();
  if (producer) await producer.disconnect().catch(() => {});
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
