"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { viewerAuth } from "@/lib/viewer-auth";
import { nflContractSeason, nflIncentiveCard } from "@/lib/nfl-incentives";
import TeamLogo from "../team-logo";
import { ChevronDown } from "lucide-react";
import { CONTRACT_DISCLAIMER } from "@/lib/contract-intelligence";
import { Award, CircleCheck } from "lucide-react";
import NflSheet from "../nfl-sheet";
import { code, fixture, matchup, near } from "@/lib/nfl-slate";
import type { MatchupGame } from "@/lib/matchups";
import { Counter, deskTotal } from "./nfl-counter";
import { belongs, type Room } from "@/lib/nfl-counter";
import type { CreditBox } from "@/lib/nfl-credit";
import { acceptDeskBox, deskEvents } from "@/lib/nfl-desk-box";
import { needsReports, reportsActive } from "@/lib/nfl-report-games";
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
export async function readIncentives(gameId?: string) {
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
  if (!reportsActive(now) || !needsReports(gameId, now)) return verified;
  const leads = (await reported()).filter(
    (r) =>
      r.milestone ||
      !verified.some(
        (v) =>
          ((r.athlete && v.athlete === r.athlete) || v.player === r.player) &&
          v.stat === markets[r.metric] &&
          v.threshold === r.threshold,
      ),
  );
  return [...verified, ...leads];
}

// Only after a successful member read. One shared Game Room fetch per event,
// even if several players or thresholds use the same cumulative box.
function useDeskBoxes(key: string) {
  const [boxes, setBoxes] = useState<Record<string, CreditBox>>({});
  useEffect(() => {
    if (!key) {
      setBoxes({});
      return;
    }
    const controller = new AbortController();
    const due = new Map<string, number>();
    async function tick() {
      if (document.hidden) return;
      for (const event of key.split(",")) {
        if ((due.get(event) ?? 0) > Date.now()) continue;
        due.set(event, Date.now() + 25000);
        void (async () => {
          try {
            const res = await fetch("/api/live/game?sport=nfl&id=" + event, {
              signal: AbortSignal.any([
                controller.signal,
                AbortSignal.timeout(12000),
              ]),
            });
            if (!res.ok) return;
            const summary = (await res.json())?.summary;
            const raw = summary?.nflCredits;
            if (
              controller.signal.aborted ||
              summary?.sport !== "nfl" ||
              summary.state !== raw?.phase
            )
              return;
            const now = Date.now();
            if (acceptDeskBox(event, raw, now)?.phase === "post")
              due.set(event, now + 600000);
            setBoxes((old) => {
              const next = acceptDeskBox(event, raw, now, old[event]);
              return next && next !== old[event]
                ? { ...old, [event]: next }
                : old;
            });
          } catch {
            /* Existing readings age out as delayed. */
          }
        })();
      }
    }
    void tick();
    const timer = setInterval(tick, 30000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [key]);
  return boxes;
}

export default function NflIncentives({
  selected,
  room,
  box,
  delayed,
}: {
  selected?: MatchupGame;
  room?: Room;
  box?: CreditBox;
  delayed?: boolean;
}) {
  const [filter, setFilter] = useState("All incentives");
  const [expanded, setExpanded] = useState(false);
  const [all, setCards] = useState<(Card | Report)[] | null>(null);
  useEffect(() => {
    let generation = 0;
    let timer: number;
    function refresh(reset = true) {
      const request = ++generation;
      window.clearTimeout(timer);
      if (reset) setCards(null);
      if (document.visibilityState === "hidden") return;
      timer = window.setTimeout(async () => {
        try {
          const { data } = await viewerAuth.getSession();
          if (request !== generation) return;
          if (!data.session) {
            setCards(null);
            return;
          }
          const rows = await readIncentives(room?.id);
          if (request === generation) setCards(rows);
        } catch {
          if (request === generation) setCards(null);
        }
      }, 0);
    }
    const { data } = viewerAuth.onAuthStateChange(() => refresh());
    const visibility = () => refresh();
    document.addEventListener("visibilitychange", visibility);
    const interval = window.setInterval(() => refresh(false), 60000);
    refresh();
    return () => {
      generation++;
      window.clearTimeout(timer);
      window.clearInterval(interval);
      data.subscription.unsubscribe();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [room?.id]);
  const boxes = useDeskBoxes(
    room || !all ? "" : deskEvents(all, Date.now()).join(","),
  );
  const cards = room
    ? all?.filter((c) => {
        const at = c.baseline ?? ("settled" in c ? c.settled : undefined);
        return !!at && belongs(at, room);
      })
    : all;
  if (!cards?.length)
    return selected ? (
      <section className={styles.radar}>
        <h2>NFL Player Incentive Tracker</h2>
        <p role="status">
          {cards
            ? "No published targets for this slate."
            : "Loading incentive progress…"}
        </p>
      </section>
    ) : null;
  const milestones = cards.filter((c) => "metric" in c && c.milestone);
  const incentives = cards.filter((c) => !("metric" in c && c.milestone));
  const at = Date.now();
  const value = (c: Card | Report) =>
    c.baseline
      ? deskTotal(c.baseline, at, room ? box : boxes[c.baseline.event])
      : "metric" in c
        ? c.value
        : (c.progress?.current ?? null);
  const matches = (c: Card | Report) =>
    !!selected &&
    (c.baseline
      ? belongs(c.baseline, fixture(selected))
      : ("metric" in c
          ? selected.season === 2026
          : selected.season === c.season) &&
        [code(selected.away_team), code(selected.home_team)].includes(
          code(c.team),
        ));
  const filters = [
    ...(incentives.length
      ? [
          "All incentives",
          ...(selected ? ["Selected game", "Within reach"] : []),
        ]
      : []),
    ...(milestones.length ? ["Milestones"] : []),
  ];
  const active = filters.includes(filter) ? filter : filters[0];
  const list =
    active === "Milestones"
      ? milestones
      : active === "Selected game"
        ? incentives.filter(matches)
        : active === "Within reach"
          ? incentives.filter((c) => near(value(c), c.threshold))
          : incentives;
  // Completed targets lead the list, then open ones, then those without a
  // total. Targets cleared in an earlier week sit last, checked off.
  const priority = (c: Card | Report) => {
    if (cleared(c)) return 9;
    const v = value(c);
    return (v === null ? 6 : v >= c.threshold ? 0 : 2) + (matches(c) ? 0 : 1);
  };
  const ordered = [...list].sort((a, b) => priority(a) - priority(b));
  const preview = ordered
    .filter((c, i) => ordered.findIndex((x) => x.player === c.player) === i)
    .slice(0, selected ? 4 : 3);
  const render = (c: Card | Report) => (
    <TrackerRow
      key={c.id}
      card={c}
      box={room ? box : c.baseline ? boxes[c.baseline.event] : undefined}
      desk={!room}
      delayed={delayed}
    />
  );
  const title = room ? "Game tracker" : "NFL Player Incentive Tracker";
  return (
    <section className={styles.radar} aria-label={title} id="nfl-incentives">
      <header>
        <Award size={24} aria-hidden />
        <div>
          <h2>{title}</h2>
          {selected && (
            <span className={styles.context}>
              {selected.week ? "Week " + selected.week + " · " : ""}
              {active === "Selected game"
                ? matchup(selected)
                : "Contract targets & milestones"}
            </span>
          )}
        </div>
      </header>
      <div className={styles.filters} data-no-tab-swipe>
        {filters.map((f) => (
          <button
            type="button"
            key={f}
            aria-pressed={active === f}
            onClick={() => setFilter(f)}
          >
            {f}
          </button>
        ))}
      </div>
      {active === "Within reach" && (
        <small>At least 90% complete · target still open</small>
      )}
      {!list.length && <p role="status">No matching incentives.</p>}
      {preview.map(render)}
      {list.length > preview.length && (
        <button
          type="button"
          className={styles.more}
          aria-haspopup="dialog"
          onClick={() => setExpanded(true)}
        >
          View all {list.length}{" "}
          {active === "Milestones" ? "milestones" : "incentives"}{" "}
          <ChevronDown size={16} aria-hidden />
        </button>
      )}
      {expanded && (
        <NflSheet
          title={
            active === "Selected game" && selected ? matchup(selected) : active
          }
          close={() => setExpanded(false)}
        >
          <div className={styles.radar}>{ordered.map(render)}</div>
        </NflSheet>
      )}
    </section>
  );
}

// A frozen reported result already past its threshold: reached in an earlier
// week, kept only to show it was tracked. Never one with a live counter.
const cleared = (c: Card | Report) =>
  "metric" in c && !c.baseline && c.value >= c.threshold;

function TrackerRow({
  card: c,
  box,
  desk,
  delayed,
}: {
  card: Card | Report;
  box?: CreditBox;
  desk: boolean;
  delayed?: boolean;
}) {
  const reported = "metric" in c;
  const milestone = reported ? c.milestone : undefined;
  const stat = reported ? markets[c.metric] : c.stat;
  const metric = c.baseline?.metric;
  const label =
    metric === "soloTackles"
      ? "Solo tackles"
      : metric === "totalTackles"
        ? "Combined tackles"
        : categoryLabel(stat).label.replace("touchdowns", "TDs");
  const line = (
    value: number | null,
    status: string,
    detail?: React.ReactNode,
  ) => {
    const left = value === null ? null : Math.max(0, c.threshold - value);
    const units = categoryLabel(stat).unit;
    const unit =
      left === 1
        ? units === "catches"
          ? "catch"
          : units.replace(/s$/, "")
        : units;
    const done = cleared(c);
    const gap = done
      ? "Cleared"
      : left === null
        ? "No total"
        : left === 0
          ? !reported || !c.condition
            ? "Completed"
            : "Stat target reached"
          : num(left) + " " + unit + " away";
    return (
      <article className={done ? styles.cleared : undefined}>
        <details>
          <summary>
            <span className={styles.name}>
              <TeamLogo team={c.team} size={24} />
              <span>
                {c.player} <small>{code(c.team)}</small>
              </span>
            </span>
            <strong>
              {!reported && c.payout !== null && (
                <span className={styles.cash}>
                  {c.baseline?.compensation === "salary escalator"
                    ? "Escalator "
                    : ""}
                  ${num(c.payout)}
                </span>
              )}
              {done && <CircleCheck aria-hidden size={15} />}
              {gap} <ChevronDown aria-hidden size={15} />
            </strong>
            {value !== null && (
              <progress
                aria-label={c.player + " · " + label}
                aria-valuetext={
                  num(value) + " of " + num(c.threshold) + ", " + gap
                }
                max={c.threshold}
                value={Math.min(c.threshold, Math.max(value, 0))}
              />
            )}
            <span className={styles.meta}>
              <span className={styles.stat}>
                {label} · {value === null ? "—" : num(value)} /{" "}
                {num(c.threshold)}
              </span>
              <span className={styles.status}>{status}</span>
            </span>
            {reported && c.condition && (
              <span className={styles.mark}>{c.condition}</span>
            )}
            {milestone && (
              <span className={styles.mark}>To pass {milestone}</span>
            )}
          </summary>
          <div className={styles.detail}>
            {reported ? (
              <>
                <p>
                  {c.team} ·{" "}
                  {milestone ? "Season milestone" : "Reported incentive"} ·
                  Checked {date(c.checked)}
                </p>
                <a href={c.url} target="_blank" rel="noopener noreferrer">
                  Action Network ↗
                </a>
                {!c.baseline && (
                  <a href={c.source}>NFL through Week {c.throughWeek} ↗</a>
                )}
              </>
            ) : (
              <>
                <p>
                  {c.team} · Verified incentive · Tier {c.tier} ·{" "}
                  {date(c.verified)}
                </p>
                {c.teamDependent && <b>Team result required</b>}
                {c.conditions.map((v, i) => (
                  <p key={i}>{v.text}</p>
                ))}
                {!c.baseline && c.progress && (
                  <p>
                    nflverse · Week {c.progress.week} · {date(c.progress.time)}{" "}
                    · {c.progress.left} games left
                    {c.progress.pace !== null
                      ? " · " + num(c.progress.pace) + " needed per game"
                      : ""}
                  </p>
                )}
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
              </>
            )}
            {detail}
            {!milestone && (
              <small>
                {reported ? "Terms and eligibility unconfirmed. " : ""}Payment
                unconfirmed. {CONTRACT_DISCLAIMER}
              </small>
            )}
          </div>
        </details>
      </article>
    );
  };
  return c.baseline ? (
    <Counter desk={desk} baseline={c.baseline} box={box} delayed={delayed}>
      {line}
    </Counter>
  ) : reported ? (
    line(
      c.value,
      c.settled && c.athlete
        ? "Final · W" + c.throughWeek
        : "Through W" + c.throughWeek,
    )
  ) : (
    line(
      c.progress?.current ?? null,
      c.progress ? "Through W" + c.progress.week : "Unavailable",
    )
  );
}
