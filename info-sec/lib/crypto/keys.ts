// info-sec\lib\crypto\keys.ts
import { randomBytes, toBase64, fromBase64, utf8 } from "./encoding";

/**
 * KEY HIERARCHY
 *
 *   password + salt
 *        │  PBKDF2-HMAC-SHA256 (600k iterations)
 *        ▼
 *   master secret (256 bit, never leaves the browser)
 *        │  HKDF-SHA256, one distinct "info" label per purpose
 *        ├──▶ encKey    AES-256-GCM key   → encrypts journal entries
 *        ├──▶ searchKey HMAC-SHA256 key   → produces keyword search tokens
 *        └──▶ authKey   256-bit value     → sent to the server as the "password"
 *
 * Why split? Domain separation. The server learns authKey (to log you in)
 * but HKDF is one-way, so it can't recover the master secret, encKey or
 * searchKey. A compromised server therefore can neither decrypt entries
 * nor forge/guess search tokens from what it stores.
 *
 * encKey and searchKey are created NON-EXTRACTABLE: even XSS code running
 * in the page can use them but cannot read the raw key bytes.
 */

export const KDF_ITERATIONS = 600_000; // OWASP 2023 guidance for PBKDF2-SHA256
export const SALT_BYTES = 16;

const INFO_ENC = "journal-sse/v1/enc";
const INFO_SEARCH = "journal-sse/v1/search";
const INFO_AUTH = "journal-sse/v1/auth";

export interface DerivedKeys {
  encKey: CryptoKey; // AES-GCM
  searchKey: CryptoKey; // HMAC-SHA256
  authKey: string; // base64, safe to send to the server
}

/** Fresh random salt (base64). Generated once at signup, stored server-side. */
export function generateSalt(): string {
  return toBase64(randomBytes(SALT_BYTES));
}

function hkdfParams(info: string): HkdfParams {
  return {
    name: "HKDF",
    hash: "SHA-256",
    // The input is already uniformly random (PBKDF2 output), so a fixed
    // all-zero salt is fine here (RFC 5869 §3.1).
    salt: new Uint8Array(32) as BufferSource,
    info: utf8(info) as BufferSource,
  };
}

export async function deriveKeys(
  password: string,
  saltB64: string,
  iterations: number = KDF_ITERATIONS,
): Promise<DerivedKeys> {
  const subtle = crypto.subtle;

  // 1. Password -> master secret
  const pwKey = await subtle.importKey(
    "raw",
    utf8(password.normalize("NFKC")) as BufferSource,
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const masterBits = await subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: fromBase64(saltB64) as BufferSource,
      iterations,
    },
    pwKey,
    256,
  );

  // 2. Master secret -> purpose-specific keys
  const master = await subtle.importKey("raw", masterBits, "HKDF", false, [
    "deriveKey",
    "deriveBits",
  ]);

  const encKey = await subtle.deriveKey(
    hkdfParams(INFO_ENC),
    master,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );

  const searchKey = await subtle.deriveKey(
    hkdfParams(INFO_SEARCH),
    master,
    { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    ["sign"],
  );

  const authBits = await subtle.deriveBits(hkdfParams(INFO_AUTH), master, 256);

  return {
    encKey,
    searchKey,
    authKey: toBase64(new Uint8Array(authBits)),
  };
}