"use client";
import { useEffect, useState } from "react";
import { onUserChange } from "@/lib/auth-user";
import { supabase } from "@/lib/supabase";
import type { CompetitionReport } from "@/lib/competition-research";
import type { SportGame } from "@/lib/sport-contract";
import type { SoccerMatchPage } from "@/lib/soccer-match";
import { easternDay, type Competition } from "@/lib/soccer-competitions";
import { RecordRows } from "./epl-report";

type Detail = {
  comparison?: Pick<
    import("@/lib/soccer-desk").ThreeWay,
    "fair" | "observedAt"
  > | null;
  report: CompetitionReport;
  match: SoccerMatchPage | null;
};
const pct = (n: number) => (100 * n).toFixed(1) + "%";
/** The goals markets this league's validation cleared (null = under review). */
const goals = (f: NonNullable<CompetitionReport["model"]>) =>
  (
    [
      ["Over 1.5", f.over15],
      ["Over 2.5", f.over],
      ["Both score", f.btts],
    ] as const
  ).flatMap(([k, v]) => (typeof v === "number" ? [`${k} ${pct(v)}`] : []));
export function CompetitionDetail({ report: r, match, comparison }: Detail) {
  const f = r.model;
  return (
    <>
      {r.missing > 0 && (
        <p role="status">
          Incomplete history · {r.missing} of 9 periods unavailable. Figures
          cover recorded games only.
        </p>
      )}
      {f ? (
        <>
          <strong>Experimental forecast · 90 minutes</strong>
          <div className="epl-row">
            <b>{r.home.name}</b>Draw<b>{r.away.name}</b>
          </div>
          <div className="epl-row epl-chance">
            {f.p.map((v, i) => (
              <b key={i}>{pct(v)}</b>
            ))}
          </div>
          <p>
            {comparison && (
              <span>
                Book consensus without margin · home {pct(comparison.fair.home)}{" "}
                / draw {pct(comparison.fair.draw)} / away{" "}
                {pct(comparison.fair.away)} ·{" "}
                {new Date(comparison.observedAt).toLocaleTimeString("en-US", {
                  timeZone: "America/New_York",
                })}{" "}
                ET
                <br />
              </span>
            )}
            Projected goals{" "}
            <b>
              {f.h.toFixed(2)} – {f.a.toFixed(2)}
            </b>
          </p>
          {goals(f).length ? <p>{goals(f).join(" · ")}</p> : null}
          <small>
            {f.n} competition results · goals only · no lineup or card
            adjustment. Tested on this league&apos;s last 12 months; markets
            that did not beat the league average stay under review.
          </small>
        </>
      ) : (
        <p>{r.reason}</p>
      )}
      {r.through && (
        <small>ESPN · regulation results through {r.through}</small>
      )}
      {[r.home, r.away].map((t) => (
        <details key={t.name}>
          <summary>
            {t.name} ·{" "}
            {t.recent
              .map((m) => m.result)
              .reverse()
              .join(" ") || "No results"}
          </summary>
          {t.recent.map((m) => (
            <p key={m.date}>
              {m.date} · {m.home} {m.hg}–{m.ag} {m.away}
            </p>
          ))}
        </details>
      ))}
      <small>Last five in competition · latest on right</small>
      {(r.home.overall || r.away.overall) && (
        <>
          <RecordRows r={r} venue={false} />
          <RecordRows r={r} venue />
        </>
      )}
      <details>
        <summary>Last five meetings · this competition</summary>
        {r.meetings.length ? (
          r.meetings.map((m) => (
            <p key={m.id}>
              {m.date} · {m.home} {m.hg}–{m.ag} {m.away}
            </p>
          ))
        ) : (
          <p>No verified meetings in this window.</p>
        )}
      </details>
      {!!match?.meetings.length && (
        <details>
          <summary>Head-to-head across competitions</summary>
          {match.meetings.map((m) => (
            <p key={m.event}>
              {m.kickoff.slice(0, 10)} · {m.competition} · {m.home.name}{" "}
              {m.home.score}–{m.away.score} {m.away.name} {m.finish}
            </p>
          ))}
        </details>
      )}
      {!match ? (
        <p>ESPN match summary unavailable.</p>
      ) : (
        match.state !== "upcoming" && (
          <>
            {match.stats.length ? (
              <strong>Match stats · home / away</strong>
            ) : (
              <p>Match stats unavailable.</p>
            )}
            {match.stats.map((s) => (
              <div className="epl-row" key={s.label}>
                <b>{s.home}</b>
                {s.label}
                <b>{s.away}</b>
              </div>
            ))}
            {match.events.map((e, i) => (
              <p key={i}>
                {e.minute} · {e.side && match[e.side].name} {e.kind} ·{" "}
                {e.player ?? "Player unreported"}{" "}
                {e.assist && " · Assist " + e.assist}
              </p>
            ))}
          </>
        )
      )}
    </>
  );
}
export default function CompetitionPanel({
  league,
  game,
}: {
  league: Competition;
  game: SportGame;
}) {
  const [open, setOpen] = useState(false),
    [detail, set] = useState<Detail | null>(null),
    [message, status] = useState("");
  const { id, provider_id, start_time } = game;
  useEffect(() => {
    if (!open) return;
    let control: AbortController | undefined;
    async function load() {
      control?.abort();
      const c = (control = new AbortController());
      try {
        const token = (await supabase.auth.getSession()).data.session
          ?.access_token;
        if (c.signal.aborted) return;
        if (!token) {
          set(null);
          status("Sign in with research access to see this report.");
          return;
        }
        const q = new URLSearchParams({
          league,
          event: provider_id,
          date: easternDay.format(Date.parse(start_time)),
        });
        const res = await fetch("/api/soccer/competition?" + q, {
          cache: "no-store",
          redirect: "error",
          signal: AbortSignal.any([c.signal, AbortSignal.timeout(18000)]),
          headers: { Authorization: "Bearer " + token },
        });
        if (c.signal.aborted) return;
        if ([401, 403].includes(res.status)) {
          set(null);
          status("Research access required.");
          return;
        }
        if (!res.ok) throw Error();
        const data: Detail = await res.json();
        if (
          data.report.id !== id ||
          data.report.start !== start_time ||
          (data.match &&
            (data.match.league !== league || data.match.event !== provider_id))
        )
          throw Error();
        if (!c.signal.aborted) {
          set(data);
          status("");
        }
      } catch {
        if (!c.signal.aborted) {
          set(null);
          status("Report unavailable. Reopen to retry.");
        }
      }
    }
    const stop = onUserChange(() => {
      control?.abort();
      set(null);
      setOpen(false);
    });
    void load();
    const timer = setInterval(load, 60000);
    return () => {
      stop();
      control?.abort();
      clearInterval(timer);
    };
  }, [open, id, league, provider_id, start_time]);
  return (
    <details
      className="epl-report"
      open={open}
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
        if (!e.currentTarget.open) {
          set(null);
          status("");
        }
      }}
    >
      <summary>Form, head-to-head &amp; match research</summary>
      {open &&
        (detail ? (
          <CompetitionDetail {...detail} />
        ) : (
          <p role="status">{message || "Loading competition results…"}</p>
        ))}
    </details>
  );
}
