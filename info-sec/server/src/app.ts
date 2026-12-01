// server/src/app.ts
import cors from "cors";
import express, {
  type ErrorRequestHandler,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { config } from "./config";
import { authRouter } from "./routes/auth";
import { entriesRouter } from "./routes/entries";
import { requireAuth } from "./middleware/requireAuth";

export function createApp() {
  const app = express();

  // Render/Railway sit behind a proxy; needed so rate limiting sees real IPs.
  app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(helmet());
  app.use(
    cors({
      origin: config.clientOrigin,
      methods: ["GET", "POST", "PUT", "DELETE"],
      allowedHeaders: ["Content-Type", "Authorization"],
    }),
  );
  app.use(express.json({ limit: "1mb" }));

  // Brute-force countermeasure (demonstrated in the Phase 5 attack simulation).
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests, please try again later" },
  });
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many login attempts, please try again later" },
  });
   const entriesLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests, please slow down" },
  });
  // Tighter cap on search: limits how fast a curious server-side observer
  // (or a stolen session) can probe the index with guessed tokens.
  const searchLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many searches, please slow down" },
  });

  app.get("/health", (_req, res) => res.json({ ok: true }));
  app.use("/api/auth/login", loginLimiter);
  app.use("/api/auth", authLimiter, authRouter);
  app.use("/api/entries/search", searchLimiter);
  app.use("/api/entries", entriesLimiter, requireAuth, entriesRouter);

  app.use((_req: Request, res: Response) =>
    res.status(404).json({ error: "Not found" }),
  );

  const onError: ErrorRequestHandler = (err, _req, res, _next: NextFunction) => {
    console.error(err); // never send internals to the client
    res.status(500).json({ error: "Internal server error" });
  };
  app.use(onError);

  return app;
}