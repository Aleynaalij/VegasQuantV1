"use client";

import { useMemo, useState, type ReactNode } from "react";
import MembersOnly from "../members-only";
import { CombatUpdates, fightTime } from "./combat-updates";
import { ChevronDown } from "lucide-react";
import { DeskHero } from "./desk-frame";
import {
  Face,
  Form,
  HowItEnds,
  LinesNote,
  Markets,
  Price,
  Tape,
} from "./ufc-desk";
import { PriceCell } from "./live-now";
import { withReviewedPortraits } from "@/lib/boxing-portraits";
import { useBoxing, type BoxingBout } from "@/lib/use-boxing";
import { useLiveLines } from "@/lib/use-live-lines";
import {
  boxingPricesAllowed,
  BOXING_PRICES_HELD,
} from "@/lib/boxing-bout-identity";
import { american, liveLines } from "@/lib/live-lines";
import {
  fightBoard,
  moneylineFor,
  type FightQuoteRow,
  type MarketBoard,
} from "@/lib/ufc-odds";
import type { LinesState } from "@/lib/use-ufc";
import type { Fighter } from "@/lib/ufc-card";
import {
  boutDivision,
  reviewedBoutDivision,
  boxerCard,
  foldName,
  type ApprovedFighter,
} from "@/lib/boxing-fighters";
import {
  booksView,
  featuredIndex,
  fighterFacts,
} from "@/lib/boxing-read";
import "./ufc-desk.css";
import "./live-board.css";
import "./boxing-fight-night.css";

const day = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "long",
  month: "short",
  day: "numeric",
});
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "2-digit",
});
const short = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "America/New_York",
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
});
const bell = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
});
const fightDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  year: "numeric",
});
const pct = (p: number | null) =>
  p === null ? "–" : `${Math.round(p * 100)}%`;
const DECISIONS = new Set(["UD", "SD", "MD", "PTS", "TD"]);

type Fighters = Map<string, ApprovedFighter>;
type Card = {
  bout: BoxingBout;
  a: Fighter;
  b: Fighter;
  division: string | null;
  divisionSource: string | null;
};

/**
 * Boxing desk (Mike, Dec 12): tabs for the next fight night, the full schedule by division, and the
 * fighters. ESPN has no boxing feed: fights and prices come from the books (PropLine), records,
 * recent fights and tale of the tape from Wikipedia, photos from Wikimedia Commons, and only for
 * fighters an admin has matched; everyone else shows a name and initials.
 */
export default function BoxingDesk() {
  const {
    bouts,
    state,
    quotes,
    lines,
    now,
    checkedAt,
    stale,
    fighters: approved,
    retry,
  } = useBoxing();
  const fighters = useMemo(() => withReviewedPortraits(approved), [approved]);
  const books = useMemo(
    () => new Set(quotes.map((q) => q.book)).size,
    [quotes],
  );
  const cards = useMemo<Card[]>(
    () =>
      bouts.map((bout) => {
        const a = boxerCard(bout.away, fighters, now);
        const b = boxerCard(bout.home, fighters, now);
        return { bout, a, b, division: boutDivision(a, b, bout), divisionSource: reviewedBoutDivision(bout)?.source ?? null };
      }),
    [bouts, fighters, now],
  );
  const live = cards.filter((c) => c.bout.live);
  const upcoming = cards.filter(
    (c) => !c.bout.live && Date.parse(c.bout.starts_at) > now,
  );
  const unconfirmed = cards.filter(
    (c) => !c.bout.live && Date.parse(c.bout.starts_at) <= now,
  );
  const nextDay = upcoming[0]
    ? day.format(new Date(upcoming[0].bout.starts_at))
    : null;
  const tonight = upcoming.filter(
    (c) => day.format(new Date(c.bout.starts_at)) === nextDay,
  );
  const profiled = useMemo(() => {
    const out = new Map<string, { f: Fighter; next: Card | null }>();
    for (const c of cards)
      for (const f of [c.a, c.b])
        if ((f.record || f.headshot) && !out.has(f.id))
          out.set(f.id, { f, next: c });
    for (const fighter of fighters.values()) {
      const f = boxerCard(fighter.name, fighters, now);
      if (!out.has(f.id)) out.set(f.id, { f, next: null });
    }
    return [...out.values()].sort((x, y) => x.f.name.localeCompare(y.f.name));
  }, [cards, fighters, now]);
  const next = upcoming[0]?.bout.starts_at;

  const board = [...live, ...upcoming];
  const notes = (
    <>
      {stale && checkedAt ? (
        <p role="status" className="ufc-note" data-boxing-state="stale">
          Schedule last checked {short.format(new Date(checkedAt))} ET. The
          feed is behind, so this is the last schedule we had: start times may
          have moved and prices are held until it updates.
        </p>
      ) : lines === "loading" && upcoming.length ? (
        <p className="ufc-note desk-loading" role="status">
          Checking fight prices…
        </p>
      ) : lines === "ready" && !books && upcoming.length ? (
        <p role="status" className="ufc-note" data-boxing-state="unpriced">
          These fights are scheduled, but we don’t have current sportsbook
          prices.
        </p>
      ) : null}
      {unconfirmed.length > 0 && (
        <p className="ufc-note">
          Status unconfirmed:{" "}
          {unconfirmed.map(({ a, b }) => a.name + " vs " + b.name).join("; ")}
          .
        </p>
      )}
    </>
  );
  const empty =
    state === "loading" ? (
      <p role="status" className="ufc-note desk-loading desk-loading-fight">
        Loading the fights…
      </p>
    ) : state === "error" ? (
      <p role="status" className="ufc-note">
        The sportsbook board is unavailable right now.{" "}
        <button type="button" className="ufc-retry" onClick={retry}>
          Try again
        </button>
      </p>
    ) : !cards.length ? (
      <p
        role="status"
        className="ufc-note"
        data-boxing-state={stale ? "stale" : "none"}
      >
        {stale && checkedAt
          ? `The fight schedule hasn’t updated since ${short.format(new Date(checkedAt))} ET. We’ll show fights again as soon as it does.`
          : "No fights are scheduled right now on the sportsbook board. Check Calendar for announced fights."}
      </p>
    ) : null;
  const kpis = [
    { label: "On board", value: state === "loading" ? "…" : String(cards.length) },
    {
      label: live.length ? "In the ring" : stale ? "Last listed" : "Next bell",
      value: live.length
        ? String(live.length)
        : next
          ? bell.format(new Date(next)) + " ET"
          : state === "loading"
            ? "…"
            : "–",
      live: live.length > 0,
    },
    {
      label: "Books",
      value: lines === "loading" ? "…" : lines === "ready" ? String(books) : "–",
    },
  ];
  const wire = (
    <CombatUpdates sport="boxing" title="Boxing Night Wire">
      {(q) => <FighterList now={now} rows={profiled} q={q} />}
    </CombatUpdates>
  );

  return (
    <section
      className="ufc-desk boxing-desk"
      aria-labelledby="boxing-desk-title"
    >
      <DeskHero
        sport="boxing"
        deskName="Boxing Desk"
        headingId="boxing-desk-title"
        cue="Fight calendar and coverage"
        stats={[
          {
            label: "On board",
            value: state === "loading" ? null : cards.length,
          },
          {
            label: live.length
              ? "In the ring"
              : stale
                ? "Last listed"
                : "Next listed",
            value: live.length
              ? live.length
              : next
                ? fightTime(next)
                : state === "loading"
                  ? null
                  : "–",
            live: live.length > 0,
          },
          {
            label: "Books",
            value: lines === "loading" ? null : lines === "ready" ? books : "–",
          },
        ]}
      />
      {/* Mike, Dec 30 (championship fight-night mockups): bout strip, key numbers, the featured
          fight, its moneyline and the night's schedule; the news wire beside them on desktop. */}
      {board.length ? (
        <FightNightBoard
          board={board}
          live={live}
          tonight={tonight}
          kpis={kpis}
          fightNight={live.length || tonight.length}
          quotes={quotes}
          now={now}
          lines={lines}
          notes={notes}
          wire={wire}
        />
      ) : (
        <>
          <h2 className="ufc-kicker">Sportsbook board</h2>
          {empty ?? notes}
          {wire}
        </>
      )}
      {cards.length ? (
        <p className="ufc-fine">
          Fights and prices as the sportsbooks list them; times are the books’
          listed start, and a main event often goes later. “Fair” and the
          books’ view are the average no-vig chance across books, not picks.
          KO/TKO and DEC are each fighter’s share of career wins. Records and
          recent fights come from Wikipedia and show only for fighters we have
          matched; others show initials. 21+.
        </p>
      ) : null}
      <Credits fighters={fighters} />
    </section>
  );
}

type Kpi = { label: string; value: string; live?: boolean };

/** "27-2 (22 KO)": the record without a zero draw column, with knockouts when known. */
function recordLine(f: Fighter) {
  if (!f.record) return null;
  const r = f.record.replace(/-0$/, "");
  return f.finish ? `${r} (${f.finish.winBy.ko} KO)` : r;
}
/** Stance and reach, as the profile lists them. */
function frameLine(f: Fighter) {
  const reach = f.reachIn !== null ? `${+f.reachIn.toFixed(1)}" reach` : f.reach ? `${f.reach} reach` : null;
  return [f.stance, reach].filter(Boolean).join(" · ") || null;
}
/** Share of career wins by KO/TKO and by decision; null without a finish record. */
function careerMethods(f: Fighter) {
  const w = f.finish?.wins ?? 0;
  if (!f.finish || w <= 0) return null;
  return {
    ko: Math.round((f.finish.winBy.ko / w) * 100),
    dec: Math.round((f.finish.winBy.dec / w) * 100),
  };
}
const edge = (v: number | null | undefined) =>
  v != null && v > 0.005 ? `+${(v * 100).toFixed(1)}%` : null;

/**
 * The fight-night board (Mike, Dec 30 mockups): a bout strip that swaps the featured fight, the
 * desk's key numbers, the featured fight with the books' read and moneyline, and the schedule with
 * odds, all from boxing_bouts, fight_quotes and approved profiles. Nothing here is a pick.
 */
function FightNightBoard({
  board,
  live,
  tonight,
  kpis,
  fightNight,
  quotes,
  now,
  lines,
  notes,
  wire,
}: {
  board: Card[];
  live: Card[];
  tonight: Card[];
  kpis: Kpi[];
  fightNight: number;
  quotes: FightQuoteRow[];
  now: number;
  lines: LinesState;
  notes: ReactNode;
  wire: ReactNode;
}) {
  // Each day's main event: the fight with the most known about it, latest start breaking ties.
  const mains = useMemo(() => {
    const byDay = new Map<string, Card[]>();
    for (const c of board) {
      const k = c.bout.live ? "live" : day.format(new Date(c.bout.starts_at));
      byDay.set(k, [...(byDay.get(k) ?? []), c]);
    }
    const out = new Set<string>();
    for (const list of byDay.values()) {
      const i = featuredIndex(
        list.map((c) => ({
          a: c.a,
          b: c.b,
          start: c.bout.starts_at,
          markets: new Set(quotes.filter((q) => q.bout_id === c.bout.id).map((q) => q.market)).size,
        })),
      );
      if (i >= 0) out.add(list[i].bout.id);
    }
    return out;
  }, [board, quotes]);
  const lead =
    live[0]?.bout.id ??
    tonight.find((c) => mains.has(c.bout.id))?.bout.id ??
    board[0].bout.id;
  const [picked, pick] = useState<string | null>(null);
  const card = board.find((c) => c.bout.id === picked) ?? board.find((c) => c.bout.id === lead)!;
  // The strip leads with each night's main event, then that night's other bouts by start.
  const strip = useMemo(() => {
    const key = (c: Card) => (c.bout.live ? "" : day.format(new Date(c.bout.starts_at)));
    const order: string[] = [];
    for (const c of board) if (!order.includes(key(c))) order.push(key(c));
    return [...board].sort(
      (x, y) =>
        order.indexOf(key(x)) - order.indexOf(key(y)) ||
        Number(mains.has(y.bout.id)) - Number(mains.has(x.bout.id)),
    );
  }, [board, mains]);
  const rest = board.filter((c) => c !== card && !c.bout.live);
  const days = new Map<string, Card[]>();
  for (const c of rest) {
    const k = day.format(new Date(c.bout.starts_at));
    days.set(k, [...(days.get(k) ?? []), c]);
  }
  return (
    <div className="bx">
      <div className="bx-top">
        <nav className="bx-strip" aria-label="Fights on the board">
          <ul>
            {strip.map((c) => {
              const on = c === card;
              const main = mains.has(c.bout.id);
              return (
                <li key={c.bout.id}>
                  <button
                    type="button"
                    className="bx-bout"
                    aria-current={on || undefined}
                    data-main={main || undefined}
                    onClick={() => pick(c.bout.id)}
                  >
                    {main ? <BoxingGlove /> : null}
                    <span>
                      <b>
                        <span className="bx-full">{c.a.name} vs {c.b.name}</span>
                        <span className="bx-short">
                          <span>{c.a.short}</span> <span>vs {c.b.short}</span>
                        </span>
                      </b>
                      <small>
                        {c.bout.live ? (
                          <>
                            <i className="bx-dot" aria-hidden="true" /> Live
                          </>
                        ) : main ? (
                          <>Main event<span className="bx-full"> · {bell.format(new Date(c.bout.starts_at))}</span></>
                        ) : (
                          <span className="bx-full">{bell.format(new Date(c.bout.starts_at))}</span>
                        )}
                      </small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>
        <dl className="bx-kpis">
          {kpis.map((k) => (
            <div key={k.label} data-live={k.live || undefined}>
              <dt>{k.label}</dt>
              <dd>{k.value}</dd>
            </div>
          ))}
        </dl>
        <ul className="bx-pills" aria-hidden="true">
          <li>{kpis[0].value} on board</li>
          <li>{kpis[2].value} books</li>
          <li>
            {live.length ? "In the ring" : "Fight night"} <b>{fightNight}</b>
          </li>
        </ul>
      </div>
      <div className="bx-main">
        {notes}
        <BoxingLive cards={live} />
        <Featured
          key={card.bout.id}
          card={card}
          main={mains.has(card.bout.id)}
          quotes={quotes}
          now={now}
          lines={lines}
        />
        {[...days].map(([d, list], i) => (
          <section key={d} className="bx-slate" aria-label={d}>
            <h2>
              {i === 0 ? "Schedule & odds · " : ""}
              {d}
              <small>
                {list.length} {i === 0 ? "more" : list.length === 1 ? "fight" : "fights"}
              </small>
            </h2>
            <ul>
              {list.map((c) => (
                <SlateRow key={c.bout.id} card={c} quotes={quotes} now={now} lines={lines} />
              ))}
            </ul>
          </section>
        ))}
      </div>
      <aside className="bx-wire" aria-label="Boxing Night Wire">
        {wire}
      </aside>
    </div>
  );
}

/** Two laurel sprigs curving up either side of the desktop VS medallion. */
function Laurel() {
  const leaves = (side: 1 | -1) =>
    [96, 116, 136, 156, 176, 196].map((deg, i) => {
      const a = ((side === 1 ? deg : 180 - deg) * Math.PI) / 180;
      const cx = 47 + 33 * Math.cos(a);
      const cy = 39 + 30 * Math.sin(a);
      const turn = (side === 1 ? deg : 180 - deg) - side * 22;
      return (
        <ellipse key={`${side}${i}`} cx={cx.toFixed(1)} cy={cy.toFixed(1)} rx="2.6" ry="5.6" transform={`rotate(${turn.toFixed(0)} ${cx.toFixed(1)} ${cy.toFixed(1)})`} fill="currentColor" />
      );
    });
  return (
    <svg className="bx-laurel" viewBox="0 0 94 78" aria-hidden="true">
      {leaves(1)}
      {leaves(-1)}
    </svg>
  );
}

function BoxingGlove() {
  return (
    <svg className="bx-glove" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M6 9.5C6 6.5 8.2 4 11.3 4h3.2C17.5 4 20 6.4 20 9.4v3.2c0 1.8-.8 3.4-2.1 4.4V20H8.4v-2.6C6.9 16.4 6 14.6 6 12.6zM6 10.5c-1.6.1-2.8 1.3-2.8 2.9 0 1.5 1.1 2.7 2.6 2.9"
        fill="currentColor"
      />
      <path d="M9 17.4h8" stroke="#140a0e" strokeWidth="1.4" />
    </svg>
  );
}

/** The featured fight: corners, the books' read, the moneyline table, then the deeper research. */
function Featured({
  card,
  main,
  quotes,
  now,
  lines,
}: {
  card: Card;
  main: boolean;
  quotes: FightQuoteRow[];
  now: number;
  lines: LinesState;
}) {
  const { bout, a, b, division } = card;
  const pricesAllowed = boxingPricesAllowed(bout);
  const boards = useMemo(
    () => (pricesAllowed ? fightBoard(quotes, bout.id, now) : []),
    [quotes, bout.id, now, pricesAllowed],
  );
  const priced = pricesAllowed && lines === "ready";
  const ml = boards.find((m) => m.market === "h2h") ?? null;
  const rows = [a, b].map((f) => ({ f, row: priced ? moneylineFor(boards, f.name) : null }));
  const [wa, wb] = [rows[0].row?.fair ?? null, rows[1].row?.fair ?? null];
  const split = wa !== null && wb !== null && wa + wb > 0 ? Math.round((wa / (wa + wb)) * 100) : null;
  const when = new Date(bout.starts_at);
  const others = boards.filter((m) => m.market !== "h2h");
  return (
    <article className="bx-feature" aria-label={`Featured fight: ${a.name} vs ${b.name}`}>
      <i className="bx-post" data-post="tl" aria-hidden="true" />
      <i className="bx-post" data-post="tr" aria-hidden="true" />
      <i className="bx-post" data-post="bl" aria-hidden="true" />
      <i className="bx-post" data-post="br" aria-hidden="true" />
      <header className="bx-feature-head">
        <h2 className="box-match">
          {a.name} vs {b.name}
        </h2>
        <span className="bx-badge">
          {bout.live ? "In the ring" : main ? "Main event" : "Featured fight"}
          {division ? ` · ${division}` : ""}
        </span>
        <p className="bx-when">
          <span className="bx-when-t">Featured fight · </span><span className="game-phase bx-when-t">{when.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/New_York" })} at {clock.format(when)} ET</span>
          {card.divisionSource && (
            <>
              {" "}·{" "}
              <a href={card.divisionSource} target="_blank" rel="noreferrer">
                Promoter source
              </a>
            </>
          )}
        </p>
      </header>
      <div className="bx-corners">
        {rows.map(({ f, row }, i) => {
          const m = careerMethods(f);
          const rec = recordLine(f);
          const frame = frameLine(f);
          return (
            <div key={f.id} className="bx-corner" data-corner={i ? "b" : "a"}>
              <span className="bx-crest">
                <Face f={f} size="lg" fill />
                <em aria-hidden="true">{f.name.split(" ").map((w) => w[0]).slice(0, 2).join("")}</em>
              </span>
              <div className="bx-id">
                <h3>
                  {f.name}
                  {f.nickname ? <small> “{f.nickname}”</small> : null}
                </h3>
                <p className="bx-rec">{rec ?? "Record not matched yet"}</p>
                {frame ? <p className="bx-frame">{frame}</p> : null}
                {priced ? (
                  row ? (
                    <p className="bx-price">
                      <b>{american(row.best.price)}</b> {row.best.books[0]}
                    </p>
                  ) : (
                    <p className="bx-price">
                      <b>–</b> No line yet
                    </p>
                  )
                ) : null}
                {row?.fair != null ? <p className="bx-fair">Fair: {pct(row.fair)}</p> : null}
              </div>
              {m ? (
                <ul className="bx-methods" aria-label={`${f.name}: share of career wins`}>
                  <li>KO/TKO {m.ko}%</li>
                  <li>DEC {m.dec}%</li>
                </ul>
              ) : null}
            </div>
          );
        })}
        <div className="bx-vs">
          <span className="bx-vs-mark" aria-hidden="true">
            VS
            <Laurel />
          </span>
          <p>
            {/* Always a calendar date: the featured fight is not repeated in the schedule rows. */}
            {when.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/New_York" })} · {clock.format(when)} ET
            {division ? <span className="bx-vs-div"> · {division}</span> : null}
          </p>
        </div>
      </div>
      {!pricesAllowed ? (
        <p className="ufc-note">{BOXING_PRICES_HELD}</p>
      ) : lines === "members" ? (
        <MembersOnly title="The books’ win chances and every moneyline" compact />
      ) : lines === "loading" ? (
        <p className="ufc-note desk-loading" role="status">
          Checking fight prices…
        </p>
      ) : lines === "error" ? (
        <LinesNote state={lines} />
      ) : lines === "ready" ? (
        <>
          <div className="bx-read" aria-label="The read">
            {split !== null ? (
              <>
                <p>
                  <span>
                    The read: <b>{a.short} {split}%</b>
                  </span>
                  <small>Books’ win chance</small>
                  <span>
                    <b>{100 - split}% {b.short}</b>
                  </span>
                </p>
                <span
                  className="bx-bar"
                  role="img"
                  aria-label={`Books give ${a.name} ${split}% and ${b.name} ${100 - split}%`}
                >
                  <i style={{ width: `${split}%` }} />
                </span>
              </>
            ) : (
              <p>
                <span>The read</span>
                <small>Pending: the books haven’t posted a two-sided consensus yet.</small>
              </p>
            )}
            <small className="bx-read-note">Market consensus prices and historical record facts, not a pick.</small>
          </div>
          <section className="bx-ml" aria-label="Moneyline comparison">
            <h4>
              Moneyline comparison
              {ml ? (
                <small>
                  {ml.books.length} {ml.books.length === 1 ? "book" : "books"} · {clock.format(new Date(ml.observedAt))} ET
                </small>
              ) : null}
            </h4>
            <table>
              <thead>
                <tr>
                  <th scope="col">Outcome</th>
                  <th scope="col">Best</th>
                  <th scope="col">Fair</th>
                </tr>
              </thead>
              <tbody>
                {(ml ? ml.rows.map((r) => ({ label: r.label, r })) : [a, b].map((f) => ({ label: f.name, r: null }))).map(({ label, r }) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    <td>
                      <b>{r ? american(r.best.price) : "–"}</b>
                      {r ? <small>{r.best.books.join(", ")}</small> : <small>No line yet</small>}
                    </td>
                    <td>
                      <b>{r?.fair != null ? pct(r.fair) : "–"}</b>
                      {edge(r?.value) ? <span className="bx-edge">{edge(r?.value)} Above market</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          {others.length ? <Markets boards={others} /> : null}
        </>
      ) : null}
      <details className="bx-more">
        <summary>Tale of the tape, form and recent fights</summary>
        <Read a={a} b={b} boards={[]} lines="ready" now={now} />
        <Tape a={a} b={b} boxing />
        <HowItEnds a={a} b={b} boxing />
        <Recent a={a} b={b} />
      </details>
    </article>
  );
}

/** One row of the schedule: the pair, its start, both best prices and any edge, opening to research. */
function SlateRow({
  card,
  quotes,
  now,
  lines,
}: {
  card: Card;
  quotes: FightQuoteRow[];
  now: number;
  lines: LinesState;
}) {
  const { bout, a, b, division } = card;
  const [open, setOpen] = useState(false);
  const pricesAllowed = boxingPricesAllowed(bout);
  const boards = useMemo(
    () => (pricesAllowed ? fightBoard(quotes, bout.id, now) : []),
    [quotes, bout.id, now, pricesAllowed],
  );
  const priced = pricesAllowed && lines === "ready";
  const count = boards.length;
  const sides = [a, b].map((f) => (priced ? moneylineFor(boards, f.name) : null));
  const best = sides.map((r) => edge(r?.value)).find(Boolean);
  return (
    <li className="ufc-bout bx-row" data-state="pre">
      <button
        type="button"
        className="ufc-bout-head"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="bx-row-faces" aria-hidden="true">
          <Face f={a} fill />
          <Face f={b} fill />
        </span>
        <span className="bx-row-id">
          <b>
            {a.name} vs {b.name}
          </b>
          {division ? <small>{division}</small> : null}
          <small>
            {when(bout.starts_at)}
            {a.record || b.record ? ` · ${a.record || "–"} / ${b.record || "–"}` : ""}
          </small>
        </span>
        {priced ? (
          <span className="bx-row-odds">
            <span className="bx-edge-slot">
              {best ? (
                <span className="bx-edge">
                  {best}
                  <small> Fair</small>
                </span>
              ) : null}
            </span>
            {[a, b].map((f, i) => (
              <span key={f.id} className="bx-odd" aria-label={`${f.name} ${sides[i] ? american(sides[i]!.best.price) : "no line yet"}`}>
                {sides[i] ? american(sides[i]!.best.price) : "–"}
              </span>
            ))}
          </span>
        ) : null}
        <span className="bx-row-more">
          {best ? (
            <span className="bx-edge bx-edge-phone">
              {best}
              <small> Fair</small>
            </span>
          ) : null}
          <span className="ufc-bout-more">
            {!pricesAllowed
              ? "Prices unavailable"
              : priced
                ? count
                  ? count === 1
                    ? "1 market"
                    : count + " markets"
                  : "No lines yet"
                : lines === "members"
                  ? "Lines for members"
                  : "Details"}
            <ChevronDown aria-hidden="true" size={14} />
          </span>
        </span>
      </button>
      {open ? (
        <div className="ufc-bout-body">
          {card.divisionSource && (
            <p className="ufc-note">
              <a href={card.divisionSource} target="_blank" rel="noreferrer">
                Bout division: promoter source
              </a>
            </p>
          )}
          <Read a={a} b={b} boards={boards} lines={lines} now={now} />
          <Tape a={a} b={b} boxing />
          <HowItEnds a={a} b={b} boxing />
          <Recent a={a} b={b} />
          {!pricesAllowed ? (
            <p className="ufc-note">{BOXING_PRICES_HELD}</p>
          ) : priced ? (
            <Markets boards={boards} />
          ) : (
            <LinesNote state={lines} />
          )}
        </div>
      ) : null}
    </li>
  );
}
const when = (s: string) => {
  const t = new Date(s);
  return `${t.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/New_York" })} at ${clock.format(t)} ET`;
};


function FighterList({
  q,
  rows,
  now,
}: {
  now: number;
  q: string;
  rows: { f: Fighter; next: Card | null }[];
}) {
  const want = foldName(q);
  const shown = rows.filter(
    (r) =>
      !want || foldName(r.f.name + " " + (r.f.nickname ?? "")).includes(want),
  );
  if (!rows.length)
    return (
      <p className="ufc-note">
        Fighter profiles appear here once we have matched them to their record.
      </p>
    );
  return (
    <>
      <small>
        Vegas Quant · {shown.length} matched profiles. Records reflect the
        latest imported bouts.
      </small>
      <ul className="box-fighters">
        {shown.map(({ f, next }) => {
          const opp = !next ? null : next.a.id === f.id ? next.b : next.a;
          return (
            <li key={f.id} className="box-fighter">
              <Face f={f} fill />
              <div>
                <b>{f.name}</b>
                <small>
                  {[f.record, f.weight, f.stance].filter(Boolean).join(" · ")}
                </small>
                {next && opp && (
                  <small>
                    {next.bout.live
                      ? "Fighting now"
                      : Date.parse(next.bout.starts_at) > now
                        ? "Next"
                        : "Status unconfirmed"}{" "}
                    vs {opp.name} ·{" "}
                    {short.format(new Date(next.bout.starts_at))} ET
                  </small>
                )}
                <Form f={f} />
                <small>
                  {[
                    f.nickname,
                    f.height,
                    f.reach && "Reach " + f.reach,
                    f.age && "Age " + f.age,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
                {f.history.length > 0 && (
                  <details>
                    <summary>
                      Recorded bouts · {f.history[0].date || "History"}
                    </summary>
                    {f.history.map((h, i) => (
                      <small key={i}>
                        {[
                          h.date,
                          h.result + " vs " + h.opponent,
                          h.methodText,
                          h.round && "R" + h.round,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    ))}
                  </details>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {!shown.length ? (
        <p className="ufc-note">No matching in-app profile.</p>
      ) : null}
    </>
  );
}

/** The read: the books' no-vig view for members, and facts from both records for everyone. */
function Read({
  a,
  b,
  boards,
  lines,
  now,
}: {
  a: Fighter;
  b: Fighter;
  boards: MarketBoard[];
  lines: LinesState;
  now: number;
}) {
  const view = lines === "ready" ? booksView(boards, a.name, b.name) : null;
  const facts = [
    { f: a, items: fighterFacts(a, b, now) },
    { f: b, items: fighterFacts(b, a, now) },
  ].filter((x) => x.items.length);
  if (!view && !facts.length && lines !== "members") return null;
  const [wa, wb] = view?.win ?? [null, null];
  const split =
    wa !== null && wb !== null && wa + wb > 0
      ? Math.round((wa / (wa + wb)) * 100)
      : null;
  return (
    <section className="box-read" aria-label="The read">
      <h4>The read</h4>
      {view ? (
        <>
          {split !== null ? (
            <div className="box-split">
              <p>
                <span>
                  <b>{a.short}</b> {split}%
                </span>
                <small>Books’ win chance</small>
                <span>
                  {100 - split}% <b>{b.short}</b>
                </span>
              </p>
              <span
                className="box-split-bar"
                role="img"
                aria-label={`Books give ${a.name} ${split}% and ${b.name} ${100 - split}%`}
              >
                <i style={{ width: `${split}%` }} />
              </span>
            </div>
          ) : null}
          {view.distance !== null || view.rounds ? (
            <dl className="box-read-stats">
              {view.distance !== null ? (
                <div>
                  <dt>Goes the distance</dt>
                  <dd>{pct(view.distance)}</dd>
                </div>
              ) : null}
              {view.rounds ? (
                <div>
                  <dt>Rounds line</dt>
                  <dd>
                    {view.rounds.point}
                    {view.rounds.over !== null ? (
                      <small> · Over {pct(view.rounds.over)}</small>
                    ) : null}
                  </dd>
                </div>
              ) : null}
            </dl>
          ) : null}
        </>
      ) : lines === "members" ? (
        <MembersOnly title="The books’ win chances" compact />
      ) : null}
      {lines === "ready" &&
        boards
          .filter((m) =>
            ["method_of_victory", "fight_result_method"].includes(m.market),
          )
          .map((m) => (
            <div className="box-methods" key={m.market}>
              {m.rows.map((r) => (
                <span key={r.key}>
                  {r.label} {american(r.best.price)}
                </span>
              ))}
            </div>
          ))}
      {facts.length ? (
        <div className="box-facts">
          {facts.map(({ f, items }) => (
            <div key={f.id}>
              <b>{f.short}</b>
              <ul>
                {items.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : null}
      <p className="box-read-note">
        Market prices and record facts, not a pick.
      </p>
    </section>
  );
}

/** Each fighter's last five, newest first, as the record table lists them. */
function Recent({ a, b }: { a: Fighter; b: Fighter }) {
  const sides = [a, b].filter((f) => f.history.length);
  if (!sides.length) return null;
  return (
    <section className="box-recent" aria-label="Recent fights">
      <h4>Last five</h4>
      {sides.map((f) => (
        <div key={f.id}>
          <b>{f.name}</b>
          <ol>
            {f.history.map((h) => (
              <li key={`${h.date}${h.opponent}`} data-r={h.result}>
                <span className="box-res">{h.result}</span>
                <span>
                  {h.opponent}
                  <small>
                    {[
                      h.methodText
                        ? `${h.methodText}${h.round && !DECISIONS.has(h.methodText) ? ` R${h.round}` : ""}`
                        : null,
                      h.date
                        ? fightDate.format(new Date(`${h.date}T00:00:00Z`))
                        : null,
                      h.title ? "Title fight" : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                </span>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </section>
  );
}

/**
 * Bouts in the ring: members see the in-fight moneyline and rounds total, best price across books,
 * every 20 seconds. live_quotes stores PropLine's away fighter as "away" (listed first here).
 */
function BoxingLive({ cards }: { cards: Card[] }) {
  const quotes = useLiveLines(
    "boxing",
    cards.filter((c) => boxingPricesAllowed(c.bout)).map((c) => c.bout.id),
  );
  if (!cards.length) return null;
  return (
    <section
      className="live-now live-board ufc-live is-live"
      aria-label="Fights in progress"
    >
      <header className="live-board-head">
        <h2 className="live-now-title">
          <i className="live-beacon" aria-hidden="true" />
          In the ring
        </h2>
      </header>
      <ul className="live-board-list" tabIndex={0} aria-label="Live fights">
        {cards.map(({ bout: b, a, b: h }) => {
          const pricesAllowed = boxingPricesAllowed(b);
          const l =
            pricesAllowed && quotes.at
              ? liveLines(quotes.rows, b.id, quotes.at)
              : null;
          return (
            <li
              key={b.id}
              className={`live-now-game live-card is-in${l ? " has-lines ufc-lines" : ""}`}
            >
              <div>
                <span className="live-card-top">
                  <b className="live-pill">
                    <i className="live-beacon" aria-hidden="true" />
                    LIVE
                  </b>
                  <span className="live-clock">
                    Listed {clock.format(new Date(b.starts_at))} ET
                  </span>
                  <span className="live-books">
                    {l
                      ? `${l.books} ${l.books === 1 ? "book" : "books"}`
                      : pricesAllowed
                        ? "Boxing"
                        : "Prices unavailable"}
                  </span>
                </span>
                {l ? (
                  <span className="live-heads" aria-hidden="true">
                    <span />
                    <span>Rounds</span>
                    <span>Money</span>
                  </span>
                ) : null}
                {[a, h].map((f, i) => (
                  <span key={f.id} className="live-card-row">
                    <span className="live-team">
                      <Face f={f} fill />
                      <span className="live-name">
                        <b>{f.name}</b>
                      </span>
                    </span>
                    {l ? (
                      <>
                        <PriceCell
                          m={l.total}
                          side={i === 0 ? "over" : "under"}
                          kind="total"
                        />
                        <PriceCell
                          m={l.money}
                          side={i === 0 ? "away" : "home"}
                          kind="money"
                        />
                      </>
                    ) : null}
                  </span>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      {quotes.state === "members" ? (
        <p className="live-now-note">
          <a href="/membership">Live fight odds for members →</a>
        </p>
      ) : null}
      <p className="live-now-note">
        {quotes.state === "ready"
          ? "In-fight prices every 20 seconds, best price across books, not picks."
          : "In the ring now, as the sportsbooks list it."}
      </p>
    </section>
  );
}

/** Credit for every Wikipedia article and Commons photo the desk is showing. */
function Credits({ fighters }: { fighters: Fighters }) {
  const shown = [...fighters.values()]
    .filter((f) => f.photo || f.wiki_url)
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!shown.length) return null;
  const ext = {
    target: "_blank",
    rel: "noopener noreferrer nofollow",
  } as const;
  return (
    <details className="box-credits">
      <summary>Sources and photo credits</summary>
      <p>
        Records, recent fights and fighter details are from Wikipedia, under{" "}
        <a href="https://creativecommons.org/licenses/by-sa/4.0/" {...ext}>
          CC BY-SA 4.0
        </a>
        . Photos from Wikimedia Commons are framed in circles under the
        respective licences shown.
      </p>
      <ul>
        {shown.map((f) => (
          <li key={f.name}>
            {f.name}:{" "}
            {f.wiki_url ? (
              <a href={f.wiki_url} {...ext}>
                Wikipedia article
              </a>
            ) : null}
            {f.wiki_url && f.photo ? "; " : ""}
            {f.photo ? (
              <>
                <a href={f.photo.file_page} {...ext}>
                  photo
                </a>
                {f.photo.author ? ` by ${f.photo.author}` : ""},{" "}
                {f.photo.license_url ? (
                  <a href={f.photo.license_url} {...ext}>
                    {f.photo.license}
                  </a>
                ) : (
                  f.photo.license
                )}
              </>
            ) : null}
          </li>
        ))}
      </ul>
    </details>
  );
}
