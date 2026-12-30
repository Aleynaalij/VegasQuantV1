"use client";
import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import { loadSlate } from "@/lib/nba-tonight";
import { buildPropRows } from "@/lib/nba-props";
import { slipLeg } from "../nba-props-board";
import { loadBookMarkets } from "../build-a-lay-board";
import { readIncentives } from "../contract-intel/nfl-incentives";
import { code } from "@/lib/nfl-slate";
import { nflBuilderMarkets } from "@/lib/builder-markets";
import { gameHubPath } from "@/lib/game-hub-path";
import { soccerMatchHref } from "@/lib/soccer-match";
import { finderRows, labels, openGame } from "@/lib/nhl-desk";
import { playerKey } from "@/lib/nhl-projection";
import { useNhlProjection } from "@/lib/use-nhl-projection";
import { useNhlScorerBoard } from "@/lib/use-nhl-scorer-board";
import { useCompetitionFeed } from "@/lib/use-competition-feed";
import { useBoard } from "@/lib/use-competition-board";
import { useSoccerFeed } from "@/lib/use-soccer-feed";
import { soccerCards } from "@/lib/soccer-player-cards";
import { matchProps, matchState } from "@/lib/soccer-desk";
import { soccerSlipLeg } from "@/lib/soccer-slip";
import type { Competition } from "@/lib/soccer-competitions";
import type { QuoteRow } from "@/lib/best-price";
import type { SportGame, SportPage } from "@/lib/sport-contract";
import type { PropSport } from "@/lib/lay-slip";
import type { Board, Row, Term } from "@/lib/research-desk";
import { faceKey } from "@/lib/zone-faces";

type Render = (data: Board | "loading" | "locked" | "error") => ReactNode;
type Props = { sport: PropSport; league: Competition; children: Render };

// A change of identity tears down even the selected player's private history.
export function ResearchFeed(props: Props) {
  const [epoch, setEpoch] = useState(0);
  useEffect(() => onUserChange(() => setEpoch((x) => x + 1)), []);
  return <Access key={epoch} {...props} />;
}
function useRead<T>(read: () => Promise<T>) {
  const [result, set] = useState<{ value: T } | { error: true }>();
  useEffect(() => {
    let active = true,
      generation = 0;
    async function run() {
      const id = ++generation;
      try {
        const value = await read();
        if (active && id === generation) set({ value });
      } catch {
        if (active && id === generation) set({ error: true });
      }
    }
    const resume = () => {
      if (!document.hidden) void run();
    };
    void run();
    const timer = setInterval(resume, 60000);
    document.addEventListener("visibilitychange", resume);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [read]);
  return result;
}
async function membership() {
  const a = await supabase.rpc("membership_status");
  if (a.error) throw a.error;
  return a.data?.allowed === true;
}
function Access({ sport, league, children }: Props) {
  const state = useRead(membership);
  if (!state) return children("loading");
  if ("error" in state) return children("error");
  if (!state.value) return children("locked");
  switch (sport) {
    case "soccer":
      return league === "eng.1" ? (
        <Premier>{children}</Premier>
      ) : (
        <CompetitionFeed key={league} league={league}>
          {children}
        </CompetitionFeed>
      );
    case "nhl":
      return <Hockey>{children}</Hockey>;
    default:
      return <Markets sport={sport}>{children}</Markets>;
  }
}
function Markets({
  sport,
  children,
}: {
  sport: "nba" | "nfl";
  children: Render;
}) {
  const state = useRead<Board | "locked">(sport === "nba" ? nba : nfl);
  return children(
    !state ? "loading" : "error" in state ? "error" : state.value,
  );
}

async function nba(): Promise<Board> {
  const slate = await loadSlate(
    true,
    undefined,
    supabase,
    true,
    Date.now(),
    true,
  );
  const now = Date.now();
  const rows = buildPropRows(
    {
      ...slate,
      games: slate.games.filter(
        (g) => !g.tipoff_tbd && Date.parse(g.tipoff) > now,
      ),
    },
    now,
  );
  return {
    rows: rows
      .filter((r) => !r.stale)
      .map((r): Row => {
        const leg = slipLeg(r),
          pace = slate.pace?.find((t) => t.team === r.player.team)?.pace;
        const matchup = r.matchup;
        return {
          ...leg,
          room: gameHubPath("nba", r.game.id),
          sourceTime: r.trend.observedAt,
          leg,
          market: leg.stat === "PTS" ? "Points" : "Rebounds",
          time: leg.tipoff,
          book: "FanDuel",
          books: r.books,
          team: r.player.team,
          teams: [r.player.team],
          position: r.player.position,
          venue: r.home ? "home" : "away",
          pace,
          projection: r.lateNews.length ? null : r.estimate?.projection,
          gap: r.projGap,
          history: r.games.map((g) => ({
            date: g.at ?? "",
            opponent: g.opp,
            minutes: g.min,
            value: g.value,
          })),
          metrics: [
            ["Min / game", r.player.min.toFixed(1)],
            ["Team pace", pace],
            ["Season avg", r.trend.seasonAvg.toFixed(1)],
            [
              "Defense vs position",
              matchup ? `#${matchup.rank} of ${matchup.of}` : null,
            ],
            ["Projected minutes", r.minutes],
            ["Late news", r.lateNews.length ? "Review rotation" : null],
          ],
        };
      }),
    note: rows.some((r) => r.stale)
      ? "Older FanDuel lines are excluded."
      : undefined,
  };
}

async function nfl(): Promise<Board | "locked"> {
  const state = await loadBookMarkets("nfl");
  if (state.kind !== "ready") return "locked";
  const cards = await readIncentives().catch(() => null);
  const terms: Term[] = (cards ?? []).flatMap((c) => {
    const reported = "metric" in c;
    const value = reported ? c.value : c.progress?.current;
    if (value == null) return [];
    return [
      {
        player: c.player,
        team: code(c.team),
        label: reported
          ? c.metric.replace(/[A-Z]/g, (m) => " " + m.toLowerCase())
          : c.category,
        value,
        target: c.threshold,
        note: reported
          ? `${c.milestone ? "Milestone" : "Reported"} · ${c.publisher} · W${c.throughWeek}`
          : `Verified · W${c.progress?.week}`,
      },
    ];
  });
  const names: Record<string, string> = {
    "PASS YDS": "Passing yards",
    "RUSH YDS": "Rushing yards",
    "REC YDS": "Receiving yards",
  };
  const rows = state.legs.map((leg): Row => {
    const [id, market] = leg.key.split("|"),
      [away_team, home_team] = leg.game.split(" @ ");
    const teams = [code(away_team), code(home_team)];
    const matching = terms.filter(
      (t) =>
        faceKey(t.player) === faceKey(leg.player) && teams.includes(t.team),
    );
    const term =
      new Set(matching.map((t) => t.team)).size === 1
        ? matching.find(
            (t) => t.label.toLowerCase() === names[leg.stat]?.toLowerCase(),
          )
        : undefined;
    // Prior observations are context only. Eligibility always comes from the newest builder read.
    const movement = (state.observations ?? [])
      .filter(
        (o) => o.game_id === id && o.payload.market === market && o.observed_at,
      )
      .flatMap((o) => {
        const at = Date.parse(o.recorded_at);
        if (!(at <= Date.now())) return [];
        const values = nflBuilderMarkets(
          [{ id, kickoff: leg.tipoff, away_team, home_team }],
          [o],
          at,
        ).filter((l) => l.player === leg.player);
        return values.length === 1
          ? [{ date: o.observed_at!, value: values[0].line }]
          : [];
      })
      .sort((x, y) => Date.parse(y.date) - Date.parse(x.date));
    return {
      ...leg,
      leg,
      team: term?.team,
      room: state.gameSlugs?.get(id) ? gameHubPath("nfl",state.gameSlugs.get(id)!) : null,
      sourceTime: leg.observedAt,
      teams,
      game: teams.join(" @ "),
      time: leg.tipoff,
      term,
      book: "FanDuel",
      market: names[leg.stat],
      movement:
        movement[0]?.value === leg.line &&
        movement.some((s) => s.value !== leg.line)
          ? movement
          : undefined,
    };
  });
  return {
    rows,
    terms,
    note: !cards ? "Incentive progress unavailable." : undefined,
  };
}

async function hockey() {
  const r = await supabase.rpc("sports_home", { p_sport: "nhl", p_days: 7 });
  if (r.error || r.data?.version !== 1 || r.data.sport !== "nhl") throw Error();
  return r.data as SportPage;
}
const clock = (seconds: number) => {
  const n = Math.round(seconds);
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
};
function Hockey({ children }: { children: Render }) {
  const state = useRead(hockey);
  const board = useNhlScorerBoard();
  const model = useNhlProjection(
    !!state && "value" in state && state.value.access === true,
  );
  if (!state) return children("loading");
  if ("error" in state) return children("error");
  const page = state.value;
  if (page.access !== true) return children("locked");
  const now = Date.now();
  const current = finderRows(page, page.games, board, model, now)
    .filter((r) => !r.recordedAt)
    .sort((a,b)=>Number(["SOG","Anytime"].includes(b.stat))-Number(["SOG","Anytime"].includes(a.stat)));
  const covered = new Set(current.map(r=>r.game.id)).size;
  const scheduled = page.games.filter(g=>openGame(g,now)).length;
  const rows = current
    .map((r): Row => {
      const g = r.game,
        team = r.team;
      const home = team && team === g.home.abbreviation;
      const players = model.skaters.filter(
        (s) =>
          s.game_id === g.id && playerKey(s.player) === playerKey(r.player),
      );
      const skater =
        players.length === 1 && players[0].gp > 0 ? players[0] : null;
      const metrics: Row["metrics"] = skater
        ? [
            ["SOG / game", (skater.shots / skater.gp).toFixed(2)],
            ["TOI / game", clock(skater.toi / skater.gp)],
            ["PP TOI / game", clock(skater.pp_toi / skater.gp)],
            ["Games", skater.gp],
          ]
        : [];
      if (r.scorer?.l10_gp && r.scorer.l10_scored != null)
        metrics.push([
          "Scored recently",
          r.scorer.l10_scored + "/" + r.scorer.l10_gp,
        ]);
      if (r.stat === "Anytime" && r.projection)
        metrics.push([
          "Goal probability",
          Math.round(r.projection.goal * 100) + "%",
        ]);
      return {
        key: r.key,
        room: gameHubPath("nhl",g.slug),
        sourceTime: r.scorer?.observed_at ?? r.leg?.observedAt,
        player: r.player,
        team,
        teams: team ? [team] : [g.away.abbreviation, g.home.abbreviation],
        venue: team ? (home ? "home" : "away") : undefined,
        game: g.away.abbreviation + " @ " + g.home.abbreviation,
        time: g.start_time,
        stat: r.stat,
        market: labels[r.stat],
        leg: r.leg,
        position: skater?.position,
        line: r.quote?.line ?? 0.5,
        over: r.quote?.over ?? r.scorer?.odds ?? null,
        under: r.quote?.under ?? null,
        book: "FanDuel",
        metrics,
        projection: r.stat === "SOG" ? r.projection?.shots : null,
        hockey: {
          id: g.id,
          athlete: skater?.athlete_id,
          opponent: team ? (home ? g.away : g.home).abbreviation : undefined,
        },
      };
    });
  return children({
    rows,
    note: [
      scheduled ? covered+" of "+scheduled+" upcoming games with usable prop prices." : "No upcoming games.",
      board.failed ? "Scorer feed failed. Coverage is partial." : !board.rows ? "Checking scorer coverage…" : "",
      model.failed ? "Skater projections unavailable." : "",
    ].filter(Boolean).join(" "),
  });
}

function soccer(games: SportGame[], quotes: QuoteRow[], now: number, league: Competition): Board {
  const upcoming = games.filter(
    (g) => !g.start_time_tbd && matchState(g, now) === "upcoming",
  );
  const cards = soccerCards(
    upcoming,
    new Map(upcoming.map((g) => [g.id, matchProps(quotes, g.id, now)])),
    400,
  );
  const rows: Row[] = [];
  for (const card of cards) {
    const game = card.game;
    for (const [prop, field, market] of [
      [card.shots, "shots", "Shots on target"],
      [card.scorer, "goals", "Anytime goal"],
      [card.assist, "assists", "Assists"],
    ] as const) {
      if (!prop) continue;
      const leg = soccerSlipLeg(card, prop, now);
      if (!leg) continue;
      rows.push({
        ...leg,
        leg,
        market,
        time: leg.tipoff,
        team: card.club?.abbr,
        teams: [game.home.abbreviation, game.away.abbreviation],
        photo: card.photo,
        soccerClub: card.club ? { id: card.club.id, abbr: card.club.abbr } : null,
        book: prop.best.book,
        room: soccerMatchHref(league, game.provider_id),
        sourceTime: prop.best.observedAt,
        soccer: { game, field },
        books: prop.quotes.map((q) => ({
          book: q.book,
          over: q.price,
          under: null,
        })),
      });
    }
  }
  return { rows };
}
function Premier({ children }: { children: Render }) {
  const { page, propState, error, quotes, now } = useSoccerFeed();
  return children(
    error || propState === "error"
      ? "error"
      : !page
        ? "loading"
        : !page.access
          ? "locked"
          : propState === "loading"
            ? "loading"
            : soccer(page.games, quotes, now, "eng.1"),
  );
}
function CompetitionFeed({
  children,
  league,
}: {
  children: Render;
  league: Competition;
}) {
  const { board, failed } = useBoard(league, 0);
  const feed = useCompetitionFeed(board);
  return children(
    failed || feed.propState === "error"
      ? "error"
      : !board || feed.propState === "loading"
        ? "loading"
        : !feed.access
          ? "locked"
          : soccer(
              feed.matches.map((m) => m.game),
              feed.quotes,
              feed.now, league,
            ),
  );
}
