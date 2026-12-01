// server/src/authHash.ts
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

/**
 * The client never sends the password: it sends `authKey`, a 256-bit value
 * derived in the browser (PBKDF2 -> HKDF). The server still hashes it with
 * scrypt before storing, as defense in depth: a leaked database then yields
 * only slow-to-attack hashes of a value that is itself useless for decrypting
 * entries or forging search tokens.
 */

const N = 2 ** 15;
const R = 8;
const P = 1;
const KEYLEN = 32;
const MAXMEM = 64 * 1024 * 1024; // must exceed 128 * N * R (= 32 MiB)

function scryptAsync(secret: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(secret, salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

/** Format: scrypt$v1$<salt b64>$<hash b64> */
export async function hashAuthKey(authKey: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scryptAsync(authKey, salt);
  return `scrypt$v1$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyAuthKey(
  authKey: string,
  stored: string,
): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "scrypt" || parts[1] !== "v1") {
    return false;
  }
  const salt = Buffer.from(parts[2], "base64");
  const expected = Buffer.from(parts[3], "base64");
  const actual = await scryptAsync(authKey, salt);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * A valid-looking hash of a random value. Used when the email is unknown so
 * the server still performs one scrypt computation, keeping login timing the
 * same whether or not the account exists (no user enumeration via timing).
 */
let dummy: Promise<string> | undefined;
export function getDummyHash(): Promise<string> {
  dummy ??= hashAuthKey(randomBytes(32).toString("base64"));
  return dummy;
}