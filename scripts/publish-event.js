// Standalone Kafka producer used by CI/CD to emit a deployment notification event.
// Publishes a WebsiteCreated / WebsiteDeployed event after a successful deploy.
//
// Env:
//   KAFKA_BROKERS  comma-separated brokers (required; if unset the script no-ops)
//   KAFKA_TOPIC    topic (default: website-events)
//   TENANT         tenant name (default: unknown)
//   APP_VERSION    deployed version/tag (default: unknown)
//   EVENT_TYPE     event type (default: WebsiteDeployed)
import { Kafka, logLevel } from "kafkajs";

const brokers = (process.env.KAFKA_BROKERS || "").split(",").filter(Boolean);
const topic = process.env.KAFKA_TOPIC || "website-events";
const tenant = process.env.TENANT || "unknown";
const version = process.env.APP_VERSION || "unknown";
const eventType = process.env.EVENT_TYPE || "WebsiteDeployed";

if (brokers.length === 0) {
  console.log("[ci-notify] KAFKA_BROKERS not set; skipping event publish (no-op).");
  process.exit(0);
}

const event = {
  eventType,
  tenant,
  version,
  source: "github-actions",
  timestamp: new Date().toISOString(),
};

const kafka = new Kafka({ clientId: "ci-notify", brokers, logLevel: logLevel.ERROR, retry: { retries: 5 } });
const producer = kafka.producer();

try {
  await producer.connect();
  await producer.send({ topic, messages: [{ key: tenant, value: JSON.stringify(event) }] });
  console.log("[ci-notify] published:", JSON.stringify(event));
} catch (err) {
  console.error("[ci-notify] failed to publish event:", err.message);
  process.exitCode = 1;
} finally {
  await producer.disconnect().catch(() => {});
}
