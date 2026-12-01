// info-sec\lib\crypto\index.ts

// Client-side only. Import from "@/lib/crypto" inside "use client" components.
export { generateSalt, deriveKeys, KDF_ITERATIONS } from "./keys";
export type { DerivedKeys } from "./keys";
export { encryptEntry, decryptEntry } from "./entry";
export type { EntryPlaintext, EncryptedEntry } from "./entry";
export {
  tokenize,
  normalizeWord,
  hmacToken,
  buildIndexTokens,
  queryTokens,
} from "./tokens";