// server/src/authHash.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { getDummyHash, hashAuthKey, verifyAuthKey } from "./authHash";

test("correct authKey verifies, wrong one does not", async () => {
  const stored = await hashAuthKey("k".repeat(43) + "=");
  assert.equal(await verifyAuthKey("k".repeat(43) + "=", stored), true);
  assert.equal(await verifyAuthKey("j".repeat(43) + "=", stored), false);
});

test("same input hashes differently each time (random salt)", async () => {
  const a = await hashAuthKey("same");
  const b = await hashAuthKey("same");
  assert.notEqual(a, b);
});

test("stored hash has the expected format and hides the input", async () => {
  const stored = await hashAuthKey("super-secret-auth-key");
  assert.match(stored, /^scrypt\$v1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
  assert.ok(!stored.includes("super-secret-auth-key"));
});

test("malformed stored values are rejected, not thrown", async () => {
  assert.equal(await verifyAuthKey("x", "garbage"), false);
  assert.equal(await verifyAuthKey("x", "bcrypt$v1$a$b"), false);
});

test("dummy hash is well-formed and never matches a real key", async () => {
  const d = await getDummyHash();
  assert.equal(await verifyAuthKey("anything", d), false);
  assert.equal(d, await getDummyHash()); // cached
});