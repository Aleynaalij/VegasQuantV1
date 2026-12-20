"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useIsAdmin } from "@/lib/use-admin";
import { supabase } from "@/lib/supabase";
import type { NewSport } from "@/lib/sport-contract";
import { SPORTS } from "@/lib/sports";
import { Shell } from "../ui";

type Counts = {
  selections: number;
  win: number;
  loss: number;
  push: number;
  void: number;
  pending: number;
  /** NBA only: pending selections held for a result conflict or manual review (a subset of pending). */
  review?: number;
};

/** Each sport's published selections, derived from its confirmed-result grader. */
export default function SportRecords({ sport }: { sport: NewSport | "nba" }) {
  return (
    <Shell active="history" sport={sport}>
      <SportRecordsBody sport={sport} />
    </Shell>
  );
}

/** The record without the page frame, for a desk's Record tab. `compact` drops the page heading. */
export function SportRecordsBody({
  sport,
  compact = false,
}: {
  sport: NewSport | "nba";
  compact?: boolean;
}) {
  const admin = useIsAdmin();
  const [retry, setRetry] = useState(0);
  const [counts, setCounts] = useState<Counts | null>(null),
    [gate, setGate] = useState<"private" | "error" | null>(null);
  useEffect(() => {
    // Only a verified owner may request counts. The auth hook rechecks on account or MFA changes.
    setGate(null);
    setCounts(null);
    if (admin !== true) return;
    let live = true,
      generation = 0;
    async function load() {
      if (!live) return;
      const version = ++generation;
      const current = () => live && version === generation;
      try {
        const r = await (sport === "nba"
          ? supabase.rpc("nba_editorial_records")
          : supabase.rpc("sports_records", { p_sport: sport }));
        if (!current()) return;
        if (r.error) {
          if (r.status !== 401 && r.status !== 403 && r.error.code !== "42501")
            throw r.error;
          setGate("private");
          live = false;
          setCounts(null);
          return;
        }
        if (!Number.isSafeInteger(r.data?.selections) || r.data.selections < 0)
          throw Error("Invalid record");
        setGate(null);
        setCounts(r.data as Counts);
      } catch {
        if (current()) {
          setCounts(null);
          setGate("error");
        }
      }
    }
    void load();
    const timer = setInterval(() => void load(), 60000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [sport, retry, admin]);
  const info = SPORTS[sport];
  if (admin !== true || gate === "private")
    return (
      <div className="sport-game record-access">
        {compact ? null : <h1 className="sr-only">{info.name} record</h1>}
        <p className="vq-soft-notice" role="status">
          {admin === null ? "Checking access…" : "Records are private."}
        </p>
        {admin !== null && (
          <Link href="/membership">Sign in with a verified owner account →</Link>
        )}
      </div>
    );
  return (
    <div className="sport-game">
      {compact ? null : (
        <section className="sport-game-head">
          <span className="nba-eyebrow">VEGAS QUANT · {info.label}</span>
          <h1>{info.name} record</h1>
          <p className="sport-empty">
            Published {info.name} selections only, graded from confirmed finals.
            Each sport keeps its own record.
          </p>
        </section>
      )}
      {gate === "error" ? (
        <p role="alert" className="vq-slate-empty">
          The record could not load.{" "}
          <button
            type="button"
            className="text-link"
            onClick={() => {
              setGate(null);
              setRetry((n) => n + 1);
            }}
          >
            Retry
          </button>
        </p>
      ) : !counts ? (
        <p role="status" className="vq-slate-empty desk-loading">
          Loading…
        </p>
      ) : counts.selections === 0 ? (
        <p className="vq-slate-empty">
          No {info.name} selections have been published yet.
        </p>
      ) : (
        <dl className="sport-record">
          {(["win", "loss", "push", "void", "pending"] as const).map((k) => (
            <div key={k}>
              <dt>
                {k === "win"
                  ? "Won"
                  : k === "loss"
                    ? "Lost"
                    : k[0].toUpperCase() + k.slice(1)}
              </dt>
              <dd>
                {counts[k]}
                {k === "pending" && counts.review ? (
                  <small> · {counts.review} in review</small>
                ) : null}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
