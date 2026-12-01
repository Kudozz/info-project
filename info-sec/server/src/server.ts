// server/src/server.ts

import mongoose from "mongoose";
import { createApp } from "./app";
import { config } from "./config";

async function main() {
  await mongoose.connect(config.mongoUri);
  // Make sure the unique + multikey indexes exist before serving traffic.
  await mongoose.connection.syncIndexes();
  createApp().listen(config.port, () => {
    console.log(`API listening on :${config.port}`);
  });
}

main().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});