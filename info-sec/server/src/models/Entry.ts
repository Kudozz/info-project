// server/src/models/Entry.ts
import { Schema, model, type Types } from "mongoose";

/**
 * Everything the (untrusted) server stores for one journal entry.
 * Note what is ABSENT: no title, no body, no timestamps from the user's
 * plaintext. `tokens` are HMAC-SHA256 keyword tokens: opaque without the
 * user's searchKey, which never leaves the browser.
 */
export interface IEntry {
  owner: Types.ObjectId;
  entryId: string; // client-generated UUID (also bound into the AES-GCM AAD)
  iv: string; // base64, 12 bytes
  ciphertext: string; // base64, includes the 16-byte GCM tag
  version: number;
  tokens: string[]; // 64-char lowercase hex, unique per entry
  createdAt: Date;
  updatedAt: Date;
}

const entrySchema = new Schema<IEntry>(
  {
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true },
    entryId: { type: String, required: true },
    iv: { type: String, required: true },
    ciphertext: { type: String, required: true },
    version: { type: Number, required: true, default: 1 },
    tokens: { type: [String], default: [] },
  },
  { timestamps: true },
);

// One document per (user, entry id): lets PUT be an idempotent upsert.
entrySchema.index({ owner: 1, entryId: 1 }, { unique: true });
// Multikey index: makes `tokens: { $all: [...] }` an index lookup, not a scan.
entrySchema.index({ owner: 1, tokens: 1 });

export const Entry = model<IEntry>("Entry", entrySchema);