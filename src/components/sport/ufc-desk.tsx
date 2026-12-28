"use client";

import { foldName } from "@/lib/boxing-fighters";
import MembersOnly from "../members-only";
import { CombatUpdates, fightTime } from "./combat-updates";
import { gameStartLabel } from "@/components/game-start-label";
import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { DeskHero } from "./desk-frame";
import { useUfc, type LinesState } from "@/lib/use-ufc";
import {
  share,
  type Bout,
  type Fighter,
  type Method,
  type Segment,
} from "@/lib/ufc-card";
import {
  american,
  fightBoard,
  moneylineFor,
  type FightQuoteRow,
  type LineRow,
  type MarketBoard,
} from "@/lib/ufc-odds";
import "./ufc-desk.css";
import "./live-board.css";
import "./ringside.css";
import { PriceCell } from "./live-now";
import { useLiveLines } from "@/lib/use-live-lines";
import { liveLines } from "@/lib/live-lines";

const eastern = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const clock = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "2-digit",
});
const pct = (p: number | null) =>
  p === null ? "–" : `${Math.round(p * 100)}%`;
const SEGMENTS: { id: Segment; label: string }[] = [
  { id: "main", label: "Main card" },
  { id: "prelims", label: "Prelims" },
  { id: "early", label: "Early prelims" },
];
const METHODS: { id: Method; label: string }[] = [
  { id: "ko", label: "KO/TKO" },
  { id: "sub", label: "Sub" },
  { id: "dec", label: "Decision" },
];

/** UFC desk: the card from ESPN with headshots and tale of the tape, available sportsbook prices for members. */
export default function UfcDesk() {
  const { card, cardState, quotes, lines, now, retry } = useUfc();
  const books = useMemo(
    () => new Set(quotes.map((q) => q.book)).size,
    [quotes],
  );
  const main = card?.bouts.find((b) => b.mainEvent) ?? card?.bouts[0];
  const mainStart = card?.bouts
    .filter((b) => b.segment === "main")
    .map((b) => b.start)
    .sort()[0];
  const updates = (
    <CombatUpdates sport="ufc">
      {(q) => {
        const fighters = (card?.bouts ?? [])
          .flatMap((b) => b.fighters)
          .filter((f) =>
            foldName(f.name + " " + (f.nickname ?? "")).includes(foldName(q)),
          );
        return (
          <>
            <a
              href="https://www.ufc.com/athletes/all"
              target="_blank"
              rel="noopener noreferrer"
            >
              Full UFC roster ↗
            </a>
            {fighters.length ? (
              <ul className="box-fighters">
                {fighters.map((f) => (
                  <li className="box-fighter" key={f.id}>
                    <Face f={f} />
                    <div>
                      <a
                        href={"https://www.espn.com/mma/fighter/_/id/" + f.id}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        <b>{f.name} ↗</b>
                      </a>
                      <small>
                        {[f.record, f.nickname, f.weight, f.stance]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                      <small>
                        {[f.height, f.reach && "Reach " + f.reach, f.team]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                      <Form f={f} />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <small>No matching fighter on this card.</small>
            )}
          </>
        );
      }}
    </CombatUpdates>
  );
  return (
    <section className="ufc-desk" aria-labelledby="ufc-desk-title">
      <DeskHero
        sport="ufc"
        headingId="ufc-desk-title"
        title={card?.name ?? "UFC"}
        cue={card ? "" : "Fight card"}
        stats={[
          {
            label: "Bouts",
            value: card
              ? card.bouts.length
              : cardState === "loading"
                ? null
                : "–",
          },
          {
            label: "Main card",
            value: mainStart
              ? fightTime(mainStart)
              : cardState === "loading"
                ? null
                : "–",
            live: !!card?.bouts.some((b) => b.state === "in"),
          },
          {
            label: "Books",
            value:
              lines === "loading"
                ? null
                : lines === "ready" && card
                  ? books ||
                    (card.bouts.some((b) => b.state === "pre")
                      ? "Pending"
                      : "–")
                  : "–",
          },
        ]}
      >
        {card && (
          <p className="ufc-meta">
            {eastern.format(new Date(card.date))} ET
            {card.venue ? ` · ${card.venue}` : ""}
            {card.city ? `, ${card.city}` : ""}
            {card.broadcast ? ` · ${card.broadcast}` : ""}
          </p>
        )}
      </DeskHero>
      {/* With a card, the main event leads; news and the calendar follow it (Elo, Dec 28). */}
      {!card && updates}
      {cardState === "loading" ? (
        <p role="status" className="ufc-note desk-loading desk-loading-fight">
          Loading the card…
        </p>
      ) : cardState === "error" ? (
        <p role="status" className="ufc-note">
          The fight card is unavailable right now.{" "}
          <button type="button" className="ufc-retry" onClick={retry}>
            Try again
          </button>
        </p>
      ) : !card ? (
        <p role="status" className="ufc-note">
          No detailed UFC card is available yet. Check Calendar for upcoming
          events.
        </p>
      ) : (
        <>
          <UfcLive bouts={card.bouts} />
          <LinesNote state={lines} />
          {main ? (
            <Headliner bout={main} quotes={quotes} now={now} lines={lines} />
          ) : null}
          {updates}
          {SEGMENTS.map((s) => {
            const bouts = card.bouts.filter(
              (b) => b.segment === s.id && b !== main,
            );
            if (!bouts.length) return null;
            const start = bouts.map((b) => b.start).sort()[0];
            return (
              <section key={s.id} className="ufc-segment" aria-label={s.label}>
                <h2>
                  {s.label}
                  <small>
                    {bouts.length} bout{bouts.length === 1 ? "" : "s"} ·{" "}
                    <span className="game-phase">{gameStartLabel(start)}</span>
                  </small>
                </h2>
                <ul>
                  {bouts.map((b) => (
                    <BoutCard
                      key={b.id}
                      bout={b}
                      quotes={quotes}
                      now={now}
                      lines={lines}
                    />
                  ))}
                </ul>
              </section>
            );
          })}
          <p className="ufc-fine">
            Fighter data from ESPN. Prices are what each sportsbook posted, not
            picks. “Fair” is the books’ average no-vig chance; a price above it
            shows as “above market”. 21+.
          </p>
        </>
      )}
    </section>
  );
}

export function LinesNote({ state }: { state: LinesState }) {
  if (state === "members")
    return (
      <MembersOnly title="Sportsbook prices for every fight" compact>
        Markets and books vary by fight.
      </MembersOnly>
    );
  if (state === "error")
    return <p className="ufc-note">Lines are unavailable right now.</p>;
  return null;
}

export function Face({
  f,
  size = "md",
  won,
  fill,
}: {
  f: Fighter;
  size?: "md" | "lg";
  won?: boolean;
  /** An ordinary portrait (boxing's Commons photos) rather than an ESPN cutout: fill the circle. */
  fill?: boolean;
}) {
  const [broken, setBroken] = useState(false);
  // A flag that fails to load is dropped, so its alt text never prints over the initials.
  const [flagBroken, setFlagBroken] = useState(false);
  const initials = f.name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("");
  return (
    <span
      className="ufc-face"
      data-size={size}
      data-won={won ? "true" : undefined}
    >
      {f.headshot && !broken ? (
        <img
          className={fill ? "box-photo" : undefined}
          referrerPolicy={fill ? "no-referrer" : undefined}
          src={f.headshot}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setBroken(true)}
        />
      ) : (
        <span className="ufc-initials" aria-hidden="true">
          {initials}
        </span>
      )}
      {f.flag && !flagBroken ? (
        <img
          className="ufc-flag"
          src={f.flag}
          alt={f.country ?? ""}
          loading="lazy"
          onError={() => setFlagBroken(true)}
          // An error before hydration fires no React handler: check once on mount.
          ref={(el) => {
            if (el?.complete && !el.naturalWidth) setFlagBroken(true);
          }}
        />
      ) : null}
    </span>
  );
}

export function Form({ f }: { f: Fighter }) {
  if (!f.history.length) return null;
  return (
    <ol
      className="ufc-form"
      aria-label={`${f.name}: last ${f.history.length} fights, newest first`}
    >
      {f.history.map((h) => (
        <li
          key={h.date + h.opponent}
          data-r={h.result}
          title={`${h.result} vs ${h.opponent} · ${h.methodText || h.method}${h.round ? ` R${h.round}` : ""} · ${h.event}`}
        >
          {h.result}
          <small>
            {h.method === "ko"
              ? "KO"
              : h.method === "sub"
                ? "SUB"
                : h.method === "dec"
                  ? "DEC"
                  : "–"}
          </small>
        </li>
      ))}
    </ol>
  );
}

export function Price({
  row,
  fallback,
}: {
  row: LineRow | null;
  fallback: string;
}) {
  if (!row) return <span className="ufc-price ufc-none">{fallback}</span>;
  return (
    <span className="ufc-price">
      <b>{american(row.best.price)}</b>
      <small>{row.best.books.join(", ")}</small>
      {row.fair !== null ? (
        <small className="ufc-fair">Fair {pct(row.fair)}</small>
      ) : null}
    </span>
  );
}

const finished = (b: Bout) => b.state === "post";

/**
 * Fight night: the bout in the cage now, then the latest results, at the top of the desk (Mike,
 * Dec 12: live action easy to track). The card refreshes every 30 seconds. Members also see the
 * in-fight moneyline and rounds total, best price across books, every 20 seconds. The fighter
 * ESPN lists first is the "away" side in live_quotes, the other "home" (see live-sync).
 */
function UfcLive({ bouts }: { bouts: Bout[] }) {
  const live = bouts.filter((b) => b.state === "in");
  const quotes = useLiveLines(
    "ufc",
    live.map((b) => b.id),
  );
  const done = bouts
    .filter(finished)
    .sort((a, b) => Date.parse(b.start) - Date.parse(a.start))
    .slice(0, live.length ? 2 : 3);
  // Before the first bout, or long after the card, the desk itself says it all.
  if (!live.length && !done.length) return null;
  if (!live.length && bouts.every(finished)) return null;
  return (
    <section
      className={`live-now live-board ufc-live${live.length ? " is-live" : ""}`}
      aria-label="Fights in progress and latest results"
    >
      <header className="live-board-head">
        <h2 className="live-now-title">
          {live.length ? (
            <>
              <i className="live-beacon" aria-hidden="true" />
              In the cage
            </>
          ) : (
            "Latest results"
          )}
        </h2>
      </header>
      <ul
        className="live-board-list"
        tabIndex={0}
        aria-label="Live and recent fights"
      >
        {[...live, ...done].map((b) => {
          const lines =
            b.state === "in" && quotes.at
              ? liveLines(quotes.rows, b.id, quotes.at)
              : null;
          return (
            <li
              key={b.id}
              className={`live-now-game live-card is-${b.state}${lines ? " has-lines ufc-lines" : ""}`}
            >
              <div>
                <span className="live-card-top">
                  {b.state === "in" ? (
                    <b className="live-pill">
                      <i aria-hidden="true" />
                      LIVE
                    </b>
                  ) : (
                    <b className="live-pill is-final">FINAL</b>
                  )}
                  <span className="live-clock">
                    {b.state === "post" ? (b.result ?? "Final") : b.status}
                  </span>
                  <span className="live-books">
                    {lines
                      ? `${lines.books} ${lines.books === 1 ? "book" : "books"}`
                      : b.weightClass}
                  </span>
                </span>
                {lines ? (
                  <span className="live-heads" aria-hidden="true">
                    <span />
                    <span>Rounds</span>
                    <span>Money</span>
                  </span>
                ) : null}
                {b.fighters.map((f, i) => (
                  <span
                    key={f.id}
                    className={`live-card-row${b.winner === f.id ? " is-leading" : ""}`}
                  >
                    <span className="live-team">
                      <Face f={f} won={b.winner === f.id} />
                      <span className="live-name">
                        <b>{f.name}</b>
                        <small>{f.record}</small>
                      </span>
                      {b.winner === f.id ? (
                        <strong className="live-score ufc-win">W</strong>
                      ) : null}
                    </span>
                    {lines ? (
                      <>
                        <PriceCell
                          m={lines.total}
                          side={i === 0 ? "over" : "under"}
                          kind="total"
                        />
                        <PriceCell
                          m={lines.money}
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
      {live.length && quotes.state === "members" ? (
        <p className="live-now-note">
          <a href="/membership">Live fight odds for members →</a>
        </p>
      ) : null}
      <p className="live-now-note">
        ESPN results, refreshed every 30 seconds
        {quotes.state === "ready" && live.length
          ? " · in-fight prices every 20 seconds, best price across books, not picks"
          : ""}
        .
      </p>
    </section>
  );
}

function Headliner({
  bout,
  quotes,
  now,
  lines,
}: {
  bout: Bout;
  quotes: FightQuoteRow[];
  now: number;
  lines: LinesState;
}) {
  const boards = useMemo(
    () => fightBoard(quotes, bout.id, now),
    [quotes, bout.id, now],
  );
  const [a, b] = bout.fighters;
  return (
    <article
      className="ufc-headliner"
      data-state={bout.state}
      aria-label={`Main event: ${a.name} vs ${b.name}`}
    >
      <h2 className="sr-only">Main event</h2>
      <p className="ufc-kicker">
        Main event · {bout.weightClass} · {bout.rounds} rounds
        {bout.state === "in" ? <span className="ufc-live">Live</span> : null}
      </p>
      <div className="ufc-faceoff">
        {[a, b].map((f, i) => (
          <div
            key={f.id}
            className="ufc-corner"
            data-corner={i ? "blue" : "red"}
          >
            <Face f={f} size="lg" won={bout.winner === f.id} />
            <h3>
              {f.name}
              {f.nickname ? <small>“{f.nickname}”</small> : null}
            </h3>
            <p className="ufc-record">{f.record}</p>
            {lines === "ready" && !finished(bout) && boards.length > 0 ? (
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
      {bout.result ? <p className="ufc-result">{resultLine(bout)}</p> : null}
      <Tape
        a={a}
        b={b}
        pending={lines === "ready" && !finished(bout) && !boards.length}
      />
      <HowItEnds a={a} b={b} />
      {lines === "ready" && !finished(bout) ? (
        <Markets boards={boards} open />
      ) : null}
    </article>
  );
}

function resultLine(b: Bout) {
  const w = b.fighters.find((f) => f.id === b.winner);
  return w ? `${w.name} wins · ${b.result}` : `Final · ${b.result}`;
}

function BoutCard({
  bout,
  quotes,
  now,
  lines,
}: {
  bout: Bout;
  quotes: FightQuoteRow[];
  now: number;
  lines: LinesState;
}) {
  const [open, setOpen] = useState(false);
  const boards = useMemo(
    () => fightBoard(quotes, bout.id, now),
    [quotes, bout.id, now],
  );
  const [a, b] = bout.fighters;
  const priced = lines === "ready" && !finished(bout);
  const count = boards.length;
  // Coverage and capture time on the closed card, so a price is never shown without its time.
  const books = new Set(boards.flatMap((m) => m.books)).size;
  const newest = boards.reduce<string | null>(
    (t, m) =>
      !t || Date.parse(m.observedAt) > Date.parse(t) ? m.observedAt : t,
    null,
  );
  return (
    <li className="ufc-bout" data-state={bout.state}>
      <button
        type="button"
        className="ufc-bout-head"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="ufc-bout-class">
          {bout.weightClass} · {bout.rounds} rds
          {bout.state === "in" ? <span className="ufc-live">Live</span> : null}
        </span>
        {[a, b].map((f) => (
          <span
            key={f.id}
            className="ufc-bout-side"
            data-won={bout.winner === f.id ? "true" : undefined}
          >
            <Face f={f} won={bout.winner === f.id} />
            <span className="ufc-bout-name">
              <b>{f.name}</b>
              <small>{f.record}</small>
            </span>
            {priced ? (
              <Price row={moneylineFor(boards, f.name)} fallback="–" />
            ) : null}
          </span>
        ))}
        <span className="ufc-bout-more">
          {bout.result
            ? resultLine(bout)
            : priced && count
              ? `${count} market${count === 1 ? "" : "s"} · ${books} book${books === 1 ? "" : "s"}${newest ? ` · ${clock.format(new Date(newest))} ET` : ""}`
              : priced
                ? "Odds pending"
                : "Tale of the tape"}
          <ChevronDown aria-hidden="true" size={16} />
        </span>
      </button>
      {open ? (
        <div className="ufc-bout-body">
          <Tape
            a={a}
            b={b}
            pending={lines === "ready" && !finished(bout) && !boards.length}
          />
          <HowItEnds a={a} b={b} />
          {priced ? <Markets boards={boards} /> : null}
        </div>
      ) : null}
    </li>
  );
}

/** Side-by-side measurements; the longer reach is marked with the difference. */
export function Tape({
  a,
  b,
  boxing,
  pending,
}: {
  a: Fighter;
  b: Fighter;
  pending?: boolean;
  /** Boxing: division instead of team, and "From" for the hometown. */
  boxing?: boolean;
}) {
  const reach =
    a.reachIn !== null && b.reachIn !== null && a.reachIn !== b.reachIn
      ? {
          id: a.reachIn > b.reachIn ? a.id : b.id,
          by: Math.abs(a.reachIn - b.reachIn),
        }
      : null;
  const rows: [string, (f: Fighter) => string | null][] = [
    ["Record", (f) => f.record || null],
    ["Age", (f) => (f.age !== null ? String(f.age) : null)],
    ["Height", (f) => f.height],
    [
      "Reach",
      (f) =>
        f.reach
          ? `${f.reach}${reach?.id === f.id ? ` (+${reach.by}")` : ""}`
          : null,
    ],
    ["Stance", (f) => f.stance],
    ...(boxing
      ? ([
          ["Profile division", (f: Fighter) => f.weight],
          ["From", (f: Fighter) => f.team],
        ] as [string, (f: Fighter) => string | null][])
      : ([["Team", (f: Fighter) => f.team]] as [
          string,
          (f: Fighter) => string | null,
        ][])),
  ];
  function measure(label: string, f: Fighter) {
    if (label === "Age") return f.age;
    if (label === "Reach") return f.reachIn;
    if (label !== "Height") return null;
    const match = f.height?.match(/^(\d+)[′']\s*(\d+(?:\.\d+)?)[″"]?$/);
    return match ? Number(match[1]) * 12 + Number(match[2]) : null;
  }
  const shown = rows.filter(([, get]) => get(a) || get(b));
  if (!shown.length) return null;
  return (
    <table className="ufc-tape">
      <caption>{pending && "Odds pending · "}Tale of the tape</caption>
      <thead>
        <tr>
          <th scope="col">{a.short}</th>
          <th scope="col">
            <span className="sr-only">Measure</span>
          </th>
          <th scope="col">{b.short}</th>
        </tr>
      </thead>
      <tbody>
        {shown.map(([label, get]) => {
          const x = measure(label, a),
            y = measure(label, b);
          const cell = (f: Fighter, value: number | null) => {
            if (boxing || !x || !y || !value) return <td>{get(f) ?? "–"}</td>;
            return (
              <td>
                <span
                  className="tape-scale"
                  data-lead={
                    x !== y &&
                    value ===
                      (label === "Age" ? Math.min(x, y) : Math.max(x, y))
                  }
                >
                  {get(f)}
                  <span aria-hidden="true">
                    <i
                      style={{ width: (value / Math.max(x, y)) * 100 + "%" }}
                    />
                  </span>
                </span>
              </td>
            );
          };
          return (
            <tr key={label}>
              {cell(a, x)}
              <th scope="row">{label}</th>
              {cell(b, y)}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/**
 * How each fighter wins against how the other one loses, by method, from career records: the
 * matchup read sportsbooks don't show. Facts, not a prediction.
 */
export function HowItEnds({
  a,
  b,
  boxing,
}: {
  a: Fighter;
  b: Fighter;
  /** Boxing has no submissions. */
  boxing?: boolean;
}) {
  if (!boxing) {
    const profiles = [a, b].filter(
      ({ finish }) =>
        finish &&
        finish.wins > 0 &&
        Object.values(finish.winBy).reduce((sum, n) => sum + n, 0) ===
          finish.wins,
    );
    if (!profiles.length) return null;
    return (
      <section className="finish-profile" aria-label="Career wins by method">
        <h4>
          How it ends <small>Career wins</small>
        </h4>
        {profiles.map((f) => {
          const { winBy, wins } = f.finish!;
          const split = METHODS.map((m) => ({
            ...m,
            fraction: winBy[m.id] / wins,
          }));
          if (winBy.other)
            split.push({
              id: "other",
              label: "Other",
              fraction: winBy.other / wins,
            });
          return (
            <div key={f.id}>
              <b>{f.short}</b>
              <div className="finish-track" aria-hidden="true">
                {split.map((m) => (
                  <i
                    key={m.id}
                    data-method={m.id}
                    style={{ width: m.fraction * 100 + "%" }}
                  />
                ))}
              </div>
              <div className="finish-labels">
                {split.map((m) => (
                  <span key={m.id}>
                    <i data-method={m.id} />
                    {m.label} {pct(m.fraction)}
                  </span>
                ))}
              </div>
            </div>
          );
        })}
        <details>
          <summary>Career losses by method</summary>
          {[a, b].map(
            (f) =>
              f.finish && (
                <p key={f.id}>
                  {f.short} ·{" "}
                  {f.finish.losses
                    ? METHODS.map(
                        (m) =>
                          m.label +
                          " " +
                          pct(share(f.finish!.lossBy[m.id], f.finish!.losses)),
                      ).join(" · ")
                    : "Unbeaten"}
                </p>
              ),
          )}
        </details>
      </section>
    );
  }
  if (!a.finish || !b.finish) return null;
  const methods = METHODS.filter((m) => m.id !== "sub");
  const line = (f: Fighter, o: Fighter) => (
    <div className="ufc-ends-side">
      <p>
        <b>{f.short}</b> wins by · <b>{o.short}</b> loses by
      </p>
      {methods.map((m) => {
        const w = share(f.finish!.winBy[m.id], f.finish!.wins);
        const l = share(o.finish!.lossBy[m.id], o.finish!.losses);
        return (
          <div key={m.id} className="ufc-ends-row">
            <span>{m.label}</span>
            <span
              className="ufc-bar"
              aria-label={`${f.short} wins by ${m.label} ${pct(w)}`}
            >
              <i style={{ width: `${Math.round((w ?? 0) * 100)}%` }} />
              <em>{pct(w)}</em>
            </span>
            <span
              className="ufc-bar ufc-bar-loss"
              aria-label={`${o.short} loses by ${m.label} ${pct(l)}`}
            >
              <i style={{ width: `${Math.round((l ?? 0) * 100)}%` }} />
              <em>{o.finish!.losses ? pct(l) : "Unbeaten"}</em>
            </span>
          </div>
        );
      })}
    </div>
  );
  return (
    <section
      className="ufc-ends"
      aria-label="How it ends: career wins and losses by method"
    >
      <h4>How it ends</h4>
      {line(a, b)}
      {line(b, a)}
    </section>
  );
}

export function Markets({
  boards,
  open = false,
}: {
  boards: MarketBoard[];
  open?: boolean;
}) {
  if (!boards.length)
    return (
      <p className="ufc-note">No current sportsbook prices for this fight.</p>
    );
  return (
    <div className="ufc-markets">
      {boards.map((m, i) => (
        <details
          key={m.market}
          className="ufc-market"
          open={open ? i < 2 : i === 0}
        >
          <summary>
            {m.label}
            <small>
              {m.books.length} book{m.books.length === 1 ? "" : "s"} ·{" "}
              {clock.format(new Date(m.observedAt))} ET
            </small>
          </summary>
          <table>
            <thead>
              <tr>
                <th scope="col">Outcome</th>
                <th scope="col">Best</th>
                <th scope="col">Fair</th>
                <th scope="col">All books</th>
              </tr>
            </thead>
            <tbody>
              {m.rows.map((r) => (
                <tr key={r.key}>
                  <th scope="row">
                    {r.label}
                    {r.point !== null && !r.label.includes(String(r.point))
                      ? ` ${r.point}`
                      : ""}
                  </th>
                  <td>
                    <b>{american(r.best.price)}</b>
                    <small>{r.best.books.join(", ")}</small>
                    {r.value !== null && r.value > 0.005 ? (
                      <span
                        className="ufc-above"
                        data-finish={[
                          "player_knockout_win",
                          "player_submission_win",
                        ].includes(m.market)}
                      >
                        Above market +{(r.value * 100).toFixed(1)}%
                      </span>
                    ) : null}
                  </td>
                  <td>{pct(r.fair)}</td>
                  <td className="ufc-all">
                    {r.prices.map((p) => (
                      <span key={p.book}>
                        {p.book} {american(p.price)}
                      </span>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ))}
    </div>
  );
}
