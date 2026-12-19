"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  marketLabels,
  sheetFilterLabel,
  sheetRows,
  retainSheetFilters,
  SHEET_PAGE_SIZE,
  type CheatSheetFilters,
  type CheatSheetPayload,
} from "@/lib/nba-cheat-sheet-contract";

const initial: CheatSheetFilters = {
  period: "full",
  game: "",
  market: "",
  side: "",
  book: "",
};
const eastern = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZoneName: "short",
});
class SheetChangedError extends Error {}
async function readSheet(
  sport: "nba" | "nhl",
  q: URLSearchParams,
  signal?: AbortSignal,
) {
  if (process.env.VQ_COMBINED_STAGE_BUILD === "1")
    throw Error("Cheat sheets aren’t enabled in this preview.");
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) throw Error("Sign in to build your cheat sheet.");
  const r = await fetch(`/api/${sport}/cheat-sheet?` + q, {
    cache: "no-store",
    redirect: "error",
    signal,
    headers: { Authorization: "Bearer " + session.access_token },
  });
  if (r.status === 409) throw new SheetChangedError();
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw Error(body.error || "The cheat sheet could not load.");
  }
  return r;
}
export default function NbaCheatSheet({
  sport = "nba",
}: {
  /** NBA has quarter research; NHL is full game only. */
  sport?: "nba" | "nhl";
}) {
  const label = sport === "nhl" ? "NHL" : "NBA";
  const [data, setData] = useState<CheatSheetPayload | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [notice, setNotice] = useState("");
  const generation = useRef(0);
  const [filters, setFilters] = useState(initial);
  const [page, setPage] = useState(0);
  useEffect(() => {
    const ac = new AbortController();
    function load() {
      const index = ++generation.current;
      setBusy(false);
      setNeedsRefresh(false);
      setNotice("");
      setData(null);
      setError("");
      setFilters(initial);
      setPage(0);
      void readSheet(sport, new URLSearchParams(), ac.signal)
        .then((r) => r.json())
        .then((payload: CheatSheetPayload) => {
          if (!ac.signal.aborted && generation.current === index) setData(payload);
        })
        .catch((e: Error) => {
          if (!ac.signal.aborted && generation.current === index) setError(e.message);
        });
    }
    load();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (
        event === "SIGNED_OUT" ||
        event === "SIGNED_IN" ||
        event === "USER_UPDATED"
      )
        {
          ++generation.current;
          setTimeout(() => {
            if (!ac.signal.aborted) load();
          }, 0);
        }
    });
    return () => {
      ++generation.current;
      ac.abort();
      subscription.unsubscribe();
    };
  }, [sport]);
  const rows = data?.rows ?? [];
  const base = rows.filter(
    (r) => r.period === filters.period && r.status !== "unavailable",
  );
  const filtered = sheetRows(rows, filters);
  const visible = filtered.slice(
    page * SHEET_PAGE_SIZE,
    (page + 1) * SHEET_PAGE_SIZE,
  );
  function change(key: keyof CheatSheetFilters, value: string) {
    setPage(0);
    if (!needsRefresh) setError("");
    setNotice("");
    if (key === "period")
      setFilters({ ...initial, period: value === "q1" ? "q1" : "full" });
    else setFilters((prev) => ({ ...prev, [key]: value }));
  }
  async function refreshSheet() {
    if (busy || !needsRefresh) return;
    const index = generation.current;
    setBusy(true);
    setError("");
    try {
      const r = await readSheet(sport, new URLSearchParams());
      const next: CheatSheetPayload = await r.json();
      if (generation.current !== index) return;
      const retained = retainSheetFilters(next.rows, filters);
      const lastPage = Math.max(0, Math.ceil(sheetRows(next.rows, retained).length / SHEET_PAGE_SIZE) - 1);
      setFilters(retained);
      setPage(Math.min(page, lastPage));
      setData(next);
      setNeedsRefresh(false);
      setNotice("Sheet refreshed. Review the updated rows before downloading.");
    } catch (e) {
      if (generation.current === index)
        setError(e instanceof Error ? e.message : "Couldn’t refresh the sheet.");
    } finally {
      if (generation.current === index) setBusy(false);
    }
  }
  async function exportPng() {
    if (busy || needsRefresh || !data || !visible.length) return;
    const index = generation.current;
    setNotice("");
    setBusy(true);
    setError("");
    try {
      const q = new URLSearchParams({
        ...filters,
        format: "png",
        page: String(page),
      });
      for (const r of visible) q.append("row", r.id);
      const r = await readSheet(sport, q);
      const blob = await r.blob();
      if (generation.current !== index) return;
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = `Vegas-Quant-${label}-${data.slate}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 30000);
    } catch (e) {
      if (generation.current === index) {
        if (e instanceof SheetChangedError) {
          setNeedsRefresh(true);
          setError("A line or result changed. Refresh and review the sheet before downloading.");
        } else {
          setError(e instanceof Error ? e.message : "Couldn’t export the sheet.");
        }
      }
    } finally {
      if (generation.current === index) setBusy(false);
    }
  }
  const choices: [keyof CheatSheetFilters, string, Map<string, string>][] = [
    [
      "market",
      "Market",
      new Map(base.map((r) => [r.market, marketLabels[r.market]])),
    ],
    [
      "side",
      "Side",
      new Map(base.map((r) => [r.side, r.side === "over" ? "Over" : "Under"])),
    ],
    ["game", "Game", new Map(base.map((r) => [r.gameId, r.matchup]))],
    [
      "book",
      "Sportsbook",
      new Map(base.flatMap((r) => (r.book ? [[r.book, r.book] as const] : []))),
    ],
  ];
  return (
    <section
      className="h3-section"
      aria-labelledby="nba-cheat-title"
      style={{ padding: "1rem" }}
    >
      <h1 id="nba-cheat-title">Build My Cheat Sheet</h1>
      {!data && !error && <p role="status">Loading tonight’s {label} slate…</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!data && error && (
        <p>
          <Link href="/membership">Sign in or check research access</Link>
        </p>
      )}
      {data && (
        <>
          <p>
            {data.slate} · {sheetFilterLabel(filters, rows)}
          </p>
          {sport === "nba" && (
          <label>
            Period{" "}
            <select
              disabled={busy}
              value={filters.period}
              onChange={(e) => change("period", e.target.value)}
            >
              <option value="full">Full Game</option>
              <option value="q1">1st Quarter</option>
            </select>
          </label>
          )}
          <details style={{ margin: "0.75rem 0" }}>
            <summary>Customize</summary>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.75rem" }}>
              {choices
                .filter(([, , values]) => values.size > 0)
                .map(([key, label, values]) => (
                  <label key={key}>
                    {label}{" "}
                    <select
                      disabled={busy}
                      value={filters[key]}
                      onChange={(e) => change(key, e.target.value)}
                    >
                      <option value="">All</option>
                      {[...values].map(([id, text]) => (
                        <option key={id} value={id}>
                          {text}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              <button
                type="button"
                disabled={busy}
                onClick={() => change("period", filters.period)}
              >
                Reset filters
              </button>
            </div>
          </details>
          {filters.period === "q1" && (
            <p>
              {data.quarterUnavailable
                ? "Recorded first-quarter coverage could not be checked."
                : "First-quarter research references are not sportsbook quotes."}
            </p>
          )}
          {data.teamUnverified ? (
            <p>
              {sport === "nhl"
                ? `${data.teamUnverified} listed ${data.teamUnverified === 1 ? "skater is" : "skaters are"} left out: the name didn’t match exactly one player with a verified current team.`
                : data.teamUnverified === 1
                  ? "1 player on tonight’s teams is left out: no sportsbook listing for tonight verifies his current team."
                  : `${data.teamUnverified} players on tonight’s teams are left out: no sportsbook listing for tonight verifies their current team.`}
            </p>
          ) : null}
          <p role="status">
            {filtered.length
              ? `${page * SHEET_PAGE_SIZE + 1}–${page * SHEET_PAGE_SIZE + visible.length} of ${filtered.length} results`
              : base.length
                ? "No rows match those filters."
                : "No verified rows for this slate and period."}
          </p>
          <button
            className="vq-btn"
            type="button"
            disabled={busy || (!needsRefresh && !visible.length)}
            onClick={() => void (needsRefresh ? refreshSheet() : exportPng())}
          >
            {needsRefresh
              ? busy ? "Refreshing sheet…" : "Refresh sheet"
              : busy ? "Preparing sheet…" : "Download shareable PNG"}
          </button>
          <ul
            style={{
              listStyle: "none",
              padding: 0,
              display: "grid",
              gap: "0.75rem",
              gridTemplateColumns:
                "repeat(auto-fit, minmax(min(100%, 16rem), 1fr))",
            }}
          >
            {visible.map((r) => (
              <li
                key={r.id}
                style={{
                  minWidth: 0,
                  overflowWrap: "anywhere",
                  border: "1px solid #8b6875",
                  borderRadius: 12,
                  padding: "0.75rem",
                }}
              >
                <strong>{r.player}</strong>
                <div>{r.matchup}</div>
                <div>
                  {marketLabels[r.market]} ·{" "}
                  {r.side === "over" ? "Over" : "Under"} {r.line}
                </div>
                <div>
                  {r.status === "reference"
                    ? "Research reference · no sportsbook price"
                    : `${r.status === "stale" ? "Last recorded · " : ""}${r.book ?? "Book unavailable"}${r.price !== null ? " · " + (r.price > 0 ? "+" : "") + r.price : ""}${r.observedAt ? " · " + eastern.format(new Date(r.observedAt)) : ""}`}
                </div>
                <p>
                  {r.sample
                    ? `Cleared in ${r.hits} of ${r.sample} recorded appearances · ${r.misses} missed${r.pushes ? ` · ${r.pushes} ${r.pushes === 1 ? "push" : "pushes"}` : ""}`
                    : "No recorded appearances for this sample"}
                </p>
                {r.href?.startsWith(`/${sport}/`) && (
                  <Link href={r.href}>View player research for {r.player}</Link>
                )}
              </li>
            ))}
          </ul>
          {filtered.length > SHEET_PAGE_SIZE && (
            <nav aria-label="Cheat sheet pages">
              <button
                type="button"
                disabled={!page || busy}
                onClick={() => setPage(page - 1)}
              >
                Previous page
              </button>{" "}
              <button
                type="button"
                disabled={
                  (page + 1) * SHEET_PAGE_SIZE >= filtered.length || busy
                }
                onClick={() => setPage(page + 1)}
              >
                Next page
              </button>
            </nav>
          )}
          <p>
            This sheet covers up to 24 players from the slate. Historical
            results are not a forecast.
          </p>
        </>
      )}
    </section>
  );
}
