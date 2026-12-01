// info-sec\lib\session.ts
import { useSyncExternalStore } from "react";
import type { DerivedKeys } from "@/lib/crypto";

/**
 * The session lives ONLY in this module's memory: the JWT and the derived
 * (non-extractable) CryptoKeys. Nothing is written to localStorage,
 * sessionStorage or cookies, so a page refresh logs the user out and the
 * keys are gone. It's a module-level store (not React context) so it survives
 * client-side navigation between /login and /journal without touching layout.tsx.
 */
export interface Session {
  token: string;
  user: { id: string; email: string; name: string };
  keys: DerivedKeys;
}

let current: Session | null = null;
const listeners = new Set<() => void>();

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const getSession = () => current;

export function setSession(s: Session | null) {
  current = s;
  listeners.forEach((l) => l());
}

export const clearSession = () => setSession(null);

export function useSession(): Session | null {
  return useSyncExternalStore(subscribe, getSession, () => null);
}