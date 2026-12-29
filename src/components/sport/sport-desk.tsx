"use client";
import { deskCoverageNote, lineCoverage, type DeskLoad } from "@/lib/data-state";
import Link from "next/link";
import MembersOnly from "../members-only";
import { useClassicTab } from "@/lib/use-classic-tab";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import type { NewSport, SportPage } from "@/lib/sport-contract";
import { holdUntilStart, homeMoneylines, slateGame } from "@/lib/sport-page";
import { onUserChange } from "@/lib/auth-user";
import { SPORTS } from "@/lib/sports";
import NhlDashboard from "./nhl-dashboard";
import SportBrief from "./sport-brief";
import SportSlate from "./sport-slate";
import SportMarkets from "./sport-markets";
import "./ringside.css";
import { collegeMarketWatch } from "@/lib/college-market-watch";
import CollegeMarketWatch from "./college-market-watch";
import LiveNow from "./live-now";
import NhlGameReport from "./nhl-game-report";
import { FrankAnniversaryFireworks } from "../frank-anniversary";
import NhlScorers from "./nhl-scorers";
import NhlShots from "./nhl-shots";
import { SportRecordsBody } from "./sport-records";
import { useIsAdmin } from "@/lib/use-admin";
import DeskResearchSection from "../research/desk-research-section";
import ResearchMembersNote from "../research/research-members-note";
import DeskResearch from "./desk-research";
import { DeskHero, DeskLink, DeskTabs, type DeskTab } from "./desk-frame";
import NbaCheatSheet from "../nba-cheat-sheet";
import deskTitle from "../nfl-slate.module.css";
import { deskStats } from "@/lib/desk-stats";
import { sameGame, type LiveGame } from "@/lib/live-scores";
import {
  BarChart3,
  CalendarDays,
  Crosshair,
  Goal,
  ListChecks,
  TrendingUp,
} from "lucide-react";

/** NHL and college basketball Home: NFL's layout over the shared sports_slate contract. */
export default function SportDesk({
  sport,
  burgundyShortcuts = false,
  framed = false,
}: {
  sport: NewSport;
  burgundyShortcuts?: boolean;
  /** The tabbed desk: a sport hero, then Games / Scorers + Shots or Lines / Research / Record tabs. */
  framed?: boolean;
}) {
  const admin = useIsAdmin();
  const classicTab = useClassicTab(!framed);
  const [page, setPage] = useState<SportPage | null>(null),
    [error, setError] = useState(false),
    [now, setNow] = useState(Date.now),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true,
      generation = 0;
    async function load() {
      setNow(Date.now());
      const n = ++generation;
      const r = await supabase.rpc("sports_home", {
        p_sport: sport,
        p_days: 7,
      });
      if (!live || n !== generation) return;
      // An answer that isn't this sport's version-1 page is a failed load, not "still loading":
      // otherwise the desk would sit on "Loading the slate." forever.
      const ok = !r.error && r.data?.version === 1 && r.data.sport === sport;
      setError(!ok);
      if (ok) setPage(holdUntilStart(r.data as SportPage));
    }
    void load();
    const timer = setInterval(load, 60000);
    // Markets are member reads: reload (or clear) when the account signs in or out.
    const stop = onUserChange(() => {
      setPage(null);
      void load();
    });
    return () => {
      live = false;
      clearInterval(timer);
      stop();
    };
  }, [sport, retry]);
  const games = useMemo(
    () => (page?.games || []).map(slateGame),
    [page?.games],
  );
  const { faces, quoteTimes } = useMemo(
    () => homeMoneylines(page?.markets || [], now),
    [page?.markets, now],
  );
  const info = SPORTS[sport];
  // The live feed "Live now" shows; null until it answers or when it is off.
  const [scores, setScores] = useState<LiveGame[] | null>(null);
  const stats = useMemo(() => {
    const slate = games.map((g, i) => ({
      ...g,
      providerId: page?.games[i]?.provider_id,
    }));
    // A live ESPN event can precede its scheduled row. Count it once, without
    // inventing a game hub, market link or alias for an unmatched feed ID.
    const extra =
      sport === "ncaab"
        ? scores
            ?.filter(
              (event) =>
                event.state === "in" &&
                !slate.some(
                  (g) =>
                    g.providerId === event.id ||
                    sameGame(event, {
                      away: g.away.name,
                      home: g.home.name,
                      start: g.start,
                    }),
                ),
            )
            .map((event) => ({ start: event.start, providerId: event.id }))
        : null;
    return deskStats([...slate, ...(extra ?? [])], now, scores);
  }, [games, page?.games, now, scores, sport]);
  // Coverage and freshness are separate numbers: a stored line is not a current one. Only games
  // yet to start are eligible, and only the moneylines the slate shows are counted (Elo, Dec 27).
  const coverage = useMemo(
    () =>
      lineCoverage(
        quoteTimes,
        games
          .filter(
            (g) =>
              Date.parse(g.start) > now &&
              !/FINAL|CANCEL|POSTPON|SUSPEND|IN_PROGRESS|HALFTIME|END_PERIOD/i.test(g.status || ""),
          )
          .map((g) => g.id),
      ),
    [quoteTimes, games, now],
  );
  // Guests never load markets, and a failed refresh keeps the last page: each reads differently.
  const load: DeskLoad = !page
    ? error
      ? "unavailable"
      : "loading"
    : !page.access
      ? "locked"
      : error
        ? "stale"
        : "ready";
  const coverageLine = deskCoverageNote(load, coverage, {
    now,
    market: "moneylines",
    // College books post unevenly; only verified stored lines are counted here.
    gapNote:
      sport === "ncaab"
        ? "Only lines Vegas Quant has verified are counted; an uncounted game may still be posted at sportsbooks."
        : "",
  });
  const previews = useMemo(
    () =>
      new Map(
        page?.access && sport === "ncaab"
          ? collegeMarketWatch(page, now)
              .filter(
                ({ spread, total, moneyline }) =>
                  spread?.current || total?.current || moneyline?.current,
              )
              .map((item) => [item.game.id, item])
          : [],
      ),
    [page, sport, now],
  );
  if (framed) {
    const brief = (
      <SportBrief
        sport={sport}
        games={games}
        action={sport === "ncaab" ? "See the lines" : "Choose player props"}
        emptyTitle={
          page
            ? `No ${info.name} games this week.`
            : error
              ? `The ${info.name} schedule isn’t available right now.`
              : "Loading the slate."
        }
        level={2}
      />
    );
    const slate = (
      <SportSlate
        games={games}
        summaryExtra={
          sport === "ncaab"
            ? (g) => {
                const item = previews.get(g.id);
                if (!item) return null;
                const { spread, total } = item;
                const line = spread?.current ? spread.home.line : null;
                const text = [
                  line != null &&
                    g.home.short + " " + (line > 0 ? "+" : "") + line,
                  total?.current && "O/U " + total.over.line,
                ]
                  .filter(Boolean)
                  .join(" · ");
                return text ? (
                  <span className="college-preview">FanDuel · {text}</span>
                ) : null;
              }
            : undefined
        }
        faces={faces}
        quoteTimes={quoteTimes}
        loading={!page && !error}
        empty={
          page
            ? `No ${info.name} games scheduled this week.`
            : error
              ? "Games will show here once the schedule loads."
              : "Loading games…"
        }
      >
        {(g) => (
          <>
            {page?.access ? (
              <SportMarkets page={page} gameId={g.id} />
            ) : (
              <div className="sport-markets">
                <p role="status">Sign in to see game markets.</p>
              </div>
            )}
            {sport === "nhl" && page?.access ? (
              <NhlGameReport gameId={g.id} />
            ) : null}
            {g.href ? (
              <Link
                prefetch={false}
                className="vq-btn ghost sport-open"
                href={g.href}
              >
                Open the matchup →
              </Link>
            ) : null}
          </>
        )}
      </SportSlate>
    );
    const games$: DeskTab = {
      id: "games",
      label: "Games",
      icon: CalendarDays,
      count: page ? stats.today : null,
      panel: (
        <>
          {/* Mike, Dec 29: on NCAAB the live and final scores follow tonight's games, so the
              matchups sit above the fold on a phone. */}
          {sport !== "ncaab" ? <LiveNow sport={sport} onScores={setScores} /> : null}
          {brief}
          {sport === "nhl" ? (
            <Link
              prefetch={false}
              className="vq-btn ghost sport-open"
              href="/nhl?tab=games"
            >
              Open NHL Prop Finder →
            </Link>
          ) : null}
          {error ? (
            <p role="status" className="vq-slate-empty">
              The {info.name} schedule could not load.{" "}
              <button type="button" onClick={() => setRetry((n) => n + 1)}>
                Retry
              </button>
            </p>
          ) : null}
          {sport === "ncaab" && games.length > 0 && (
            <h2 className="slate-label">Upcoming slate</h2>
          )}
          {slate}
          {sport === "ncaab" ? <LiveNow sport={sport} onScores={setScores} /> : null}
          <p className="desk-fine desk-coverage" role="status" data-coverage={load}>
            {coverageLine}
            {page?.access ? " Market lean, not a model edge." : ""}
          </p>
          {sport === "ncaab" && (
            <section id="ncaab-reports" aria-label="College basketball reports">
              <DeskResearch sport="ncaab" />
            </section>
          )}
        </>
      ),
    };
    // Records are owner-only for now: members don't get the Record tab at all.
    const tabs: DeskTab[] = (
      sport === "nhl"
        ? [
            {
              id: "games",
              label: "Prop Finder",
              overview: true,
              icon: Crosshair,
              panel: (
                <>
                  <NhlDashboard
                    page={page}
                    now={now}
                    error={error}
                    retry={() => setRetry((n) => n + 1)}
                  />
                  {/* Player research and the Dealer reports used to be the Research tab. */}
                  {page &&
                    (page.access ? <DeskResearchSection sport="nhl" /> : <ResearchMembersNote sport="nhl" />)}
                  <section id="nhl-reports" aria-label="NHL reports">
                    <DeskResearch sport="nhl">
                      <DeskLink
                        href="/nhl?tab=scorers"
                        icon={Goal}
                        title="Goal scorers"
                        note="Price vs his season"
                      />
                      <DeskLink
                        href="/nhl?tab=shots"
                        icon={Crosshair}
                        title="Shots on goal"
                        note="Current lines beside VQ projected shots"
                      />
                    </DeskResearch>
                  </section>
                </>
              ),
            },
            { ...games$, id: "schedule" },
            {
              id: "scorers",
              label: "Goal scorers",
              icon: Goal,
              panel: <NhlScorers embedded />,
            },
            {
              id: "shots",
              label: "Shots on goal",
              icon: Crosshair,
              panel: <NhlShots />,
            },
            // The cheat sheet builder was its own page (/nhl/cheat-sheet); one page per sport now.
            {
              id: "cheat-sheet",
              label: "Cheat sheet",
              icon: ListChecks,
              panel: <NbaCheatSheet sport="nhl" />,
            },
            {
              id: "record",
              label: "Record",
              icon: BarChart3,
              panel: <SportRecordsBody sport="nhl" compact />,
            },
          ]
        : [
            games$,
            {
              id: "lines",
              label: "Lines",
              icon: TrendingUp,
              count: page?.access ? previews.size : null,
              panel: page ? (
                page.access ? (
                  <>
                    <CollegeMarketWatch page={page} now={now} />
                    <p className="desk-fine">
                      FanDuel prices · not Vegas Quant picks or projections
                    </p>
                  </>
                ) : (
                  <MembersOnly
                    title="College basketball lines"
                    columns={["Matchup", "Spread", "Total", "Moneyline"]}
                  >
                    FanDuel&rsquo;s spread, total and moneyline for every
                    Division I game this week.
                  </MembersOnly>
                )
              ) : (
                <p role="status" className="vq-slate-empty">
                  Loading lines…
                </p>
              ),
            },
            {
              id: "record",
              label: "Record",
              icon: BarChart3,
              panel: <SportRecordsBody sport="ncaab" compact />,
            },
          ]
    ).filter((t) => admin === true || t.id !== "record");
    return (
      <div className="sport-home" data-sport={sport}>
        {sport === "nhl" && page && !error ? (
          <FrankAnniversaryFireworks />
        ) : null}
        {sport === "nhl" ? (
          // The same "Desk · date · games" header as NBA and NFL, on phones too (audit, Dec 25).
          <div className={`${deskTitle.title} nhl-desk-head vq-desk-title-row`} data-vq-desk-title="nhl">
            <h1 className="nhl-desk-title">NHL Desk</h1>
            <span>
              {new Date(now).toLocaleDateString("en-US", {
                timeZone: "America/New_York",
                weekday: "short",
                month: "short",
                day: "numeric",
              })}
              {" · "}
              {page
                ? `${stats.today} ${stats.today === 1 ? "game" : "games"} today`
                : error
                  ? "Schedule unavailable"
                  : "Loading slate…"}
            </span>
          </div>
        ) : (
          <DeskHero
            sport={sport}
            title="College Hoops"
            deskName="NCAAB Desk"
            cue="Division I men’s basketball"
            stats={[
              { label: "Games today", value: page ? stats.today : null },
              {
                label: "Live now",
                value: page ? stats.live : null,
                live: stats.live > 0,
              },
              {
                label: page && !page.access ? "This week" : "Priced lines",
                value: !page
                  ? null
                  : page.access
                    ? previews.size
                    : games.length,
              },
            ]}
          />
        )}
        <DeskTabs sport={sport} tabs={tabs} label={`${info.name} desk`} />
      </div>
    );
  }
  return (
    <div className="sport-home" data-sport={sport}>
      {sport === "nhl" && page && !error ? <FrankAnniversaryFireworks /> : null}
      {sport !== "ncaab" ? <LiveNow sport={sport} onScores={setScores} /> : null}
      <SportBrief
        sport={sport}
        games={games}
        action={sport === "ncaab" ? "See the lines" : "Choose player props"}
        emptyTitle={
          page
            ? `No ${info.name} games this week.`
            : error
              ? `The ${info.name} schedule isn’t available right now.`
              : "Loading the slate."
        }
      />
      {sport === "nhl" && !burgundyShortcuts ? (
        <Link prefetch={false} className="vq-btn ghost" href="/nhl/scorers">
          Anytime goal scorers: price vs his season →
        </Link>
      ) : null}
      {/* The classic desk has no tab bar: /nhl/cheat-sheet's redirect opens the builder here. */}
      {sport === "nhl" && classicTab === "cheat-sheet" ? (
        <section id="nhl-cheat-sheet" aria-label="NHL cheat sheet">
          <NbaCheatSheet sport="nhl" />
        </section>
      ) : null}
      {error ? (
        <p role="status" className="vq-slate-empty">
          The {info.name} schedule could not load.{" "}
          <button type="button" onClick={() => setRetry((n) => n + 1)}>
            Retry
          </button>
        </p>
      ) : null}
      <p className="vq-prop-note desk-coverage" role="status" data-coverage={load}>
        {coverageLine}{" "}
        {page?.access ? (
          <>
          {coverage.covered > coverage.current
            ? "Older quotes are labelled with their observation time. "
            : ""}
          Market lean comes from sportsbook prices, not a model edge.
          </>
        ) : null}
      </p>
      {sport === "ncaab" && page ? (
        <CollegeMarketWatch page={page} now={now} />
      ) : null}
      <SportSlate
        games={games}
        faces={faces}
        quoteTimes={quoteTimes}
        loading={!page && !error}
        empty={
          page
            ? `No ${info.name} games scheduled this week.`
            : error
              ? "Games will show here once the schedule loads."
              : "Loading games…"
        }
      >
        {(g) => (
          <>
            {page?.access ? (
              <SportMarkets page={page} gameId={g.id} />
            ) : (
              <div className="sport-markets">
                <p role="status">Sign in to see game markets.</p>
              </div>
            )}
            {sport === "nhl" && page?.access ? (
              <NhlGameReport gameId={g.id} />
            ) : null}
            {g.href ? (
              <Link
                prefetch={false}
                className="vq-btn ghost sport-open"
                href={g.href}
              >
                Open the matchup →
              </Link>
            ) : null}
          </>
        )}
      </SportSlate>
      {sport === "ncaab" ? <LiveNow sport={sport} onScores={setScores} /> : null}
      {sport === "nhl" && page ? (
        page.access ? <DeskResearchSection sport="nhl" /> : <ResearchMembersNote sport="nhl" />
      ) : null}
    </div>
  );
}
