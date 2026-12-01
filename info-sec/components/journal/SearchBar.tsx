"use client";

import type { KeyboardEvent } from "react";

interface Props {
  value: string;
  onChange: (v: string) => void;
  /** Fired on Enter. Wired to the Server View later. */
  onSubmit: (v: string) => void;
}

export default function SearchBar({ value, onChange, onSubmit }: Props) {
  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") onSubmit(value.trim());
  }

  return (
    <div className="glass-search" data-tour="search">
      <span className="glass-search-star" aria-hidden="true">✦</span>
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Explore your Atlas"
        aria-label="Search your journal"
        title="Type a keyword and press Enter"
        autoComplete="off"
      />
    </div>
  );
}