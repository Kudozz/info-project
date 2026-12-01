// info-sec\lib\crypto\keys.ts
import { toHex, utf8 } from "./encoding";

/**
 * SEARCH TOKENS (the "SSE" part)
 *
 *   token(word) = HMAC-SHA256(searchKey, normalize(word))   → 64 hex chars
 *
 * Deterministic: the same word under the same key always gives the same
 * token, so the server can match an indexed token against a query token
 * with a plain equality lookup, without ever seeing the word.
 *
 * Security notes (for the threat model / report):
 *  - Keyed PRF: without searchKey the server cannot compute or invert tokens,
 *    so it cannot run a dictionary attack offline. (Plain SHA-256(word) would
 *    be trivially brute-forceable: that is why we use HMAC, not a bare hash.)
 *  - Per-user keys: the same word yields different tokens for different users.
 *  - Inherent leakage of deterministic tokens: SEARCH PATTERN (repeat queries
 *    are linkable) and ACCESS PATTERN (which entries match). Phase 5 attacks
 *    and mitigates exactly this.
 */

const MIN_WORD_LENGTH = 2;

const STOPWORDS = new Set(
  (
    "a an and are as at be but by for from had has have he her his i if in " +
    "into is it its me my of on or our she so that the their them then there " +
    "these they this to was we were what when which who will with you your"
  ).split(" "),
);

/** Canonical form of a keyword: NFKC, lowercase, apostrophes removed. */
export function normalizeWord(word: string): string {
  return word
    .normalize("NFKC")
    .toLowerCase()
    .replace(/['\u2019]/g, "");
}

function isIndexable(word: string): boolean {
  return word.length >= MIN_WORD_LENGTH && !STOPWORDS.has(word);
}

/** Split free text into unique, normalized, indexable keywords. */
export function tokenize(text: string): string[] {
  const words = normalizeWord(text).match(/[\p{L}\p{N}]+/gu) ?? [];
  return [...new Set(words.filter(isIndexable))];
}

/** HMAC-SHA256 of one already-normalized word, as lowercase hex. */
export async function hmacToken(
  searchKey: CryptoKey,
  normalizedWord: string,
): Promise<string> {
  const mac = await crypto.subtle.sign(
    "HMAC",
    searchKey,
    utf8(normalizedWord) as BufferSource,
  );
  return toHex(new Uint8Array(mac));
}

/**
 * Index tokens for one entry (called at write time).
 * Returned SORTED so the upload order doesn't leak word order in the entry.
 */
export async function buildIndexTokens(
  searchKey: CryptoKey,
  text: string,
): Promise<string[]> {
  const tokens = await Promise.all(
    tokenize(text).map((w) => hmacToken(searchKey, w)),
  );
  return tokens.sort();
}

/**
 * Query tokens (called at search time). A single keyword yields one token;
 * multiple words yield several (the server can intersect results later).
 * Returns [] if every term is a stopword / too short.
 */
export async function queryTokens(
  searchKey: CryptoKey,
  query: string,
): Promise<string[]> {
  return Promise.all(tokenize(query).map((w) => hmacToken(searchKey, w)));
}