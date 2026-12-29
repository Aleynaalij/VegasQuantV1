"use client";
import dynamic from "next/dynamic";
import { isCurrentHomeWeek } from "@/lib/home-week";
import ShadowScorecard from "./shadow-scorecard";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity,
  ArrowRight,
  CalendarDays,
  Check,
  Clock3,
  Download,
  Flag,
  MapPin,
  ShieldCheck,
} from "lucide-react";
import {
  clv,
  emptyDesk,
  gradePoints,
  lineText,
  metrics,
  money,
  odd,
  sectionNames,
  signedMoney,
  time,
  type Desk,
  type Game,
  type Pick,
} from "@/lib/domain";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import { Badge, Empty, Panel, Shell, SourceLink, Stat } from "./ui";
import WeeklyPerformance from "./weekly-performance";
import PricedRecord from "./priced-record";
import BeatTheClose from "./beat-the-close";
import MyTailRecord from "./my-tail-record";
import RubyHub from "./ruby-cards";
import HomeBrief from "./home-brief";
import HomeGameList from "./home-game-list";
import LiveNow from "./sport/live-now";
import GamePicksShortcut from "./game-picks-shortcut";
import DecisionBoard from "./decision-board";
import PickCard from "./pick-card";
import PublishedLegBoard from "./published-leg-board";
import CandidateTracker from "./candidate-tracker";
import HowItWorks from "./how-it-works";
import SectionBoundary from "./section-boundary";
import ForYou from "./for-you";
import PublicOverview from "./public-overview";
import { noAccess, type Access, type Overview } from "@/lib/membership";
import UpdateFeed from "./update-feed";
import Performance from "./performance";
import ExploreCards from "./explore-cards";
import ResearchPulse from "./research-pulse";
import SourceStatus from "./source-status";
import ResearchNotebook from "./research-notebook";
import DeskResearch from "./sport/desk-research";
import NflSlate from "./nfl-slate";
import nflStyles from "./nfl-slate.module.css";
import { DeskLink, DeskTabs, type DeskTab } from "./sport/desk-frame";
import DeskResearchSection from "./research/desk-research-section";
import ResearchMembersNote from "./research/research-members-note";
import { deskStats } from "@/lib/desk-stats";
import RecordsDashboard from "./records-dashboard";
import { useIsAdmin } from "@/lib/use-admin";
const NflIncentives = dynamic(() => import("./contract-intel/nfl-incentives"));
const pct = (v: number | null) => (v === null ? "—" : `${v.toFixed(2)}%`);
const value = (s: unknown) =>
  s === undefined || s === null || s === "" ? "Awaiting analyst" : String(s);
export default function DeskApp({
  initial,
  page,
  gameSlug,
  burgundyPreview = false,
}: {
  initial: Desk;
  page: "home" | "game" | "history" | "performance";
  gameSlug?: string;
  burgundyPreview?: boolean;
}) {
  // Records (published record, performance, tailed-pick history) are for the admin only.
  const admin = useIsAdmin();
  const router = useRouter();
  const [d, setD] = useState(initial),
    [checkingAccess, setCheckingAccess] = useState(true),
    [error, setError] = useState(""),
    [filter, setFilter] = useState("All"),
    [ledgerSearch, setLedgerSearch] = useState(""),
    [ledgerLimit, setLedgerLimit] = useState(25),
    [challengeFilter, setChallengeFilter] = useState("All"),
    [selectedChallenge, setSelectedChallenge] = useState(
      initial.challenges[0]?.id || "",
    );
  useEffect(() => {
    let live = true;
    let fetching = false;
    async function refresh() {
      if (fetching || document.visibilityState === "hidden") return;
      fetching = true;
      const { data, error } = await supabase.rpc(
        page === "home" || page === "history"
          ? "desk_data_compact"
          : "desk_data",
      );
      if (live) {
        if (error) {
          setD({ ...initial, access: noAccess } as Desk);
          setError(
            "We couldn’t confirm your research access just now. We’ll retry automatically; you can also refresh or open Account to check your sign-in.",
          );
        } else {
          setD(data);
          setError("");
        }
        setCheckingAccess(false);
      }
      fetching = false;
    }
    const channel = supabase
      .channel("public-research-desk")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "audit_events" },
        () => void refresh(),
      )
      .subscribe();
    void refresh();
    const stopAuth = onUserChange(() => {
      setD(initial);
      setTimeout(() => void refresh(), 0);
    });
    const timer = setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      live = false;
      clearInterval(timer);
      stopAuth();
      window.removeEventListener("focus", refresh);
      void supabase.removeChannel(channel);
    };
  }, []);
  useEffect(() => {
    const desired =
      new URLSearchParams(window.location.search).get("challenge") ||
      sessionStorage.getItem("vq-join-challenge");
    if (desired && d.challenges.some((c) => c.id === desired)) {
      setSelectedChallenge(desired);
      sessionStorage.removeItem("vq-join-challenge");
    }
  }, [d.challenges]);
  const ch =
      d.challenges.find((c) => c.id === selectedChallenge) || d.challenges[0],
    stages = d.stages.filter((s) => s.challenge_id === ch?.id),
    stage = stages.find((s) => s.stage_number === ch?.current_stage),
    g =
      page === "game"
        ? d.games.find((g) => g.slug === gameSlug)
        : d.games.find((g) => g.id === stage?.game_id),
    a = d.analyses.find((a) => a.game_id === g?.id),
    opening = d.markets
      .filter((m) => m.game_id === g?.id && m.kind === "opening")
      .at(-1),
    market =
      d.markets.find((m) => m.game_id === g?.id && m.kind === "current") ||
      opening;
  const challengePicks = d.picks.filter((p) =>
      stages.some((s) => s.id === p.stage_id),
    ),
    m = metrics(d, challengePicks),
    official =
      d.picks.find(
        (p) =>
          p.game_id === g?.id &&
          (page === "game" || p.stage_id === stage?.id) &&
          (page !== "home" ||
            isCurrentHomeWeek(
              d.games.find((game) => game.id === p.game_id)?.kickoff,
            )),
      ) ||
      (page === "home"
        ? [...challengePicks]
            .sort((a, b) => b.created_at.localeCompare(a.created_at))
            .find(
              (p) =>
                isCurrentHomeWeek(
                  d.games.find((game) => game.id === p.game_id)?.kickoff,
                ) &&
                d.results.some((r) => r.pick_id === p.id && r.result === "WIN"),
            )
        : undefined),
    gamePicks = d.picks.filter((p) => p.game_id === g?.id);
  const gameStatus =
    d.stages.find((s) => s.game_id === g?.id && s.challenge_id === ch?.id)
      ?.status || (official ? "OFFICIAL PLAY" : "ANALYSIS IN PROGRESS");
  const longTermPicks = d.picks.filter((p) => !p.stage_id),
    lt = metrics(d, longTermPicks);
  const ledgerPicks = d.picks.filter((p) => {
    const r = d.results.find((r) => r.pick_id === p.id),
      c = clv(
        p,
        d.entries.find((e) => e.pick_id === p.id),
        d.closings.find((c) => c.pick_id === p.id),
      );
    const st = d.stages.find((s) => s.id === p.stage_id);
    const game = d.games.find((g) => g.id === p.game_id);
    return (
      `${p.selection} ${game?.away_team || ""} ${game?.home_team || ""}`
        .toLowerCase()
        .includes(ledgerSearch.toLowerCase()) &&
      (challengeFilter === "All" ||
        (challengeFilter === "Standalone"
          ? !p.stage_id
          : st?.challenge_id === challengeFilter)) &&
      (filter === "All" ||
        (filter === "Sides" && ["Side", "Moneyline"].includes(p.market)) ||
        (filter === "Totals" && p.market === "Total") ||
        (filter === "Player Props" && p.market === "Player Prop") ||
        (filter === "Wins" && r?.result === "WIN") ||
        (filter === "Losses" && r?.result === "LOSS") ||
        (filter === "Positive CLV" && c.price !== null && c.price > 0) ||
        (filter === "Negative CLV" && c.price !== null && c.price < 0))
    );
  });
  const lm = metrics(d, ledgerPicks);
  function exportLedger() {
    const rows = [
      [
        "Date",
        "Game",
        "Stage",
        "Market",
        "Pick",
        "Recommended Line",
        "Bet Line",
        "Odds",
        "Closing Line",
        "Closing Odds",
        "Price CLV %",
        "Line CLV pts",
        "Stake",
        "Result",
        "Profit/Loss",
        "Bankroll",
        "Confidence",
        "Edge",
        "Process Grade",
      ],
      ...ledgerPicks.map((p) => {
        const game = d.games.find((g) => g.id === p.game_id),
          st = d.stages.find((s) => s.id === p.stage_id),
          e = d.entries.find((e) => e.pick_id === p.id),
          close = d.closings.find((c) => c.pick_id === p.id),
          r = d.results.find((r) => r.pick_id === p.id),
          review = d.reviews.find((r) => r.pick_id === p.id),
          c = clv(p, e, close);
        return [
          p.created_at,
          `${game?.away_team} @ ${game?.home_team}`,
          st?.stage_number ?? "",
          p.market,
          p.selection,
          p.recommended_line ?? "",
          e?.line ?? "",
          e?.odds ?? p.odds,
          close?.line ?? "",
          close?.odds ?? "",
          c.price ?? "",
          c.points ?? "",
          p.stake_cents / 100,
          r?.result ?? "",
          r ? r.profit_cents / 100 : "",
          r?.bankroll_cents !== null && r?.bankroll_cents !== undefined
            ? r.bankroll_cents / 100
            : "",
          p.confidence,
          p.edge,
          review?.grade ?? "",
        ];
      }),
    ];
    const csv = rows
      .map((row) =>
        row
          .map((v) => {
            let text = String(v);
            if (/^[=+@\-\t\r]/.test(text) && typeof v === "string")
              text = "'" + text;
            return '"' + text.replaceAll('"', '""') + '"';
          })
          .join(","),
      )
      .join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const el = document.createElement("a");
    el.href = url;
    el.download = "vegas-quant-ledger.csv";
    el.click();
    URL.revokeObjectURL(url);
  }
  const access = (d as Desk & { access?: Access }).access || noAccess;
  // The tabbed NFL desk (Burgundy presentation): compact heading, then Games, with research inside.
  const framedHome = burgundyPreview && page === "home";
  const slateDate = framedHome
    ? new Date().toLocaleDateString("en-US", {
        timeZone: "America/New_York",
        weekday: "short",
        month: "short",
        day: "numeric",
      })
    : "";
  const nflStats = deskStats(
    d.games
      .filter((g) => !g.sport || g.sport === "nfl")
      .map((g) => ({ start: g.kickoff })),
  );
  const tracker = !checkingAccess && access.allowed && (
    <SectionBoundary name="NFL tracker">
      <NflIncentives />
    </SectionBoundary>
  );
  const [teamSearch, setTeamSearch] = useState("");
  useEffect(() => {
    if (!framedHome) return;
    const compact = window.matchMedia("(max-width: 1050px)");
    const clearHiddenSearch = () => {
      if (compact.matches) setTeamSearch("");
    };
    compact.addEventListener("change", clearHiddenSearch);
    return () => compact.removeEventListener("change", clearHiddenSearch);
  }, [framedHome]);
  // Research lives inside the Games tab: player research under the selected
  // game (in NflSlate), then the Dealer reports that used to be their own tab.
  const nflGamesPanel = (
    <>
      <NflSlate
        desk={d}
        member={!checkingAccess && access.allowed}
        accessKnown={!checkingAccess}
        query={teamSearch}
      />
      <section id="nfl-reports" aria-label="NFL reports">
        <DeskResearch sport="nfl">
          {access.admin ? (
            <DeskLink
              href="/admin/intelligence"
              icon={ShieldCheck}
              title="Data Intelligence"
              note="Private · admin"
            />
          ) : null}
        </DeskResearch>
      </section>
    </>
  );
  const nflTabs: DeskTab[] = [
    {
      id: "games",
      label: "Games",
      icon: CalendarDays,
      count: nflStats.today,
      panel: nflGamesPanel,
    },
    // Replays was retired with the simulator (Mike, Dec 25).
  ];
  // Records stay owner-only. A member who follows an old link goes Home instead of a dead end.
  const recordsPage = page === "history" || page === "performance";
  useEffect(() => {
    if (recordsPage && admin === false) router.replace("/");
  }, [recordsPage, admin, router]);
  if (recordsPage && admin !== true)
    return (
      <Shell active="home" sport="nfl">
        <h1 className="sr-only">Records</h1>
        <p className="vq-soft-notice" role="status">
          {admin === null ? "Checking access…" : "Records are private."}
        </p>
        {admin === false && (
          <Link className="secondary" href="/">
            Back to Home
          </Link>
        )}
      </Shell>
    );
  if (
    !access.allowed &&
    (!["home", "history"].includes(page) ||
      !(d as Desk & { free_core?: boolean }).free_core)
  )
    return (
      <PublicOverview
        page={page}
        gameSlug={gameSlug}
        loading={checkingAccess}
        error={error}
        overview={(d as Desk & { overview?: Overview }).overview}
        games={d.games}
      />
    );
  return (
    <div
      className={[
        access.allowed && !access.admin ? "member-watermarked" : "",
        framedHome ? nflStyles.frame : "",
      ].join(" ")}
      style={
        {
          "--member-mark": JSON.stringify(
            `VEGAS QUANT · ${access.member_code}`,
          ),
        } as React.CSSProperties
      }
    >
      <Shell
        active={page}
        sport="nfl"
        deskContext={
          framedHome ? (
            <span className={nflStyles.context}>
              {slateDate} · NFL slate · {nflStats.today} today
            </span>
          ) : undefined
        }
        deskSearch={
          framedHome ? (
            <input
              type="search"
              className={nflStyles.search}
              value={teamSearch}
              onChange={(e) => setTeamSearch(e.target.value)}
              aria-label="Search NFL matchups"
              placeholder="Search teams or venues"
            />
          ) : undefined
        }
      >
        {access.allowed && !access.admin && (
          <div className="member-stamp">
            VEGAS QUANT · {access.member_code} · Personal access
          </div>
        )}
        {framedHome ? null : (
          <div
            className={`heading ${page === "home" ? `home-heading ${d.challenges.length <= 1 ? "single-challenge" : ""}` : ""}`}
          >
            <div>
              <div className="eyebrow">
                {page === "home"
                  ? "THE VEGAS QUANT PROJECT"
                  : page === "game"
                    ? "VEGAS QUANT ULTRA / RESEARCH"
                    : "EVERY DECISION. ON THE RECORD."}
              </div>
              <h1>
                {page === "home"
                  ? "Vegas Quant"
                  : page === "performance"
                    ? "Performance & process"
                    : page === "history"
                      ? "The record."
                      : g
                        ? `${g.away_team.replace("Pittsburgh ", "").replace("Cleveland ", "")} @ ${g.home_team.replace("Cleveland ", "")}`
                        : "Matchup desk"}
              </h1>
              <p>
                {page === "home"
                  ? "Sports research. Picks we like. A community on the record."
                  : page === "performance"
                    ? "Measured results. Transparent samples. Every outcome retained."
                    : page === "history"
                      ? "Your tailed picks and the Vegas Quant published record."
                      : "The handicap, the market, and the full history of the read."}
              </p>
            </div>
            {page === "history" && access.allowed ? (
              <button className="secondary" onClick={exportLedger}>
                <Download size={15} />
                Export ledger
              </button>
            ) : (
              <Link className="secondary" href="/">
                Home
                <ArrowRight size={15} />
              </Link>
            )}
          </div>
        )}
        {error && <div className="notice">{error}</div>}
        {d.unavailable && !error && (
          <p className="vq-soft-notice" role="status">
            Live data is taking longer than usual. We’ll keep retrying; nothing
            on your account has changed.
          </p>
        )}
        {framedHome && (
          <>
            <div className={`${nflStyles.title} vq-desk-title-row`} data-vq-desk-title="nfl">
              <h1>NFL Desk</h1>
              <span>
                {slateDate} · {nflStats.today} today
              </span>
            </div>
            <DeskTabs sport="nfl" tabs={nflTabs} label="NFL desk" />
          </>
        )}
        {page === "home" && !framedHome && (
          <>
            {tracker}
            <SectionBoundary name="Live scores">
              <LiveNow
                sport="nfl"
                ours={d.games.map((g) => ({
                  away: g.away_team,
                  home: g.home_team,
                  start: g.kickoff,
                  href: `/matchups/${g.slug}`,
                }))}
              />
            </SectionBoundary>
            <SectionBoundary name="Next kickoff">
              {/* The kickoff card leads Home. */}
              <HomeBrief games={d.games} />
            </SectionBoundary>
            <SectionBoundary name="Game props">
              <HomeGameList games={d.games} />
            </SectionBoundary>
            {!checkingAccess &&
              (access.allowed ? <DeskResearchSection /> : <ResearchMembersNote sport="nfl" />)}
          </>
        )}
        {page === "home" && !framedHome && access.admin && (
          <Link className="admin-workspace-link" href="/admin/intelligence">
            Private Data Intelligence →
          </Link>
        )}
        {page === "game" && g && (
          <MatchupWorkspace d={d} game={g} memberCode={access.member_code} />
        )}
        {["history", "performance"].includes(page) && (
          <nav className="section-switch" aria-label="Records sections">
            <Link
              className={page === "history" ? "selected" : ""}
              href="/history"
            >
              Ledger
            </Link>
            <Link
              className={page === "performance" ? "selected" : ""}
              href="/performance"
            >
              Performance
            </Link>
          </nav>
        )}
        {page === "performance" && <Performance desk={d} />}
        {page === "performance" && <ShadowScorecard />}
        {page === "history" && (
          <>
            <h2 className="records-title">Vegas Quant published record</h2>
            <SectionBoundary name="Weekly performance">
              <WeeklyPerformance />
            </SectionBoundary>
            <SectionBoundary name="Profit at published prices">
              <PricedRecord />
            </SectionBoundary>
            <SectionBoundary name="Beat the close">
              <BeatTheClose />
            </SectionBoundary>
            <SectionBoundary name="Research board record">
              <PricedRecord research />
            </SectionBoundary>
            <SectionBoundary name="The record summary">
              <RecordsDashboard d={d} picks={ledgerPicks} />
            </SectionBoundary>
            <SectionBoundary name="My tailed picks">
              <MyTailRecord />
            </SectionBoundary>
            <details className="admin-section">
              <summary>Full ledger, leg board & audit ↓</summary>
              <PublishedLegBoard />
              <div className="filter-bar">
                <label className="field">
                  Find a game / pick
                  <input
                    type="search"
                    value={ledgerSearch}
                    onChange={(e) => {
                      setLedgerSearch(e.target.value);
                      setLedgerLimit(25);
                    }}
                  />
                </label>
                <label className="field">
                  Filter
                  <select
                    value={filter}
                    onChange={(e) => {
                      setFilter(e.target.value);
                      setLedgerLimit(25);
                    }}
                  >
                    {[
                      "All",
                      "Sides",
                      "Totals",
                      "Player Props",
                      "Wins",
                      "Losses",
                      "Positive CLV",
                      "Negative CLV",
                    ].map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                  </select>
                </label>
                <select
                  aria-label="Filter by challenge"
                  value={challengeFilter}
                  onChange={(e) => setChallengeFilter(e.target.value)}
                >
                  <option value="All">All archived groups</option>
                  <option value="Standalone">Standalone / long-term</option>
                  {d.challenges.map((c) => (
                    <option key={c.id} value={c.id}>
                      Archived challenge #{c.number}
                    </option>
                  ))}
                </select>
              </div>
              <Panel
                title="Archived publication ledger"
                aside={<Badge>{ledgerPicks.length} picks</Badge>}
              >
                <details className="ledger-desktop ledger-audit">
                  <summary>
                    Full audit table · entries, closes & process ↓
                  </summary>
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          {[
                            "Date",
                            "Game",
                            "Stage",
                            "Market",
                            "Pick",
                            "Recommended",
                            "Bet line",
                            "Odds",
                            "Close",
                            "Price CLV",
                            "Line CLV",
                            "Stake",
                            "Result",
                            "P/L",
                            "Bankroll",
                            "Confidence",
                            "Edge",
                            "Process",
                          ].map((k) => (
                            <th key={k}>{k}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {ledgerPicks.slice(0, ledgerLimit).map((p) => {
                          const game = d.games.find((g) => g.id === p.game_id),
                            st = d.stages.find((s) => s.id === p.stage_id),
                            e = d.entries.find((e) => e.pick_id === p.id),
                            close = d.closings.find((c) => c.pick_id === p.id),
                            r = d.results.find((r) => r.pick_id === p.id),
                            review = d.reviews.find((r) => r.pick_id === p.id),
                            c = clv(p, e, close);
                          return (
                            <tr key={p.id}>
                              <td>{time(p.created_at)}</td>
                              <td>
                                {game?.slug ? (
                                  <Link href={`/matchups/${game.slug}`}>
                                    {game.away_team} @ {game.home_team}
                                  </Link>
                                ) : (
                                  "Matchup unavailable"
                                )}
                              </td>
                              <td>{st?.stage_number || "Standalone"}</td>
                              <td>{p.market}</td>
                              <td>
                                <Link href={`/picks/${p.id}/share`}>
                                  {p.selection}
                                </Link>
                              </td>
                              <td>{lineText(p.recommended_line)}</td>
                              <td>{e ? lineText(e.line) : "Unconfirmed"}</td>
                              <td>{odd(e?.odds ?? p.odds)}</td>
                              <td>
                                {close
                                  ? `${lineText(close.line)} ${odd(close.odds)}`
                                  : "—"}
                              </td>
                              <td>{pct(c.price)}</td>
                              <td>
                                {c.points === null ? "—" : `${c.points} pts`}
                              </td>
                              <td>{money(p.stake_cents)}</td>
                              <td>{r?.result || "OPEN"}</td>
                              <td
                                className={
                                  r && r.profit_cents < 0
                                    ? "negative"
                                    : "positive"
                                }
                              >
                                {r ? signedMoney(r.profit_cents) : "—"}
                              </td>
                              <td>
                                {r?.bankroll_cents !== undefined &&
                                r?.bankroll_cents !== null
                                  ? money(r.bankroll_cents)
                                  : "—"}
                              </td>
                              <td>{p.confidence}/10</td>
                              <td>{p.edge}%</td>
                              <td>{review?.grade || "—"}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </details>
                <div className="ledger-mobile">
                  {ledgerPicks.slice(0, ledgerLimit).map((p) => {
                    const r = d.results.find((r) => r.pick_id === p.id),
                      e = d.entries.find((e) => e.pick_id === p.id),
                      c = d.closings.find((c) => c.pick_id === p.id),
                      v = clv(p, e, c),
                      review = d.reviews.find((r) => r.pick_id === p.id);
                    return (
                      <article className="intel-row" key={p.id}>
                        <Badge tone={r?.result === "LOSS" ? "red" : "muted"}>
                          {r?.result || "OPEN"}
                        </Badge>
                        <h3>
                          <Link href={`/picks/${p.id}/share`}>
                            {p.selection}
                          </Link>
                        </h3>
                        <p>
                          {time(p.created_at)} · {money(p.stake_cents)} ·{" "}
                          {odd(p.odds)} published
                        </p>
                        <p>
                          {r ? signedMoney(r.profit_cents) : "Awaiting result"}{" "}
                          · Price CLV {pct(v.price)}
                        </p>
                        <details>
                          <summary>Entry, close & process</summary>
                          <p>
                            Recommended {lineText(p.recommended_line)}{" "}
                            {odd(p.odds)}
                          </p>
                          <p>
                            Actual{" "}
                            {e
                              ? `${lineText(e.line)} ${odd(e.odds)}`
                              : "Not confirmed"}
                          </p>
                          <p>
                            Close{" "}
                            {c
                              ? `${lineText(c.line)} ${odd(c.odds)}`
                              : "Not recorded"}
                          </p>
                          <p>
                            Line CLV {v.points ?? "—"} · Process{" "}
                            {review?.grade ||
                              (access.allowed
                                ? "Not reviewed"
                                : "Premium research")}
                          </p>
                          <p>
                            Confidence {p.confidence}/10 · Edge {p.edge} pp
                          </p>
                          {review && <p>{review.lessons}</p>}
                        </details>
                      </article>
                    );
                  })}
                </div>
                {ledgerPicks.length > ledgerLimit && (
                  <button
                    className="secondary"
                    onClick={() => setLedgerLimit((n) => n + 25)}
                  >
                    Show 25 more picks
                  </button>
                )}
                {!ledgerPicks.length && (
                  <Empty title="No official positions yet.">
                    All official picks—including losses—will remain in this
                    ledger permanently.
                  </Empty>
                )}
              </Panel>
              <details className="admin-section">
                <summary>Historical accounting rules</summary>
                <div className="notebook">
                  <p>
                    Challenge bankrolls and standalone picks are tracked
                    separately. Each challenge starts with $20 and uses actual
                    entry odds. A pass pauses progression; the approximately
                    $640 target is aspirational.
                  </p>
                  <p>
                    Missing entries and closes stay unconfirmed. Original
                    recommendations, losing picks and previous reviews are never
                    deleted.
                  </p>
                </div>
              </details>
            </details>
          </>
        )}
      </Shell>
    </div>
  );
}
function BankrollChart({ d, challengeId }: { d: Desk; challengeId: string }) {
  const c = d.challenges.find((c) => c.id === challengeId)!;
  const tx = d.transactions
    .filter((t) => t.challenge_id === c.id && t.kind !== "RESERVE")
    .toReversed();
  const values = tx.length
    ? tx.map((t) => t.balance_cents)
    : [c.starting_cents];
  const max = Math.max(...values, c.starting_cents) * 1.15,
    min = Math.min(0, ...values),
    range = max - min || 1;
  const points = values
    .map(
      (n, i) =>
        `${30 + (i * 600) / Math.max(1, values.length - 1)},${150 - ((n - min) / range) * 125}`,
    )
    .join(" ");
  return (
    <div className="bankroll-chart">
      <div>
        <strong>{money(c.balance_cents)}</strong>
        <small>ACTUAL CHALLENGE BALANCE</small>
      </div>
      <svg
        viewBox="0 0 660 175"
        aria-label={`Actual bankroll: ${values.map(money).join(", ")}`}
        role="img"
      >
        {[25, 85, 150].map((y) => (
          <line key={y} x1="30" x2="630" y1={y} y2={y} className="gridline" />
        ))}
        {values.length > 1 ? (
          <polyline
            points={points}
            fill="none"
            stroke="var(--green)"
            strokeWidth="3"
          />
        ) : (
          <line
            x1="30"
            x2="630"
            y1={150 - (c.starting_cents / range) * 125}
            y2={150 - (c.starting_cents / range) * 125}
            stroke="var(--green)"
            strokeWidth="2"
            strokeDasharray="5 7"
          />
        )}
        {values.map((n, i) => (
          <circle
            key={i}
            cx={30 + (i * 600) / Math.max(1, values.length - 1)}
            cy={150 - ((n - min) / range) * 125}
            r="4"
            fill="var(--green)"
          />
        ))}
      </svg>
      <div className="chart-axis">
        <span>Starting balance</span>
        <span>{values.length - 1} settled legs</span>
      </div>
    </div>
  );
}

function GameTimeline({ d, gameId }: { d: Desk; gameId: string }) {
  const events = [
    ...d.analyses
      .filter((a) => a.game_id === gameId)
      .map((a) => ({
        id: a.id,
        at: a.created_at,
        title: a.title,
        content: (
          <details>
            <summary>Read version {a.version}</summary>
            <div className="version-content">
              {Object.entries(a.sections).map(([k, v]) => (
                <div key={k}>
                  <h4>{k}</h4>
                  <p>{v}</p>
                </div>
              ))}
              {Object.entries(a.projections).map(([k, v]) => (
                <p key={k}>
                  <b>{k.replaceAll("_", " ")}:</b> {v}
                </p>
              ))}
              <h4>Original handoff</h4>
              <p>{a.raw_handoff}</p>
              <SourceLink href={a.source}>Source</SourceLink>
            </div>
          </details>
        ),
      })),
    ...d.markets
      .filter((m) => m.game_id === gameId)
      .map((m) => ({
        id: m.id,
        at: m.created_at,
        title:
          m.kind === "opening"
            ? "Opening market recorded"
            : "Market snapshot published",
        content: (
          <p>
            {m.spread || "—"} / {m.moneyline || "—"} / {m.total || "—"}
            <br />
            Observed {time(m.observed_at)} ·{" "}
            <SourceLink href={m.source}>Source</SourceLink>
          </p>
        ),
      })),
    ...d.picks
      .filter((p) => p.game_id === gameId)
      .map((p) => ({
        id: p.id,
        at: p.created_at,
        title: "OFFICIAL PLAY PUBLISHED",
        content: (
          <p>
            {p.selection} · {odd(p.odds)} · {money(p.stake_cents)}
          </p>
        ),
      })),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return events.length ? (
    <div className="timeline">
      {events.map((e) => (
        <article key={e.id}>
          <span className="timeline-dot" />
          <small>{time(e.at)}</small>
          <h3>{e.title}</h3>
          {e.content}
        </article>
      ))}
    </div>
  ) : (
    <Empty title="No published versions yet.">
      Every analysis and market update will appear here with its original
      timestamp. Previous versions remain visible.
    </Empty>
  );
}

function MatchupWorkspace({
  d,
  game: g,
  memberCode,
}: {
  d: Desk;
  game: Game;
  memberCode: string | null;
}) {
  const [view, setView] = useState("Research"),
    [section, setSection] = useState<string>(sectionNames[0]),
    [expanded, setExpanded] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  useEffect(() => {
    const reveal = () => {
      if (window.location.hash === "#analysis-history") {
        setView("Updates & history");
        setHistoryOpen(true);
      }
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);
  const a = d.analyses
    .filter((a) => a.game_id === g.id)
    .sort((a, b) => b.version - a.version)[0];
  const markets = d.markets.filter((m) => m.game_id === g.id),
    latest = markets
      .filter((m) => m.kind === "current")
      .sort((a, b) => Date.parse(b.observed_at) - Date.parse(a.observed_at))[0];
  const picks = d.picks.filter((p) => p.game_id === g.id);
  return (
    <div className="matchup-workspace">
      <div className="matchup-meta">
        <span>
          {g.slot} · {time(g.kickoff)}
        </span>
        <span>{g.venue}</span>
        <Link href="/nfl">NFL desk →</Link>
      </div>
      <nav className="section-switch" aria-label="Matchup sections">
        {["Research", "Market history", "Updates & history"].map((v) => (
          <button
            key={v}
            className={view === v ? "selected" : ""}
            onClick={() => setView(v)}
          >
            {v}
          </button>
        ))}
      </nav>
      {view === "Research" && (
        <Panel
          title="Research notebook"
          aside={<Badge>{a ? `VERSION ${a.version}` : "PENDING"}</Badge>}
        >
          <div className="notebook">
            <label className="field">
              Research category
              <select
                value={section}
                onChange={(e) => {
                  setSection(e.target.value);
                  setExpanded(false);
                }}
              >
                {sectionNames.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            {a && (
              <SourceStatus
                source={a.source}
                at={a.created_at}
                kind="Analyst publication"
              />
            )}
            <h3>{section}</h3>
            <div
              className={
                expanded ? "research-excerpt expanded" : "research-excerpt"
              }
            >
              <p className="preserve">
                {a?.sections[section] ||
                  "Not yet provided by Vegas Quant Ultra."}
              </p>
            </div>
            {a?.sections[section] && (
              <button
                className="text-link"
                onClick={() => setExpanded((v) => !v)}
              >
                {expanded ? "Show less ↑" : "Read full section ↓"}
              </button>
            )}
            {section === "Vegas Quant Projection" && a && (
              <div className="projection-list">
                {Object.entries(a.projections).map(([key, value]) => (
                  <div key={key}>
                    <span>{key.replaceAll("_", " ")}</span>
                    <b>{value}</b>
                  </div>
                ))}
              </div>
            )}
            {picks.length > 0 && (
              <details className="admin-section">
                <summary>Published plays for this matchup</summary>
                {picks.map((p) => (
                  <p key={p.id}>
                    <Link href={`/picks/${p.id}/share`}>
                      {p.selection} · {odd(p.odds)} →
                    </Link>
                  </p>
                ))}
                <Link href="/feed?view=latest">View current research →</Link>
              </details>
            )}
          </div>
        </Panel>
      )}
      {view === "Market history" && (
        <Panel title="Published market snapshots">
          <div className="notebook">
            {latest && (
              <SourceStatus
                source={latest.source}
                at={latest.observed_at}
                kind="Market observation"
              />
            )}
            {!markets.length && (
              <Empty title="No snapshots supplied">
                No live odds feed is connected.
              </Empty>
            )}
            {markets.map((m) => (
              <details className="admin-section" key={m.id}>
                <summary>
                  {time(m.observed_at)} · {m.kind} ·{" "}
                  {m.spread || m.total || m.moneyline}
                </summary>
                <p>Spread: {m.spread || "—"}</p>
                <p>Moneyline: {m.moneyline || "—"}</p>
                <p>Total: {m.total || "—"}</p>
                <SourceLink href={m.source}>Source</SourceLink>
                <p>{m.notes}</p>
              </details>
            ))}
          </div>
        </Panel>
      )}
      {view === "Updates & history" && (
        <>
          <UpdateFeed desk={d} game={g} memberCode={memberCode} />
          <details
            className="admin-section"
            id="analysis-history"
            open={historyOpen}
            onToggle={(e) => setHistoryOpen(e.currentTarget.open)}
          >
            <summary>Complete timestamped archive</summary>
            <GameTimeline d={d} gameId={g.id} />
          </details>
        </>
      )}
    </div>
  );
}
