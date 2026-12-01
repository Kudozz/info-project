// server/src/routes/entries.ts
import { Router, type NextFunction, type Request, type Response } from "express";
import { Types } from "mongoose";
import { entryIdSchema, searchSchema, upsertSchema } from "../entrySchemas";
import { Entry, type IEntry } from "../models/Entry";

/**
 * Mounted behind requireAuth (see app.ts). Every query is scoped to the
 * logged-in user's id, so one user can never read, search or overwrite
 * another user's entries.
 */
export const entriesRouter = Router();

/** Express 4 doesn't catch rejected promises; forward them to the error handler. */
const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

const owner = (req: Request) => new Types.ObjectId(req.userId);

const toDto = (d: IEntry) => ({
  id: d.entryId,
  iv: d.iv,
  ciphertext: d.ciphertext,
  version: d.version,
  tokens: d.tokens,
  updatedAt: d.updatedAt.toISOString(),
});

// List everything the server holds for this user (ciphertext + index tokens).
entriesRouter.get(
  "/",
  wrap(async (req, res) => {
    const docs = await Entry.find({ owner: owner(req) }).sort({ updatedAt: -1 }).lean();
    return res.json({ entries: docs.map(toDto) });
  }),
);

// Blind search: the client sends HMAC tokens, the server does set membership.
// Multiple tokens are an AND. The server never sees the keyword itself.
entriesRouter.post(
  "/search",
  wrap(async (req, res) => {
    const parsed = searchSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid request" });
    const docs = await Entry.find({
      owner: owner(req),
      tokens: { $all: parsed.data.tokens },
    })
      .select("entryId")
      .lean();
    return res.json({ matches: docs.map((d) => d.entryId) });
  }),
);

// Create or replace one entry (idempotent, safe to retry).
entriesRouter.put(
  "/:id",
  wrap(async (req, res) => {
    const id = entryIdSchema.safeParse(req.params.id);
    const body = upsertSchema.safeParse(req.body);
    if (!id.success || !body.success) {
      return res.status(400).json({ error: "Invalid request" });
    }
    const doc = await Entry.findOneAndUpdate(
      { owner: owner(req), entryId: id.data },
      { $set: body.data },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
    if (!doc) throw new Error("Upsert returned no document");
    return res.json({ id: id.data, updatedAt: doc.updatedAt.toISOString() });
  }),
);

entriesRouter.delete(
  "/:id",
  wrap(async (req, res) => {
    const id = entryIdSchema.safeParse(req.params.id);
    if (!id.success) return res.status(400).json({ error: "Invalid request" });
    await Entry.deleteOne({ owner: owner(req), entryId: id.data });
    return res.json({ ok: true });
  }),
);