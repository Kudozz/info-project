"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { logoFont } from "@/lib/fonts";
import type { JournalEntry } from "@/lib/api";

export interface SearchState {
  query: string;
  tokens: string[]; // what the browser actually sent
  matches: Set<string>; // entry ids the server returned
  runId: number; // bump to replay the animation
}

type Stage = "idle" | "keyword" | "hash" | "panels" | "scanning" | "done";
const ORDER: Record<Stage, number> = { idle: 0, keyword: 1, hash: 2, panels: 3, scanning: 4, done: 5 };

const HEX = "0123456789abcdef";
const randHex = (n: number) =>
  Array.from({ length: n }, () => HEX[Math.floor(Math.random() * 16)]).join("");

// Scan speed adapts to the amount of data: slow for small journals,
// faster (but never instant) for big ones, so a run stays around 15 s.
const TARGET_SCAN_MS = 15000;
const MIN_STEP_MS = 60;
const MAX_STEP_MS = 450;

interface Props {
  entries: JournalEntry[];
  search: SearchState | null;
  leading?: ReactNode; // sidebar toggle from the parent
}

export default function ServerView({ entries, search, leading }: Props) {
  // Entries the server really holds (unsaved local drafts have no ciphertext yet).
  const live = useMemo(() => entries.filter((e) => e.server.ciphertext), [entries]);

  const [snap, setSnap] = useState<JournalEntry[]>([]); // frozen copy for one run
  const [stage, setStage] = useState<Stage>("idle");
  const [visible, setVisible] = useState(0); // how many panels have appeared
  const [pos, setPos] = useState(-1); // flat index of the hash being compared
  const [shown, setShown] = useState<string[]>([]);
  const [cursorY, setCursorY] = useState<number | null>(null);
  const [replayN, setReplayN] = useState(0);

  const listRef = useRef<HTMLDivElement>(null);
  const tokRefs = useRef<Map<number, HTMLElement>>(new Map());

  // The whole animation: keyword -> hash -> panels -> scan -> done.
  useEffect(() => {
    setPos(-1);
    setCursorY(null);
    if (!search) {
      setStage("idle");
      setVisible(0);
      setShown([]);
      return;
    }
    const s = search;
    const list = live;
    const total = list.reduce((n, e) => n + e.server.tokens.length, 0);
    let alive = true;
    const wait = async (ms: number) => {
      await new Promise((r) => setTimeout(r, ms));
      return alive;
    };

    (async () => {
      setSnap(list);
      setVisible(0);
      setShown(s.tokens.map(() => randHex(64)));

      // 1. The keyword bubble appears.
      setStage("keyword");
      if (!(await wait(1000))) return;

      // 2. The hash bubble appears and the hash "resolves".
      setStage("hash");
      const t0 = performance.now();
      for (;;) {
        const p = Math.min(1, (performance.now() - t0) / 1100);
        const k = Math.floor(p * 64);
        setShown(s.tokens.map((t) => t.slice(0, k) + randHex(64 - k)));
        if (p >= 1) break;
        if (!(await wait(40))) return;
      }
      if (!(await wait(1000))) return;

      // 3. Every entry panel appears BEFORE any searching starts.
      setStage("panels");
      for (let i = 0; i < list.length; i++) {
        setVisible(i + 1);
        if (!(await wait(320))) return;
      }
      if (!(await wait(1000))) return;

      // 4. Scan every hash, one by one, top to bottom.
      setStage("scanning");
      const step = Math.min(MAX_STEP_MS, Math.max(MIN_STEP_MS, TARGET_SCAN_MS / Math.max(1, total)));
      for (let k = 0; k < total; k++) {
        setPos(k);
        if (!(await wait(step))) return;
      }
      setPos(total);
      if (!(await wait(600))) return;
      setStage("done");
    })();

    return () => {
      alive = false;
    };
    // Entries are read once per run on purpose; only a new search restarts it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search?.runId, replayN]);

  // The purple cursor follows the hash currently being compared.
  useEffect(() => {
    if (stage !== "scanning") {
      setCursorY(null);
      return;
    }
    const el = tokRefs.current.get(pos);
    const box = listRef.current;
    if (!el || !box) return;
    const e = el.getBoundingClientRect();
    const b = box.getBoundingClientRect();
    setCursorY(e.top - b.top + e.height / 2);
    if (e.top < 160 || e.bottom > window.innerHeight - 160) {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [pos, stage]);

  const reached = (s: Stage) => ORDER[stage] >= ORDER[s];
  const list = search ? snap : live;
  const shownCount = search ? visible : list.length;
  const tokenSet = new Set(search?.tokens ?? []);
  const nMatch = search?.matches.size ?? 0;

  const offsets: number[] = [];
  list.reduce((n, e) => {
    offsets.push(n);
    return n + e.server.tokens.length;
  }, 0);

  const caption =
    stage === "keyword"
      ? "You type a keyword into the search bar."
      : stage === "hash"
        ? "Your browser hashes it with your secret search key. Only the hash is sent to the server."
        : stage === "panels"
          ? "The server keeps an index of hashes for every entry. It can’t read the words behind them."
          : stage === "scanning"
            ? "The server compares the hashed search word with every hash in the index."
            : stage === "done"
              ? nMatch === 0
                ? "No index contains this hash. The server knows nothing matched, but not what you searched for."
                : `${nMatch} ${nMatch === 1 ? "entry contains" : "entries contain"} ${s_all(search)} The server sees which entries matched and that you searched, but not the word or what the entries say.`
              : "";

  return (
    <section className="panel glass svx">
      <div className="panel-head">
        {leading}
        <h1 className={`!text-5xl ${logoFont.className}`}>Behind the Scenes</h1>
        {search && (
          <button className="glass-btn" onClick={() => setReplayN((n) => n + 1)} title="Play the search again">
            Replay
          </button>
        )}
      </div>

      {search ? (
        <>
          <div className="svx-top">
            <div className={`svx-bubble purple svx-appear ${reached("keyword") ? "show" : ""}`}>
              {search.query}
            </div>
            <span className={`svx-label purple svx-appear ${reached("keyword") ? "show" : ""}`}>
              SEARCH KEYWORD
            </span>

            <div className={`svx-bubble blue svx-appear ${reached("hash") ? "show" : ""}`}>
              {shown.map((t, i) => (
                <code key={i}>{t}</code>
              ))}
            </div>
            <span className={`svx-label blue svx-appear ${reached("hash") ? "show" : ""}`}>HASH</span>
          </div>
          <p className="svx-caption" aria-live="polite">{caption}</p>
        </>
      ) : (
        <p className="svx-caption">
          Enter a word in the search bar and watch how the server finds it among the existing entries!
          Shown below is the data stored on the server. These are the entries in encrypted form. 
          Plaintext data is never stored on the server. 
        </p>
      )}

      {(!search || reached("panels")) && (
        <div className="svx-list" ref={listRef}>
          <div className="svx-rail" aria-hidden="true" />
          {cursorY !== null && <div className="svx-cursor" style={{ top: cursorY }} aria-hidden="true" />}

          {list.length === 0 && (
            <p className="svx-caption">Nothing stored yet. Write an entry and it will show up here as hashes.</p>
          )}

          {list.map((e, ei) => {
            const base = offsets[ei];
            const isMatch = !!search?.matches.has(e.id);
            return (
              <article key={e.id} className={`svx-panel svx-appear ${ei < shownCount ? "show" : ""}`}>
                <p className="svx-panel-label">ENTRY ID</p>
                <p className="svx-panel-id">{e.id}</p>
                <ul className="svx-tokens">
                  {e.server.tokens.length === 0 && <li className="svx-empty">No indexed words in this entry</li>}
                  {e.server.tokens.map((t, ti) => {
                    const idx = base + ti;
                    const active = !!search && stage === "scanning" && pos === idx;
                    const lit = !!search && pos >= idx && isMatch && tokenSet.has(t);
                    return (
                      <li
                        key={t}
                        ref={(el) => {
                          if (el) tokRefs.current.set(idx, el);
                          else tokRefs.current.delete(idx);
                        }}
                        className={`svx-token ${active ? "active" : ""} ${lit ? "lit" : ""}`}
                      >
                        {t}
                      </li>
                    );
                  })}
                </ul>
                {stage === "done" && isMatch && (
                  <p className="svx-reveal !text-[20px] !mt-5">Entry name decrypted on client side: {e.title}</p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

function s_all(search: SearchState | null) {
  return search && search.tokens.length > 1 ? "all of these hashes." : "this hash.";
}