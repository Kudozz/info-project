// info-sec\lib\api.ts
//
// Real data layer. Plaintext exists only in this file's callers (the browser);
// the server receives EncryptedEntry fields + HMAC index tokens, nothing else.

import {
  buildIndexTokens,
  decryptEntry,
  encryptEntry,
  queryTokens,
  type DerivedKeys,
} from "@/lib/crypto";
import { apiFetch } from "./http";

/** What the server stores for an entry (used by the Server View). */
export interface ServerRecord {
  iv: string;
  ciphertext: string;
  tokens: string[];
}

export interface JournalEntry {
  id: string;
  title: string;
  body: string;
  createdAt: string; // ISO, from the decrypted plaintext
  updatedAt: string; // ISO, server metadata
  server: ServerRecord;
}

export interface Ctx {
  token: string;
  keys: DerivedKeys;
}

interface WireEntry extends ServerRecord {
  id: string;
  version: 1;
  updatedAt: string;
}

/** The first non-empty line of the entry becomes its title. */
export function titleFrom(body: string): string {
  const first = body.split("\n").find((l) => l.trim().length > 0);
  return first ? first.trim().slice(0, 80) : "Untitled entry";
}

export async function listEntries(ctx: Ctx): Promise<JournalEntry[]> {
  const { entries } = await apiFetch<{ entries: WireEntry[] }>("/api/entries", {
    token: ctx.token,
  });
  const out = await Promise.all(
    entries.map(async (w): Promise<JournalEntry | null> => {
      try {
        const p = await decryptEntry(ctx.keys.encKey, {
          id: w.id,
          iv: w.iv,
          ciphertext: w.ciphertext,
          version: 1,
        });
        return {
          id: w.id,
          title: p.title,
          body: p.body,
          createdAt: p.createdAt,
          updatedAt: w.updatedAt,
          server: { iv: w.iv, ciphertext: w.ciphertext, tokens: w.tokens },
        };
      } catch {
        // Wrong key or tampered ciphertext/id: GCM authentication failed.
        console.warn("Skipping entry that failed authentication:", w.id);
        return null;
      }
    }),
  );
  return out.filter((e): e is JournalEntry => e !== null);
}

export async function saveEntry(
  ctx: Ctx,
  input: { id: string; body: string; createdAt: string },
): Promise<JournalEntry> {
  const title = titleFrom(input.body);
  const enc = await encryptEntry(
    ctx.keys.encKey,
    { title, body: input.body, createdAt: input.createdAt },
    input.id,
  );
  // The body already contains the title line, so indexing the body covers both.
  const tokens = await buildIndexTokens(ctx.keys.searchKey, input.body);
  const { updatedAt } = await apiFetch<{ updatedAt: string }>(`/api/entries/${input.id}`, {
    method: "PUT",
    token: ctx.token,
    body: { iv: enc.iv, ciphertext: enc.ciphertext, version: 1, tokens },
  });
  return {
    id: input.id,
    title,
    body: input.body,
    createdAt: input.createdAt,
    updatedAt,
    server: { iv: enc.iv, ciphertext: enc.ciphertext, tokens },
  };
}

export async function deleteEntry(ctx: Ctx, id: string): Promise<void> {
  await apiFetch(`/api/entries/${id}`, { method: "DELETE", token: ctx.token });
}

/**
 * Blind search. Returns the tokens too, because the Server View animates
 * exactly what was sent. `tokens` is empty when every term was a stopword
 * or too short to be indexed (nothing is sent in that case).
 */
export async function searchEntries(
  ctx: Ctx,
  query: string,
): Promise<{ tokens: string[]; matches: string[] }> {
  const tokens = await queryTokens(ctx.keys.searchKey, query);
  if (tokens.length === 0) return { tokens, matches: [] };
  const { matches } = await apiFetch<{ matches: string[] }>("/api/entries/search", {
    method: "POST",
    token: ctx.token,
    body: { tokens },
  });
  return { tokens, matches };
}