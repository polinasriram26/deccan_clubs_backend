const { Kafka } = require("kafkajs");
require('dotenv').config();


const kafka = new Kafka({
  clientId: process.env.KAFKA_CLIENT_ID || "deccan-clubs-api",
  brokers: process.env.KAFKA_BROKERS
    ? process.env.KAFKA_BROKERS.split(",")
    : ["localhost:9092"],
});

let producer = null;

// 🔥 THIS FUNCTION YOU'RE IMPORTING
const getProducer = async () => {
  if (!producer) {
    producer = kafka.producer();
    await producer.connect();
    console.log("✅ Kafka Producer Connected");
  }
  return producer;
};
module.exports = {
  kafka,
  getProducer,
};