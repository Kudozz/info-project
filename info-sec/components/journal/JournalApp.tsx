"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { bodyFont, headingFont, logoFont } from "@/lib/fonts";
import { ApiError } from "@/lib/http";
import { clearSession, useSession } from "@/lib/session";
import {
  deleteEntry,
  listEntries,
  saveEntry,
  searchEntries,
  titleFrom,
  type Ctx,
  type JournalEntry,
} from "@/lib/api";
import SearchBar from "./SearchBar";
import ServerView, { type SearchState } from "./ServerView";
import Walkthrough from "./Walkthrough";
import AttackView from "./AttackView";

type Status = "idle" | "saving" | "saved" | "error";
const AUTOSAVE_MS = 1000;
const RETRY_MS = 5000;

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

export default function JournalApp() {
  const router = useRouter();
  const session = useSession();

  const [entries, setEntries] = useState<JournalEntry[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [view, setView] = useState<"journal" | "server" | "attack">("journal");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<SearchState | null>(null);
  const [searchNote, setSearchNote] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [tourRun, setTourRun] = useState(0);

  // Refs hold the "current entry" so debounced saves never read stale state.
  const ctxRef = useRef<Ctx | null>(null);
  ctxRef.current = session ? { token: session.token, keys: session.keys } : null;
  const idRef = useRef<string | null>(null);
  const createdRef = useRef<string | null>(null);
  const bodyRef = useRef("");
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef<Promise<unknown> | null>(null);
  const runCount = useRef(0);

  const handleError = useCallback((e: unknown) => {
    // Expired or invalid JWT: drop the in-memory keys and go back to login.
    if (e instanceof ApiError && e.status === 401) clearSession();
    else console.error(e);
  }, []);

  // Route guard: no session in memory (refresh, logout, expiry) means log in again.
  useEffect(() => {
    if (!session) router.replace("/login");
  }, [session, router]);

  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    listEntries({ token: session.token, keys: session.keys })
      .then((list) => {
        if (cancelled) return;
        setEntries(list);
        setLoaded(true);
      })
      .catch(handleError);
    return () => {
      cancelled = true;
    };
  }, [session, handleError]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  // Close the right-click menu on any click, scroll or Escape.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  const persist = useCallback(async () => {
    if (inflight.current) await inflight.current.catch(() => {}); // serialize saves
    if (!dirty.current) return;
    const c = ctxRef.current;
    if (!c) return;
    const text = bodyRef.current;
    dirty.current = false;
    if (!text.trim()) {
      setStatus("idle");
      return;
    }
    idRef.current ??= crypto.randomUUID();
    createdRef.current ??= new Date().toISOString();
    setStatus("saving");
    const job = saveEntry(c, { id: idRef.current, body: text, createdAt: createdRef.current });
    inflight.current = job;
    try {
      const saved = await job;
      setActiveId(saved.id);
      setEntries((prev) => [saved, ...prev.filter((e) => e.id !== saved.id)]);
      setStatus(dirty.current ? "saving" : "saved");
    } catch (e) {
      dirty.current = true; // keep the text; retry shortly or on the next keystroke
      setStatus("error");
      handleError(e);
      timer.current = setTimeout(persist, RETRY_MS);
    } finally {
      if (inflight.current === job) inflight.current = null;
    }
  }, [handleError]);

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    await persist();
  }, [persist]);

  function onType(value: string) {
    setBody(value);
    bodyRef.current = value;
    dirty.current = true;
    setStatus("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(persist, AUTOSAVE_MS);
  }

  function load(entry: JournalEntry | null) {
    idRef.current = entry?.id ?? null;
    createdRef.current = entry?.createdAt ?? null;
    bodyRef.current = entry?.body ?? "";
    dirty.current = false;
    setActiveId(entry?.id ?? null);
    setBody(entry?.body ?? "");
    setStatus(entry ? "saved" : "idle");
  }

  async function open(entry: JournalEntry | null) {
    await flush(); // never lose the entry we're leaving
    load(entry);
    setView("journal");
  }

  async function remove(id: string) {
    setMenu(null);
    const c = ctxRef.current;
    if (!c) return;
    try {
      await deleteEntry(c, id);
    } catch (e) {
      handleError(e);
      return;
    }
    if (id === idRef.current) {
      if (timer.current) clearTimeout(timer.current);
      load(null);
    }
    setEntries((prev) => prev.filter((e) => e.id !== id));
    setSearch((s) => {
      if (!s) return s;
      const matches = new Set(s.matches);
      matches.delete(id);
      return { ...s, matches };
    });
  }

  async function runSearch(q: string) {
    const c = ctxRef.current;
    if (!c) return;
    if (!q) {
      setSearch(null);
      setSearchNote(null);
      return;
    }
    await flush(); // make sure the latest text is indexed before searching
    try {
      const res = await searchEntries(c, q);
      if (res.tokens.length === 0) {
        setSearch(null);
        setSearchNote("Try a longer or less common word. Very short and filler words like “the” aren’t indexed.");
        return;
      }
      setSearchNote(null);
      runCount.current += 1;
      setSearch({ query: q, tokens: res.tokens, matches: new Set(res.matches), runId: runCount.current });
      if (view === "journal" && window.innerWidth >= 768) setSidebarOpen(true);
    } catch (e) {
      handleError(e);
      setSearchNote("Search failed. Check your connection and try again.");
    }
  }

  function clearSearch() {
    setSearch(null);
    setSearchNote(null);
    setQuery("");
  }

  async function logout() {
    await flush();
    clearSession(); // keys and JWT are dropped; the guard sends us to /login
  }

  if (!session) return null;

  const visible = search ? entries.filter((e) => search.matches.has(e.id)) : entries;
  const title = body.trim() ? titleFrom(body) : null;

  const toggleBtn = (
    <button
      className="glass-btn round"
      data-tour="sidebar-btn"
      onClick={() => setSidebarOpen((o) => !o)}
      aria-expanded={sidebarOpen}
      aria-label={sidebarOpen ? "Close past entries" : "Open past entries"}
      title="Past entries"
    >
      {sidebarOpen ? "‹" : "☰"}
    </button>
  );

  return (
    <div className={`${bodyFont.className} journal-shell`}>
      <div className="stars-layer" aria-hidden="true" />
      <div className="stars-layer b" aria-hidden="true" />

      <header className="top-bar m-5">
        <div className="top-left">
          <span className={`${logoFont.className} top-logo`}>Atlas</span>
        </div>
        <div className="top-right flex gap-4">
            <button
            className="glass-btn round mr-2 mt-1"
            onClick={() => {
              setView("journal");
              setTourRun((n) => n + 1);
            }}
            title="Replay the walkthrough"
            aria-label="Replay the walkthrough"
          >
            ?
          </button>
          <button
            className="glass-btn"
            data-tour="server"
            title="Peek behind the scenes: what the server sees"
            onClick={() => setView((v) => (v === "server" ? "journal" : "server"))}
          >
            {view === "server" ? "journal" : "server view"}
          </button>
          <button
            className="glass-btn"
            data-tour="attack view"
            title="Simulate attacks"
            onClick={() => setView((v) => (v === "attack" ? "journal" : "attack"))}
          >
            {view === "attack" ? "journal" : "attack view"}
          </button>
          <button className="glass-btn" onClick={logout} title="Log out and wipe your keys from memory">
            log out
          </button>
        </div>
      </header>

      <SearchBar value={query} onChange={setQuery} onSubmit={runSearch}/>

      {(search || searchNote) && (
        <div className="search-status mx-auto mt-10" role="status">
          {search ? (
            <>
              <span >
                {search.matches.size} {search.matches.size === 1 ? "entry matches" : "entries match"} “{search.query}”
              </span>
              <button className="ml-4" onClick={clearSearch}>Clear</button>
            </>
          ) : (
            <span>{searchNote}</span>
          )}
        </div>
      )}

      <div className="stage">
        {sidebarOpen && <div className="scrim" onClick={() => setSidebarOpen(false)} />}

        <aside className={`sidebar glass ${sidebarOpen ? "open" : ""}`} aria-hidden={!sidebarOpen}>
          <div className="sidebar-inner">
            <button className="new-entry" onClick={() => open(null)} title="Start a blank entry">
              + New entry
            </button>
            <ul className="entry-list">
              {loaded && visible.length === 0 && (
                <li className="entry-empty">
                  {search ? "No entries match this search." : "No entries yet. Start writing and it will appear here."}
                </li>
              )}
              {visible.map((e) => (
                <li key={e.id}>
                  <button
                    className={`entry-item ${e.id === activeId ? "active" : ""}`}
                    onClick={() => {
                      open(e);
                      if (window.innerWidth < 768) setSidebarOpen(false);
                    }}
                    onContextMenu={(ev) => {
                      ev.preventDefault();
                      setMenu({ x: ev.clientX, y: ev.clientY, id: e.id });
                    }}
                    title="Click to open, right-click to delete"
                  >
                    <span className="entry-title">{e.title}</span>
                    <span className="entry-date">{fmtDate(e.createdAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </aside>

        <main className="panel-col">
          {view === "server" ? (
            <ServerView entries={entries} search={search} leading={toggleBtn} />
          ) : view === "attack" ? (
            <AttackView entries={entries} leading={toggleBtn} />
          ) : (
            <section className="panel glass" data-tour="editor">
              <div className="panel-head mb-5">
                {toggleBtn}
                <h1 className={`!text-5xl ${logoFont.className}`}>Begin mapping...</h1>
                <span className={`save-state ${status}`} role="status">
                  {status === "saving" && "Saving…"}
                  {status === "saved" && "Saved ✓"}
                  {status === "error" && "Not saved"}
                </span>
              </div>

              <p className={`title-preview ${title ? "" : "empty"}`}>
                {title ?? "No title"}
              </p>

              <textarea
                className="editor"
                value={body}
                onChange={(e) => onType(e.target.value)}
                placeholder={"Title\nStart your jomynany"}
                aria-label="Journal entry"
                spellCheck
              />
            </section>
          )}
        </main>
      </div>

      {menu && (
        <div className="ctx-menu" style={{ top: menu.y, left: menu.x }} role="menu">
          <button role="menuitem" onClick={() => remove(menu.id)}>Delete entry</button>
        </div>
      )}

      <Walkthrough replay={tourRun} />
    </div>
  );
}