"use client";
import { useEffect, useRef, useState } from "react";
import NbaPreview from "./nba-preview";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Search,
  Plus,
  Check,
  ArrowUpDown,
  RotateCcw,
  Layers,
  ArrowUpRight,
  Activity,
} from "lucide-react";
import { competitions } from "@/lib/soccer-competitions";
import {
  legClosed,
  layLineCurrent,
  slipFull,
  fmtOdds,
  type PropSport,
  type SlipSide,
} from "@/lib/lay-slip";
import { showSoccerSlip } from "@/lib/soccer-slip";
import {
  desks,
  title,
  deskQuery,
  displayed,
  filters,
  sorts,
  summary,
  windowSize,
  type Row,
  type Term,
  type Sample,
  type Metric,
  type Board,
} from "@/lib/research-desk";
import { faceFor, faceInitials } from "@/lib/zone-faces";
import { combinedViewer } from "@/lib/viewer-auth";
import BrandMark from "../brand-mark";
import { LaySlipDock, useLaySlip, type LaySlipApi } from "../lay-slip";
import { ResearchFeed } from "./feeds";
import { Details } from "./history";
import "./research.css";

const time = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  }) + " ET";
const short = (d: string) =>
  d
    ? new Date(d).toLocaleDateString("en-US", {
        timeZone: d.length === 10 ? "UTC" : "America/New_York",
        month: "numeric",
        day: "numeric",
      })
    : "—";
const signed = (v: number) => (v > 0 ? "+" : "") + v.toFixed(1);
const unique = (items: (string | undefined | null)[]) =>
  Array.from(new Set(items.filter((s): s is string => !!s)))
    .sort()
    .map((v) => [v, v] as const);
const names = {
  nba: "Prop Finder",
  nfl: "Player research",
  nhl: "Skater research",
  soccer: "Player & club",
};
type Patch = Record<string, string>;
type Change = (patch: Patch) => void;

/** A game the embedded desk scopes to by default. NFL row keys lead with the game id. */
type Scope = { id: string; label: string };

export default function ResearchDeskShell({
  sport,
  embedded = false,
  game,
}: {
  sport: PropSport;
  /** Inside a sport desk: no page header, and scoped to `game` unless ?scope=all. */
  embedded?: boolean;
  game?: Scope;
}) {
  const p = useSearchParams();
  const league =
    competitions.find(([id]) => id === p.get("league"))?.[0] ?? "eng.1";
  const search = useRef<HTMLInputElement>(null);
  // Native input retains rapid keystrokes while App Router commits URL transitions.
  const query = p.get("q") ?? "";
  useEffect(() => {
    if (
      search.current &&
      query === (new URLSearchParams(location.search).get("q") ?? "") &&
      search.current.value !== query
    )
      search.current.value = query;
  }, [query]);
  const [retry, setRetry] = useState(0);
  // Old research links land on the desk with #<sport>-research; the section
  // mounts after the desk data, so the browser's own jump has already run.
  useEffect(() => {
    if (embedded && location.hash === "#" + sport + "-research")
      document
        .getElementById(sport + "-research")
        ?.scrollIntoView({ block: "start" });
  }, [embedded, sport]);
  useEffect(() => {
    // The page-wide ⌘K belongs to the standalone desk, not a section of one.
    if (embedded) return;
    function key(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search.current?.focus();
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [embedded]);
  function change(patch: Patch, replace = false) {
    const url = new URL(location.href);
    url.search = deskQuery(url.search, sport, patch).toString();
    if (replace) window.history.replaceState(null, "", url);
    else window.history.pushState(null, "", url);
  }
  const clear = () => change(Object.fromEntries(filters.map((f) => [f, ""])));
  function body(data: Parameters<Parameters<typeof ResearchFeed>[0]["children"]>[0]) {
            const rows = typeof data === "string" ? [] : data.rows;
            const list = displayed(rows, p).filter(inGame);
            const select = (
              key: string,
              label: string,
              options: readonly (readonly [string, string])[],
              def = "",
            ) => {
              const v = p.get(key) || def;
              return (
                <label key={key} data-on={v !== "" && v !== def}>
                  <span>{label}</span>
                  <select
                    aria-label={label}
                    value={v}
                    onChange={(e) =>
                      change({
                        [key]: e.target.value,
                        ...([
                          "market",
                          "team",
                          "league",
                          "position",
                          "venue",
                          "book",
                          "preset",
                          "pace",
                        ].includes(key)
                          ? { player: "" }
                          : {}),
                      })
                    }
                  >
                    {!def && <option value="">All</option>}
                    {v && !options.some(([id]) => id === v) && (
                      <option value={v}>{v}</option>
                    )}
                    {options.map(([id, text]) => (
                      <option key={id} value={id}>
                        {text}
                      </option>
                    ))}
                  </select>
                </label>
              );
            };
            const markets = Array.from(
              new Map(rows.map((r) => [r.stat, r.market])).entries(),
            );
            const positions = unique(rows.map((r) => r.position));
            const filter = (
              <>
                {/* On a desk the league is the desk's own: switching it here would switch the desk. */}
                {sport === "soccer" &&
                  !embedded &&
                  select("league", "League", competitions, "eng.1")}
                {positions.length > 0 &&
                  select("position", "Position", positions)}
                {select("market", "Market", markets)}
                {select("team", "Team", unique(rows.flatMap((r) => r.teams)))}
                {sport === "nfl"
                  ? select("preset", "Quick presets", [
                      ["incentive", "Incentive matchups"],
                      ["moves", "Line moves"],
                    ])
                  : select(
                      "split",
                      "Split",
                      [
                        ["l5", "Last 5"],
                        ["l10", "Last 10"],
                        ["l20", "Last 20"],
                      ],
                      "l10",
                    )}
                {(sport === "nba" || sport === "nhl") &&
                  select("venue", "Venue", [
                    ["home", "Home"],
                    ["away", "Away"],
                  ])}
                {sport === "nba" &&
                  select("pace", "Team pace", [
                    ["fast", "> 101.5"],
                    ["slow", "≤ 101.5"],
                  ])}
                {sport === "soccer" &&
                  select("book", "Best book", unique(rows.map((r) => r.book)))}
              </>
            );
            const reset = (
              <button className="rd-reset" onClick={clear}>
                <RotateCcw size={14} /> Reset
              </button>
            );
            return (
              <>
                <div className="rd-strip" data-no-tab-swipe>
                  {sport !== "nfl" ? (
                    filter
                  ) : (
                    <span className="rd-count">FanDuel · Full game</span>
                  )}
                  {select(
                    "sort",
                    "Sort",
                    Object.entries(sorts)
                      .filter(([id]) => id !== "gap" || sport === "nba")
                      .filter(
                        ([id]) =>
                          id !== "projection" ||
                          sport === "nba" ||
                          sport === "nhl",
                      ),
                    "time",
                  )}
                  <button
                    aria-label="Reverse sort"
                    onClick={() =>
                      change({
                        order: p.get("order") === "desc" ? "asc" : "desc",
                      })
                    }
                  >
                    {p.get("order") === "desc" ? "↓" : "↑"}
                  </button>
                  {reset}
                </div>
                <div className="rd-layout">
                  {sport === "nfl" && (
                    <aside className="rd-left rd-box">
                      <h2>Filters</h2>
                      {filter}
                      {reset}
                    </aside>
                  )}
                  {typeof data === "string" ? (
                    <section className="rd-box rd-state" role="status">
                      <h2>
                        {data === "loading"
                          ? "Checking research access and prices…"
                          : data === "locked"
                            ? "Research access required"
                            : "Research could not load"}
                      </h2>
                      {sport === "nba" && data !== "loading" && <NbaPreview />}
                      {data === "loading" ? (
                        <div className="rd-skeleton" />
                      ) : data === "locked" ? (
                        <Link href="/membership">
                          Sign in or review access →
                        </Link>
                      ) : (
                        <button onClick={() => setRetry((n) => n + 1)}>
                          Retry
                        </button>
                      )}
                    </section>
                  ) : (
                    <Results
                      sport={sport}
                      list={list}
                      data={data}
                      league={league}
                      change={change}
                      clear={clear}
                      embedded={embedded}
                      onAll={
                        all ? undefined : () => change({ scope: "all", player: "" })
                      }
                    />
                  )}
                </div>
              </>
            );
          }
  const label = title(sport);
  const all = !game || p.get("scope") === "all";
  const inGame = (r: Row) => all || r.key.split("|")[0] === game.id;
  const searchBox = (
    <label className="rd-search">
      <Search size={17} />
      <input
        ref={search}
        type="search"
        aria-label="Search players, teams or props"
        placeholder={`Search ${label} players, teams or props…`}
        defaultValue={query}
        onChange={(e) => change({ q: e.target.value, player: "" }, true)}
      />
      {!embedded && <kbd>⌘ K</kbd>}
    </label>
  );
  const feed = (
    <ResearchFeed key={retry} sport={sport} league={league}>
      {(data) => body(data)}
    </ResearchFeed>
  );
  if (embedded)
    return (
      <section
        className="rd rd-embedded"
        data-sport={sport}
        id={sport + "-research"}
        aria-label={label + " player research"}
      >
        <header className="rd-embed-head">
          <h2>
            <Activity size={16} /> Player research
          </h2>
          {game && (
            <div className="rd-scope" role="group" aria-label="Research scope">
              <button
                aria-pressed={!all}
                onClick={() => change({ scope: "", player: "" })}
              >
                {game.label}
              </button>
              <button
                aria-pressed={all}
                onClick={() => change({ scope: "all", player: "" })}
              >
                All games
              </button>
            </div>
          )}
          {searchBox}
        </header>
        {feed}
      </section>
    );
  return (
    <div className="rd" data-sport={sport}>
      <header className="rd-command">
        <div>
          <Link href="/" className="rd-brand">
            <BrandMark />
            <span>
              VEGAS QUANT<small>{label} Research Desk</small>
            </span>
          </Link>
          <nav aria-label="Research sport">
            {desks.map((s) => (
              <Link
                key={s}
                aria-current={sport === s ? "page" : undefined}
                href={
                  s === sport
                    ? "?" + deskQuery(p.toString(), s, {})
                    : `/${s}/research?sport=${s}`
                }
              >
                {title(s)}
              </Link>
            ))}
          </nav>
          {searchBox}
          <Link className="rd-build" href={`/parlays?sport=${sport}`}>
            <Layers size={17} /> Lays
          </Link>
        </div>
      </header>
      <main>
        <div className="rd-caption">
          <h1>{label} Research Desk</h1>
          <nav>
            <Link
              href={`/${sport}?${sport === "soccer" ? "league=" + league : ""}`}
            >
              Games
            </Link>
            <Link
              href={`/${sport}?tab=research&view=reports${sport === "soccer" ? "&league=" + league : ""}`}
            >
              Reports
            </Link>
            {sport === "nba" && <Link href="/nba/props?stat=pts">Check a line</Link>}
            {sport === "nba" && <Link href="/nba/analysis">Season stats</Link>}
            <Link href="/research">
              Lounge <ArrowUpRight size={13} />
            </Link>
          </nav>
        </div>
        {feed}
      </main>
    </div>
  );
}

function Results({
  sport,
  list,
  data,
  league,
  change,
  clear,
  embedded = false,
  onAll,
}: {
  sport: PropSport;
  list: Row[];
  data: Board;
  league: string;
  change: Change;
  clear: () => void;
  embedded?: boolean;
  /** Scoped to one game: widen to every game. */
  onAll?: () => void;
}) {
  const slip = useLaySlip(),
    p = useSearchParams(),
    size = windowSize(p);
  const row = list.find((r) => r.key === p.get("player")) ?? list[0];
  const pick = (r: Row) => {
    change({ player: r.key });
    document.getElementById("rd-focus")?.scrollIntoView({ block: "start" });
  };
  const [limit, more] = useState(25);
  const top =
    sport === "nba"
      ? list
          .filter((r) => r.gap != null)
          .sort((a, b) => Math.abs(b.gap!) - Math.abs(a.gap!))
      : sport === "nfl"
        ? list.filter((r) => r.movement)
        : list;
  const focus = (
    <section className="rd-box rd-rail">
      <h2>
        <Activity size={16} />{" "}
        {sport === "nba" && top.length
          ? "Largest projection gaps"
          : sport === "nfl" && top.length
            ? "Market movement"
            : "Upcoming props"}
      </h2>
      {(top.length ? top : list).slice(0, 5).map((r) => (
        <button key={r.key} onClick={() => pick(r)}>
          <Face row={r} sport={sport} />
          <span>
            {r.player}
            <small>
              {r.stat} · {r.line} · {r.game}
            </small>
          </span>
          <b>
            {sport === "nba" && r.gap != null
              ? signed(r.gap) + " " + r.stat
              : r.movement
                ? signed(r.line - r.movement.at(-1)!.value)
                : fmtOdds(r.over)}
          </b>
        </button>
      ))}
    </section>
  );
  const watch = !embedded && data.terms?.length ? (
    <section className="rd-box">
      <h2>Incentive sweat watch</h2>
      {data.terms.slice(0, 5).map((t, i) => (
        <Progress key={i} term={t} />
      ))}
      <Link href="/nfl?tab=games#nfl-incentives">
        Tracker &amp; conditions →
      </Link>
    </section>
  ) : null;
  return (
    <div className="rd-results" id="rd-focus">
      {data.note && <p>{data.note}</p>}
      {!row ? (
        <section className="rd-box rd-state">
          <h2>
            {onAll
              ? "No props for this game yet"
              : data.rows.length
              ? "No props match these filters"
              : "No eligible pregame prices"}
          </h2>
          {onAll && <button onClick={onAll}>Show all games</button>}
          {data.rows.length ? (
            <button onClick={clear}>Clear filters</button>
          ) : embedded ? (
            <p>Player props appear here once FanDuel posts lines.</p>
          ) : (
            <Link href={sport==="soccer" ? "/soccer?league="+league : "/"+sport+"?tab=research&view=reports"}>
              {sport==="soccer" ? "Open league matchups" : "View reports and research tools"} →
            </Link>
          )}
          {sport === "nba" && !data.rows.length && <NbaPreview />}
          {watch}
        </section>
      ) : (
        <Details key={row.key} row={row} league={league} size={size}>
          {(detail) => {
            const samples = (detail.history ?? []).slice(0, size);
            const stats = summary(samples, row.line);
            const chart = (
              <Trend samples={samples} row={row} note={detail.note} />
            );
            const metrics: Metric[] = [
              ["Line · " + row.stat, row.line],
              ["Over · " + row.book, fmtOdds(row.over)],
              ["Projection", row.projection],
              ["Over line", stats ? stats.hits + "/" + stats.n : null],
              ["Average", stats?.mean.toFixed(2)],
              ...(row.metrics ?? []),
              ...(detail.metrics ?? []),
            ];
            const hero = (
              <section className="rd-box rd-hero">
                <h2>
                  {names[sport]} · {row.market}
                </h2>
                <div className="rd-player">
                  <Face row={row} sport={sport} />
                  <div>
                    <h3>{row.player}</h3>
                    <span>
                      {[row.position, row.team, row.game, time(row.time)]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </div>
                  <Controls row={row} slip={slip} />
                </div>
                <div className="vq-answer">
                  <p>{row.book} · {row.line} {row.stat} · {row.sourceTime
                    ? new Date(row.sourceTime).toLocaleString("en-US",{timeZone:"America/New_York"})+" ET"
                    : "Observation time unavailable"}</p>
                  {row.room && <Link href={row.room}>{sport==="soccer"?"Match & prior meetings":"Game Room"} →</Link>}
                  {sport==="nfl" && <><Link href="/nfl?tab=games#nfl-incentives">Incentives →</Link><p>Reported milestones do not confirm payment. Check availability in the matchup.</p></>}
                  {sport==="nba" && row.leg && <Link href={"/nba/props?"+new URLSearchParams({game:row.leg.key.split("|")[0],q:row.player,stat:"pts",check:row.leg.key.split("|")[0]+":"+row.leg.athleteId})}>Check points →</Link>}
                </div>
                <Tiles entries={metrics} />
                {row.term && <Progress term={row.term} />}
                {sport !== "nhl" && chart}
              </section>
            );
            const context = (
              <section className="rd-box">
                <h2>Matchup context</h2>
                {detail.context ?? (
                  <p>
                    {row.game} · {time(row.time)}
                  </p>
                )}
              </section>
            );
            const table = (
              <section className="rd-box rd-table">
                <h2>
                  {sport === "nba"
                    ? "Prop comparison & bookmaker odds"
                    : "Prop Finder"}{" "}
                  · {list.length}
                </h2>
                <div className="rd-scroll" data-no-tab-swipe>
                  <table>
                    <thead>
                      <tr>
                        {(
                          [
                            "player",
                            "market",
                            "line",
                            "book",
                            "over",
                            "under",
                            "projection",
                            "gap",
                          ] as const
                        )
                          .filter((k) => k !== "gap" || sport === "nba")
                          .filter(
                            (k) =>
                              k !== "projection" ||
                              sport === "nba" ||
                              sport === "nhl",
                          )
                          .map((k) => {
                            const active = p.get("sort") === k,
                              desc = p.get("order") === "desc";
                            return (
                              <th
                                key={k}
                                aria-sort={
                                  active
                                    ? desc
                                      ? "descending"
                                      : "ascending"
                                    : "none"
                                }
                              >
                                <button
                                  onClick={() =>
                                    change({
                                      sort: k,
                                      order: active && !desc ? "desc" : "asc",
                                    })
                                  }
                                >
                                  {k === "gap" ? "Gap" : sorts[k]}{" "}
                                  {active ? (
                                    desc ? (
                                      "↓"
                                    ) : (
                                      "↑"
                                    )
                                  ) : (
                                    <ArrowUpDown size={11} />
                                  )}
                                </button>
                              </th>
                            );
                          })}
                        <th>Add to slip</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.slice(0, limit).map((r) => (
                        <tr key={r.key} data-selected={r.key === row.key}>
                          <td>
                            <button onClick={() => pick(r)}>
                              {r.player}
                              <small>
                                {r.game} · {time(r.time)}
                              </small>
                            </button>
                          </td>
                          <td>{r.market}</td>
                          <td>{r.line}</td>
                          <td>
                            {r.books?.length ? (
                              <details>
                                <summary>
                                  {r.book} · {r.books.length}
                                </summary>
                                {r.books.map((b, i) => (
                                  <small key={i}>
                                    {b.book} · O {fmtOdds(b.over)}
                                    {b.under != null
                                      ? " / U " + fmtOdds(b.under)
                                      : ""}
                                  </small>
                                ))}
                              </details>
                            ) : (
                              r.book
                            )}
                          </td>
                          <td>{fmtOdds(r.over)}</td>
                          <td>{fmtOdds(r.under)}</td>
                          {(sport === "nba" || sport === "nhl") && (
                            <td>{r.projection ?? "—"}</td>
                          )}
                          {sport === "nba" && (
                            <td>{r.gap != null ? signed(r.gap) : "—"}</td>
                          )}
                          <td>
                            <Controls row={r} slip={slip} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {list.length > limit && (
                  <button
                    className="rd-reset"
                    onClick={() => more((n) => n + 25)}
                  >
                    Show more props
                  </button>
                )}
              </section>
            );
            const logs = stats ? (
              <GameLog samples={samples} row={row} change={change} />
            ) : null;
            if (sport === "nhl")
              return (
                <>
                  {hero}
                  <section className="rd-box">
                    {chart}
                    {stats && (
                      <Tiles
                        entries={[
                          ["Median", stats.median.toFixed(1)],
                          ["Std. dev.", stats.deviation.toFixed(2)],
                          ["Over", fmtOdds(row.over)],
                        ]}
                      />
                    )}
                  </section>
                  {logs}
                  {context}
                  {table}
                </>
              );
            if (sport === "nfl")
              return (
                <>
                  <div className="rd-stack">
                    {hero}
                    {table}
                  </div>
                  <aside className="rd-stack">
                    {focus}
                    {watch}
                  </aside>
                </>
              );
            return (
              <>
                {hero}
                {sport === "soccer" ? context : focus}
                {table}
                {logs}
              </>
            );
          }}
        </Details>
      )}
      {slip.legs.length > 0 &&
        (sport !== "soccer" || showSoccerSlip(true, slip.legs, Date.now())) && (
          <LaySlipDock slip={slip} desk />
        )}
    </div>
  );
}

function Face({ row, sport }: { row: Row; sport: PropSport }) {
  const [failed, set] = useState(false);
  const src =
    sport === "soccer" ? row.photo : faceFor(sport, row.player, row.team);
  return (
    <span className="rd-face" aria-hidden="true">
      {src && !combinedViewer && !failed ? (
        <img loading="lazy" alt="" src={src} onError={() => set(true)} />
      ) : (
        faceInitials(row.player)
      )}
    </span>
  );
}
function Controls({ row, slip }: { row: Row; slip: LaySlipApi }) {
  const l = row.leg;
  if (!l) return <small>Research only</small>;
  const eligible = (at: number) =>
    !legClosed(l, at) &&
    ((l.sport && l.sport !== "nba") ||
      layLineCurrent(l.observedAt, l.tipoff, at));
  const current = slip.legs.find((s) => s.key === l.key);
  const full =
    !current && slipFull(slip.legs.filter((s) => !legClosed(s, Date.now())));
  function toggle(side: SlipSide) {
    if (!eligible(Date.now()) || full) return;
    if (current && current.side !== side) slip.flip(l!.key);
    else slip.toggle({ ...l!, side, addedAt: new Date().toISOString() });
  }
  return (
    <div className="rd-action">
      {(["over", "under"] as const).map(
        (side) =>
          l[side] != null && (
            <button
              key={side}
              disabled={!eligible(Date.now()) || full || slip.owner === null}
              aria-label={`${current?.side === side ? "Remove" : "Add"} ${row.player} ${side} ${l.line} ${row.stat}`}
              aria-pressed={current?.side === side}
              onClick={() => toggle(side)}
            >
              {current?.side === side ? (
                <Check size={15} />
              ) : (
                <Plus size={15} />
              )}
              {side === "over" ? "O" : "U"}
            </button>
          ),
      )}
    </div>
  );
}
function Tiles({ entries }: { entries: Metric[] }) {
  return (
    <dl className="rd-tiles">
      {entries.map(
        ([k, v]) =>
          v != null && (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ),
      )}
    </dl>
  );
}
function Progress({ term: t }: { term: Term }) {
  return (
    <div className="rd-term">
      <b>
        {t.player} · {t.team}
      </b>
      <small>
        {t.label} · {t.value} / {t.target}
      </small>
      <progress
        aria-label={t.label}
        max={t.target}
        value={Math.min(t.target, t.value)}
      />
      <small>{t.note}</small>
    </div>
  );
}
function Trend({
  row,
  samples,
  note,
}: {
  row: Row;
  samples: Sample[];
  note?: string;
}) {
  const movement = !!row.movement;
  const data = (row.movement?.slice(0, 10) ?? samples).slice().reverse();
  if (!data.length)
    return (
      <p>
        {note ??
          (row.stat.endsWith("YDS")
            ? "No confirmed line changes in recent snapshots."
            : "No verified game log for this selection.")}
      </p>
    );
  const max = Math.max(row.line, ...data.map((g) => g.value), 1) * 1.17;
  return (
    <div className="rd-trend">
      <h2>
        {movement
          ? "FanDuel line movement"
          : `${row.market} · Last ${data.length}`}{" "}
        <span>
          vs {row.line} {row.stat}
        </span>
      </h2>
      <div className="rd-chart">
        <div
          className="rd-dash"
          style={{ bottom: (row.line / max) * 100 + "%" }}
        >
          <span>{row.line}</span>
        </div>
        {data.map((g, i) => (
          <div
            key={i}
            title={g.date + " · " + (g.opponent ?? row.stat) + " · " + g.value}
          >
            <i
              data-hit={!movement && g.value > row.line}
              style={{ height: (100 * g.value) / max + "%" }}
            >
              <b>{g.value}</b>
            </i>
            <small>
              {movement
                ? new Date(g.date).toLocaleTimeString("en-US", {
                    hour: "numeric",
                    minute: "2-digit",
                    hour12: false,
                  })
                : short(g.date)}
            </small>
          </div>
        ))}
      </div>
    </div>
  );
}
function GameLog({
  samples,
  row,
  change,
}: {
  samples: Sample[];
  row: Row;
  change: Change;
}) {
  const order = useSearchParams().get("log");
  const copy = [...samples];
  if (order === "old") copy.reverse();
  if (order === "high" || order === "low")
    copy.sort((a, b) => (a.value - b.value) * (order === "high" ? -1 : 1));
  return (
    <section className="rd-box rd-table rd-log">
      <h2>Game log · {row.player}</h2>
      <div className="rd-scroll">
        <table>
          <thead>
            <tr>
              <th>
                <button
                  onClick={() => change({ log: order === "old" ? "" : "old" })}
                >
                  Date ↕
                </button>
              </th>
              <th>Opponent</th>
              <th>Minutes</th>
              <th>
                <button
                  onClick={() =>
                    change({ log: order === "high" ? "low" : "high" })
                  }
                >
                  {row.stat} ↕
                </button>
              </th>
              <th>vs {row.line}</th>
            </tr>
          </thead>
          <tbody>
            {copy.map((g, i) => (
              <tr key={i}>
                <td>{short(g.date)}</td>
                <td>{g.opponent ?? "—"}</td>
                <td>{g.minutes ?? "—"}</td>
                <td>{g.value}</td>
                <td data-hit={g.value > row.line}>
                  {signed(g.value - row.line)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
