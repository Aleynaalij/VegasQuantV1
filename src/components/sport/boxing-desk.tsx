"use client";

import { useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { DeskHero } from "./desk-frame";
import { LinesNote, Markets, Price } from "./ufc-desk";
import { PriceCell } from "./live-now";
import { useBoxing, type BoxingBout } from "@/lib/use-boxing";
import { useLiveLines } from "@/lib/use-live-lines";
import { liveLines } from "@/lib/live-lines";
import { fightBoard, moneylineFor, type FightQuoteRow } from "@/lib/ufc-odds";
import type { LinesState } from "@/lib/use-ufc";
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
  timeZone: "America/New_York",
  weekday: "short",
  hour: "numeric",
  minute: "2-digit",
});

function Initials({ name }: { name: string }) {
  return (
    <span className="ufc-face">
      <span className="ufc-initials" aria-hidden="true">
        {name
          .split(/\s+/)
          .map((w) => w[0])
          .slice(0, 2)
          .join("")}
      </span>
    </span>
  );
}

/**
 * Boxing desk (Mike, Dec 12: "add live lines to boxing too"): every bout the books list, best
 * pregame prices for members, and the fight in the ring with its live moneyline and rounds total.
 * There is no ESPN boxing feed, so no headshots or records: fighters show as initials.
 */
export default function BoxingDesk() {
  const { bouts, state, quotes, lines, now, retry } = useBoxing();
  const books = useMemo(
    () => new Set(quotes.map((q) => q.book)).size,
    [quotes],
  );
  const live = bouts.filter((b) => b.live);
  const upcoming = bouts.filter((b) => !b.live);
  const days = useMemo(() => {
    const out = new Map<string, BoxingBout[]>();
    for (const b of upcoming) {
      const k = day.format(new Date(b.starts_at));
      out.set(k, [...(out.get(k) ?? []), b]);
    }
    return [...out];
  }, [upcoming]);
  const next = upcoming[0]?.starts_at;
  return (
    <section
      className="ufc-desk boxing-desk"
      aria-labelledby="boxing-desk-title"
    >
      <DeskHero
        sport="boxing"
        headingId="boxing-desk-title"
        stats={[
          {
            label: "Fights",
            value: state === "loading" ? null : bouts.length,
          },
          {
            label: live.length ? "In the ring" : "Next bell",
            value: live.length
              ? live.length
              : next
                ? short.format(new Date(next)) + " ET"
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
      {state === "loading" ? (
        <p role="status" className="ufc-note">
          Loading the fights…
        </p>
      ) : state === "error" ? (
        <p role="status" className="ufc-note">
          Boxing is unavailable right now.{" "}
          <button type="button" className="ufc-retry" onClick={retry}>
            Try again
          </button>
        </p>
      ) : !bouts.length ? (
        <p role="status" className="ufc-note">
          No boxing is on the books right now. Fights show here as soon as the
          sportsbooks post them.
        </p>
      ) : (
        <>
          <BoxingLive bouts={live} />
          <LinesNote state={lines} />
          {days.map(([d, list]) => (
            <section key={d} className="ufc-segment" aria-label={d}>
              <h2>{d}</h2>
              <ul>
                {list.map((b) => (
                  <BoxingCard
                    key={b.id}
                    bout={b}
                    quotes={quotes}
                    now={now}
                    lines={lines}
                  />
                ))}
              </ul>
            </section>
          ))}
          <p className="ufc-fine">
            Fights as the sportsbooks list them; times are the books’ listed
            start, and a main event often goes later. Prices are what each book
            posted, not picks. “Fair” is the books’ average no-vig chance. 21+.
          </p>
        </>
      )}
    </section>
  );
}

/**
 * Bouts in the ring: members see the in-fight moneyline and rounds total, best price across books,
 * every 20 seconds. live_quotes stores PropLine's away fighter as "away" (listed first here).
 */
function BoxingLive({ bouts }: { bouts: BoxingBout[] }) {
  const quotes = useLiveLines(
    "boxing",
    bouts.map((b) => b.id),
  );
  if (!bouts.length) return null;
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
      <ul className="live-board-list">
        {bouts.map((b) => {
          const l = quotes.at ? liveLines(quotes.rows, b.id, quotes.at) : null;
          return (
            <li
              key={b.id}
              className={`live-now-game live-card is-in${l ? " has-lines ufc-lines" : ""}`}
            >
              <div>
                <span className="live-card-top">
                  <b className="live-pill">
                    <i aria-hidden="true" />
                    LIVE
                  </b>
                  <span className="live-clock">
                    Listed {clock.format(new Date(b.starts_at))} ET
                  </span>
                  <span className="live-books">
                    {l
                      ? `${l.books} ${l.books === 1 ? "book" : "books"}`
                      : "Boxing"}
                  </span>
                </span>
                {l ? (
                  <span className="live-heads" aria-hidden="true">
                    <span />
                    <span>Rounds</span>
                    <span>Money</span>
                  </span>
                ) : null}
                {[b.away, b.home].map((name, i) => (
                  <span key={name} className="live-card-row">
                    <span className="live-team">
                      <Initials name={name} />
                      <span className="live-name">
                        <b>{name}</b>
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

function BoxingCard({
  bout,
  quotes,
  now,
  lines,
}: {
  bout: BoxingBout;
  quotes: FightQuoteRow[];
  now: number;
  lines: LinesState;
}) {
  const [open, setOpen] = useState(false);
  const boards = useMemo(
    () => fightBoard(quotes, bout.id, now),
    [quotes, bout.id, now],
  );
  const priced = lines === "ready";
  const count = boards.length;
  return (
    <li className="ufc-bout" data-state="pre">
      <button
        type="button"
        className="ufc-bout-head"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="ufc-bout-class">
          {clock.format(new Date(bout.starts_at))} ET
        </span>
        {[bout.away, bout.home].map((name) => (
          <span key={name} className="ufc-bout-side">
            <Initials name={name} />
            <span className="ufc-bout-name">
              <b>{name}</b>
            </span>
            {priced ? (
              <Price row={moneylineFor(boards, name)} fallback="–" />
            ) : null}
          </span>
        ))}
        <span className="ufc-bout-more">
          {priced
            ? count
              ? `${count} market${count === 1 ? "" : "s"}`
              : "No lines yet"
            : "Lines for members"}
          <ChevronDown aria-hidden="true" size={16} />
        </span>
      </button>
      {open ? (
        <div className="ufc-bout-body">
          {priced ? (
            <Markets boards={boards} open />
          ) : (
            <LinesNote state={lines} />
          )}
        </div>
      ) : null}
    </li>
  );
}
