// info-sec\lib\crypto\entry.ts

import { fromBase64, fromUtf8, randomBytes, toBase64, utf8 } from "./encoding";

/**
 * Journal entry encryption: AES-256-GCM.
 *
 * - A fresh random 96-bit IV per encryption (never reuse an IV under one key).
 * - The entry id is bound as Additional Authenticated Data (AAD). A malicious
 *   server therefore cannot swap ciphertexts between entries: decryption
 *   under a different id fails authentication.
 * - The ENTIRE entry (title, body, timestamp) is encrypted, so the server
 *   learns nothing except ciphertext length.
 */

export interface EntryPlaintext {
  title: string;
  body: string;
  createdAt: string; // ISO timestamp
}

/** Exactly what the (untrusted) server stores for one entry. */
export interface EncryptedEntry {
  id: string;
  iv: string; // base64, 12 bytes
  ciphertext: string; // base64, includes the 16-byte GCM tag
  version: 1;
}

const IV_BYTES = 12;
const aad = (id: string) => utf8(`journal-sse/v1|${id}`) as BufferSource;

export async function encryptEntry(
  encKey: CryptoKey,
  plaintext: EntryPlaintext,
  id: string = crypto.randomUUID(),
): Promise<EncryptedEntry> {
  const iv = randomBytes(IV_BYTES);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource, additionalData: aad(id) },
    encKey,
    utf8(JSON.stringify(plaintext)) as BufferSource,
  );
  return {
    id,
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(ct)),
    version: 1,
  };
}

/** Throws (OperationError) if the key is wrong or the data/id was tampered with. */
export async function decryptEntry(
  encKey: CryptoKey,
  entry: EncryptedEntry,
): Promise<EntryPlaintext> {
  const pt = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: fromBase64(entry.iv) as BufferSource,
      additionalData: aad(entry.id),
    },
    encKey,
    fromBase64(entry.ciphertext) as BufferSource,
  );
  return JSON.parse(fromUtf8(pt)) as EntryPlaintext;
}