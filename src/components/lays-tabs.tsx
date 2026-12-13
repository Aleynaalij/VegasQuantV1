import Link from "next/link";
import "@/app/lays-tabs.css";

/**
 * One Lays hub (audit, Dec 12: "My saved lays" read empty while a separate "My lays" list below had
 * records, and Tailed was its own surface). Build and Saved are on /parlays, Tailed has its page;
 * the records stay separate underneath.
 */
export default function LaysTabs({ current }: { current: "build" | "tailed" }) {
  return (
    <nav className="lays-tabs" aria-label="Your lays">
      <Link
        href="/parlays"
        aria-current={current === "build" ? "page" : undefined}
      >
        Build
      </Link>
      <Link href="/parlays#saved">Saved</Link>
      <Link
        href="/parlays/tailed"
        aria-current={current === "tailed" ? "page" : undefined}
      >
        Tailed
      </Link>
    </nav>
  );
}
