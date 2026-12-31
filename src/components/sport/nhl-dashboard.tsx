"use client";
import { gameStartLabel } from "@/components/game-start-label";
import { gameHubPath } from "@/lib/game-hub-path";
import { useEffect, useState, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Search, ChevronLeft, ChevronRight, Plus, Check } from "lucide-react";
import type { SportGame, SportPage, SportTeam } from "@/lib/sport-contract";
import { isLiveStatus } from "@/lib/desk-stats";
import type { LiveGame } from "@/lib/live-scores";
import { nhlDeskPhase } from "@/lib/nhl-desk-phase";
import { useLiveFeed } from "@/lib/use-live-feed";
import { gameMarkets, marketLine, sportFace, isStale } from "@/lib/sport-page";
import { useNhlProjection } from "@/lib/use-nhl-projection";
import { useNhlScorerBoard } from "@/lib/use-nhl-scorer-board";
import { nhlFinderCoverageText } from "@/lib/nhl-finder-coverage";
import {
  finderRows,
  easternDay,
  labels,
  openGame,
  type HockeyRow,
} from "@/lib/nhl-desk";
import { fmtOdds, legClosed, slipFull, type SlipLeg } from "@/lib/lay-slip";
import { deskSlipState } from "@/lib/nba-desk-view";
import { LaySlipDock, useLaySlip, type LaySlipApi } from "../lay-slip";
import Builder from "../desk-builder";
import SportLogo from "./sport-logo";
import NhlGameReport from "./nhl-game-report";
import { Face } from "./nhl-player-rail";
import shared from "../nfl-slate.module.css";
import d from "../nba-dashboard.module.css";
import s from "./nhl-dashboard.module.css";
import MembersOnly from "../members-only";

const short = (team: SportTeam) =>
  team.abbreviation || team.short_name || team.name;
const title = (g: SportGame) => short(g.away) + " @ " + short(g.home);
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
  }) + " ET";
const recorded = (iso: string) =>
  "Recorded " + easternDay(iso) + " · " + time(iso);
/** Live and final scores from the live feed when it has the game (see nhl-desk-phase.ts). */
const phase = (g: SportGame, feed: readonly LiveGame[] | null) => nhlDeskPhase(g, feed, gameStartLabel);
function Logo({ team, size = 26 }: { team: SportTeam; size?: number }) {
  return (
    <SportLogo
      sport="nhl"
      team={team.name}
      abbreviation={team.abbreviation}
      size={size}
    />
  );
}
function Strip({
  games,
  current,
  select,
  feed,
}: {
  games: SportGame[];
  current: SportGame;
  select: (id: string) => void;
  feed: readonly LiveGame[] | null;
}) {
  const track = useRef<HTMLDivElement>(null);
  const move = (n: number) =>
    track.current?.scrollBy({
      left: n * track.current.clientWidth * 0.8,
      behavior: "smooth",
    });
  return (
    <section
      className={shared.strip + " " + s.strip}
      aria-label="NHL games"
      data-no-tab-swipe
    >
      <button aria-label="Previous games" onClick={() => move(-1)}>
        <ChevronLeft />
      </button>
      <div ref={track}>
        {games.map((g) => {
          const p = phase(g, feed);
          return (
          <button
            key={g.id}
            aria-label={title(g) + " " + p.text}
            data-finished={p.finished}
            aria-pressed={current.id === g.id}
            onClick={() => select(g.id)}
          >
            <strong>
              <Logo team={g.away} />
              {short(g.away)} @ {short(g.home)}
              <Logo team={g.home} />
            </strong>
            <small className="game-phase" data-live={p.live}>
              {p.text}
            </small>
          </button>
          );
        })}
      </div>
      <button aria-label="Next games" onClick={() => move(1)}>
        <ChevronRight />
      </button>
    </section>
  );
}
function Prop({
  row,
  slip,
  active,
}: {
  row: HockeyRow;
  slip: LaySlipApi;
  active: SlipLeg[];
}) {
  const { game, team, player, leg, quote, projection: p, scorer: r } = row;
  const picked = active.find((l) => l.key === row.key);
  const full =
    slipFull(slip.legs.filter(l => !legClosed(l, Date.now()))) &&
    !slip.legs.some(
      (l) =>
        l.sport === "nhl" &&
        l.player.toLowerCase() === player.toLowerCase() &&
        l.stat === leg?.stat,
    );
  const delta = p && quote ? p.shots - quote.line : 0;
  return (
    <li className={s.row}>
      <Face name={player} team={team} />
      <div>
        <b>{player}</b> {team && <small>· {team}</small>}
        <small className={s.meta}>
          {title(game)} · {time(game.start_time)}
          {p && " · " + p.toi + " min proj. TOI"}
        </small>
        <div className={s.quote}>
          <strong>
            {labels[row.stat]} {quote?.line}
          </strong>
          {quote && (
            <span>
              Over {fmtOdds(quote.over)} · Under {fmtOdds(quote.under)}
            </span>
          )}
          {r && <span>{fmtOdds(r.odds)} · Research only</span>}
        </div>
        {row.recordedAt && (
          <small className={s.meta}>
            <strong>{recorded(row.recordedAt)}</strong> · Awaiting refresh
          </small>
        )}
        {p && (
          <span className={s.model}>
            {quote
              ? "VQ " +
                p.shots.toFixed(1) +
                " SOG · " +
                (delta > 0 ? "+" : "") +
                delta.toFixed(1) +
                " vs line"
              : "VQ " + (p.goal * 100).toFixed(1) + "% to score"}
          </span>
        )}
        {r && r.l10_gp != null && r.l10_gp > 0 && r.l10_scored != null && (
          <span className={s.hits}>
            Scored in {r.l10_scored} of last {r.l10_gp}
          </span>
        )}
      </div>
      {leg && (
        <button
          className={s.add}
          aria-pressed={!!picked}
          disabled={full && !picked}
          aria-label={
            (picked ? "Remove " : "Add Over ") +
            player +
            " " +
            leg.line +
            " " +
            leg.stat
          }
          onClick={() => {
            if (picked) return slip.remove(picked.key);
            if (!legClosed(leg, Date.now()))
              slip.toggle({ ...leg, addedAt: new Date().toISOString() });
          }}
        >
          {picked ? <Check /> : <Plus />}
        </button>
      )}
    </li>
  );
}
function Finder({
  rows,
  query,
  scope,
  clear,
  active,
  slip,
  message,
}: {
  rows: HockeyRow[];
  query: string;
  scope: string;
  clear: () => void;
  active: SlipLeg[];
  slip: LaySlipApi;
  message: string;
}) {
  const [filter, setFilter] = useState("All props");
  const [offset, setOffset] = useState(0);
  const options = [
    "All props",
    ...Object.values(labels).filter((label) =>
      rows.some((r) => labels[r.stat] === label),
    ),
  ];
  const selected = options.includes(filter) ? filter : options[0];
  const matches = rows.filter(
    (r) =>
      (selected === options[0] || labels[r.stat] === selected) &&
      [
        r.player,
        r.team,
        title(r.game),
        r.game.away.name,
        r.game.home.name,
        labels[r.stat],
        r.stat,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const historical = matches.filter((r) => r.recordedAt).length;
  const start = offset >= matches.length ? 0 : offset;
  return (
    <section className={s.finder + " " + d.card} aria-label="NHL Prop Finder">
      <h2>NHL Prop Finder · Projection vs line</h2>
      <div className={s.intro}>
        <span aria-live="polite">
          FanDuel · {matches.length - historical} current
          {historical > 0 && " · " + historical + " recorded"}
        </span>
        {scope ? (
          <button aria-label="Show all games" onClick={clear}>
            {scope} ×
          </button>
        ) : (
          <span>All games</span>
        )}
      </div>
      <div className={s.filters + " desk-filters"} data-no-tab-swipe>
        {options.map((o) => (
          <button
            key={o}
            aria-pressed={o === selected}
            onClick={() => {
              setFilter(o);
              setOffset(0);
            }}
          >
            {o}
          </button>
        ))}
      </div>
      {matches.length ? (
        <ul>
          {matches.slice(start, start + 4).map((row) => (
            <Prop key={row.key} row={row} slip={slip} active={active} />
          ))}
        </ul>
      ) : (
        <p role="status">{message || "No props for this selection."}</p>
      )}
      {matches.length > 4 && (
        <nav className={s.pages} aria-label="Prop pages">
          {start > 0 && (
            <button onClick={() => setOffset(start - 4)}>Previous</button>
          )}
          <button
            onClick={() =>
              setOffset(start + 4 < matches.length ? start + 4 : 0)
            }
          >
            {start === 0
              ? "Tap to view " + (matches.length - 4) + " more player props ›"
              : start + 4 < matches.length
                ? "Next props ›"
                : "Back to first"}
          </button>
        </nav>
      )}
      {slipFull(slip.legs.filter(l => !legClosed(l, Date.now()))) && (
        <p>Slip full · Remove a leg to add another.</p>
      )}
      {matches.length > 0 && (
        <small>
          Projections and recorded prices are for research only.{" "}
          {matches.some((r) => r.leg) &&
            "+ adds Over. Switch sides in your slip."}
        </small>
      )}
    </section>
  );
}
function Match({
  game: g,
  page,
  now,
  feed,
}: {
  game: SportGame;
  page: SportPage | null;
  now: number;
  feed: readonly LiveGame[] | null;
}) {
  const groups =
    page?.access && openGame(g, now)
      ? gameMarkets(page, g.id).filter((x) =>
          ["h2h", "totals"].includes(x.market),
        )
      : [];
  const face = sportFace(
    groups.find((x) => x.market === "h2h")?.rows ?? [],
    now,
  );
  return (
    <>
      <div className={s.left}>
        <section className={d.card}>
          <h2>Game matchup · {title(g)}</h2>
          <div className={s.duel}>
            <Logo team={g.away} size={68} />
            <b>{phase(g, feed).text}</b>
            <Logo team={g.home} size={68} />
          </div>
          {face && (
            <div className={s.chance}>
              FanDuel implied win probability
              <div>
                <div style={{ width: face.away.probability * 100 + "%" }} />
              </div>
              <strong>
                {short(g.away)} {(face.away.probability * 100).toFixed(1)}%{" "}
                <span>
                  {short(g.home)} {(face.home.probability * 100).toFixed(1)}%
                </span>
              </strong>
            </div>
          )}
          {g.slug && (
            <Link
              prefetch={false}
              href={gameHubPath("nhl", g.slug)}
            >
              Open matchup →
            </Link>
          )}
        </section>
        {page?.access && (
          <section className={d.card}>
            <h2>Goals for &amp; against</h2>
            <small>Green · For &nbsp; Gold · Against</small>
            <NhlGameReport
              key={g.id}
              gameId={g.id}
              summary={(teams) => {
                const peak = Math.max(
                  1,
                  ...teams.flatMap((team) =>
                    team.games.flatMap((game) => [
                      game.goalsFor,
                      game.goalsAgainst,
                    ]),
                  ),
                );
                return teams.map((t) => (
                  <div key={t.abbreviation} className={s.team}>
                    <b>
                      {t.abbreviation} ·{" "}
                      {t.games.length
                        ? "Last " + t.games.length
                        : "No recent results"}
                    </b>
                    <p>
                      {t.goalsForPerGame?.toFixed(2) ?? "—"} GF/G ·{" "}
                      {t.goalsAgainstPerGame?.toFixed(2) ?? "—"} GA/G
                    </p>
                    <div>
                      {t.games.map((x) => (
                        <span key={x.id} title={x.date + " vs " + x.opponent}>
                          <b data-win={x.result === "W"}>{x.result}</b>
                          <i aria-hidden="true">
                            {[x.goalsFor, x.goalsAgainst].map((n, i) => (
                              <i
                                key={i}
                                style={{ height: (n / peak) * 100 + "%" }}
                              />
                            ))}
                          </i>
                          {x.goalsFor}–{x.goalsAgainst}
                        </span>
                      ))}
                    </div>
                  </div>
                ));
              }}
            />
          </section>
        )}
      </div>
      <section className={d.card + " " + s.lines}>
        <h2>Moneyline &amp; goal total · {title(g)}</h2>
        {groups.map((x) => (
          <div key={x.market}>
            <b>{x.label} · FanDuel</b>
            {x.rows.map((m) => (
              <p key={m.id}>
                {marketLine(m)} <b>{fmtOdds(m.odds)}</b> ·{" "}
                {isStale(m, now)
                  ? recorded(m.observed_at)
                  : time(m.observed_at)}
              </p>
            ))}
          </div>
        ))}
        {!groups.length && (
          page && !page.access ? (
            <MembersOnly title="FanDuel moneyline and goal total" compact>
              Every NHL game&rsquo;s price, with the time each was seen.
            </MembersOnly>
          ) : (
            <p>{page ? "No pregame lines posted for this game yet." : "Lines are loading."}</p>
          )
        )}
      </section>
    </>
  );
}
export default function NhlDashboard({
  page,
  now,
  error,
  retry,
}: {
  page: SportPage | null;
  now: number;
  error: boolean;
  retry: () => void;
}) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [query, setQuery] = useState("");
  const [selection, select] = useState("");
  const slip = useLaySlip();
  const [dismissed, dismiss] = useState<SlipLeg[]>([]);
  const board = useNhlScorerBoard();
  const feed = useLiveFeed("nhl");
  const { rows: scorers, failed } = board;
  const model = useNhlProjection(!!page?.access && !error);
  const clock = Math.max(now, board.now);
  const { active, visible } = deskSlipState(slip.legs, dismissed, clock);
  const day = page?.games[0]?.start_time;
  const games = useMemo(
    () =>
      day && page
        ? page.games.filter((g) => easternDay(g.start_time) === easternDay(day))
        : [],
    [day, page],
  );
  const chosen = games.find((g) => g.id === selection);
  const game =
    chosen ??
    games.find((g) => isLiveStatus(g.status)) ??
    games.find((g) => openGame(g, clock)) ??
    games[0];
  const allowed = page?.access && !error ? page : null;
  const rows = useMemo(
    () =>
      allowed
        ? finderRows(
            allowed,
            chosen ? [chosen] : games,
            { rows: scorers, failed },
            model,
            clock,
          )
        : [],
    [allowed, chosen, games, scorers, failed, model, clock],
  );
  const coverage = allowed ? nhlFinderCoverageText(
    (chosen ? [chosen] : games).filter(g => openGame(g, clock)).map(g => g.id),
    rows,
    { scorer: failed ? "failed" : scorers === null ? "pending" : "ready", roster: model.failed ? "failed" : !model.ready ? "pending" : "ready" },
  ) : "";
  const host = mounted && document.getElementById("nhl-search");
  const date = mounted && document.getElementById("nhl-date");
  const context = error
    ? "Schedule unavailable"
    : day
      ? easternDay(day) +
        " · " +
        games.length +
        " NHL " +
        (games.length === 1 ? "game" : "games")
      : page
        ? "No scheduled games"
        : "Loading schedule…";
  const search = (
    <label className={d.input}>
      <Search size={17} />
      <input
        type="search"
        aria-label="Search NHL props"
        placeholder="Find props"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
    </label>
  );
  return (
    <>
      {host && createPortal(search, host)}
      {date && createPortal(context, date)}
      <div className={s.mobile}>
        {context}
        {search}
      </div>
      {error && (
        <p role="alert">
          Slate refresh failed. <button onClick={retry}>Retry</button>
        </p>
      )}
      {!page && !error && (
        <div className={s.pendingStrip + " desk-loading"} aria-hidden="true" />
      )}
      {game && <Strip games={games} current={game} select={select} feed={feed} />}
      {!!active.length && !visible && (
        <button className={d.restore} onClick={() => dismiss([])}>
          Show slip ({active.length})
        </button>
      )}
      {coverage && rows.length > 0 && <p role="status" className="tabular-nums">{coverage}</p>}
      <div className={s.grid} aria-busy={!page && !error}>
        <Finder
          key={selection + ":" + query}
          rows={rows}
          query={query}
          scope={chosen ? title(chosen) : ""}
          clear={() => select("")}
          active={active}
          slip={slip}
          message={
            error
              ? "Prices unavailable."
              : !page
                ? "Loading props…"
                : !page.access
                  ? "Sign in with research access to view props."
                  : !rows.length
                    ? coverage
                    : ""
          }
        />
        {game && <Match game={game} page={allowed} now={clock} feed={feed} />}
        {visible && (
          <Builder
            active={active}
            now={clock}
            dock={
              <div className={d.dock}>
                <LaySlipDock desk slip={slip} />
                <button
                  className={d.dismiss}
                  aria-label="Hide slip without removing legs"
                  onClick={() => dismiss(active)}
                >
                  ×
                </button>
              </div>
            }
          />
        )}
      </div>
    </>
  );
}
