"use client";

import { useMemo, useState } from "react";
import MembersOnly from "../members-only";
import { CombatUpdates, fightTime } from "./combat-updates";
import { CalendarDays, ChevronDown, Flame } from "lucide-react";
import { DeskHero, DeskTabs } from "./desk-frame";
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
  divisionChips,
  featuredIndex,
  fighterFacts,
} from "@/lib/boxing-read";
import "./ufc-desk.css";
import "./live-board.css";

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

  const body =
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
    ) : (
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
        <DeskTabs
          sport="boxing"
          label="Boxing desk"
          tabs={[
            {
              id: "tonight",
              label: live.length ? "Live" : "Fight night",
              icon: Flame,
              count: live.length || tonight.length,
              panel: (
                <FightNight
                  live={live}
                  day={nextDay}
                  cards={tonight}
                  quotes={quotes}
                  now={now}
                  lines={lines}
                />
              ),
            },
            {
              id: "schedule",
              label: "Schedule",
              icon: CalendarDays,
              count: upcoming.length,
              panel: (
                <Schedule
                  cards={upcoming}
                  quotes={quotes}
                  now={now}
                  lines={lines}
                />
              ),
            },
          ]}
        />
      </>
    );

  const updates = (
    <CombatUpdates sport="boxing">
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
      {/* With fights on the board, the headline fight leads; news and the calendar follow
          (Elo, Dec 28). With none, the calendar stays up top to point to what's next. */}
      {!cards.length && updates}
      <h2 className="ufc-kicker">Sportsbook board</h2>
      {body}
      {cards.length ? updates : null}
      {cards.length ? (
        <>
          <p className="ufc-fine">
            Fights and prices as the sportsbooks list them; times are the books’
            listed start, and a main event often goes later. “Fair” and the
            books’ view are the average no-vig chance across books, not picks.
            Records and recent fights come from Wikipedia and show only for
            fighters we have matched; others show initials. 21+.
          </p>
        </>
      ) : null}
      <Credits fighters={fighters} />
    </section>
  );
}

function FightNight({
  live,
  day: d,
  cards,
  quotes,
  now,
  lines,
}: {
  live: Card[];
  day: string | null;
  cards: Card[];
  quotes: FightQuoteRow[];
  now: number;
  lines: LinesState;
}) {
  const main = useMemo(() => {
    const i = featuredIndex(
      cards.map((c) => ({
        a: c.a,
        b: c.b,
        start: c.bout.starts_at,
        markets: new Set(
          quotes.filter((q) => q.bout_id === c.bout.id).map((q) => q.market),
        ).size,
      })),
    );
    return i >= 0 ? cards[i] : null;
  }, [cards, quotes]);
  const rest = cards.filter((c) => c !== main);
  return (
    <>
      <BoxingLive cards={live} />
      <LinesNote state={lines} />
      {main ? (
        <Headliner card={main} quotes={quotes} now={now} lines={lines} />
      ) : !live.length ? (
        <p className="ufc-note">No fights on the books for the next card.</p>
      ) : null}
      {rest.length ? (
        <section className="ufc-segment" aria-label={d ?? "Next card"}>
          <h2>
            Schedule &amp; odds · {d ?? "Next card"}
            <small>{rest.length} more</small>
          </h2>
          <ul>
            {rest.map((c) => (
              <BoutCard
                key={c.bout.id}
                card={c}
                quotes={quotes}
                now={now}
                lines={lines}
              />
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function Schedule({
  cards,
  quotes,
  now,
  lines,
}: {
  cards: Card[];
  quotes: FightQuoteRow[];
  now: number;
  lines: LinesState;
}) {
  const [division, setDivision] = useState<string | null>(null);
  const chips = divisionChips(cards.map((c) => c.division));
  const unknown = cards.some((c) => !c.division);
  const shown = cards.filter(
    (c) =>
      division === null ||
      (division === "other" ? !c.division : c.division === division),
  );
  const days = new Map<string, Card[]>();
  for (const c of shown) {
    const k = day.format(new Date(c.bout.starts_at));
    days.set(k, [...(days.get(k) ?? []), c]);
  }
  return (
    <>
      {chips.length ? (
        <div className="box-chips" role="group" aria-label="Filter by division">
          {[
            { id: null, label: "All" },
            ...chips.map((c) => ({ id: c, label: c })),
            ...(unknown ? [{ id: "other", label: "Division not listed" }] : []),
          ].map((c) => (
            <button
              key={c.label}
              type="button"
              aria-pressed={division === c.id}
              onClick={() => setDivision(c.id)}
            >
              {c.label}
            </button>
          ))}
        </div>
      ) : null}
      {[...days].map(([d, list]) => (
        <section key={d} className="ufc-segment" aria-label={d}>
          <h2>
            {d}
            <small>
              {list.length} fight{list.length === 1 ? "" : "s"}
            </small>
          </h2>
          <ul>
            {list.map((c) => (
              <BoutCard
                key={c.bout.id}
                card={c}
                quotes={quotes}
                now={now}
                lines={lines}
              />
            ))}
          </ul>
        </section>
      ))}
      {!shown.length ? (
        <p className="ufc-note">No fights in this division right now.</p>
      ) : null}
    </>
  );
}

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

/** The featured fight: face-off, form, the read, tale of the tape and every market. */
function Headliner({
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
  const pricesAllowed = boxingPricesAllowed(bout);
  const boards = useMemo(
    () => (pricesAllowed ? fightBoard(quotes, bout.id, now) : []),
    [quotes, bout.id, now, pricesAllowed],
  );
  return (
    <article
      className="ufc-headliner"
      aria-label={`Featured fight: ${a.name} vs ${b.name}`}
    >
      <h2 className="box-match">
        {a.name} vs {b.name}
      </h2>
      <p className="ufc-kicker">
        Featured fight ·{" "}
        <span className="game-phase">{fightTime(bout.starts_at)}</span>
        {division ? ` · ${division}` : ""}
        {card.divisionSource && <> · <a href={card.divisionSource} target="_blank" rel="noreferrer">Promoter source</a></>}
      </p>
      <div className="ufc-faceoff">
        {[a, b].map((f, i) => (
          <div
            key={f.id}
            className="ufc-corner"
            data-corner={i ? "blue" : "red"}
          >
            <Face f={f} size="lg" fill />
            <h3>
              {f.name}
              {f.nickname ? <small>“{f.nickname}”</small> : null}
            </h3>
            {f.record ? <p className="ufc-record">{f.record}</p> : null}
            {pricesAllowed && lines === "ready" ? (
              <Price
                row={moneylineFor(boards, f.name)}
                fallback="No line yet"
              />
            ) : null}
            <Form f={f} />
          </div>
        ))}
        <span className="ufc-vs" aria-hidden="true">
          VS
        </span>
      </div>
      <Read a={a} b={b} boards={boards} lines={lines} now={now} />
      <Tape a={a} b={b} boxing />
      <HowItEnds a={a} b={b} boxing />
      {a.history.length || b.history.length ? (
        <details>
          <summary>Recent fights</summary>
          <Recent a={a} b={b} />
        </details>
      ) : null}
      {!pricesAllowed ? (
        <p className="ufc-note">{BOXING_PRICES_HELD}</p>
      ) : lines === "ready" ? (
        <Markets boards={boards} />
      ) : null}
    </article>
  );
}

function BoutCard({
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
  return (
    <li className="ufc-bout" data-state="pre">
      <button
        type="button"
        className="ufc-bout-head"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="box-pair">
          <span className="box-lineup">
            <Face key={a.id} f={a} fill />
            <Face key={b.id} f={b} fill />
            {division && <small>{division}</small>}
          </span>
          <b>
            {a.name} vs {b.name}
          </b>
          <span>
            {a.record || b.record
              ? (a.record || "–") + " / " + (b.record || "–") + " · "
              : ""}
            {fightTime(bout.starts_at)}
          </span>
        </span>
        <span className="box-quotes">
          {priced && count
            ? [a, b].map((f) => {
                const row = moneylineFor(boards, f.name);
                return (
                  <span key={f.id} aria-label={f.name}>
                    <b>{row ? american(row.best.price) : "–"}</b>
                    {row?.value != null && row.value > 0.005 && (
                      <small>+{(row.value * 100).toFixed(1)}% Fair</small>
                    )}
                  </span>
                );
              })
            : null}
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
          {card.divisionSource && <p className="ufc-note"><a href={card.divisionSource} target="_blank" rel="noreferrer">Bout division: promoter source</a></p>}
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
