"use client";
/**
 * Octagon Quant (Mike, Dec 30 mockup): the UFC desk as one fight at a time. A row of bouts to pick
 * from, then the tale of the tape, the style clash, side-by-side numbers, how each fighter wins and
 * the moneyline's movement. Every figure comes from ESPN's records or the members' stored
 * sportsbook prices; anything without a source reads "Pending" instead of a made-up number.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import type { Bout, FightCard, Fighter } from "@/lib/ufc-card";
import { american, fightBoard, FIGHT_QUOTES_MAX_AGE, moneylineFor, type FightQuoteRow, type MarketBoard } from "@/lib/ufc-odds";
import type { LinesState } from "@/lib/use-ufc";
import {
  compareRows,
  eventSeries,
  fightDay,
  marketDrift,
  methodSplit,
  segments,
  styleClash,
} from "@/lib/ufc-octagon";
import "./ufc-octagon.css";

const pct = (v: number) => `${Math.round(v * 100)}%`;
const dayFmt = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
const stampFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** The bout a visitor lands on: the main event, else the first on the card. */
export const leadBout = (card: FightCard) => card.bouts.find((b) => b.mainEvent) ?? card.bouts[0] ?? null;

export function Octagon({
  card,
  quotes,
  lines,
  now,
  gate,
  markets,
}: {
  card: FightCard;
  quotes: FightQuoteRow[];
  lines: LinesState;
  now: number;
  /** What a non-member sees where prices would be. */
  gate: ReactNode;
  /** Every book's prices for the chosen bout. */
  markets: (boards: MarketBoard[]) => ReactNode;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const bout = card.bouts.find((b) => b.id === picked) ?? leadBout(card);
  const boards = useMemo(() => (bout ? fightBoard(quotes, bout.id, now) : []), [quotes, bout, now]);
  if (!bout) return null;
  const [a, b] = bout.fighters;
  const priced = lines === "ready" && bout.state !== "post";
  const ml = (f: Fighter) => (priced ? moneylineFor(boards, f.name)?.best.price ?? null : null);
  const day = fightDay(bout.start);
  return (
    <div className="oq" data-state={bout.state}>
      <header className="oq-banner">
        <p className="oq-kicker">
          {[eventSeries(card.name), bout.mainEvent ? "Main event" : bout.segment === "main" ? "Main card" : "Prelims", day]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p className="oq-sub">
          {bout.weightClass} · {bout.rounds} Rounds
        </p>
      </header>
      <FightStrip card={card} current={bout.id} onPick={setPicked} boards={(id) => (lines === "ready" ? fightBoard(quotes, id, now) : [])} />
      <Tape bout={bout} a={a} b={b} ml={ml} day={day} />
      <StyleClash a={a} b={b} />
      <Performance a={a} b={b} />
      <Methods a={a} b={b} />
      <Drift bout={bout} a={a} b={b} lines={lines} gate={gate} now={now}>
        {priced ? markets(boards) : null}
      </Drift>
    </div>
  );
}

const last = (f: Fighter) => f.name.split(" ").slice(-1)[0];
const short = (f: Fighter) => {
  const parts = f.name.split(" ");
  return parts.length > 1 ? `${parts[0][0]}. ${parts.slice(1).join(" ")}` : f.name;
};

function Odds({ price }: { price: number | null }) {
  return price === null ? null : (
    <span className="oq-odds" data-fav={price < 0 || undefined}>
      {american(price)}
    </span>
  );
}

function FightStrip({
  card,
  current,
  onPick,
  boards,
}: {
  card: FightCard;
  current: string;
  onPick: (id: string) => void;
  boards: (id: string) => MarketBoard[];
}) {
  return (
    <nav className="oq-strip" aria-label="Fights on this card">
      <ul>
        {card.bouts.map((bt) => {
          const [x, y] = bt.fighters;
          const bb = boards(bt.id);
          const px = bt.state !== "post" ? moneylineFor(bb, x.name)?.best.price ?? null : null;
          const py = bt.state !== "post" ? moneylineFor(bb, y.name)?.best.price ?? null : null;
          const on = bt.id === current;
          return (
            <li key={bt.id}>
              <button
                type="button"
                className="oq-fight"
                aria-current={on || undefined}
                data-main={bt.mainEvent || undefined}
                onClick={() => onPick(bt.id)}
              >
                {bt.mainEvent ? (
                  <>
                    <span className="oq-fight-tag">Main event{bt.state === "in" ? " · Live" : ""}</span>
                    <span className="oq-fight-names">
                      <b>{x.name}</b> <Odds price={px} /> <i>vs</i> <b>{y.name}</b> <Odds price={py} />
                    </span>
                    <span className="oq-fight-sub">{bt.weightClass}</span>
                  </>
                ) : (
                  <>
                    <Mini f={x} />
                    <span className="oq-fight-pair">
                      <b>
                        {short(x)} <i>vs</i>
                      </b>
                      <b>{short(y)}</b>
                      {bt.state === "in" ? <span className="oq-fight-live">Live</span> : null}
                    </span>
                  </>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Mini({ f }: { f: Fighter }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="oq-mini" aria-hidden="true">
      {f.headshot && !broken ? (
        <img src={f.headshot} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
      ) : (
        <span>{initials(f)}</span>
      )}
    </span>
  );
}

const initials = (f: Fighter) =>
  f.name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("");

function Portrait({ f, won }: { f: Fighter; won: boolean }) {
  const [broken, setBroken] = useState(false);
  return (
    <span className="oq-face" data-won={won || undefined}>
      {f.headshot && !broken ? (
        <img src={f.headshot} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />
      ) : (
        <span className="oq-initials" aria-hidden="true">
          {initials(f)}
        </span>
      )}
      {f.flag ? <img className="oq-flag" src={f.flag} alt={f.country ?? ""} loading="lazy" /> : null}
    </span>
  );
}

function Tape({
  bout,
  a,
  b,
  ml,
  day,
}: {
  bout: Bout;
  a: Fighter;
  b: Fighter;
  ml: (f: Fighter) => number | null;
  day: string | null;
}) {
  const winner = bout.fighters.find((f) => f.id === bout.winner);
  return (
    <section className="oq-card oq-tape" aria-label={`${a.name} vs ${b.name}`}>
      {[a, b].map((f, i) => (
        <div key={f.id} className="oq-corner" data-corner={i ? "b" : "a"}>
          <Portrait f={f} won={bout.winner === f.id} />
          <h2>
            {f.name}
            {bout.winner === f.id ? <span className="sr-only"> (winner)</span> : null}
          </h2>
          {bout.winner === f.id ? (
            <p className="oq-won" aria-hidden="true">
              Winner
            </p>
          ) : null}
          <p className="oq-rec">
            <span>{f.record}</span>
            <Odds price={ml(f)} />
          </p>
          {f.history.length ? (
            <ol className="oq-form" aria-label={`${f.name}: last ${f.history.length} fights, oldest to newest`}>
              {[...f.history].reverse().map((h) => (
                <li key={h.date + h.opponent} data-r={h.result} title={`${h.result} vs ${h.opponent} · ${h.methodText}`}>
                  {h.result === "NC" ? "N" : h.result}
                </li>
              ))}
            </ol>
          ) : null}
          <p className="oq-style">{[f.stance, f.style].filter(Boolean).join(" · ") || "\u00a0"}</p>
        </div>
      ))}
      <div className="oq-vs">
        <span className="oq-vs-mark" aria-hidden="true">
          VS
        </span>
        <p>
          {[day, `${bout.rounds} rounds`, bout.weightClass].filter(Boolean).join(" · ")}
          {bout.result ? (
            <b>
              {winner ? `${last(winner)} wins · ` : "Final · "}
              {bout.result}
            </b>
          ) : null}
        </p>
      </div>
    </section>
  );
}

function Pending({ children }: { children: ReactNode }) {
  return <p className="oq-pending">{children}</p>;
}

function StyleClash({ a, b }: { a: Fighter; b: Fighter }) {
  const s = styleClash(a, b);
  const styles = [a.style, b.style].filter(Boolean);
  // The needle sweeps the half circle from the striking end (left) to the grappling end (right).
  const angle = s ? Math.PI * (1 - s.grappling) : Math.PI / 2;
  const nx = 100 + 62 * Math.cos(angle), ny = 100 - 62 * Math.sin(angle);
  return (
    <section className="oq-card oq-clash" aria-labelledby="oq-clash-title">
      <h2 id="oq-clash-title">Style clash matrix</h2>
      <p className="oq-card-sub">
        {styles.length === 2 ? `${a.style} vs ${b.style}` : "Career finishes, both fighters"}
      </p>
      {s ? (
        <>
          <div className="oq-gauge">
            <p className="oq-gauge-side" data-side="a">
              Striking
              <b>{pct(s.striking)}</b>
            </p>
            <svg viewBox="0 0 200 112" role="img" aria-label={`Finishes: ${pct(s.striking)} by knockout, ${pct(s.grappling)} by submission`}>
              <defs>
                <linearGradient id="oq-arc" x1="0" x2="1" y1="0" y2="0">
                  <stop offset="0" stopColor="#e11d48" />
                  <stop offset="0.5" stopColor="#a78bfa" stopOpacity="0.85" />
                  <stop offset="1" stopColor="#22d3ee" />
                </linearGradient>
              </defs>
              <path d="M 18 100 A 82 82 0 0 1 182 100" fill="none" stroke="url(#oq-arc)" strokeWidth="14" strokeLinecap="round" />
              {Array.from({ length: 21 }, (_, i) => {
                const t = Math.PI * (1 - i / 20);
                const r1 = i % 5 ? 66 : 62;
                return (
                  <line
                    key={i}
                    x1={100 + r1 * Math.cos(t)}
                    y1={100 - r1 * Math.sin(t)}
                    x2={100 + 70 * Math.cos(t)}
                    y2={100 - 70 * Math.sin(t)}
                    stroke="rgb(255 255 255 / 35%)"
                    strokeWidth="1"
                  />
                );
              })}
              <line x1="100" y1="100" x2={nx} y2={ny} stroke="#cfeffd" strokeWidth="4" strokeLinecap="round" />
              <circle cx="100" cy="100" r="6" fill="#22131a" stroke="#cfeffd" strokeWidth="2" />
            </svg>
            <p className="oq-gauge-side" data-side="b">
              Grappling / wrestling
              <b>{pct(s.grappling)}</b>
            </p>
          </div>
          <ul className="oq-pills" aria-label="Career finishes">
            {[a, b].flatMap((f, i) =>
              f.finish
                ? [
                    <li key={f.id + "ko"} data-corner={i ? "b" : "a"}>
                      {last(f)} {f.finish.winBy.ko} KO
                    </li>,
                    <li key={f.id + "sub"} data-corner={i ? "b" : "a"}>
                      {last(f)} {f.finish.winBy.sub} SUB
                    </li>,
                  ]
                : [],
            )}
          </ul>
          <p className="oq-foot">Share of both fighters&apos; career finishes by knockout and by submission.</p>
        </>
      ) : (
        <Pending>Pending: neither fighter has career finishes on record.</Pending>
      )}
    </section>
  );
}

const CELLS = 10;
function Performance({ a, b }: { a: Fighter; b: Fighter }) {
  const rows = compareRows(a, b);
  return (
    <section className="oq-card oq-perf" aria-labelledby="oq-perf-title">
      <h2 id="oq-perf-title">Core performance comparison</h2>
      {rows.length ? (
        <ul>
          {rows.map((r) => {
            const [sa, sb] = segments(r.a, r.b, CELLS);
            return (
              <li key={r.key}>
                <span className="oq-perf-label">{r.label}</span>
                <b className="oq-perf-v" data-side="a">
                  {r.text(r.a)}
                </b>
                <span className="oq-bars" aria-hidden="true">
                  {Array.from({ length: CELLS }, (_, i) => (
                    <i key={"a" + i} data-on={CELLS - i <= sa || undefined} data-side="a" />
                  ))}
                  {Array.from({ length: CELLS }, (_, i) => (
                    <i key={"b" + i} data-on={i < sb || undefined} data-side="b" />
                  ))}
                </span>
                <b className="oq-perf-v" data-side="b">
                  {r.text(r.b)}
                </b>
              </li>
            );
          })}
        </ul>
      ) : null}
      <Pending>
        Strikes landed per minute, striking defense, takedown defense and takedowns per 15 minutes: pending, no
        verified source yet.
      </Pending>
    </section>
  );
}

function Methods({ a, b }: { a: Fighter; b: Fighter }) {
  return (
    <section className="oq-card oq-methods" aria-labelledby="oq-methods-title">
      <h2 id="oq-methods-title">Method of victory</h2>
      <p className="oq-card-sub">Career wins by method · not a forecast</p>
      {[a, b].map((f, i) => {
        const split = methodSplit(f);
        return (
          <div key={f.id} className="oq-method" data-corner={i ? "b" : "a"}>
            <h3>{f.name.split(" ").slice(-1)[0]}</h3>
            {split ? (
              <>
                <span className="oq-stack" aria-hidden="true">
                  {split
                    .filter((m) => m.share > 0)
                    .map((m) => (
                      <i key={m.id} data-m={m.id} style={{ flexGrow: m.share }} />
                    ))}
                </span>
                <p className="oq-stack-labels">
                  {split.map((m) => (
                    <span key={m.id} data-m={m.id}>
                      {m.label} <b>{pct(m.share)}</b>
                    </span>
                  ))}
                </p>
              </>
            ) : (
              <Pending>Pending: no career wins on record.</Pending>
            )}
          </div>
        );
      })}
    </section>
  );
}

/** Every stored moneyline snapshot for one bout, members only (fight_quotes is member-read). */
function useDrift(boutId: string, on: boolean) {
  const [rows, setRows] = useState<FightQuoteRow[] | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    const load = async () => {
      const r = await supabase
        .from("fight_quotes")
        .select("bout_id,book,market,observed_at,payload")
        .eq("bout_id", boutId)
        .eq("market", "h2h")
        .order("observed_at", { ascending: true })
        .limit(3000);
      if (live) setRows(r.error || !Array.isArray(r.data) ? [] : (r.data as FightQuoteRow[]));
    };
    void load();
    const t = setInterval(load, 5 * 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [boutId, on]);
  return on ? rows : null;
}

function Drift({
  bout,
  a,
  b,
  lines,
  gate,
  now,
  children,
}: {
  bout: Bout;
  a: Fighter;
  b: Fighter;
  lines: LinesState;
  gate: ReactNode;
  now: number;
  children: ReactNode;
}) {
  const rows = useDrift(bout.id, lines === "ready");
  const drift = useMemo(() => (rows ? marketDrift(rows, bout.id, a.name, b.name) : null), [rows, bout.id, a.name, b.name]);
  return (
    <section className="oq-card oq-drift" aria-labelledby="oq-drift-title">
      <div className="oq-drift-head">
        <h2 id="oq-drift-title">Bettor analytics &amp; market drift</h2>
        {drift && drift.points.length > 1 ? <Spark points={drift.points} /> : null}
      </div>
      {lines !== "ready" ? (
        gate
      ) : rows === null ? (
        <p className="oq-pending" role="status">
          Loading prices…
        </p>
      ) : drift ? (
        <dl className="oq-lines">
          <div>
            <dt>First tracked {dayFmt.format(new Date(drift.first.at))}:</dt>
            <dd>
              {last(a)} <b data-side="a">{american(drift.first.a)}</b> / {last(b)} <b data-side="b">{american(drift.first.b)}</b>
            </dd>
          </div>
          <div>
            {/* Current only while the newest snapshot is as fresh as the markets table requires. */}
            <dt>
              {now - drift.latestAt <= FIGHT_QUOTES_MAX_AGE ? "Current" : "Last stored"} ·{" "}
              {stampFmt.format(new Date(drift.latestAt))} ET:
            </dt>
            <dd>
              {last(a)} <b data-side="a">{american(drift.current.a)}</b> / {last(b)} <b data-side="b">{american(drift.current.b)}</b>
            </dd>
          </div>
        </dl>
      ) : (
        <Pending>No stored moneylines for this fight yet.</Pending>
      )}
      <ul className="oq-pills oq-split">
        <li data-pending>
          Sharp money: <b>Pending</b>
        </li>
        <li data-pending>
          Public volume: <b>Pending</b>
        </li>
      </ul>
      {drift ? <p className="oq-foot">Median of the books&apos; posted prices each hour. First tracked is the earliest price Vegas Quant stored, not necessarily the opening line.</p> : null}
      {children}
    </section>
  );
}

function Spark({ points }: { points: { at: number; a: number; b: number }[] }) {
  const t0 = points[0].at, t1 = points[points.length - 1].at;
  const x = (t: number) => (t1 === t0 ? 0 : ((t - t0) / (t1 - t0)) * 96 + 2);
  // Each fighter on their own scale, so a small move still reads as movement.
  const path = (k: "a" | "b") => {
    const vals = points.map((p) => p[k]);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    const y = (v: number) => (hi === lo ? 14 : 26 - ((v - lo) / (hi - lo)) * 24);
    return points.map((p, i) => `${i ? "L" : "M"}${x(p.at).toFixed(1)} ${y(p[k]).toFixed(1)}`).join(" ");
  };
  return (
    <svg className="oq-spark" viewBox="0 0 100 28" role="img" aria-label="Each fighter\u2019s implied chance over time">
      <path d={path("a")} data-side="a" />
      <path d={path("b")} data-side="b" />
    </svg>
  );
}
