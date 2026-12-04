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

function SummaryCard({
  title,
  note,
  onRestartSteps,
  children,
}: {
  title: string;
  note: string;
  onRestartSteps: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="svx-panel"
      style={{
        marginTop: 12,
        padding: 24,
        borderRadius: 16,
        border: "1px solid rgba(255, 168, 214, 0.55)",
        boxShadow: "0 0 22px rgba(255, 145, 200, 0.18), inset 0 0 14px rgba(255, 168, 214, 0.08)",
        background: "linear-gradient(145deg, rgba(255, 255, 255, 0.09), rgba(255, 168, 214, 0.04))",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 16 }}>
        <p className="svx-panel-label" style={{ margin: 0, fontSize: 15 }}>
          {title}
        </p>
        <button type="button" className="glass-btn" onClick={onRestartSteps}>
          Review steps
        </button>
      </div>
      <div style={{ fontSize: 22 }} className="atk-summary-stats">
        {children}
      </div>
      <p className="svx-reveal" style={{ marginTop: 18, marginBottom: 0, fontSize: 17 }}>
        {note}
      </p>
    </div>
  );
}

function StepBar({
  step,
  maxStep,
  onPrev,
  onNext,
  onDone,
  summaryActive = false,
  nextLabel = "Next",
}: {
  step: number;
  maxStep: number;
  onPrev: () => void;
  onNext: () => void;
  onDone?: () => void;
  summaryActive?: boolean;
  nextLabel?: string;
}) {
  if (summaryActive) return null;
  const isLast = step >= maxStep;
  return (
    <div
      style={{
        position: "sticky",
        top: 10,
        zIndex: 20,
        display: "flex",
        alignItems: "center",
        gap: 10,
        marginTop: 6,
        marginBottom: 6,
        padding: "8px 12px",
        borderRadius: 12,
        background: "linear-gradient(135deg, rgba(42, 18, 64, 0.88), rgba(20, 14, 34, 0.82))",
        backdropFilter: "blur(10px)",
        border: "1px solid rgba(255, 255, 255, 0.12)",
      }}
    >
      <button
        type="button"
        className="glass-btn"
        disabled={step <= 0}
        onClick={onPrev}
      >
        Back
      </button>
      <button
        type="button"
        className="glass-btn"
        onClick={isLast && onDone ? onDone : onNext}
        disabled={!isLast && step >= maxStep}
      >
        {isLast ? "Done" : nextLabel}
      </button>
      <span className="svx-panel-label" style={{ margin: 0 }}>
        STEP {step + 1} / {maxStep + 1}
      </span>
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

  const [ready, setReady] = useState(false);
  const [step, setStep] = useState(0);
  const [summaryOnly, setSummaryOnly] = useState(false);
  const [naive, setNaive] = useState<DictEntry[]>([]);
  const [safe, setSafe] = useState<DictEntry[]>([]);
  const [listHashes, setListHashes] = useState<string[]>([]);
  const [naiveSet, setNaiveSet] = useState<Set<string>>(new Set());
  const [safeSet, setSafeSet] = useState<Set<string>>(new Set());

  useEffect(() => {
    let alive = true;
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
      const hashes = await Promise.all(WORDLIST.map(sha256hex));
      if (!alive) return;

      setNaive(naiveIdx);
      setSafe(safeIdx);
      setListHashes(hashes);
      setNaiveSet(new Set(naiveIdx.flatMap((e) => e.items.map((i) => i.hash))));
      setSafeSet(new Set(safeIdx.flatMap((e) => e.tokens)));
      setReady(true);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Steps:
  // 0: show unkeyed index
  // 1..3: step through SHA-256 guesses in 3 chunks
  // 4: SHA-256 summary
  // 5..7: step through HMAC guesses in 3 chunks
  // 8: final summary
  const maxStep = 8;
  const chunkSize = Math.ceil(WORDLIST.length / 3);

  const stage: DictStage =
    step === 0
      ? "index"
      : step >= 1 && step <= 3
        ? "naive"
        : step === 4
          ? "naiveDone"
          : step >= 5 && step <= 7
            ? "safe"
            : "done";

  const inSafe = stage === "safe" || stage === "done";

  const naiveTriedCount =
    step <= 0 ? 0 : step >= 4 ? WORDLIST.length : Math.min(WORDLIST.length, step * chunkSize);
  const safeTriedCount =
    step < 5 ? 0 : step >= 8 ? WORDLIST.length : Math.min(WORDLIST.length, (step - 4) * chunkSize);

  const cracked = useMemo(() => {
    const found = new Map<string, string>();
    for (let i = 0; i < naiveTriedCount; i++) {
      if (naiveSet.has(listHashes[i]) && !found.has(listHashes[i])) {
        found.set(listHashes[i], WORDLIST[i]);
      }
    }
    return found;
  }, [naiveTriedCount, naiveSet, listHashes]);

  const safeHits = useMemo(() => {
    let hit = 0;
    for (let i = 0; i < safeTriedCount; i++) {
      if (safeSet.has(listHashes[i])) hit++;
    }
    return hit;
  }, [safeTriedCount, safeSet, listHashes]);

  const activeIndex = inSafe ? safeTriedCount : naiveTriedCount;
  const guess =
    stage === "naive" && activeIndex > 0
      ? { word: WORDLIST[activeIndex - 1], hash: listHashes[activeIndex - 1] }
      : stage === "safe" && activeIndex > 0
        ? { word: WORDLIST[activeIndex - 1], hash: listHashes[activeIndex - 1] }
        : { word: "…", hash: "…" };

  const naiveTotal = naiveSet.size;
  const safeTotal = safeSet.size;
  const pct = naiveTotal ? Math.round((cracked.size / naiveTotal) * 100) : 0;

  const caption = !ready
    ? "Preparing index and wordlist hashes…"
    : stage === "index"
      ? "Imagine the server indexed words with a plain SHA-256 hash instead. Click Next to start guessing from the wordlist."
      : stage === "naive"
        ? "Click Next to test the next batch of wordlist guesses against the plain SHA-256 index."
        : stage === "naiveDone"
          ? `${cracked.size} of ${naiveTotal} distinct words recovered (${pct}%). Click Next to run the same attack against Atlas’s HMAC index.`
          : stage === "safe"
            ? "Now testing the wordlist against Atlas’s real HMAC-SHA256 tokens. Click Next to advance."
            : `0 of ${safeTotal} recovered. Without searchKey, guessing hashes reveals nothing.`;

  if (summaryOnly) {
  return (
    <SummaryCard
      title="DICTIONARY ATTACK — FINAL RESULTS"
      note="Trade-off: HMAC costs nothing extra per search. The price is paid once at login (PBKDF2, 600k iterations), and the searchKey must stay in browser memory."
      onRestartSteps={() => setSummaryOnly(false)}
    >
      <div className="atk-stats" style={{ fontSize: 22 }}>
        <Stat label="NAIVE SHA-256 INDEX" value={`${cracked.size} / ${naiveTotal} recovered`} tone="bad" />
        <Stat label="ATLAS HMAC INDEX" value={`${safeHits} / ${safeTotal} recovered`} tone="good" />
      </div>
    </SummaryCard>
  );
}

  return (
    <>
      {(stage === "naive" || stage === "safe") && (
        <div className="svx-top">
          <div className="svx-bubble purple svx-appear show">{guess.word}</div>
          <span className="svx-label purple svx-appear show">WORDLIST GUESS</span>
          <div className="svx-bubble blue svx-appear show">
            <code>{guess.hash}</code>
          </div>
          <span className="svx-label blue svx-appear show">SHA-256</span>
        </div>
      )}

      <p className="svx-caption" aria-live="polite">{caption}</p>

    <StepBar
        step={step}
        maxStep={ready ? maxStep : -1}
        summaryActive={summaryOnly}
        onPrev={() => setStep((s) => Math.max(0, s - 1))}
        onNext={() => setStep((s) => Math.min(maxStep, s + 1))}
        onDone={() => setSummaryOnly(true)}
        />

      {stage !== "index" && (
        <div className="atk-stats">
          {stage === "done" ? (
            <>
              <Stat label="NAIVE SHA-256 INDEX" value={`${cracked.size} / ${naiveTotal} recovered`} tone="bad" />
              <Stat label="ATLAS HMAC INDEX" value={`${safeHits} / ${safeTotal} recovered`} tone="good" />
            </>
          ) : (
            <>
              <Stat
                label="WORDS TRIED"
                value={`${inSafe ? safeTriedCount : naiveTriedCount} / ${WORDLIST.length}`}
              />
              <Stat
                label="WORDS RECOVERED"
                value={`${inSafe ? safeHits : cracked.size}`}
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
        {(inSafe ? safe : naive).map((e) => {
          const rowsAll = inSafe ? e.tokens : e.items.map((i) => i.hash);
          const wordOf = new Map(e.items.map((i) => [i.hash, i.word]));
          return (
            <article key={e.id} className="svx-panel svx-appear show">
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
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState(0);
  const [summaryOnly, setSummaryOnly] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [rawCounts, setRawCounts] = useState<number[]>([]);
  const [flatCounts, setFlatCounts] = useState<number[]>([]);
  const [beforeGuesses, setBeforeGuesses] = useState<string[]>([]);
  const [afterGuesses, setAfterGuesses] = useState<string[]>([]);
  const [score, setScore] = useState<{ before: number; after: number; overhead: number; fp: number } | null>(null);
  const [realN, setRealN] = useState(0);

  useEffect(() => {
    let alive = true;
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

      const before = rws.map((_, i) => VOCAB[i]);
      const T = rws[0]?.count ?? 0;
      const byTok = [...rws].sort((a, b) => (a.token < b.token ? -1 : 1));
      const rankAfter = new Map(byTok.map((r, i) => [r.token, VOCAB[i]] as const));
      const after = rws.map((r) => rankAfter.get(r.token) ?? "?");

      const hitsBefore = rws.filter((r, i) => r.truth === before[i]).length;
      const hitsAfter = rws.filter((r, i) => r.truth === after[i]).length;
      const sumBefore = rws.reduce((n, r) => n + r.count, 0) || 1;
      const sumAfter = T * rws.length;
      if (!alive) return;

      setRealN(real.length);
      setRows(rws);
      setRawCounts(rws.map((r) => r.count));
      setFlatCounts(rws.map(() => T));
      setBeforeGuesses(before);
      setAfterGuesses(after);
      setScore({ before: hitsBefore, after: hitsAfter, overhead: sumAfter / sumBefore, fp: 1 - sumBefore / sumAfter });
      setReady(true);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Steps:
  // 0: observe raw counts
  // 1: guess against raw counts
  // 2: flatten (pad) counts
  // 3: re-guess against padded counts
  // 4: done
  const maxStep = 4;
  const stage: FreqStage =
    step === 0 ? "observe" : step === 1 ? "guess" : step === 2 ? "flatten" : step === 3 ? "reguess" : "done";

  const N = VOCAB.length;
  const useFlattened = step >= 2;
  const counts = useFlattened ? flatCounts : rawCounts;
  const guesses = step >= 3 ? afterGuesses : beforeGuesses;
  const showGuesses = stage === "guess" || stage === "reguess" || stage === "done";
  const maxBar = Math.max(1, ...(useFlattened ? flatCounts : rawCounts));
  const pc = (n: number) => `${Math.round((n / N) * 100)}%`;

  const caption = !ready
    ? "Computing token frequencies…"
    : stage === "observe"
      ? `Server sees token counts across ${MOCK_N} mock entries${realN ? ` plus your ${realN}` : ""}. Click Next for the attacker’s frequency guess.`
      : stage === "guess"
        ? "Attacker matches rank order of token counts to public word frequencies. Click Next to apply index padding."
        : stage === "flatten"
          ? "Counts are padded up to the highest count so every token appears equally often. Click Next to re-run the attack."
          : stage === "reguess"
            ? "Same frequency attack on padded counts—guesses now match only by chance. Click Next for the summary."
            : `Recovery dropped from ${pc(score?.before ?? 0)} to ${pc(score?.after ?? 0)} (1 in ${N} baseline).`;

  const judge = (i: number) => {
    if (!showGuesses || !guesses[i]) return { text: "…", cls: "" };
    return rows[i]?.truth === guesses[i] ? { text: `${guesses[i]} ✓`, cls: "right" } : { text: `${guesses[i]} ✗`, cls: "wrong" };
  };

  if (summaryOnly && score) {
    return (
        <SummaryCard
        title="FREQUENCY ANALYSIS — FINAL RESULTS"
        note={`Trade-off: the index grows ×${score.overhead.toFixed(1)}, and about ${Math.round(score.fp * 100)}% of the entries a search returns are decoys the client must download, decrypt and discard.`}
        onRestartSteps={() => setSummaryOnly(false)}
        >
        <div className="atk-stats" style={{ fontSize: 22 }}>
            <Stat label="BEFORE: WORDS RECOVERED" value={`${score.before} / ${N} (${pc(score.before)})`} tone="bad" />
            <Stat label="AFTER PADDING" value={`${score.after} / ${N} (${pc(score.after)})`} tone="good" />
        </div>
        </SummaryCard>
    );
    }   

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

      <StepBar
        step={step}
        maxStep={ready ? maxStep : -1}
        summaryActive={summaryOnly}
        onPrev={() => setStep((s) => Math.max(0, s - 1))}
        onNext={() => setStep((s) => Math.min(maxStep, s + 1))}
        onDone={() => setSummaryOnly(true)}
        />

      {score && stage !== "observe" && (
        <div className="atk-stats">
          <Stat label="BEFORE: WORDS RECOVERED" value={`${score.before} / ${N} (${pc(score.before)})`} tone="bad" />
          {stage === "reguess" || stage === "done" ? (
            <Stat label="AFTER PADDING" value={`${score.after} / ${N} (${pc(score.after)})`} tone="good" />
          ) : null}
        </div>
      )}

      <div className="svx-panel" style={{ marginTop: 26 }}>
        <div className="atk-head">
          <span className="svx-panel-label">TOKEN</span>
          <span className="svx-panel-label">ENTRIES CONTAINING IT</span>
          <span className="svx-panel-label">#</span>
          <span className="svx-panel-label" style={{ textAlign: "right" }}>ATTACKER’S GUESS</span>
        </div>
        <ul className="svx-tokens atk-list" style={{ marginTop: 12 }}>
          {rows.map((r, i) => {
            const j = judge(i);
            const pct = maxBar > 0 ? Math.min(100, ((counts[i] ?? 0) / maxBar) * 100) : 0;

            return (
              <li key={r.token} className="atk-row svx-appear show">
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
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState(0);
  const [summaryOnly, setSummaryOnly] = useState(false);
  const [victims, setVictims] = useState<Victim[]>([]);
  const [naiveRes, setNaiveRes] = useState<Verdict[]>([]);
  const [safeRes, setSafeRes] = useState<Verdict[]>([]);

  useEffect(() => {
    let alive = true;
    (async () => {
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
      setReady(true);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Steps:
  // 0: show Entry A & B
  // 1..3: reveal naive verdicts 1..3
  // 4..6: reveal Atlas (AAD) verdicts 1..3
  // 7: done
  const maxStep = 7;
  const stage: TamperStage =
    step === 0 ? "targets" : step <= 3 ? "naive" : step <= 6 ? "safe" : "done";

  const nShown = step <= 0 ? 0 : Math.min(SCENARIOS.length, step);
  const sShown = step <= 3 ? 0 : Math.min(SCENARIOS.length, step - 3);

  const accepted = (r: Verdict[]) => r.filter((v) => v.ok).length;
  const A = victims[0];
  const B = victims[1];

  const caption = !ready
    ? "Preparing ciphertexts and running tamper simulations…"
    : stage === "targets"
      ? "Here are two entries the server can tamper with. Click Next to test edits against a client without ID binding."
      : stage === "naive"
        ? "Click Next to step through each tamper scenario against a naive client (no ID in AAD)."
        : stage === "safe"
          ? "Click Next to step through the same edits against Atlas’s decryptEntry (ID bound as AAD)."
          : `Naive client accepted ${accepted(naiveRes)} of ${SCENARIOS.length} edits. Atlas accepted ${accepted(safeRes)}.`;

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
        <span className="atk-detail faint">click Next to run…</span>
      )}
    </p>
  );

  if (summaryOnly) {
  return (
    <SummaryCard
      title="CIPHERTEXT TAMPERING — FINAL RESULTS"
      note="Bit flips and truncation are caught by the GCM tag in both modes. The swap is the one that needs the id in the AAD."
      onRestartSteps={() => setSummaryOnly(false)}
    >
      <div className="atk-stats" style={{ fontSize: 22 }}>
        <Stat label="NAIVE CLIENT (NO ID BINDING)" value={`${accepted(naiveRes)} / ${SCENARIOS.length} edits accepted`} tone="bad" />
        <Stat label="ATLAS (GCM + ID AS AAD)" value={`${accepted(safeRes)} / ${SCENARIOS.length} edits accepted`} tone="good" />
      </div>
    </SummaryCard>
  );
    }

  return (
    <>
      <p className="svx-caption" aria-live="polite">{caption}</p>

      <StepBar
        step={step}
        maxStep={ready ? maxStep : -1}
        summaryActive={summaryOnly}
        onPrev={() => setStep((s) => Math.max(0, s - 1))}
        onNext={() => setStep((s) => Math.min(maxStep, s + 1))}
        onDone={() => setSummaryOnly(true)}
        />

      {stage === "done" && (
        <div className="atk-stats">
          <Stat label="NAIVE CLIENT (NO ID BINDING)" value={`${accepted(naiveRes)} / ${SCENARIOS.length} edits accepted`} tone="bad" />
          <Stat label="ATLAS (GCM + ID AS AAD)" value={`${accepted(safeRes)} / ${SCENARIOS.length} edits accepted`} tone="good" />
        </div>
      )}

      <div className="svx-list" style={{ paddingLeft: 0, marginTop: 28 }}>
        {[A, B].map((v, i) =>
          v ? (
            <article key={v.id} className="svx-panel svx-appear show">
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
            <article key={s.id} className="svx-panel svx-appear show">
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