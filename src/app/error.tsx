"use client";
import { recoveryDesk } from "@/lib/sports";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { reportClientError } from "@/lib/client-error-report";
import { Shell } from "@/components/ui";
export default function ErrorPage({
  error,
  retry,
}: {
  error: unknown;
  /** Re-fetches the page's data, then re-renders (reset alone re-renders the same broken state). */
  retry: () => void;
}) {
  const desk = recoveryDesk(usePathname());
  useEffect(() => reportClientError("page", error), [error]);
  return (
    <Shell active="error" {...desk}>
      <div className="fatal" role="alert">
        <h1>The desk hit a snag.</h1>
        <p>
          This page could not load. Your saved challenge, picks and records have
          not been changed.
        </p>
        <div className="fatal-actions">
          <button className="primary" onClick={() => retry()}>
            Try again
          </button>
          <Link className="text-link" href="/methodology">
            Read the methodology while you wait →
          </Link>
        </div>
      </div>
    </Shell>
  );
}
