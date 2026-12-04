// info-sec\components\journal\AttackView.tsx
"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { logoFont } from "@/lib/fonts";
import type { JournalEntry } from "@/lib/api";
import { useSession } from "@/lib/session";
import {
  buildIndexTokens,
  decryptEntry,
  encryptEntry,
  hmacToken,
  tokenize,
  type DerivedKeys,
} from "@/lib/crypto";
import { fromBase64, fromUtf8, randomBytes, toBase64, toHex, utf8 } from "@/lib/crypto/encoding";

/**
 * Attack Lab (frontend only, demo only).
 * Real entries are read, never written. Anything modified (tampered ciphertexts,
 * padded indexes, naive SHA-256 indexes) is a throwaway in-memory copy.
 * Mock data is generated here whenever a real corpus is too small to show the attack.
 * Reuses the existing svx-* classes (bubbles, panels, tokens, captions) from
 * journal-serverview.css, plus atk-* classes from journal-attackview.css.
 */

type AttackId = "dictionary" | "frequency" | "tamper";

interface Props {
  entries: JournalEntry[];
  leading?: ReactNode; // sidebar toggle from the parent
}

const TABS: { id: AttackId; label: string }[] = [
  { id: "dictionary", label: "1 · Dictionary attack" },
  { id: "frequency", label: "2 · Frequency analysis" },
  { id: "tamper", label: "3 · Tampering" },
];

const INTRO: Record<AttackId, { name: string; attacker: string; goal: string; defence: string }> = {
  dictionary: {
    name: "Offline dictionary attack (brute-force guesses)",
    attacker: "A malicious server, or a thief who copied the database. They hold every stored index token.",
    goal: "Recover the words in your journal by hashing a public wordlist and looking for matches, offline and without any key.",
    defence: "Tokens are HMAC-SHA256 under your secret searchKey, so guessing a word proves nothing without the key.",
  },
  frequency: {
    name: "Frequency and access-pattern inference (leakage)",
    attacker: "An honest-but-curious server that follows the protocol but studies what it sees: which token appears in how many entries.",
    goal: "Line up token counts with a public table of how common each word is, and guess the words behind the tokens.",
    defence: "Pad the index so every word appears in the same number of entries (with decoy matches the client discards).",
  },
  tamper: {
    name: "Ciphertext tampering and swapping (decryption failures)",
    attacker: "A malicious server that edits what it returns: flips bits, swaps two entries, or cuts the ciphertext short.",
    goal: "Make the client accept altered data, for example showing the wrong entry under the wrong title.",
    defence: "AES-256-GCM authenticates every ciphertext, and the entry id is bound into it as additional authenticated data.",
  },
};

// ---------- small helpers ----------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha256hex = async (s: string) =>
  toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", utf8(s) as BufferSource)));
const short = (h: string) => `${h.slice(0, 10)}…${h.slice(-6)}`;
const clip = (s: string, n = 38) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "bad" | "good" }) {
  return (
    <div className={`atk-stat ${tone ?? ""}`}>
      <p className="atk-stat-label">{label}</p>
      <p className="atk-stat-value">{value}</p>
    </div>
  );
}

// ======================================================================
// Shell
// ======================================================================

export default function AttackView({ entries, leading }: Props) {
  const session = useSession();
  const [tab, setTab] = useState<AttackId>("dictionary");
  const [started, setStarted] = useState(false);
  const [run, setRun] = useState(0);

  if (!session) return null;
  const keys = session.keys;
  const info = INTRO[tab];

  const launch = () => {
    setStarted(true);
    setRun((n) => n + 1);
  };

  return (
    <section className="panel glass svx">
      <div className="panel-head">
        {leading}
        <h1 className={`!text-5xl ${logoFont.className}`}>Under Attack</h1>
        {started && (
          <button className="glass-btn" onClick={launch} title="Play this attack again">
            Replay
          </button>
        )}
      </div>

      <div className="atk-tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={`atk-tab ${tab === t.id ? "active" : ""}`}
            onClick={() => {
              setTab(t.id);
              setStarted(false);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {!started ? (
        <div className="atk-intro">
          <p className="svx-caption" style={{ margin: 0, minHeight: 0 }}>{info.name}</p>
          <div className="svx-panel">
            <p className="svx-panel-label">THE ATTACKER</p>
            <p className="atk-intro-text">{info.attacker}</p>
          </div>
          <div className="svx-panel">
            <p className="svx-panel-label">THEIR GOAL</p>
            <p className="atk-intro-text">{info.goal}</p>
          </div>
          <div className="svx-panel">
            <p className="svx-panel-label">THE DEFENCE</p>
            <p className="atk-intro-text">{info.defence}</p>
          </div>
          <div>
            <button className="glass-btn" onClick={launch}>Launch attack</button>
          </div>
        </div>
      ) : tab === "dictionary" ? (
        <Dictionary key={`d${run}`} entries={entries} keys={keys} />
      ) : tab === "frequency" ? (
        <Frequency key={`f${run}`} entries={entries} keys={keys} />
      ) : (
        <Tamper key={`t${run}`} entries={entries} keys={keys} />
      )}
    </section>
  );
}

// ======================================================================
// Attack 1: offline dictionary attack
// ======================================================================

const WORDLIST = (
  "exam project coffee tired friend family deadline sleep study happy stress holiday week day today tomorrow " +
  "yesterday morning night dinner lunch breakfast mom dad sister brother love hate angry sad anxious worried " +
  "excited nervous lonely proud sorry secret password dream goal future past school class teacher homework " +
  "test grade university college work job boss meeting email phone call text message music movie book read " +
  "write walk run gym sport game play party birthday gift money pay rent bill food pizza rice chicken tea " +
  "water rain sun cold hot weather home house room bed door window car bus train flight trip travel city " +
  "country friend crush date kiss fight argue forgive trust lie truth fear hope plan idea better worse good " +
  "bad best worst new old long short big small first last next met talked felt thought called went saw " +
  "feeling stressful close better well really very much little time life people world doctor medicine health " +
  "diary journal atlas"
).split(" ");

const MOCK_BODIES = [
  "Mock entry A\nToday I met my friend for coffee and we talked about the project and the exam next week. Feeling tired but happy.",
  "Mock entry B\nStressful day. The deadline for the project is close and I did not sleep well. Mom called and I felt better.",
  "Mock entry C\nWent for a walk after dinner, thought about the holiday and my family. Tomorrow I will study for the exam.",
];

interface DictEntry {
  id: string;
  title: string;
  real: boolean;
  items: { hash: string; word: string }[]; // naive SHA-256 index
  tokens: string[]; // Atlas's real HMAC tokens
}

type DictStage = "index" | "naive" | "naiveDone" | "safe" | "done";
const MAX_SHOWN = 5;

function Dictionary({ entries, keys }: { entries: JournalEntry[]; keys: DerivedKeys }) {
  const corpus = useMemo(() => {
    const real = entries
      .filter((e) => e.server.ciphertext)
      .slice(0, 4)
      .map((e) => ({ id: e.id, title: e.title, body: e.body, real: true, tokens: e.server.tokens }));
    const mock = MOCK_BODIES.slice(0, Math.max(0, 3 - real.length)).map((b, i) => ({
      id: `mock-entry-00${i + 1}`,
      title: b.split("\n")[0],
      body: b,
      real: false,
      tokens: [] as string[],
    }));
    return [...real, ...mock];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [stage, setStage] = useState<DictStage>("index");
  const [naive, setNaive] = useState<DictEntry[]>([]);
  const [safe, setSafe] = useState<DictEntry[]>([]);
  const [visible, setVisible] = useState(0);
  const [guess, setGuess] = useState<{ word: string; hash: string } | null>(null);
  const [cracked, setCracked] = useState<Map<string, string>>(new Map());
  const [tried, setTried] = useState(0);
  const [stats, setStats] = useState({ naiveHit: 0, naiveTotal: 0, safeHit: 0, safeTotal: 0 });

  useEffect(() => {
    let alive = true;
    const wait = async (ms: number) => {
      await sleep(ms);
      return alive;
    };

    (async () => {
      const naiveIdx: DictEntry[] = await Promise.all(
        corpus.map(async (c) => ({
          id: c.id,
          title: c.title,
          real: c.real,
          tokens: [],
          items: await Promise.all(tokenize(c.body).map(async (w) => ({ word: w, hash: await sha256hex(w) }))),
        })),
      );
      const safeIdx: DictEntry[] = await Promise.all(
        corpus.map(async (c) => ({
          id: c.id,
          title: c.title,
          real: c.real,
          items: [],
          tokens: c.real ? c.tokens : await buildIndexTokens(keys.searchKey, c.body),
        })),
      );
      const listHashes = await Promise.all(WORDLIST.map(sha256hex));
      if (!alive) return;

      const naiveSet = new Set(naiveIdx.flatMap((e) => e.items.map((i) => i.hash)));
      const safeSet = new Set(safeIdx.flatMap((e) => e.tokens));
      setNaive(naiveIdx);
      setSafe(safeIdx);

      // 1. The (hypothetical) unkeyed index appears.
      setStage("index");
      for (let i = 0; i < corpus.length; i++) {
        setVisible(i + 1);
        if (!(await wait(300))) return;
      }
      if (!(await wait(1800))) return;

      // 2. Attack the naive SHA-256 index.
      setStage("naive");
      const found = new Map<string, string>();
      for (let i = 0; i < WORDLIST.length; i++) {
        setGuess({ word: WORDLIST[i], hash: listHashes[i] });
        setTried(i + 1);
        if (naiveSet.has(listHashes[i]) && !found.has(listHashes[i])) {
          found.set(listHashes[i], WORDLIST[i]);
          setCracked(new Map(found));
        }
        if (!(await wait(45))) return;
      }
      setStats((s) => ({ ...s, naiveHit: found.size, naiveTotal: naiveSet.size }));
      setStage("naiveDone");
      if (!(await wait(3200))) return;

      // 3. Same attack, same wordlist, against the real HMAC tokens.
      setCracked(new Map());
      setGuess(null);
      setTried(0);
      setStage("safe");
      let safeHit = 0;
      for (let i = 0; i < WORDLIST.length; i++) {
        setGuess({ word: WORDLIST[i], hash: listHashes[i] });
        setTried(i + 1);
        if (safeSet.has(listHashes[i])) safeHit++;
        if (!(await wait(22))) return;
      }
      setStats((s) => ({ ...s, safeHit, safeTotal: safeSet.size }));
      if (!(await wait(1200))) return;
      setStage("done");
    })();

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const inSafe = stage === "safe" || stage === "done";
  const pct = stats.naiveTotal ? Math.round((stats.naiveHit / stats.naiveTotal) * 100) : 0;

  const caption =
    stage === "index"
      ? "Imagine the server indexed words with a plain SHA-256 hash instead. Whoever steals the database sees this: hashes with no secret behind them."
      : stage === "naive"
        ? "The attacker hashes every word of a public wordlist and checks each hash against the index. A match reveals the word, with no key and no server involved."
        : stage === "naiveDone"
          ? `${stats.naiveHit} of ${stats.naiveTotal} distinct words recovered (${pct}%). Fast hashing with no secret is a lookup table, not protection.`
          : stage === "safe"
            ? "Now the same wordlist against Atlas’s real index. Each token is HMAC-SHA256 under your searchKey, which never leaves the browser."
            : `${stats.safeHit} of ${stats.safeTotal} recovered. Without the key the attacker would have to search 2²⁵⁶ possibilities. Every guessed hash is meaningless.`;

  const shownGuess = guess ?? { word: "…", hash: "…" };

  return (
    <>
      {(stage === "naive" || stage === "safe") && (
        <div className="svx-top">
          <div className="svx-bubble purple svx-appear show">{shownGuess.word}</div>
          <span className="svx-label purple svx-appear show">WORDLIST GUESS</span>
          <div className="svx-bubble blue svx-appear show">
            <code>{shownGuess.hash}</code>
          </div>
          <span className="svx-label blue svx-appear show">SHA-256</span>
        </div>
      )}

      <p className="svx-caption" aria-live="polite">{caption}</p>

      {stage !== "index" && (
        <div className="atk-stats">
          {stage === "done" ? (
            <>
              <Stat label="NAIVE SHA-256 INDEX" value={`${stats.naiveHit} / ${stats.naiveTotal} recovered`} tone="bad" />
              <Stat label="ATLAS HMAC INDEX" value={`${stats.safeHit} / ${stats.safeTotal} recovered`} tone="good" />
            </>
          ) : (
            <>
              <Stat label="WORDS TRIED" value={`${tried} / ${WORDLIST.length}`} />
              <Stat
                label="WORDS RECOVERED"
                value={`${inSafe ? 0 : cracked.size}`}
                tone={inSafe ? "good" : cracked.size > 0 ? "bad" : undefined}
              />
            </>
          )}
        </div>
      )}

      {!inSafe && cracked.size > 0 && (
        <div className="atk-chips">
          {[...cracked.values()].map((w) => (
            <span key={w} className="atk-chip">{w}</span>
          ))}
        </div>
      )}

      <p className="svx-panel-label" style={{ marginTop: 28 }}>
        {inSafe ? "WHAT ATLAS’S SERVER ACTUALLY STORES (HMAC TOKENS)" : "HYPOTHETICAL INDEX: SHA-256(word)"}
      </p>
      <div className="svx-list" style={{ marginTop: 14, paddingLeft: 0 }}>
        {(inSafe ? safe : naive).map((e, ei) => {
          const rowsAll = inSafe ? e.tokens : e.items.map((i) => i.hash);
          const wordOf = new Map(e.items.map((i) => [i.hash, i.word]));
          return (
            <article key={e.id} className={`svx-panel svx-appear ${ei < visible ? "show" : ""}`}>
              <p className="svx-panel-label">{e.real ? "ENTRY ID" : "ENTRY ID (MOCK)"}</p>
              <p className="svx-panel-id">{e.id}</p>
              <ul className="svx-tokens">
                {rowsAll.slice(0, MAX_SHOWN).map((t) => {
                  const lit = !inSafe && cracked.has(t);
                  return (
                    <li key={t} className={`svx-token ${lit ? "lit" : ""}`}>
                      {lit ? `${wordOf.get(t)}  ←  ${short(t)}` : t}
                    </li>
                  );
                })}
                {rowsAll.length > MAX_SHOWN && (
                  <li className="svx-empty">+ {rowsAll.length - MAX_SHOWN} more hashes</li>
                )}
              </ul>
            </article>
          );
        })}
      </div>

      {stage === "done" && (
        <p className="svx-reveal">
          Trade-off: HMAC costs nothing extra per search. The price is paid once at login (PBKDF2, 600k iterations),
          and the searchKey must stay in browser memory.
        </p>
      )}
    </>
  );
}

// ======================================================================
// Attack 2: frequency / access-pattern inference
// ======================================================================

// Public ranking of how common each word is across journals (attacker's auxiliary data).
const VOCAB = ["exam", "project", "coffee", "tired", "friend", "family", "deadline", "sleep", "study", "happy", "stress", "holiday"];
const P = VOCAB.map((_, i) => 0.9 - i * 0.07); // chance a mock entry contains word i
const MOCK_N = 40;
const SEED = 123;

interface Row {
  token: string;
  count: number;
  truth: string | null; // the real word (only the demo knows this)
}

type FreqStage = "observe" | "guess" | "flatten" | "reguess" | "done";

function Frequency({ entries, keys }: { entries: JournalEntry[]; keys: DerivedKeys }) {
  const [stage, setStage] = useState<FreqStage>("observe");
  const [rows, setRows] = useState<Row[]>([]);
  const [counts, setCounts] = useState<number[]>([]);
  const [guesses, setGuesses] = useState<string[]>([]);
  const [revealed, setRevealed] = useState(0);
  const [judged, setJudged] = useState(0);
  const [score, setScore] = useState<{ before: number; after: number | null; overhead: number; fp: number } | null>(null);
  const [realN, setRealN] = useState(0);

  useEffect(() => {
    let alive = true;
    const wait = async (ms: number) => {
      await sleep(ms);
      return alive;
    };

    (async () => {
      const real = entries.filter((e) => e.server.ciphertext);
      const vocabTok = await Promise.all(VOCAB.map((w) => hmacToken(keys.searchKey, w)));
      const rnd = mulberry32(SEED);
      const cnt = new Map<string, number>();
      const bump = (t: string) => cnt.set(t, (cnt.get(t) ?? 0) + 1);
      for (let e = 0; e < MOCK_N; e++) {
        for (let i = 0; i < VOCAB.length; i++) if (rnd() < P[i]) bump(vocabTok[i]);
      }
      for (const r of real) r.server.tokens.forEach(bump);

      const truth = new Map(vocabTok.map((t, i) => [t, VOCAB[i]] as const));
      const top = [...cnt.entries()]
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
        .slice(0, VOCAB.length);
      const rws: Row[] = top.map(([token, count]) => ({ token, count, truth: truth.get(token) ?? null }));

      // Attack on the raw counts: i-th most frequent token = i-th most common public word.
      const before = rws.map((_, i) => VOCAB[i]);
      // After padding every count is equal, so the ranking is just token order: a coin flip.
      const T = rws[0].count;
      const byTok = [...rws].sort((a, b) => (a.token < b.token ? -1 : 1));
      const rankAfter = new Map(byTok.map((r, i) => [r.token, VOCAB[i]] as const));
      const after = rws.map((r) => rankAfter.get(r.token) ?? "?");

      const hitsBefore = rws.filter((r, i) => r.truth === before[i]).length;
      const hitsAfter = rws.filter((r, i) => r.truth === after[i]).length;
      const sumBefore = rws.reduce((n, r) => n + r.count, 0);
      const sumAfter = T * rws.length;
      if (!alive) return;

      setRealN(real.length);
      setRows(rws);
      setCounts(rws.map((r) => r.count));
      setGuesses(before);

      // 1. The server's view: how many entries contain each token.
      setStage("observe");
      for (let i = 0; i < rws.length; i++) {
        setRevealed(i + 1);
        if (!(await wait(170))) return;
      }
      if (!(await wait(2200))) return;

      // 2. Attacker aligns counts with the public ranking.
      setStage("guess");
      for (let i = 0; i < rws.length; i++) {
        setJudged(i + 1);
        if (!(await wait(380))) return;
      }
      setScore({ before: hitsBefore, after: null, overhead: sumAfter / sumBefore, fp: 1 - sumBefore / sumAfter });
      if (!(await wait(3500))) return;

      // 3. Mitigation: the client pads so every word matches the same number of entries.
      setStage("flatten");
      setJudged(0);
      if (!(await wait(2500))) return;
      for (let f = 1; f <= 12; f++) {
        setCounts(rws.map((r) => Math.round(r.count + (T - r.count) * (f / 12))));
        if (!(await wait(130))) return;
      }
      if (!(await wait(1500))) return;

      // 4. Same attack again on the flattened counts.
      setStage("reguess");
      setGuesses(after);
      for (let i = 0; i < rws.length; i++) {
        setJudged(i + 1);
        if (!(await wait(380))) return;
      }
      setScore({ before: hitsBefore, after: hitsAfter, overhead: sumAfter / sumBefore, fp: 1 - sumBefore / sumAfter });
      if (!(await wait(1500))) return;
      setStage("done");
    })();

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const N = VOCAB.length;
  const maxBar = rows[0]?.count ?? 1;
  const pc = (n: number) => `${Math.round((n / N) * 100)}%`;

  const caption =
    stage === "observe"
      ? `The server can’t read tokens, but it can count them. Here are the ${N} most frequent tokens across ${MOCK_N} mock entries${realN ? ` plus your ${realN}` : ""}.`
      : stage === "guess"
        ? "The attacker lines the counts up with a public table of word frequencies: the most common token is probably the most common word, and so on."
        : stage === "flatten"
          ? "Mitigation (demo only): the client pads the index so every word matches the same number of entries. The extra matches are decoys it discards after decrypting."
          : stage === "reguess"
            ? "Same attack, same public table. But every count is now identical, so the ranking carries no information."
            : `Recovery dropped from ${pc(score?.before ?? 0)} to ${pc(score?.after ?? 0)}, which is about chance (1 in ${N}).`;

  const judge = (i: number) => {
    if (i >= judged) return { text: "…", cls: "" };
    return rows[i]?.truth === guesses[i] ? { text: `${guesses[i]} ✓`, cls: "right" } : { text: `${guesses[i]} ✗`, cls: "wrong" };
  };

  const flat = stage === "reguess" || stage === "done";

  return (
    <>
      <div className="svx-top">
        <div className="svx-bubble purple atk-small svx-appear show">{VOCAB.join("  >  ")}</div>
        <span className="svx-label purple svx-appear show">PUBLIC STATS</span>
        <div className="svx-bubble blue svx-appear show">
          <code>token  →  number of entries that contain it</code>
        </div>
        <span className="svx-label blue svx-appear show">SERVER SEES</span>
      </div>

      <p className="svx-caption" aria-live="polite">{caption}</p>

      {score && (
        <div className="atk-stats">
          <Stat label="BEFORE: WORDS RECOVERED" value={`${score.before} / ${N} (${pc(score.before)})`} tone="bad" />
          {score.after !== null && (
            <Stat label="AFTER PADDING" value={`${score.after} / ${N} (${pc(score.after)})`} tone="good" />
          )}
        </div>
      )}

      <div className="svx-panel" style={{ marginTop: 26 }}>
        <div className="atk-head">
          <span className="svx-panel-label">TOKEN</span>
          <span className="svx-panel-label">ENTRIES CONTAINING IT</span>
          <span className="svx-panel-label">#</span>
          <span className="svx-panel-label" style={{ textAlign: "right" }}>ATTACKER’S GUESS</span>
        </div>
       <ul className="avx-tokens atk-list" style={{ marginTop: 12 }}>
        {rows.map((r, i) => {
            const j = judge(i);
            const pct = maxBar > 0 ? Math.min(100, ((counts[i] ?? 0) / maxBar) * 100) : 0;

            return (
            <li key={r.token} className={`atk-row svx-appear ${i < revealed ? "show" : ""}`}>
                <code className="atk-tok" title={r.token}>{r.token}</code>
                <span className="atk-bar">
                <i className="atk-bar-fill" style={{ width: `${pct}%` }} />
                </span>
                <span className="atk-count">{counts[i] ?? 0}</span>
                <span className={`atk-guess ${j.cls}`}>{j.text}</span>
            </li>
            );
        })}
        </ul>
      </div>

      {stage === "done" && score && (
        <p className="svx-reveal">
          Trade-off: the index grows ×{score.overhead.toFixed(1)}, and about {Math.round(score.fp * 100)}% of the entries a search
          returns are decoys the client must download, decrypt and discard. Stronger hiding means more bandwidth and latency.
        </p>
      )}
      {flat && stage !== "done" && null}
    </>
  );
}

// ======================================================================
// Attack 3: ciphertext tampering and swapping
// ======================================================================

interface Victim {
  id: string;
  title: string;
  iv: string; // real Atlas ciphertext (id bound as AAD)
  ct: string;
  nIv: string; // naive ciphertext (no id binding), made from the same plaintext
  nCt: string;
  real: boolean;
}

const MOCK_VICTIMS = [
  { title: "Mock entry: exam week", body: "Mock entry: exam week\nI am so nervous about the exam." },
  { title: "Mock entry: dinner with mom", body: "Mock entry: dinner with mom\nMom cooked my favourite food tonight." },
];

type ScenId = "flip" | "swap" | "cut";
const SCENARIOS: { id: ScenId; name: string; how: string }[] = [
  { id: "flip", name: "BIT FLIP", how: "The server flips one bit inside entry A’s ciphertext." },
  { id: "swap", name: "ENTRY SWAP", how: "The server answers a request for entry A with entry B’s ciphertext." },
  { id: "cut", name: "TRUNCATION", how: "The server cuts the last 16 bytes (the GCM authentication tag) off entry A." },
];

interface Verdict {
  ok: boolean; // true = client accepted the tampered data
  shown?: string;
  error?: string;
}

type TamperStage = "targets" | "naive" | "safe" | "done";

async function naiveEncrypt(key: CryptoKey, plain: object) {
  const iv = randomBytes(12);
  const ct = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv as BufferSource }, // note: no additionalData
    key,
    utf8(JSON.stringify(plain)) as BufferSource,
  );
  return { iv: toBase64(iv), ct: toBase64(new Uint8Array(ct)) };
}

async function naiveDecrypt(key: CryptoKey, iv: string, ct: string) {
  const pt = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(iv) as BufferSource },
    key,
    fromBase64(ct) as BufferSource,
  );
  return JSON.parse(fromUtf8(pt)) as { title: string };
}

function tamper(s: ScenId, a: { iv: string; ct: string }, b: { iv: string; ct: string }) {
  if (s === "swap") return { iv: b.iv, ct: b.ct };
  const bytes = fromBase64(a.ct);
  if (s === "flip") {
    bytes[0] ^= 1;
    return { iv: a.iv, ct: toBase64(bytes) };
  }
  return { iv: a.iv, ct: toBase64(bytes.slice(0, Math.max(0, bytes.length - 16))) };
}

function Tamper({ entries, keys }: { entries: JournalEntry[]; keys: DerivedKeys }) {
  const [stage, setStage] = useState<TamperStage>("targets");
  const [victims, setVictims] = useState<Victim[]>([]);
  const [naiveRes, setNaiveRes] = useState<Verdict[]>([]);
  const [safeRes, setSafeRes] = useState<Verdict[]>([]);
  const [visible, setVisible] = useState(0);
  const [nShown, setNShown] = useState(0);
  const [sShown, setSShown] = useState(0);

  useEffect(() => {
    let alive = true;
    const wait = async (ms: number) => {
      await sleep(ms);
      return alive;
    };

    (async () => {
      // Two victim entries: real ones first, mock ones (encrypted with your real key) as padding.
      const vs: Victim[] = [];
      for (const e of entries.filter((x) => x.server.ciphertext).slice(0, 2)) {
        const n = await naiveEncrypt(keys.encKey, { title: e.title, body: e.body, createdAt: e.createdAt });
        vs.push({ id: e.id, title: e.title, iv: e.server.iv, ct: e.server.ciphertext, nIv: n.iv, nCt: n.ct, real: true });
      }
      for (let i = vs.length; i < 2; i++) {
        const m = MOCK_VICTIMS[i];
        const plain = { title: m.title, body: m.body, createdAt: new Date().toISOString() };
        const id = crypto.randomUUID();
        const enc = await encryptEntry(keys.encKey, plain, id);
        const n = await naiveEncrypt(keys.encKey, plain);
        vs.push({ id, title: m.title, iv: enc.iv, ct: enc.ciphertext, nIv: n.iv, nCt: n.ct, real: false });
      }
      const [A, B] = vs;

      const nRes: Verdict[] = [];
      const sRes: Verdict[] = [];
      for (const s of SCENARIOS) {
        const nt = tamper(s.id, { iv: A.nIv, ct: A.nCt }, { iv: B.nIv, ct: B.nCt });
        try {
          const p = await naiveDecrypt(keys.encKey, nt.iv, nt.ct);
          nRes.push({ ok: true, shown: p.title });
        } catch (e) {
          nRes.push({ ok: false, error: (e as Error).name || "OperationError" });
        }
        const st = tamper(s.id, { iv: A.iv, ct: A.ct }, { iv: B.iv, ct: B.ct });
        try {
          // The id the client asked for (A.id) is bound into the ciphertext as AAD.
          const p = await decryptEntry(keys.encKey, { id: A.id, iv: st.iv, ciphertext: st.ct, version: 1 });
          sRes.push({ ok: true, shown: p.title });
        } catch (e) {
          sRes.push({ ok: false, error: (e as Error).name || "OperationError" });
        }
      }
      if (!alive) return;
      setVictims(vs);
      setNaiveRes(nRes);
      setSafeRes(sRes);

      // 1. The two entries the attacker controls access to.
      setStage("targets");
      for (let i = 0; i < 2; i++) {
        setVisible(i + 1);
        if (!(await wait(450))) return;
      }
      if (!(await wait(2200))) return;

      // 2. Tamper against a client with no id binding.
      setStage("naive");
      setVisible(2 + SCENARIOS.length);
      if (!(await wait(900))) return;
      for (let i = 0; i < SCENARIOS.length; i++) {
        setNShown(i + 1);
        if (!(await wait(1500))) return;
      }
      if (!(await wait(2500))) return;

      // 3. Same tampering against Atlas's real decryptEntry.
      setStage("safe");
      for (let i = 0; i < SCENARIOS.length; i++) {
        setSShown(i + 1);
        if (!(await wait(1500))) return;
      }
      if (!(await wait(1200))) return;
      setStage("done");
    })();

    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const accepted = (r: Verdict[]) => r.filter((v) => v.ok).length;
  const A = victims[0];
  const B = victims[1];

  const caption =
    stage === "targets"
      ? "The server stores only ciphertext, but it controls what it returns. Here are two entries it could tamper with."
      : stage === "naive"
        ? "First, a naive client: AES-GCM, but the entry id is not bound into the ciphertext. The attacker tries three edits."
        : stage === "safe"
          ? "Now Atlas’s real decryptEntry: AES-256-GCM with the entry id as additional authenticated data."
          : `Naive client accepted ${accepted(naiveRes)} of ${SCENARIOS.length} edits. Atlas accepted ${accepted(safeRes)}. A swap only fails because the id is bound in.`;

  const line = (mode: string, v: Verdict | undefined, shownNow: boolean, sc: ScenId) => (
    <p className="atk-verdict">
      <span className="atk-mode">{mode}</span>
      {shownNow && v ? (
        <>
          <span className={`atk-pill ${v.ok ? "bad" : "good"}`}>{v.ok ? "ACCEPTED" : "REJECTED"}</span>
          <span className="atk-detail">
            {v.ok
              ? sc === "swap"
                ? `Client opens entry A and shows “${clip(v.shown ?? "")}” (entry B’s text)`
                : `Client shows “${clip(v.shown ?? "")}”`
              : `${v.error}: authentication failed, nothing is shown`}
          </span>
        </>
      ) : (
        <span className="atk-detail faint">waiting…</span>
      )}
    </p>
  );

  return (
    <>
      <p className="svx-caption" aria-live="polite">{caption}</p>

      {(stage === "done") && (
        <div className="atk-stats">
          <Stat label="NAIVE CLIENT (NO ID BINDING)" value={`${accepted(naiveRes)} / ${SCENARIOS.length} edits accepted`} tone="bad" />
          <Stat label="ATLAS (GCM + ID AS AAD)" value={`${accepted(safeRes)} / ${SCENARIOS.length} edits accepted`} tone="good" />
        </div>
      )}

      <div className="svx-list" style={{ paddingLeft: 0, marginTop: 28 }}>
        {[A, B].map((v, i) =>
          v ? (
            <article key={v.id} className={`svx-panel svx-appear ${i < visible ? "show" : ""}`}>
              <p className="svx-panel-label">{i === 0 ? "ENTRY A" : "ENTRY B"}{v.real ? "" : " (MOCK)"}</p>
              <p className="svx-panel-id">{v.id}</p>
              <p className="atk-intro-text" style={{ margin: "0 0 8px" }}>“{clip(v.title, 60)}”</p>
              <ul className="svx-tokens">
                <li className="svx-token">{clip(v.ct, 64)}</li>
              </ul>
            </article>
          ) : null,
        )}

        {stage !== "targets" &&
          SCENARIOS.map((s, i) => (
            <article key={s.id} className={`svx-panel svx-appear ${visible >= 2 + SCENARIOS.length ? "show" : ""}`}>
              <p className="svx-panel-label">ATTACK {i + 1}: {s.name}</p>
              <p className="atk-intro-text" style={{ margin: "6px 0 14px" }}>{s.how}</p>
              {line("NO ID BINDING", naiveRes[i], nShown > i, s.id)}
              {line("ATLAS", safeRes[i], sShown > i, s.id)}
            </article>
          ))}
      </div>

      {stage === "done" && (
        <p className="svx-reveal">
          Bit flips and truncation are caught by the GCM tag in both modes. The swap is the one that needs the id in the AAD.
          Trade-off: binding the id adds zero bytes of overhead, but a failed authentication hides that entry, so the client skips it and warns.
        </p>
      )}
    </>
  );
}