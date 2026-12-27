"use client";
import CheckLine from "./check-line";
import { propCoverageNote, type DeskLoad } from "@/lib/data-state";
import { DashboardContext, NbaDashboard } from "./nba-dashboard";
import {
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { onUserChange } from "@/lib/auth-user";
import { combinedViewer, viewerAuth } from "@/lib/viewer-auth";
import { noAccess, type Access } from "@/lib/membership";
import { nbaNickname, nbaWhen } from "@/lib/nba-home";
import { loadSlate, type Slate } from "@/lib/nba-tonight";
import { latestRequest } from "@/lib/latest-request";
import {
  SORTS,
  buildPropRows,
  filterRows,
  lean,
  sortRows,
  type PropRow,
  type PropSort,
} from "@/lib/nba-props";
import type { Market } from "@/lib/nba-research-tab";
import { signed } from "@/lib/nba-line-moves";
import { liveTeaserRows, type Teaser, type TeaserRow } from "@/lib/nba-teaser";
import { heat } from "@/lib/home3";
import NbaPropCard from "./nba-prop-card";
import { availabilityNote } from "@/lib/nba-availability";
import { gameHubPath } from "@/lib/game-hub-path";
import { loadLastOpponent } from "@/lib/nba-last-opponent";
import { arrivalRow } from "@/lib/prop-arrival";
import { capturedAt } from "@/lib/data-state";
import "@/app/nba-research-tab.css";
import "@/app/nba-props-board.css";
// Builder rows and the slip dock: every route that renders the board in builder mode needs these.
import "@/app/lay-slip.css";
import { LaySlipDock, useLaySlip, type LaySlipApi } from "./lay-slip";
import { layLineCurrent, type SlipLeg } from "@/lib/lay-slip";

const STATS: { key: Market | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "player_points", label: "Points" },
  { key: "player_rebounds", label: "Rebounds" },
];
const SHORT = { player_points: "PTS", player_rebounds: "REB" } as const;
const odds = (p: number | null | undefined) =>
  p == null ? "—" : p > 0 ? `+${p}` : `${p}`;
const time = (iso: string) =>
  nbaWhen(iso, { hour: "numeric", minute: "2-digit" });
const abbr = (name: string | null, team: string) =>
  name || nbaNickname(team).slice(0, 3).toUpperCase();

export function Headshot({ id, name }: { id: string; name: string }) {
  const [failed, setFailed] = useState(false);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("");
  return (
    <span className="pf-face" aria-hidden="true">
      {failed || combinedViewer ? (
        <span>{initials}</span>
      ) : (
        <img
          src={`https://a.espncdn.com/i/headshots/nba/players/full/${id}.png`}
          alt=""
          width={48}
          height={35}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}

/** Score styling by projection-gap weight (home3 heat): display only, not a likelier hit. */
const TONE = ["", "pf-flat", "pf-lean", "pf-strong"] as const;

/** What the row shows for the side the numbers lean to. */
function side(r: PropRow) {
  const s = lean(r) || "over";
  const over = s === "over";
  const hits = r.l10 ? (over ? r.l10.hits : r.l10.n - r.l10.hits) : null;
  return {
    over,
    label: over ? "O" : "U",
    price: over ? r.trend.over : r.trend.under,
    best: over ? r.bestOver : r.bestUnder,
    projection: r.estimate?.projection ?? null,
    gap: r.projGap == null ? null : Math.abs(r.projGap),
    hits,
    n: r.l10?.n ?? 0,
  };
}

function Strip({ r, over }: { r: PropRow; over: boolean }) {
  const last = r.games.slice(0, 10).reverse();
  return (
    <span className="pf-strip" aria-hidden="true">
      {last.map((g, i) => (
        <i key={i} className={g.over === over ? "pf-hit" : "pf-miss"} />
      ))}
    </span>
  );
}

/** The slip leg for a row: the side the numbers lean to, with both quoted prices. */
export function slipLeg(r: PropRow): SlipLeg {
  const s = side(r);
  const g = r.game;
  return {
    key: r.key,
    player: r.trend.player,
    athleteId: r.player.athlete_id,
    stat: SHORT[r.trend.market],
    line: r.trend.line,
    side: s.over ? "over" : "under",
    over: r.trend.over ?? null,
    under: r.trend.under ?? null,
    game: `${abbr(g.away_abbreviation, g.away_team)} @ ${abbr(g.home_abbreviation, g.home_team)}`,
    tipoff: g.tipoff,
    addedAt: new Date().toISOString(),
    observedAt: r.trend.observedAt ?? undefined,
  };
}

export function PropRowItem({
  r,
  onOpen,
  add,
}: {
  r: PropRow;
  onOpen: () => void;
  /** Build a Lay: a separate add/remove control beside the row. */
  add?: { on: boolean; toggle: () => void };
}) {
  const s = side(r);
  const team = abbr(
    r.home ? r.game.home_abbreviation : r.game.away_abbreviation,
    r.player.team,
  );
  const tone = TONE[heat(s.gap, r.trend.line)];
  return (
    <li className={add ? "pf-addable" : undefined}>
      <button type="button" className="pf-row" onClick={onOpen}>
        <Headshot id={r.player.athlete_id} name={r.trend.player} />
        <span className="pf-who">
          <b>{r.trend.player}</b>
          <small>
            {team} {r.home ? "vs" : "@"} {r.opponent} · {time(r.game.tipoff)}
            {r.lateNews[0] ? (
              <em className="pf-mate pf-news">
                {" "}
                · lineup news: {
                  r.lateNews[0].player.split(" ").slice(-1)[0]
                }{" "}
                props pulled
              </em>
            ) : null}
            {!r.lateNews[0] && availabilityNote(r.availability) ? (
              <em className="pf-mate pf-minutes">
                {" "}
                · {availabilityNote(r.availability)}
              </em>
            ) : null}
            {!r.lateNews[0] &&
              !availabilityNote(r.availability) &&
              r.splits[0] && (
                <em className="pf-mate">
                  {" "}
                  · w/o {r.splits[0].teammate.split(" ").slice(-1)[0]}{" "}
                  {r.splits[0].without.hits}/{r.splits[0].without.n}
                </em>
              )}
          </small>
        </span>
        <span className={`pf-score ${tone}`}>
          {/* Lineup news: the projection assumed a teammate who is likely out, so no number is shown
              (Mike's review, #329); the L10 record stays in its own column. */}
          <b>
            {r.lateNews.length || s.projection == null ? "—" : s.projection}
          </b>
          <small>
            {r.stale
              ? `old line · ${r.trend.observedAt ? time(r.trend.observedAt) : "time unknown"}`
              : r.lateNews.length
                ? "proj. held · lineup news"
                : s.gap == null
                  ? "our proj."
                  : `proj. · ${s.gap} ${s.over ? "over" : "under"}`}
          </small>
        </span>
        <span className="pf-bet">
          <span className={s.over ? "pf-o" : "pf-u"}>{s.label}</span>{" "}
          <b>{r.trend.line}</b> {SHORT[r.trend.market]} <em>{odds(s.price)}</em>
          {r.move && r.move.delta !== 0 && (
            <span
              className={`pf-move-tag ${r.move.delta > 0 ? "up" : "down"}`}
              aria-label={`Line moved ${signed(r.move.delta)} since open`}
            >
              {r.move.delta > 0 ? "▲" : "▼"}
              {Math.abs(r.move.delta)}
            </span>
          )}
        </span>
        <span className="pf-form">
          <Strip r={r} over={s.over} />
          <small>{s.hits == null ? "" : `${s.hits}/${s.n}`}</small>
        </span>
      </button>
      {add ? (
        <button
          type="button"
          className={`pf-add${add.on ? " is-on" : ""}`}
          aria-pressed={add.on}
          aria-label={`${add.on ? "Remove" : "Add"} ${r.trend.player} ${s.over ? "over" : "under"} ${r.trend.line} ${SHORT[r.trend.market]} ${add.on ? "from" : "to"} your slip`}
          onClick={add.toggle}
          disabled={
            !add.on &&
            !layLineCurrent(r.trend.observedAt, r.game.tipoff, Date.now())
          }
        >
          {add.on ? "✓" : "+"}
        </button>
      ) : null}
    </li>
  );
}

/**
 * The player's current FanDuel line for a deep link (Home's prop cards): book, side, line, price
 * and capture time. The link carries player, game and stat only, not the clicked quote, so this
 * names the line now on the board rather than claiming it is the one clicked; it updates on refresh.
 */
function PickedLine({ r }: { r: PropRow }) {
  const s = side(r);
  return (
    <p className="pf-picked" role="status">
      <b>Current FanDuel line:</b> {r.trend.player} {s.over ? "over" : "under"}{" "}
      {r.trend.line} {SHORT[r.trend.market]} {odds(s.price)},{" "}
      {r.trend.observedAt
        ? `captured ${capturedAt(r.trend.observedAt)}`
        : "capture time unknown"}
      {r.stale ? " (over an hour old)" : ""}.
      {s.best && s.best.book !== "FanDuel"
        ? ` Best price now: ${s.best.book} ${odds(s.best.price)}.`
        : ""}
    </p>
  );
}

/** One free prop for a non-member: the same row as the member board, without the detail sheet. */
function TeaserRowItem({ t }: { t: TeaserRow }) {
  const over = t.side === "over";
  const tone = TONE[heat(t.gap, t.line)];
  return (
    <li>
      <div className="pf-row pf-teaser-row">
        <Headshot id={t.athleteId} name={t.player} />
        <span className="pf-who">
          <b>{t.player}</b>
          <small>
            {t.team} {t.home ? "vs" : "@"} {t.opponent} · {time(t.tipoff)}
            {t.best ? ` · best ${t.best.book} ${odds(t.best.price)}` : ""}
          </small>
        </span>
        <span className={`pf-score ${tone}`}>
          <b>{t.projection}</b>
          <small>{`proj. · ${t.gap} ${over ? "over" : "under"}`}</small>
        </span>
        <span className="pf-bet">
          <span className={over ? "pf-o" : "pf-u"}>{over ? "O" : "U"}</span>{" "}
          <b>{t.line}</b> {SHORT[t.market]} <em>{odds(t.price)}</em>
        </span>
        <span className="pf-form">
          <small>{t.hits == null ? "" : `${t.hits}/${t.n}`}</small>
        </span>
      </div>
    </li>
  );
}

/**
 * The free teaser (Mike: signed-in free users see tonight's top 2 in full, the rest locked;
 * visitors see the count). Data: public.nba_prop_teaser / nba_prop_teaser_summary.
 */
export function PropTeaser({
  teaser,
  summary,
  now,
}: {
  teaser: Teaser | null;
  summary: {
    total: number;
    computed_at: string;
  } | null;
  now: number;
}) {
  const rows = liveTeaserRows(teaser, now);
  const fresh =
    summary && now - Date.parse(summary.computed_at) <= 90 * 60000
      ? summary
      : null;
  if (teaser && rows.length) {
    const locked = Math.max(0, teaser.total - rows.length);
    return (
      <section className="pf-teaser" aria-label="Free props tonight">
        <p className="pf-count">
          Tonight&rsquo;s top {rows.length} free · {teaser.total} on the board
        </p>
        <ul className="pf-list">
          {rows.map((t) => (
            <TeaserRowItem key={`${t.athleteId}|${t.market}`} t={t} />
          ))}
          {Array.from({ length: Math.min(locked, 4) }, (_, i) => (
            <li key={`lock-${i}`} className="pf-locked" aria-hidden="true">
              <span />
            </li>
          ))}
        </ul>
        {locked > 0 && (
          <div className="pf-empty pf-unlock">
            <b>{locked} more props tonight</b>
            <p>
              Members see every prop, ranked against each player&rsquo;s game
              log, with line movement and best prices.
            </p>
            <Link className="vq-btn" href="/membership">
              Join to see all {teaser.total}
            </Link>
          </div>
        )}
      </section>
    );
  }
  return (
    <div className="pf-empty">
      <b>Members see every prop</b>
      <p>
        {fresh && fresh.total > 0
          ? `${fresh.total} props on tonight's board. `
          : ""}
        {teaser
          ? "Tonight's free props have tipped off. Join to rank every line against each player's game log."
          : "Sign in free to see tonight's top 2 props, or join to rank every line against each player's game log."}
      </p>
      <Link className="vq-btn" href="/membership">
        {teaser ? "Join" : "Sign in free"}
      </Link>
    </div>
  );
}

function LastOpponent({ row }: { row: PropRow }) {
  const { athlete_id: athleteId } = row.player;
  const { tipoff } = row.game;
  const { market, line } = row.trend;
  const opponent = row.defense;
  const [history, setHistory] = useState<
    Awaited<ReturnType<typeof loadLastOpponent>> | "loading" | "error"
  >("loading");

  useEffect(() => {
    const request = new AbortController();
    loadLastOpponent(
      supabase,
      athleteId,
      opponent,
      tipoff,
      market,
      line,
      request.signal,
    )
      .then((result) => {
        if (!request.signal.aborted) setHistory(result);
      })
      .catch(() => {
        if (!request.signal.aborted) setHistory("error");
      });
    return () => request.abort();
  }, [athleteId, opponent, tipoff, market, line]);

  return (
    <section className="pf-move-box" aria-label={`Last game vs ${opponent}`}>
      <p>
        <b>Last vs {nbaNickname(opponent)}</b>
      </p>
      {history === "loading" ? (
        <span role="status">Loading game history…</span>
      ) : history === "error" ? (
        <span>Game history is temporarily unavailable.</span>
      ) : history === null ? (
        <span>No verified prior appearance in the stored game history.</span>
      ) : (
        <div>
          <b>
            {history.value} {SHORT[market]}
          </b>
          {history.minutes != null ? ` · ${history.minutes} MIN` : ""}
          {" · "}
          {nbaWhen(history.at, {
            month: "short",
            day: "numeric",
            year: "numeric",
          })}
          <p>
            {history.comparison === "matched"
              ? "Matched"
              : history.comparison === "above"
                ? "Above"
                : "Below"}{" "}
            tonight’s {line} line
          </p>
          <a href={history.source} target="_blank" rel="noreferrer">
            Prior box score
          </a>
        </div>
      )}
    </section>
  );
}

export function PropSheet({
  r,
  slate,
  onClose,
}: {
  r: PropRow;
  slate: Slate;
  onClose: () => void;
}) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    close.current?.focus();
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", esc);
    };
  }, [onClose]);
  const books = [...r.books].sort((a, b) => a.book.localeCompare(b.book));
  return (
    <div className="pf-scrim" onClick={onClose}>
      <div
        className="pf-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`${r.trend.player} ${SHORT[r.trend.market]} ${r.trend.line}`}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="pf-sheet-head">
          <Headshot id={r.player.athlete_id} name={r.trend.player} />
          <div>
            <h2>{r.trend.player}</h2>
            <small>
              {nbaNickname(r.player.team)} {r.home ? "vs" : "@"}{" "}
              {nbaNickname(r.defense)} · {time(r.game.tipoff)} ET
            </small>
            <Link
              className="pf-hub-link"
              href={gameHubPath("nba", r.game.id, "live")}
            >
              Game hub: live box &amp; reads →
            </Link>
            <Link
              className="pf-hub-link"
              href={`/nba/props/player?game=${r.game.id}&athlete=${r.player.athlete_id}&stat=${r.trend.market === "player_points" ? "pts" : "reb"}`}
            >
              Player page: every game, 1st quarters →
            </Link>
          </div>
          <button
            ref={close}
            type="button"
            className="pf-close"
            aria-label="Close"
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <LastOpponent
          key={`${r.game.id}|${r.player.athlete_id}|${r.trend.market}|${r.trend.line}`}
          row={r}
        />
        {books.length > 1 ? (
          <section className="pf-books" aria-label="Prices across books">
            <p>
              Shop the line · {r.trend.line} {SHORT[r.trend.market]}
            </p>
            <div className="pf-books-grid">
              <span />
              <b>Over</b>
              <b>Under</b>
              {books.map((b) => (
                <BookRow key={b.book} b={b} r={r} />
              ))}
            </div>
          </section>
        ) : null}
        {r.move && <Movement r={r} />}
        {r.splits.length > 0 && <Splits r={r} />}
        <div className="nbar">
          <NbaPropCard
            held={r.lateNews.length > 0}
            availability={r.availability}
            trend={r.trend}
            player={r.player}
            defense={slate.defense}
            tonight={{
              tipoff: r.game.tipoff,
              home: r.home,
              opponent: r.opponent,
              defense: r.defense,
            }}
          />
        </div>
      </div>
    </div>
  );
}

/** FanDuel's line from its first stored snapshot to now, with a step chart of every change. */
function Movement({ r }: { r: PropRow }) {
  const m = r.move!;
  const lines = m.steps.map((p) => p.line);
  const lo = Math.min(...lines),
    hi = Math.max(...lines);
  const t0 = Date.parse(m.open.at),
    t1 = Math.max(Date.parse(m.now.at), t0 + 1);
  const W = 280,
    H = 64,
    pad = 8;
  const x = (at: string) =>
    pad + ((Date.parse(at) - t0) / (t1 - t0)) * (W - 2 * pad);
  const y = (line: number) =>
    hi === lo ? H / 2 : pad + ((hi - line) / (hi - lo)) * (H - 2 * pad);
  let path = "";
  m.steps.forEach((p, i) => {
    const px = x(p.at),
      py = y(p.line);
    path += i === 0 ? `M${px},${py}` : `H${px}V${py}`;
  });
  path += `H${W - pad}`;
  const dir = m.delta > 0 ? "up" : m.delta < 0 ? "down" : "flat";
  return (
    <section className="pf-move-box" aria-label="Line movement">
      <p>
        Line movement · {m.book} · {m.steps.length - 1}{" "}
        {m.steps.length - 1 === 1 ? "change" : "changes"}
      </p>
      <div className="pf-move-row">
        <div>
          <small>Opened {time(m.open.at)}</small>
          <b>{m.open.line}</b>
          <span>
            O {odds(m.open.over)} / U {odds(m.open.under)}
          </span>
        </div>
        <span className={`pf-move-delta ${dir}`}>
          {dir === "up" ? "▲" : dir === "down" ? "▼" : "•"}{" "}
          {m.delta === 0 ? "price only" : signed(m.delta)}
        </span>
        <div>
          <small>Now {time(m.now.at)}</small>
          <b>{m.now.line}</b>
          <span>
            O {odds(m.now.over)} / U {odds(m.now.under)}
          </span>
        </div>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={`pf-move-chart ${dir}`}
        role="img"
        aria-label={`Line went from ${m.open.line} to ${m.now.line}`}
      >
        <path d={path} />
        {m.steps.map((p, i) => (
          <circle key={i} cx={x(p.at)} cy={y(p.line)} r={2.6} />
        ))}
      </svg>
    </section>
  );
}

/** With / without each teammate out tonight, against tonight's line. */
function Splits({ r }: { r: PropRow }) {
  const unit = SHORT[r.trend.market];
  return (
    <section className="pf-splits" aria-label="With and without teammates">
      <p>
        Teammates out tonight · {r.trend.line} {unit}
      </p>
      {r.splits.map((s) => {
        const up = s.without.avg >= s.with.avg;
        return (
          <div key={s.teammate} className="pf-split">
            <div className="pf-split-who">
              <b>{s.teammate}</b>
              <span className={s.status === "Out" ? "pf-out" : "pf-doubt"}>
                {s.status}
              </span>
            </div>
            <div className="pf-split-cols">
              <div className={up ? "pf-split-up" : "pf-split-down"}>
                <small>Without him</small>
                <b>
                  {s.without.hits}/{s.without.n}
                </b>
                <span>
                  over · {s.without.avg} {unit} avg
                </span>
              </div>
              <div>
                <small>With him</small>
                <b>
                  {s.with.hits}/{s.with.n}
                </b>
                <span>
                  over · {s.with.avg} {unit} avg
                </span>
              </div>
            </div>
          </div>
        );
      })}
      <small className="pf-split-note">
        His games for this team this season. Games without him include any he
        missed or wasn&rsquo;t on the roster for.
      </small>
    </section>
  );
}

function BookRow({ b, r }: { b: PropRow["books"][number]; r: PropRow }) {
  const top = (side: "over" | "under") =>
    (side === "over" ? r.bestOver : r.bestUnder)?.book === b.book &&
    b[side] != null;
  return (
    <>
      <span>{b.book}</span>
      <span className={top("over") ? "pf-best" : undefined}>
        {odds(b.over)}
      </span>
      <span className={top("under") ? "pf-best" : undefined}>
        {odds(b.under)}
      </span>
    </>
  );
}

/**
 * NBA Prop Finder: every FanDuel points and rebounds line on tonight's slate in one ranked list.
 * Search a player, pick a stat, sort and game; tap a row for the full card. Research, not picks.
 */
export default function NbaPropsBoard({
  builder = false,
}: {
  builder?: boolean;
}) {
  const slip = useLaySlip();
  return <NbaPropsBoardView builder={builder} slip={slip} showDock finder />;
}

export function NbaPropsBoardView({
  builder = false,
  slip,
  showDock: dockRequested = false,
  finder = false,
}: {
  builder?: boolean;
  slip: LaySlipApi;
  showDock?: boolean;
  /** Head it as the Prop Finder (NBA desk tab, /nba/props), not as Build a Lay's NBA step. */
  finder?: boolean;
}) {
  const dashboard = useContext(DashboardContext);
  const showDock = dockRequested && !dashboard;
  const params = useSearchParams();
  const [slate, setSlate] = useState<Slate | null>(null);
  const [teaser, setTeaser] = useState<Teaser | null>(null);
  const [summary, setSummary] = useState<{
    total: number;
    computed_at: string;
  } | null>(null);
  const [access, setAccess] = useState<Access>(noAccess);
  const [error, setError] = useState("");
  const [query, setQuery] = useState(params.get("q") || "");
  const [market, setMarket] = useState<Market | "all">(
    params.get("stat") === "reb"
      ? "player_rebounds"
      : params.get("stat") === "pts"
        ? "player_points"
        : "all",
  );
  const [sort, setSort] = useState<PropSort>(
    SORTS.some((s) => s.key === params.get("sort"))
      ? (params.get("sort") as PropSort)
      : "gap",
  );
  const [game, setGame] = useState(params.get("game") || "all");
  const [open, setOpen] = useState<string | null>(null);
  // The link that brought someone here (Home's prop cards), read once: the note below names the
  // exact line it points at, so the book, price and capture time are visible after the click.
  const checker = finder && process.env.VQ_COMBINED_STAGE_BUILD !== "1";
  const [arrival] = useState(() => ({
    q: params.get("q"),
    game: params.get("game"),
    stat: params.get("stat"),
  }));

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const gate = latestRequest();
    // quiet: a background refresh keeps what is on screen if it fails.
    async function load(quiet = false) {
      const current = gate.start();
      try {
        const a = await supabase.rpc("membership_status");
        const status = a.error || !a.data ? noAccess : (a.data as Access);
        if (!current()) return;
        if (!status.allowed) {
          setAccess(noAccess);
          setSlate(null);
          setOpen(null);
        }
        const s = await loadSlate(
          status.allowed,
          params.get("game") || undefined,
          supabase,
          !!dashboard || (checker && status.allowed),
          undefined, false, checker && status.allowed,
        );
        // Non-members: the free teaser (signed in) or its counts-only summary (visitors).
        let t: Teaser | null = null,
          sum: typeof summary = null;
        if (!status.allowed) {
          const { data: { session } } = await viewerAuth.getSession();
          const row = session ? await supabase
            .from("nba_prop_teaser")
            .select("computed_at,total,rows")
            .eq("id", 1)
            .maybeSingle() : null;
          if (row && !row.error && row.data)
            t = {
              computedAt: row.data.computed_at,
              total: row.data.total,
              rows: row.data.rows as TeaserRow[],
            };
          else {
            const r = await supabase.rpc("nba_prop_teaser_summary");
            if (!r.error && r.data) sum = r.data as typeof summary;
          }
        }
        if (!current()) return;
        setAccess(status);
        setTeaser(t);
        setSummary(sum);
        setSlate(s);
        setError("");
        setNow(Date.now());
      } catch {
        if (current() && !quiet)
          setError("Props could not load. Retry in a moment.");
      }
    }
    void load();
    // A sign-in or sign-out drops everything shown for the previous account at once, and any
    // request still running for it can no longer land.
    const stop = onUserChange(() => {
      gate.cancel();
      setOpen(null);
      setSlate(null);
      setTeaser(null);
      setSummary(null);
      setAccess(noAccess);
      setError("");
      void load();
    });
    // Lines are collected about every 15 minutes: refresh quietly while the board is on screen,
    // and at once when it comes back into view. The clock ticks every minute so a line that ages
    // past an hour is flagged (and drops out of the projection ranking) even if a refresh fails.
    let fetchedAt = Date.now();
    const refreshIfDue = () => {
      if (document.visibilityState !== "visible") return;
      setNow(Date.now());
      if (Date.now() - fetchedAt >= 15 * 60000) {
        fetchedAt = Date.now();
        void load(true);
      }
    };
    const tick = setInterval(refreshIfDue, 60000);
    document.addEventListener("visibilitychange", refreshIfDue);
    return () => {
      gate.cancel();
      stop();
      clearInterval(tick);
      document.removeEventListener("visibilitychange", refreshIfDue);
    };
    // The requested game is read once, on arrival; later chip changes filter the loaded slate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Back/forward can change filters without remounting this board.
  useEffect(() => {
    const stat = params.get("stat");
    setMarket(stat === "reb" ? "player_rebounds" : stat === "pts" ? "player_points" : "all");
    setGame(params.get("game") || "all");
    setSort(SORTS.find(s => s.key === params.get("sort"))?.key ?? "gap");
    setQuery(current => current.trim() === (params.get("q") || "") ? current : params.get("q") || "");
  }, [params]);

  // Keep the view in the address bar, so a filtered board can be shared or reopened.
  useEffect(() => {
    const u = new URL(window.location.href);
    const set = (k: string, v: string, empty: string) =>
      v === empty ? u.searchParams.delete(k) : u.searchParams.set(k, v);
    set("q", query.trim(), "");
    set(
      "stat",
      market === "player_points"
        ? "pts"
        : market === "player_rebounds"
          ? "reb"
          : "all",
      "all",
    );
    set("sort", sort, "gap");
    set("game", game, "all");
    if (u.href !== window.location.href)
      window.history.replaceState(null, "", u.toString());
  }, [query, market, sort, game]);

  const rows = useMemo(
    () => (slate ? buildPropRows(slate, now) : []),
    [slate, now],
  );
  const staleCount = rows.filter((r) => r.stale).length;
  // How much of tonight's slate has a line (Elo, Dec 27): only games yet to tip, each timed by its
  // own captured quotes, points and rebounds counted separately; never "every line".
  const propCoverage = useMemo(() => {
    const load: DeskLoad = !slate
      ? error
        ? "unavailable"
        : "loading"
      : !access.allowed
        ? "locked"
        : error
          ? "stale"
          : "ready";
    const open = (slate?.games || [])
      .filter(
        (g) =>
          Date.parse(g.tipoff) > now &&
          !/FINAL|IN_PROGRESS|HALFTIME|END_PERIOD|CANCEL|POSTPON/i.test(g.status || ""),
      )
      .map((g) => g.id);
    return propCoverageNote(
      load,
      open,
      rows.map((r) => ({
        gameId: r.game.id,
        market: r.trend.market,
        observedAt: r.trend.observedAt,
        stale: !!r.stale,
      })),
      [
        ["player_points", "points"],
        ["player_rebounds", "rebounds"],
      ],
      { now },
    );
  }, [slate, error, access.allowed, rows, now]);
  // Likely late scratches: FanDuel pulled the player while the injury report still lists him.
  const news = useMemo(
    () =>
      slate
        ? slate.games.flatMap((g) =>
            (slate.scratches?.get(g.id) || []).map((x) => ({
              ...x,
              game: `${g.away_abbreviation || g.away_team} @ ${g.home_abbreviation || g.home_team}`,
            })),
          )
        : [],
    [slate],
  );
  const shown = useMemo(
    () => sortRows(filterRows(rows, { market, game, query }), sort),
    [rows, market, game, query, sort],
  );
  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [market, game, sort, query]);
  const pages = Math.max(1, Math.ceil(shown.length / 12));
  const current = Math.min(page, pages - 1);
  const visible = dashboard
    ? shown.slice(current * 12, current * 12 + 12)
    : shown;
  const active = rows.find((r) => r.key === open) || null;
  const picked = useMemo(() => arrivalRow(rows, arrival), [rows, arrival]);
  const closeSheet = useCallback(() => setOpen(null), []);

  const full = error ? (
    <p className="pf-note" role="status">
      {error}
    </p>
  ) : (
    <div className="pf">
      <header className="pf-head">
        <p className="pf-kicker">
          {builder && !finder ? "Build a lay · NBA props" : "NBA · Prop Finder"}
        </p>
        {builder ? (
          <h2 className="pf-title">
            {finder ? "Tonight\u2019s props, ranked" : "Pick your legs"}
          </h2>
        ) : (
          <h1>Tonight&rsquo;s props, ranked</h1>
        )}
        <p className="pf-note">
          {builder && finder
            ? "FanDuel points and rebounds lines, scored against each player\u2019s game log. Tap + to add one to a lay, tap a player for the full breakdown."
            : builder
              ? "Tap + to add a prop to your slip, tap a player for the full breakdown."
              : "FanDuel points and rebounds lines, scored against each player\u2019s game log. Tap a player for the full breakdown."}
          {" " + propCoverage}
        </p>
      </header>

      <div className="pf-controls">
        <label className="pf-search">
          <span aria-hidden="true">⌕</span>
          <input
            type="search"
            placeholder="Search player or team"
            aria-label="Search player or team"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="pf-chips" role="group" aria-label="Stat">
          {STATS.map((s) => (
            <button
              key={s.key}
              type="button"
              aria-pressed={market === s.key}
              onClick={() => setMarket(s.key)}
            >
              {s.label}
            </button>
          ))}
          <span className="pf-sep" aria-hidden="true" />
          {SORTS.map((s) => (
            <button
              key={s.key}
              type="button"
              aria-pressed={sort === s.key}
              onClick={() => setSort(s.key)}
            >
              {s.label}
            </button>
          ))}
        </div>
        {slate && slate.games.length > 1 ? (
          <div className="pf-chips pf-games" role="group" aria-label="Game">
            <button
              type="button"
              aria-pressed={game === "all"}
              onClick={() => setGame("all")}
            >
              All games
            </button>
            {slate.games.map((g) => (
              <button
                key={g.id}
                type="button"
                aria-pressed={game === g.id}
                onClick={() => setGame(g.id)}
              >
                {abbr(g.away_abbreviation, g.away_team)} @{" "}
                {abbr(g.home_abbreviation, g.home_team)}
                <small> {time(g.tipoff)}</small>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {checker && slate && access.allowed && (
        <CheckLine slate={slate} rows={rows} game={game} now={now} />
      )}
      {news.length ? (
        <p className="pf-stale pf-news-note" role="status">
          <b>Lineup news.</b>{" "}
          {news.map((x, i) => (
            <span key={`${x.team}|${x.player}`}>
              {i ? "; " : ""}FanDuel pulled {x.player}&rsquo;s props ({x.game})
              while the injury report lists him{" "}
              {x.status ? x.status.toLowerCase() : "available"}
            </span>
          ))}
          . Likely a late scratch: his teammates&rsquo; projections assumed him,
          so their projection gaps are held until the report updates.
        </p>
      ) : null}
      {picked && access.allowed && query.trim() === arrival.q?.trim() ? (
        <PickedLine r={picked} />
      ) : null}
      {staleCount ? (
        <p className="pf-stale" role="status">
          {staleCount} of {rows.length} FanDuel lines are over an hour old by
          the book&rsquo;s own time. They are marked &ldquo;old line&rdquo;,
          show no projection gap and sit at the bottom of the projection ranking
          until fresh prices arrive.
          {builder
            ? " Lines refresh every few hours until closer to tip; you can still add them, and each one is checked against FanDuel again when you save."
            : ""}
        </p>
      ) : null}
      {!slate ? (
        <ul className="pf-list" aria-busy="true" aria-label="Loading props">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="pf-skeleton" />
          ))}
        </ul>
      ) : !access.allowed ? (
        <PropTeaser teaser={teaser} summary={summary} now={now} />
      ) : !rows.length ? (
        <div className="pf-empty">
          <b>No props posted yet</b>
          <p>
            Lines usually post by late morning ET. Check back closer to tip.
          </p>
        </div>
      ) : (
        <>
          <p className="pf-count">
            {shown.length} {shown.length === 1 ? "prop" : "props"} ·{" "}
            {SORTS.find((s) => s.key === sort)!.label.toLowerCase()}
          </p>
          {dashboard && pages > 1 && (
            <nav className="pf-count" aria-label="Prop pages">
              <button disabled={!current} onClick={() => setPage(current - 1)}>
                ← Previous
              </button>{" "}
              · {current + 1} / {pages} ·{" "}
              <button
                disabled={current + 1 >= pages}
                onClick={() => setPage(current + 1)}
              >
                Next →
              </button>
            </nav>
          )}
          {shown.length ? (
            <ul className="pf-list">
              {visible.map((r) => (
                <PropRowItem
                  key={r.key}
                  r={r}
                  onOpen={() => setOpen(r.key)}
                  add={
                    builder
                      ? {
                          on: slip.legs.some((l) => l.key === r.key),
                          toggle: () => slip.toggle(slipLeg(r)),
                        }
                      : undefined
                  }
                />
              ))}
            </ul>
          ) : (
            <div className="pf-empty">
              <b>No props match</b>
              <p>Clear the search or pick another game.</p>
            </div>
          )}
          <p className="pf-note pf-foot">
            Our projection is the player&rsquo;s per-minute production times
            projected minutes (his recent minutes plus the minutes rotation
            teammates listed Out or Doubtful leave tonight), adjusted for
            tonight&rsquo;s matchup; the gap is how far it sits from the line.
            It is a projection, not a win chance or an edge: the line already
            prices in most of what it knows. History and projections, not picks.
          </p>
        </>
      )}
    </div>
  );
  return (
    <>
      {dashboard ? (
        <NbaDashboard
          home={dashboard}
          full={full}
          slate={slate}
          member={access.allowed}
          error={error}
          query={query}
          setQuery={setQuery}
          game={game}
          setGame={setGame}
          market={market}
          setMarket={setMarket}
          sort={sort}
          setSort={setSort}
          shown={shown}
          slip={slip}
          teaser={<PropTeaser teaser={teaser} summary={summary} now={now} />}
          row={(r) => (
            <PropRowItem
              key={r.key}
              r={r}
              onOpen={() => setOpen(r.key)}
              add={{
                on: slip.legs.some((l) => l.key === r.key),
                toggle: () => slip.toggle(slipLeg(r)),
              }}
            />
          )}
        />
      ) : (
        full
      )}
      {active && slate ? (
        <PropSheet r={active} slate={slate} onClose={closeSheet} />
      ) : null}
      {builder && showDock ? <LaySlipDock slip={slip} /> : null}
    </>
  );
}
