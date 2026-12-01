// server/src/routes/auth.ts
import { createHmac } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { config } from "../config";
import { getDummyHash, hashAuthKey, verifyAuthKey } from "../authHash";
import { requireAuth } from "../middleware/requireAuth";
import { User } from "../models/User";

export const authRouter = Router();

/** Express 4 doesn't catch rejected promises; forward them to the error handler. */
const wrap =
  (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res).catch(next);

// ---------- validation ----------

/** base64 string that decodes to exactly `bytes` bytes */
const b64 = (bytes: number) =>
  z
    .string()
    .regex(/^[A-Za-z0-9+/]+={0,2}$/)
    .refine((s) => Buffer.from(s, "base64").length === bytes, {
      message: `must be base64 of exactly ${bytes} bytes`,
    });

const email = z.string().trim().toLowerCase().email().max(254);

const signupSchema = z.object({
  email,
  name: z.string().trim().max(80).default(""),
  salt: b64(16),
  authKey: b64(32),
});

const loginSchema = z.object({ email, authKey: b64(32) });

// ---------- helpers ----------

/**
 * For unknown emails we return a deterministic fake salt instead of a 404, so
 * an attacker can't cheaply tell which emails are registered by probing
 * GET /salt. (Signup's 409 still reveals existence; acceptable trade-off for
 * this project and documented in the threat model.)
 */
function fakeSalt(addr: string): string {
  return createHmac("sha256", config.jwtSecret)
    .update(`fake-salt:${addr}`)
    .digest()
    .subarray(0, 16)
    .toString("base64");
}

const publicUser = (u: { id: string; email: string; name: string }) => ({
  id: u.id,
  email: u.email,
  name: u.name,
});

// ---------- routes ----------

authRouter.get(
  "/salt",
  wrap(async (req, res) => {
    const parsed = email.safeParse(req.query.email);
    if (!parsed.success) return res.status(400).json({ error: "Invalid email" });
    const user = await User.findOne({ email: parsed.data }).lean();
    return res.json({ salt: user?.salt ?? fakeSalt(parsed.data) });
  }),
);

authRouter.post(
  "/signup",
  wrap(async (req, res) => {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid request" });
    }
    const { email: addr, name, salt, authKey } = parsed.data;
    try {
      await User.create({
        email: addr,
        name,
        salt,
        authHash: await hashAuthKey(authKey),
      });
    } catch (err) {
      if ((err as { code?: number }).code === 11000) {
        return res.status(409).json({ error: "Email already registered" });
      }
      throw err;
    }
    return res.status(201).json({ ok: true });
  }),
);

authRouter.post(
  "/login",
  wrap(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid request" });
    }
    const { email: addr, authKey } = parsed.data;

    const user = await User.findOne({ email: addr });
    // Always run exactly one scrypt verification (real or dummy hash) so that
    // response time doesn't reveal whether the account exists.
    const ok = await verifyAuthKey(
      authKey,
      user ? user.authHash : await getDummyHash(),
    );
    if (!user || !ok) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const token = jwt.sign({}, config.jwtSecret, {
      subject: user.id,
      algorithm: "HS256",
      expiresIn: config.jwtTtlSeconds,
    });
    return res.json({ token, user: publicUser(user) });
  }),
);

authRouter.get(
  "/me",
  requireAuth,
  wrap(async (req, res) => {
    const user = await User.findById(req.userId);
    if (!user) return res.status(401).json({ error: "Not authenticated" });
    return res.json({ user: publicUser(user) });
  }),
);