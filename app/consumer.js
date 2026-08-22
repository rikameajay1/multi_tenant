import { Kafka, logLevel } from "kafkajs";

// Standalone consumer used to VERIFY that WebsiteCreated events are published.
// Run locally:  KAFKA_BROKERS=localhost:9092 npm run consumer
const KAFKA_BROKERS = (process.env.KAFKA_BROKERS || "localhost:9092").split(",").filter(Boolean);
const KAFKA_TOPIC = process.env.KAFKA_TOPIC || "website-events";
const GROUP_ID = process.env.KAFKA_GROUP_ID || "website-events-verifier";

const kafka = new Kafka({
  clientId: "website-events-consumer",
  brokers: KAFKA_BROKERS,
  logLevel: logLevel.ERROR,
});

const consumer = kafka.consumer({ groupId: GROUP_ID });

async function run() {
  await consumer.connect();
  await consumer.subscribe({ topic: KAFKA_TOPIC, fromBeginning: true });
  console.log(`[consumer] listening on topic "${KAFKA_TOPIC}" via ${KAFKA_BROKERS.join(",")}`);

  await consumer.run({
    eachMessage: async ({ message }) => {
      const value = message.value ? message.value.toString() : "";
      console.log(`[consumer] key=${message.key} value=${value}`);
    },
  });
}

run().catch((err) => {
  console.error("[consumer] fatal:", err);
  process.exit(1);
});

process.on("SIGINT", async () => {
  await consumer.disconnect().catch(() => {});
  process.exit(0);
});
