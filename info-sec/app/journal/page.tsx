// info-sec\app\journal\page.tsx

import type { Metadata } from "next";
import JournalApp from "@/components/journal/JournalApp";
import "./journal.css";
import "./journal-serverview.css";
import "./journal-attackview.css";

export const metadata: Metadata = {
  title: "Your Atlas",
  description: "Write, search and explore your private, encrypted journal.",
};

export default function Page() {
  return <JournalApp />;
}