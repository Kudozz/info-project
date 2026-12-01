"use client";

import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "atlas.walkthrough"; // "done" | "skipped"

const STEPS = [
  { id: "editor", text: "You can write your journal entry here" },
  { id: "sidebar-btn", text: "You can see your previous entries here" },
  { id: "search", text: "You can search through your previous entries here" },
  { id: "server", text: "Peek behind the scenes" },
];

type Phase = "off" | "prompt" | "tour";

/** `replay` is a counter: bump it to restart the tour (e.g. from the "?" button). */
export default function Walkthrough({ replay }: { replay: number }) {
  const [phase, setPhase] = useState<Phase>("off");
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);

  // First visit: ask. If they already answered, stay quiet.
  useEffect(() => {
    try {
      if (!localStorage.getItem(STORAGE_KEY)) setPhase("prompt");
    } catch {
      setPhase("prompt");
    }
  }, []);

  useEffect(() => {
    if (replay > 0) {
      setStep(0);
      setPhase("tour");
    }
  }, [replay]);

  const finish = (value: "done" | "skipped") => {
    try {
      localStorage.setItem(STORAGE_KEY, value);
    } catch {}
    setPhase("off");
  };

  const target = useCallback(
    () => document.querySelector<HTMLElement>(`[data-tour="${STEPS[step].id}"]`),
    [step],
  );
  const measure = useCallback(() => {
    const el = target();
    setRect(el ? el.getBoundingClientRect() : null);
  }, [target]);

  useEffect(() => {
    if (phase !== "tour") return;
    target()?.scrollIntoView({ block: "center", behavior: "smooth" });
    measure();
    const t = setTimeout(measure, 400); // re-measure after the smooth scroll
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      clearTimeout(t);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [phase, step, measure, target]);

  if (phase === "off") return null;

  if (phase === "prompt") {
    return (
      <div className="tour-prompt" role="dialog" aria-label="Walkthrough offer">
        <p>Welcome to Atlas. Want a quick walkthrough?</p>
        <div className="tour-actions">
          <button className="tour-btn solid" onClick={() => { setStep(0); setPhase("tour"); }}>
            Yes, show me
          </button>
          <button className="tour-btn" onClick={() => finish("skipped")}>
            No thanks
          </button>
        </div>
      </div>
    );
  }

  const pad = 8;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const W = Math.min(300, vw - 24);
  const last = step === STEPS.length - 1;

  const tipStyle: React.CSSProperties = rect
    ? {
        width: W,
        left: Math.min(Math.max(rect.left, 12), vw - W - 12),
        ...(rect.bottom + pad + 170 < vh
          ? { top: rect.bottom + pad + 14 }
          : { bottom: vh - rect.top + pad + 14 }),
      }
    : { width: W, left: 12, top: 80 };

  return (
    <>
      {rect && (
        <div
          className="tour-spot"
          style={{
            top: rect.top - pad,
            left: rect.left - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
          }}
        />
      )}
      <div className="tour-tip" style={tipStyle} role="dialog" aria-live="polite">
        <p>{STEPS[step].text}</p>
        <div className="tour-actions">
          <span className="tour-count">{step + 1} of {STEPS.length}</span>
          <span className="tour-spacer" />
          <button className="tour-btn" onClick={() => finish("skipped")}>Skip</button>
          {step > 0 && (
            <button className="tour-btn" onClick={() => setStep(step - 1)}>Back</button>
          )}
          <button
            className="tour-btn solid"
            onClick={() => (last ? finish("done") : setStep(step + 1))}
          >
            {last ? "Done" : "Next"}
          </button>
        </div>
      </div>
    </>
  );
}