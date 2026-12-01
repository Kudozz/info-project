"use client";

import { useEffect, useState, type ReactNode } from "react";
import { headingFont } from "@/lib/fonts";
import type { JournalEntry } from "@/lib/api";

export interface SearchState {
  query: string;
  tokens: string[]; // what the browser actually sent
  matches: Set<string>; // entry ids the server returned
  runId: number; // bump to replay the animation
}

type Phase = "idle" | "hashing" | "scanning" | "done";

const HASH_MS = 1200;
const MAX_CHIPS = 8;
const HEX = "0123456789abcdef";
const randHex = (n: number) =>
  Array.from({ length: n }, () => HEX[Math.floor(Math.random() * 16)]).join("");
const short = (t: string) => `${t.slice(0, 6)}…${t.slice(-4)}`;

interface Props {
  entries: JournalEntry[];
  search: SearchState | null;
  leading?: ReactNode; // sidebar toggle from the parent
}

export default function ServerView({ entries, search, leading }: Props) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [scanned, setScanned] = useState(-1);
  const [shown, setShown] = useState<string[]>([]);
  const [replayN, setReplayN] = useState(0);

  // Plays on every new search (and on replay). Uses the real tokens and matches.
  useEffect(() => {
    if (!search) {
      setPhase("idle");
      setScanned(-1);
      setShown([]);
      return;
    }
    const tokens = search.tokens;
    const n = entries.length;
    let scan: ReturnType<typeof setInterval> | undefined;
    let done: ReturnType<typeof setTimeout> | undefined;

    setPhase("hashing");
    setScanned(-1);
    const t0 = performance.now();

    const hash = setInterval(() => {
      const p = Math.min(1, (performance.now() - t0) / HASH_MS);
      const k = Math.floor(p * 64); // characters already "resolved"
      setShown(tokens.map((t) => t.slice(0, k) + randHex(64 - k)));
      if (p < 1) return;
      clearInterval(hash);
      setPhase("scanning");
      const step = Math.max(120, Math.min(380, 3200 / Math.max(1, n)));
      let i = -1;
      scan = setInterval(() => {
        i += 1;
        setScanned(i);
        if (i >= n - 1) {
          clearInterval(scan);
          done = setTimeout(() => setPhase("done"), 450);
        }
      }, step);
    }, 40);

    return () => {
      clearInterval(hash);
      if (scan) clearInterval(scan);
      if (done) clearTimeout(done);
    };
    // Entries are read once per run on purpose; only a new search restarts it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search?.runId, replayN]);

  const tokenSet = new Set(search?.tokens ?? []);
  const nMatch = search?.matches.size ?? 0;

  function rowState(e: JournalEntry, i: number): "idle" | "pending" | "hit" | "miss" {
    if (!search) return "idle";
    if (scanned < i) return "pending";
    return search.matches.has(e.id) ? "hit" : "miss";
  }

  function chipsFor(e: JournalEntry) {
    const lit = e.server.tokens.filter((t) => tokenSet.has(t));
    const rest = e.server.tokens
      .filter((t) => !tokenSet.has(t))
      .slice(0, Math.max(0, MAX_CHIPS - lit.length));
    const shownChips = [...rest, ...lit].sort(); // the server's index is sorted
    return { shownChips, hidden: e.server.tokens.length - shownChips.length };
  }

  return (
    <section className="panel glass sv-panel" data-tour="server-view">
      <div className="panel-head">
        {leading}
        <h1 className={headingFont.className}>behind the scenes</h1>
        {search && (
          <button className="glass-btn" onClick={() => setReplayN((n) => n + 1)} title="Play the search again">
            Replay
          </button>
        )}
      </div>

      <div className="sv-card">
        <p className="sv-cap">On your device</p>
        {search ? (
          <>
            <div className="sv-flow">
              <span className="sv-term">{search.query}</span>
              <span className="sv-arrow">hashed with your secret search key</span>
              <div className="sv-tokens">
                {shown.map((t, i) => (
                  <code key={i} className={`sv-token ${phase === "hashing" ? "scramble" : ""}`}>
                    {t}
                  </code>
                ))}
              </div>
            </div>
            <p className={`sv-note ${phase === "hashing" ? "dim" : ""}`}>
              Only the token goes to the server. The word and the key never leave this browser.
            </p>
          </>
        ) : (
          <p className="sv-note">
            Type a word in the search bar and press Enter. You&rsquo;ll see it turn into a token and get matched here.
          </p>
        )}
      </div>

      <div className="sv-card">
        <p className="sv-cap">On the server</p>
        <p className="sv-note">
          {phase === "scanning"
            ? "Comparing the token with each entry’s index…"
            : "What it stores: each entry as ciphertext, plus keyword tokens it can’t read."}
        </p>
        {entries.length === 0 ? (
          <p className="sv-note">Nothing stored yet. Write an entry and it will show up here, encrypted.</p>
        ) : (
          <ul className="sv-rows">
            {entries.map((e, i) => {
              const state = rowState(e, i);
              const { shownChips, hidden } = chipsFor(e);
              return (
                <li
                  key={e.id}
                  className={`sv-row ${state} ${phase === "scanning" && scanned === i ? "scanning" : ""}`}
                >
                  <div className="sv-meta">
                    <span>entry {e.id.slice(0, 8)}</span>
                    <span>{e.server.ciphertext.slice(0, 32)}…</span>
                  </div>
                  <div className="sv-chips">
                    {shownChips.map((t) => (
                      <span key={t} className={`sv-chip ${state === "hit" && tokenSet.has(t) ? "lit" : ""}`}>
                        {short(t)}
                      </span>
                    ))}
                    {hidden > 0 && <span className="sv-chip more">+{hidden} more</span>}
                  </div>
                  {state === "hit" && phase === "done" && (
                    <p className="sv-reveal">Decrypted on your device: {e.title}</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {phase === "done" && search && (
          <p className="sv-result">
            {nMatch === 0
              ? "No entry’s index contains this token. The server knows nothing matched, but not what you searched for."
              : `${nMatch} ${nMatch === 1 ? "entry contains" : "entries contain"} ${search.tokens.length > 1 ? "all of these tokens" : "this token"}. The server sees which entries matched and that you searched, but not the word or what the entries say.`}
          </p>
        )}
      </div>
    </section>
  );
}