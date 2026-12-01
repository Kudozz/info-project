// server/src/config.ts
import "dotenv/config";

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable: ${name}`);
  return v;
}

const jwtSecret = required("JWT_SECRET");
if (jwtSecret.length < 32) {
  throw new Error("JWT_SECRET must be at least 32 characters long");
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  mongoUri: required("MONGODB_URI"),
  jwtSecret,
  clientOrigin: process.env.CLIENT_ORIGIN ?? "http://localhost:3000",
  /** Session lifetime. Short on purpose: keys live in browser memory anyway. */
  jwtTtlSeconds: 60 * 60,
} as const;