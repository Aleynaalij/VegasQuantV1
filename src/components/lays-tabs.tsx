"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import "@/app/lays-tabs.css";

/**
 * One Lays hub (audit, Dec 12: "My saved lays" read empty while a separate "My lays" list below had
 * records, and Tailed was its own surface). Build and Saved are on /parlays, Tailed has its page;
 * the records stay separate underneath.
 */
export default function LaysTabs({ current }: { current: "build" | "tailed" }) {
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    const sync = () =>
      setSaved(current === "build" && location.hash === "#saved");
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [current]);
  return (
    <nav className="lays-tabs" aria-label="Your lays">
      <Link
        href="/parlays"
        onClick={() => setSaved(false)}
        aria-current={current === "build" && !saved ? "page" : undefined}
      >
        Build
      </Link>
      {current === "build" ? (
        <a href="#saved" aria-current={saved ? "page" : undefined}>
          Saved
        </a>
      ) : (
        <Link href="/parlays#saved">Saved</Link>
      )}
      <Link
        href="/parlays/tailed"
        aria-current={current === "tailed" ? "page" : undefined}
      >
        Tailed
      </Link>
    </nav>
  );
}
