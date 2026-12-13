"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { viewerAuth } from "@/lib/viewer-auth";
import { nflContractSeason, nflIncentiveCard } from "@/lib/nfl-incentives";
import { CONTRACT_DISCLAIMER } from "@/lib/contract-intelligence";
import { Counter } from "./nfl-counter";
import { belongs, type Room } from "@/lib/nfl-counter";
import type { CreditBox } from "@/lib/nfl-credit";
import { needsReports } from "@/lib/nfl-report-games";
import type { Report } from "@/lib/nfl-report-batch";
import { markets } from "@/lib/nfl-credit";
import { categoryLabel } from "@/lib/contract-intelligence";
import styles from "./nfl-incentives.module.css";

type Card = NonNullable<ReturnType<typeof nflIncentiveCard>>;
const date = (t: number) =>
  new Date(t).toLocaleDateString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const num = (n: number) =>
  n.toLocaleString("en-US", { maximumFractionDigits: 2 });

async function reported(): Promise<Report[]> {
  try {
    const session = (await supabase.auth.getSession()).data.session;
    if (!session) return [];
    const response = await fetch("/api/nfl/incentives", {
      cache: "no-store",
      headers: { Authorization: "Bearer " + session.access_token },
    });
    if (!response.ok) return [];
    const rows = await response.json();
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}
async function read(gameId?: string) {
  const now = Date.now();
  const { data, error } = await supabase
    .from("contract_incentives")
    .select(
      `id,season,published,verification_status,incentive_status,last_verified_at,category,measure,threshold,payout_usd,tier,team_dependent,conditions,
 contracts!inner(status,team,effective_from,effective_to,contract_players!inner(league,display_name,league_player_id,espn_id)),
 contract_incentive_sources(stance,contract_sources(url,publisher,kind)),
 contract_incentive_progress(as_of,stat_value,games_remaining,stat_source,computed)`,
    )
    .eq("season", nflContractSeason(now))
    .eq("published", true)
    .eq("measure", "total")
    .eq("incentive_status", "active")
    .in("verification_status", ["corroborated", "primary_verified"])
    .gt("last_verified_at", new Date(now - 30 * 86400000).toISOString())
    .eq("contracts.status", "active")
    .eq("contracts.contract_players.league", "nfl")
    .eq("contract_incentive_sources.stance", "supports")
    .order("as_of", {
      referencedTable: "contract_incentive_progress",
      ascending: false,
    })
    .limit(1, { referencedTable: "contract_incentive_progress" })
    .order("id");
  if (error || !data) throw new Error("Unavailable");
  const verified = data
    .map((r) => nflIncentiveCard(r, Date.now()))
    .filter((c): c is Card => !!c)
    .sort(
      (a, b) =>
        a.player.localeCompare(b.player) ||
        a.category.localeCompare(b.category) ||
        a.threshold - b.threshold,
    );
  if (!needsReports(gameId)) return verified;
  const leads = (await reported()).filter(
    (r) =>
      !verified.some(
        (v) =>
          (v.athlete === r.athlete || v.player === r.player) &&
          v.stat === markets[r.metric] &&
          v.threshold === r.threshold,
      ),
  );
  return [...verified, ...leads];
}

export default function NflIncentives({
  room,
  box,
  delayed,
}: {
  room?: Room;
  box?: CreditBox;
  delayed?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [all, setCards] = useState<(Card | Report)[] | null>(null);
  useEffect(() => {
    let generation = 0;
    let timer: number;
    function refresh() {
      const request = ++generation;
      window.clearTimeout(timer);
      setCards(null);
      if (document.visibilityState === "hidden") return;
      timer = window.setTimeout(async () => {
        try {
          const { data } = await viewerAuth.getSession();
          if (!data.session || request !== generation) return;
          const rows = await read(room?.id);
          if (request === generation) setCards(rows);
        } catch {
          /* Hide the panel if access or data can't be confirmed. */
        }
      }, 0);
    }
    const { data } = viewerAuth.onAuthStateChange(refresh);
    document.addEventListener("visibilitychange", refresh);
    const interval = window.setInterval(refresh, 60000);
    refresh();
    return () => {
      generation++;
      window.clearTimeout(timer);
      window.clearInterval(interval);
      data.subscription.unsubscribe();
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [room?.id]);
  const cards = room
    ? all?.filter((c) => c.baseline && belongs(c.baseline, room))
    : all;
  if (!cards?.length) return null;
  return (
    <section className={styles.radar} aria-labelledby="nfl-incentives">
      <h2 id="nfl-incentives">
        {room ? "Game incentives" : "NFL incentive radar"}
      </h2>
      <p>{CONTRACT_DISCLAIMER}</p>
      {(expanded ? cards : cards.slice(0, 2)).map((c) => {
        if ("metric" in c)
          return (
            <article key={c.id}>
              <small>{c.team} · 2026 · Reported incentive</small>
              <h3>{c.player}</h3>
              <strong>
                {categoryLabel(markets[c.metric]).label} · {num(c.threshold)}
              </strong>
              <p>
                Reported by{" "}
                <a href={c.url} target="_blank" rel="noopener noreferrer">
                  {c.publisher} ↗
                </a>
                Terms and eligibility unconfirmed. Checked {date(c.checked)}.
              </p>
              {c.baseline ? (
                <Counter
                  desk={!room}
                  baseline={c.baseline}
                  box={box}
                  delayed={delayed}
                />
              ) : (
                <>
                  <progress
                    aria-label="Season progress"
                    max={c.threshold}
                    value={Math.min(c.threshold, c.value)}
                  />
                  <b>
                    {num(c.value)} of {num(c.threshold)} ·{" "}
                    {c.value >= c.threshold
                      ? "Stat target reached"
                      : num(c.threshold - c.value) + " remaining"}
                  </b>
                  <a href={c.source}>NFL through Week {c.throughWeek} ↗</a>
                  <small>Payment unconfirmed.</small>
                </>
              )}
            </article>
          );
        const p = c.progress;
        return (
          <article key={c.id}>
            <small>
              {c.team} · {c.season} · Verified incentive · Tier {c.tier}
            </small>
            <h3>{c.player}</h3>
            <strong>
              {c.baseline?.metric === "soloTackles"
                ? "Solo tackles"
                : c.baseline?.metric === "totalTackles"
                  ? "Combined tackles"
                  : c.category}{" "}
              · {num(c.threshold)}
            </strong>
            {c.baseline && (
              <Counter
                desk={!room}
                baseline={c.baseline}
                box={box}
                delayed={delayed}
              />
            )}
            {c.teamDependent && <b>Team result required</b>}
            {c.conditions.map((v, i) => (
              <p key={i}>{v.text}</p>
            ))}
            {c.baseline ? null : p ? (
              <>
                <progress aria-label={c.category} value={p.percent} max={100} />
                <b>
                  {num(p.current)} of {num(c.threshold)} · {num(p.percent)}%
                </b>
                <p>
                  {p.remaining > 0
                    ? num(p.remaining) + " remaining"
                    : "Stat threshold reached"}{" "}
                  · {p.left} team games left
                </p>
                {p.pace !== null && <p>Needed per team game · {num(p.pace)}</p>}
                <small>
                  nflverse · Week {p.week} data · {date(p.time)}
                </small>
              </>
            ) : (
              <p>Progress unavailable</p>
            )}
            <details>
              <summary>Sources · Verified {date(c.verified)}</summary>
              {c.sources.map((s, i) => (
                <a
                  key={i}
                  href={s.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {s.publisher} ↗
                </a>
              ))}
            </details>
          </article>
        );
      })}
      {cards.length > 2 && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? "Show fewer incentives"
            : "Show all " + cards.length + " incentives"}
        </button>
      )}
    </section>
  );
}
