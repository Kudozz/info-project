// server/src/entrySchemas.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { entryIdSchema, searchSchema, upsertSchema } from "./entrySchemas";

const tok = (c: string) => c.repeat(64);
const good = {
  iv: Buffer.alloc(12).toString("base64"),
  ciphertext: Buffer.alloc(40).toString("base64"),
  version: 1,
  tokens: [tok("a"), tok("b")],
};

test("a well-formed upsert passes", () => {
  assert.equal(upsertSchema.safeParse(good).success, true);
});

test("wrong IV length is rejected", () => {
  const iv = Buffer.alloc(16).toString("base64");
  assert.equal(upsertSchema.safeParse({ ...good, iv }).success, false);
});

test("tokens must be 64 lowercase hex chars", () => {
  for (const bad of ["abc", "A".repeat(64), "g".repeat(64), "a".repeat(63)]) {
    assert.equal(upsertSchema.safeParse({ ...good, tokens: [bad] }).success, false);
  }
});

test("duplicate tokens and unknown versions are rejected", () => {
  assert.equal(upsertSchema.safeParse({ ...good, tokens: [tok("a"), tok("a")] }).success, false);
  assert.equal(upsertSchema.safeParse({ ...good, version: 2 }).success, false);
});

test("search needs between 1 and 10 tokens", () => {
  assert.equal(searchSchema.safeParse({ tokens: [] }).success, false);
  assert.equal(searchSchema.safeParse({ tokens: [tok("c")] }).success, true);
  assert.equal(
    searchSchema.safeParse({ tokens: Array.from({ length: 11 }, (_, i) => tok(i.toString(16))) }).success,
    false,
  );
});

test("entry ids must be UUIDs", () => {
  assert.equal(entryIdSchema.safeParse("not-a-uuid").success, false);
  assert.equal(entryIdSchema.safeParse(crypto.randomUUID()).success, true);
});