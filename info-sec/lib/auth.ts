// info-sec\lib\auth.ts
import { deriveKeys, generateSalt } from "@/lib/crypto";
import { apiFetch } from "./http";
import { setSession, type Session } from "./session";

const normEmail = (e: string) => e.trim().toLowerCase();

/** The password never leaves the browser: only the salt and the derived authKey are sent. */
export async function signupUser(name: string, email: string, password: string) {
  const salt = generateSalt();
  const { authKey } = await deriveKeys(password, salt);
  await apiFetch("/api/auth/signup", {
    method: "POST",
    body: { email: normEmail(email), name: name.trim(), salt, authKey },
  });
}

export async function loginUser(email: string, password: string) {
  const addr = normEmail(email);
  const { salt } = await apiFetch<{ salt: string }>(
    `/api/auth/salt?email=${encodeURIComponent(addr)}`,
  );
  const keys = await deriveKeys(password, salt);
  const { token, user } = await apiFetch<{ token: string; user: Session["user"] }>(
    "/api/auth/login",
    { method: "POST", body: { email: addr, authKey: keys.authKey } },
  );
  setSession({ token, user, keys });
}