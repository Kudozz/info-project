// server/src/entrySchemas.ts
import { z } from "zod";

const b64Chars = /^[A-Za-z0-9+/]+={0,2}$/;

/** A search/index token: HMAC-SHA256 as 64 lowercase hex chars. */
const token = z.string().regex(/^[0-9a-f]{64}$/);

export const entryIdSchema = z.string().uuid();

export const upsertSchema = z.object({
  iv: z
    .string()
    .regex(b64Chars)
    .refine((s) => Buffer.from(s, "base64").length === 12, {
      message: "iv must be base64 of exactly 12 bytes",
    }),
  // >= 16 bytes of GCM tag; the cap keeps body + tokens under the 1 MB JSON limit.
  ciphertext: z.string().regex(b64Chars).min(24).max(700_000),
  version: z.literal(1),
  tokens: z
    .array(token)
    .max(2000)
    .refine((a) => new Set(a).size === a.length, {
      message: "tokens must be unique",
    }),
});

export const searchSchema = z.object({
  tokens: z.array(token).min(1).max(10),
});