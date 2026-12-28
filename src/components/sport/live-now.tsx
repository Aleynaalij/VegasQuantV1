"use client";
import { soccerMatchHref } from "@/lib/soccer-match";
import type { Competition } from "@/lib/soccer-competitions";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Lock } from "lucide-react";
import "./live-board.css";
import { supabase } from "@/lib/supabase";
import {
  liveStrip,
  sameGame,
  sportGameHref,
  type LiveGame,
  type ScoreSport,
} from "@/lib/live-scores";
import {
  american,
  liveLines,
  pointText,
  type LiveMarketBoard,
  type LiveSide,
} from "@/lib/live-lines";
import { useLiveLines } from "@/lib/use-live-lines";
import {
  sweat,
  type LiveBox,
  type Sweat,
  type SweatPick,
} from "@/lib/live-sweat";

export type OurGame = {
  away: string;
  home: string;
  start: string;
  href?: string | null;
};

type Ours = {
  picks: Map<string, SweatPick[]>;
  hrefs: Map<string, string>;
};
const NONE: Ours = { picks: new Map(), hrefs: new Map() };
type NbaPick = SweatPick & { supersedes_id?: string | null };
/** sports_markets keeps a quote's fields in its `payload` JSON, not as columns. */
type SportPick = {
  id: string;
  market?: {
    payload?: {
      market?: SweatPick["market"];
      side?: SweatPick["side"];
      direction?: SweatPick["direction"];
      line?: number | null;
      player?: string | null;
    } | null;
  } | null;
};

/**
 * Our record of the games on the strip, by ESPN id (the provider id NBA, NHL and college games are
 * stored under): the picks published on each, and the NBA matchup link. Home only loads upcoming
 * games and unexpired picks, and picks expire at the start, so live games are looked up here. Picks
 * are member reads: others simply see none.
 */
async function lookup(sport: ScoreSport, ids: string[]): Promise<Ours> {
  if (sport === "nfl" || sport === "soccer" || !ids.length) return NONE;
  const out: Ours = { picks: new Map(), hrefs: new Map() };
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids.slice(i, i + 100);
    const r =
      sport === "nba"
        ? await supabase
            .from("nba_games")
            .select(
              "provider_id,slug,picks:nba_editorial_picks(id,player,market,direction,line,supersedes_id)",
            )
            .in("provider_id", part)
        : await supabase
            .from("sports_games")
            .select(
              "provider_id,picks:sports_selections(id,market:sports_markets(payload))",
            )
            .eq("sport", sport)
            .in("provider_id", part);
    if (r.error) return out;
    for (const row of (r.data || []) as {
      provider_id: string;
      slug?: string | null;
      picks?: (NbaPick | SportPick)[] | null;
    }[]) {
      const raw = row.picks || [];
      // NBA revisions replace the pick they supersede: only the latest counts.
      const replaced = new Set(
        raw.map((p) => (p as NbaPick).supersedes_id).filter(Boolean),
      );
      const picks: SweatPick[] =
        sport === "nba"
          ? (raw as NbaPick[])
              .filter((p) => !replaced.has(p.id))
              .map((p) => ({
                id: p.id,
                market: p.market,
                direction: p.direction,
                line: p.line,
                player: p.player,
              }))
          : (raw as SportPick[]).flatMap((p) => {
              const q = p.market?.payload;
              return q?.market
                ? [
                    {
                      id: p.id,
                      market: q.market,
                      side: q.side ?? null,
                      direction: q.direction ?? null,
                      line: typeof q.line === "number" ? q.line : null,
                      player: q.player ?? null,
                    },
                  ]
                : [];
            });
      if (picks.length) out.picks.set(row.provider_id, picks);
      if (row.slug)
        out.hrefs.set(
          row.provider_id,
          `/nba/games/${encodeURIComponent(row.slug)}`,
        );
    }
  }
  return out;
}

/**
 * Live game day: games in progress with score, period and clock, then today's finals. Refreshes
 * every 30 seconds while the tab is visible. Shows nothing when no game is live or recently final.
 */
export default function LiveNow({
  scoreboard,
  league,
  onScores,
  filterScore,
  liveOnly = false,
  sport,
  ours = [],
  gameId,
  showPicks = true,
  renderGame,
}: {
  /** Competition-owned scoreboards must never request EPL scores or lines. */
  scoreboard?: LiveGame[];
  league?: Competition;
  onScores?: (games: LiveGame[] | null) => void;
  /** Optional desk-specific guard; raw scores still reach onScores for reconciliation. */
  filterScore?: (game: LiveGame) => boolean;
  liveOnly?: boolean;
  sport: ScoreSport;
  /** NFL's slate, to link a live game to its matchup. */
  ours?: OurGame[];
  gameId?: string;
  showPicks?: boolean;
  renderGame?: (
    game: LiveGame | null,
    tracker: ReactNode,
    stale: boolean,
  ) => ReactNode;
}) {
  const scoped = Boolean(renderGame);
  const [fetched, setGames] = useState<LiveGame[]>([]),
    [stale, setStale] = useState(false),
    [clock, setClock] = useState(() => Date.now()),
    [loadedAt, setLoadedAt] = useState(() => Date.now());
  useEffect(() => {
    if (scoreboard || (scoped && !gameId)) return;
    let live = true;
    async function load() {
      try {
        const r = await fetch(`/api/live?sport=${sport}`);
        const d = await r.json();
        if (!live) return;
        if (!r.ok || !Array.isArray(d.games)) throw Error();
        onScores?.(d.disabled ? null : d.games);
        setGames(
          gameId ? d.games.filter((g: LiveGame) => g.id === gameId) : d.games,
        );
        setStale(false);
        setLoadedAt(Date.now());
      } catch {
        if (live) {
          setStale(true);
          onScores?.(null);
        }
      }
      if (live) setClock(Date.now());
    }
    void load();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 30000);
    const focus = () => void load();
    window.addEventListener("focus", focus);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("focus", focus);
    };
  }, [sport, gameId, scoped, scoreboard, onScores]);
  const rawGames = scoreboard ?? fetched;
  const games = filterScore ? rawGames.filter(filterScore) : rawGames;
  const [known, setKnown] = useState<Ours>(NONE);
  const shown = games
    .filter((g) => g.state !== "pre")
    .map((g) => g.id)
    .sort()
    .join(",");
  useEffect(() => {
    let live = true;
    void lookup(sport, showPicks && shown ? shown.split(",") : []).then((o) => {
      if (live) setKnown(o);
    });
    return () => {
      live = false;
    };
  }, [sport, shown, showPicks]);
  const isPicked = (g: LiveGame) => showPicks && known.picks.has(g.id);
  const { live, finals: finished, more } = liveStrip(games, scoreboard ? Date.now() : clock, liveOnly ? games.length : 12, isPicked);
  const finals = liveOnly ? [] : finished;
  const soccer = sport === "soccer";
  // In-game prices for the games in progress on the board (members; the hook checks).
  const quotes = useLiveLines(sport, scoped || scoreboard || stale ? [] : live.map((g) => g.id));
  // A score just went up: flash that team's row and pop the points for a few seconds.
  const lastScores = useRef(new Map<string, [number | null, number | null]>());
  const mounted = useRef(true);
  const [scored, setScored] = useState<
    Record<string, { side: "away" | "home"; by: number; at: number }>
  >({});
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const next: typeof scored = {};
    const at = Date.now();
    for (const g of games) {
      const before = lastScores.current.get(g.id);
      lastScores.current.set(g.id, [g.away.score, g.home.score]);
      if (!before || g.state !== "in") continue;
      (["away", "home"] as const).forEach((side, i) => {
        const now = g[side].score;
        const was = before[i];
        if (now !== null && was !== null && now > was)
          next[g.id] = { side, by: now - was, at };
      });
    }
    if (!Object.keys(next).length) return;
    setScored((s) => ({ ...s, ...next }));
    setTimeout(() => {
      if (!mounted.current) return;
      setScored((s) => {
        const c = { ...s };
        for (const id of Object.keys(next)) if (c[id]?.at === at) delete c[id];
        return c;
      });
    }, 6000);
  }, [games]);
  // Player props need the live box score: read it for the picked NBA/NHL games the strip shows,
  // live games first, on the same 30-second rhythm as the scores.
  const boxIds =
    sport === "nba" || sport === "nhl"
      ? [
          ...new Set(
            (gameId
              ? games.filter((g) => g.state !== "pre")
              : [...live, ...finals]
            ).map((g) => g.id),
          ),
        ]
          .filter(
            (id) =>
              showPicks &&
              known.picks.get(id)?.some((p) => p.market.startsWith("player_")),
          )
          .slice(0, 6)
          .join(",")
      : "";
  // A box score counts only while fresh: a failed refresh drops it ("live stats loading"), and a
  // final game uses only a box ESPN itself marks final, so an old count is never shown as a result.
  const [boxes, setBoxes] = useState<
    Record<string, { players: LiveBox; final: boolean }>
  >({});
  useEffect(() => {
    if (!boxIds) return;
    let live = true;
    void Promise.all(
      boxIds.split(",").map(async (id) => {
        try {
          const r = await fetch(`/api/live/box?sport=${sport}&id=${id}`);
          const d = await r.json();
          return r.ok && d.players
            ? ([
                id,
                { players: d.players as LiveBox, final: d.final === true },
              ] as const)
            : ([id, null] as const);
        } catch {
          return [id, null] as const;
        }
      }),
    ).then((rows) => {
      if (!live) return;
      setBoxes((b) => {
        const next = { ...b };
        for (const [id, box] of rows) {
          if (box) next[id] = box;
          else delete next[id];
        }
        return next;
      });
    });
    return () => {
      live = false;
    };
  }, [sport, boxIds, clock]);
  const boxFor = (g: LiveGame) => {
    const b = boxes[g.id];
    return b && (g.state !== "post" || b.final) ? b.players : null;
  };
  const sweats = (g: LiveGame) =>
    (known.picks.get(g.id) || []).map((p) => ({
      id: p.id,
      s: sweat(p, g, boxFor(g), {
        away: g.away.abbreviation,
        home: g.home.abbreviation,
      }),
    }));
  if (renderGame) {
    const game =
      games.find((g) => g.id === gameId && g.state !== "pre") ?? null;
    return renderGame(
      game,
      game && isPicked(game) ? <PickLines lines={sweats(game)} /> : null,
      stale,
    );
  }
  if (!live.length && !finals.length) return null;
  const href = (g: LiveGame) =>
    sport === "nhl" || sport === "ncaab"
      ? sportGameHref(sport, g)
      : sport === "nba"
        ? known.hrefs.get(g.id) || null
        : sport === "soccer"
          ? league ? soccerMatchHref(league, g.id) : null
          : ours.find((o) => sameGame(g, o))?.href || null;
  const card = (g: LiveGame) => {
    const to = href(g);
    const lead =
      g.away.score !== null && g.home.score !== null
        ? g.away.score > g.home.score
          ? "away"
          : g.home.score > g.away.score
            ? "home"
            : null
        : null;
    // After a failed refresh an in-progress score is the last one we had, not a live one.
    const held = stale && g.state === "in";
    const lines = !scoreboard && !held && g.state === "in" ? liveLines(quotes.rows, g.id, clock) : null;
    const hit = scored[g.id];
    const body = (
      <>
        <span className="live-card-top">
          {held ? (
            <b className="live-pill is-stale">NOT CURRENT</b>
          ) : g.state === "in" ? (
            <b className="live-pill">
              <i aria-hidden="true" />
              LIVE
            </b>
          ) : (
            <b className="live-pill is-final">FINAL</b>
          )}
          <span className="live-clock">
            {g.state === "post" && /^final$/i.test(g.detail) ? "" : g.detail}
          </span>
          {lines ? (
            <span className="live-books">
              {lines.books} {lines.books === 1 ? "book" : "books"}
            </span>
          ) : null}
        </span>
        {lines ? (
          <span className="live-heads" aria-hidden="true">
            <span />
            <span>Spread</span>
            <span>Total</span>
            <span>{soccer ? "Result" : sport === "ncaab" ? "Moneyline" : "Money"}</span>
          </span>
        ) : null}
        {/* Soccer lists the home side first, as fixtures are written, and says which is which
            (audit, Dec 12: an EPL final read in the opposite order to the fixture). */}
        {(soccer ? (["home", "away"] as const) : (["away", "home"] as const)).map((side) => (
          <span
            key={side}
            className={`live-card-row${lead === side ? " is-leading" : ""}${
              hit && hit.side === side ? " is-scored" : ""
            }`}
          >
            <span className="live-team">
              <TeamLogo team={g[side]} />
              <span className="live-name">
                {soccer ? (
                  <>
                    <b>{g[side].name}</b>
                    <small data-side={side}>{side === "home" ? "Home" : "Away"}</small>
                  </>
                ) : (
                  <>
                    <b>{g[side].abbreviation}</b>
                    <small>{g[side].name}</small>
                  </>
                )}
              </span>
              <strong
                className="live-score"
                key={`${g[side].score}`}
                aria-label={`${g[side].name} ${g[side].score ?? "no score"}`}
              >
                {g[side].score ?? "–"}
              </strong>
              {hit && hit.side === side ? (
                <em className="live-pop" key={hit.at} aria-hidden="true">
                  +{hit.by}
                </em>
              ) : null}
            </span>
            {lines ? (
              <>
                <PriceCell m={lines.spread} side={side} kind="spread" />
                <PriceCell
                  m={lines.total}
                  side={side === "away" ? "over" : "under"}
                  kind="total"
                />
                <PriceCell m={lines.money} side={side} kind="money" />
              </>
            ) : null}
          </span>
        ))}
        {lines && soccer && lines.money?.cells.draw ? (
          <span className="live-card-row is-draw">
            <span className="live-team">
              <span className="live-name">
                <b>Draw</b>
              </span>
            </span>
            <span />
            <span />
            <PriceCell m={lines.money} side="draw" kind="money" />
          </span>
        ) : null}
        {isPicked(g) ? <PickLines lines={sweats(g)} /> : null}
      </>
    );
    return (
      <li
        key={g.id}
        className={`live-now-game live-card is-${g.state}${lines ? " has-lines" : ""}${
          isPicked(g) ? " is-picked" : ""
        }`}
      >
        {to ? (
          <Link
            href={to}
            aria-label={
              soccer
                ? `${g.home.name} (home) ${g.home.score ?? ""}, ${g.away.name} (away) ${g.away.score ?? ""}, ${g.detail}. Open the matchup`
                : `${g.away.name} ${g.away.score ?? ""}, ${g.home.name} ${g.home.score ?? ""}, ${g.detail}. Open the matchup`
            }
          >
            {body}
          </Link>
        ) : (
          <div>{body}</div>
        )}
      </li>
    );
  };
  const updated = Math.max(0, Math.round((clock - loadedAt) / 1000));
  return (
    <section
      className={`live-now live-board${live.length && !stale ? " is-live" : ""}`}
      aria-label="Live scores"
      data-sport={sport}
      data-stale={stale || undefined}
    >
      <header className="live-board-head">
        <h2 className="live-now-title">
          {live.length && stale ? (
            "Live scores unavailable"
          ) : live.length ? (
            <>
              <i className="live-beacon" aria-hidden="true" />
              Live now
              <span className="live-count">{live.length + more}</span>
            </>
          ) : (
            "Today’s finals"
          )}
        </h2>
        {live.length && !stale && quotes.state === "members" ? (
          <Link prefetch={false} className="live-members" href="/membership">
            Live lines for members →
          </Link>
        ) : null}
      </header>
      <ul className="live-board-list" tabIndex={0} aria-label="Live and final games">
        {live.map(card)}
        {finals.map(card)}
      </ul>
      <p className="live-now-note">
        {more ? (stale ? `${more} more games were live at the last update. ` : `${more} more games live. `) : ""}
        {scoreboard ? "ESPN · Checking scores every minute" : "ESPN scores every 30 seconds"}
        {live.length && !stale && quotes.state === "ready"
          ? " · in-game sportsbook prices every 20 seconds, best price across books, not picks"
          : ""}
        {stale
          ? `; the last refresh failed. Games still in progress show their last score from ${new Date(loadedAt).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })} ET, which may be behind`
          : updated > 45 ? ` · updated ${updated}s ago` : ""}.
      </p>
    </section>
  );
}

function TeamLogo({ team }: { team: LiveGame["home"] }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="live-logo" aria-hidden="true">
      {team.logo && !failed ? (
        <img
          src={team.logo}
          alt=""
          width={28}
          height={28}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      ) : (
        team.abbreviation.slice(0, 3)
      )}
    </span>
  );
}

/** One price box, FanDuel style: the line on top, the best price under it, and a move arrow. */
export function PriceCell({
  m,
  side,
  kind,
}: {
  m: LiveMarketBoard | null;
  side: LiveSide;
  kind: "spread" | "total" | "money";
}) {
  if (!m) return <span className="live-price is-empty">—</span>;
  if (m.suspended)
    return (
      <span className="live-price is-locked" title="Suspended by the books">
        <Lock size={13} aria-hidden="true" />
        <span className="sr-only">Suspended</span>
      </span>
    );
  const c = m.cells[side];
  if (!c) return <span className="live-price is-empty">—</span>;
  const label =
    kind === "spread"
      ? pointText(c.point)
      : kind === "total"
        ? `${side === "over" ? "O" : "U"} ${pointText(c.point, false)}`
        : null;
  return (
    <span
      key={`${c.price}:${c.point}:${c.movedAt ?? 0}`}
      className={`live-price${c.move > 0 ? " is-up" : c.move < 0 ? " is-down" : ""}`}
      title={`Best price: ${c.book}`}
    >
      {label ? <small>{label}</small> : null}
      <b>
        {american(c.price)}
        {c.move ? (
          <i aria-label={c.move > 0 ? "price lengthened" : "price shortened"}>
            {c.move > 0 ? "▲" : "▼"}
          </i>
        ) : null}
      </b>
    </span>
  );
}

const MARK: Record<Sweat["state"], string> = {
  ahead: "On track",
  behind: "Needs more",
  even: "Level",
  hit: "Hit",
  miss: "Missed",
};

/** Where each of our picks on this game stands right now; a pick that can't be read yet says so. */
function PickLines({ lines }: { lines: { id: string; s: Sweat | null }[] }) {
  const shown = lines.slice(0, 3);
  return (
    <ul className="live-now-picks" aria-label="Our picks on this game">
      {shown.map(({ id, s }) =>
        s ? (
          <li key={id} className={`is-${s.state}`}>
            <b>{s.label}</b>
            <span>
              {s.detail} · {MARK[s.state]}
            </span>
          </li>
        ) : (
          <li key={id} className="is-pending">
            <b>Our pick</b>
            <span>live stats loading</span>
          </li>
        ),
      )}
      {lines.length > shown.length ? (
        <li className="is-more">+{lines.length - shown.length} more</li>
      ) : null}
    </ul>
  );
}

