"use client";
// Confirmed starting XIs for one Premier League match, from ESPN via /api/soccer/lineups. Shown
// from two hours before kickoff; checks every two minutes until the clubs post their teams.
import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  lineupWindow,
  rows,
  type Lineups,
  type LineupSide,
} from "@/lib/soccer-lineups";
import "./soccer-lineups.css";

const at = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "2-digit",
});

export default function SoccerLineups({
  event,
  start,
  now,
}: {
  event: string;
  start: string;
  now: number;
}) {
  const open = lineupWindow(start, now);
  const [data, setData] = useState<Lineups | null>(null);
  const [failed, setFailed] = useState(false);
  const confirmed = data?.state === "confirmed";
  useEffect(() => {
    if (!open || confirmed || !/^\d{6,12}$/.test(event)) return;
    let live = true;
    const load = async () => {
      try {
        const r = await fetch(`/api/soccer/lineups?event=${event}`);
        if (!r.ok) throw new Error();
        const body = (await r.json()) as Lineups;
        if (live) {
          setData(body);
          setFailed(false);
        }
      } catch {
        if (live) setFailed(true);
      }
    };
    void load();
    const timer = window.setInterval(load, 120_000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [event, open, confirmed]);
  if (!open) return null;
  if (!data || data.state === "pending")
    return (
      <p className="soccer-lineups-wait" role="status">
        <b>Lineups</b>
        <span>
          {failed
            ? "Lineups could not load. Trying again shortly."
            : !data
              ? "Checking for team news…"
              : "Not announced yet. Clubs post their XI about an hour before kickoff; this updates on its own."}
        </span>
      </p>
    );
  return (
    <details className="soccer-lineups" open>
      <summary>
        <span>
          Lineups <em>Confirmed</em>
          <small>
            ESPN · checked {at.format(new Date(data.retrievedAt))} ET
          </small>
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div className="soccer-lineups-grid">
        {data.teams.map((t) => (
          <Side key={t.side} t={t} />
        ))}
      </div>
    </details>
  );
}

function Side({ t }: { t: LineupSide }) {
  return (
    <section aria-label={`${t.abbr} lineup`}>
      <h4>
        {t.abbr}
        {t.formation ? <small>{t.formation}</small> : null}
      </h4>
      <ol>
        {rows(t).map((line, i) => (
          <li key={i} className="soccer-lineups-line">
            {line.map((p) => (
              <span key={p.name}>
                <i>{p.number ?? "–"}</i>
                {p.name}
                {p.pos ? <small>{p.pos}</small> : null}
              </span>
            ))}
          </li>
        ))}
      </ol>
      {t.bench.length ? (
        <p className="soccer-lineups-bench">
          <b>Bench</b> {t.bench.map((p) => p.name).join(", ")}
        </p>
      ) : null}
    </section>
  );
}
