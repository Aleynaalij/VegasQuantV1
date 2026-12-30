"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, BarChart3, Brain, Check, Files, Star, X } from "lucide-react";
import TeamBadge from "@/components/team-badge";
import type { ResearchPinsState } from "@/lib/zone-sheet-pins";
import { openMemberPdf } from "@/lib/open-card-pdf";
import "./zone-daily.css";
import { HeaderSlot } from "@/components/home3/quantum-desks";
import ResearchSpotlightCard from "./research-spotlight-card";
import "./zone-trivia-feedback.css";
import { dailyCardGroups, dailyPublicationPins, shortcutSport, type ShortcutSport } from "@/lib/zone-daily-desks";
import { zoneSportLabel } from "@/lib/zone-sports";

/*
 * The Zone's daily layer (Mike/Elo design contract, Dec 28): header with Daily Cards, then Bet of
 * the Day, Trivia and This or That, above the composer and the feed. Presentation only. Each card
 * takes server state as props (Codex owns selection, persistence and counts); null means hidden,
 * or for Bet of the Day an honest PASS. Nothing here invents a pick, a question, a vote or a count.
 */

export type BetOfDay = {
  matchup: string;
  /** e.g. "Jalen Brunson points", "Moneyline". */
  market: string;
  side: string;
  line: string | null;
  price: number;
  book: string;
  /** When this exact price was observed. */
  observedAt: string;
  reasoning: string;
  researchHref: string;
  /** Only when independent exact-current verification passed. */
  verified: boolean;
  caveat?: string | null;
};

export type Trivia = {
  id: string;
  prompt: string;
  choices: string[];
  closesAt?: string | null;
  /** Source credit (CC BY-SA), shown before and after answering. */
  credit?: { label: string; href: string } | null;
  /** Present only after this member answered: the server's record of it. */
  answered?: {
    choice: number;
    correct: number;
    explanation: string;
    source?: { label: string; href: string } | null;
  } | null;
};

export type ThisOrThatOption = {
  id: string;
  name: string;
  detail?: string | null;
  /** Reported unavailable for the event this poll is about: voting closes. */
  unavailable?: boolean;
  note?: string | null;
};

export type ThisOrThat = {
  id: string;
  /** League of the matchup, for the team emblems beside each player. */
  sport?: "nba" | "nfl" | null;
  prompt: string;
  options: [ThisOrThatOption, ThisOrThatOption];
  closesAt: string;
  status: "open" | "closed" | "canceled";
  /** This member's vote, if any. */
  mine?: string | null;
  /** Aggregate counts, sent only once this member voted or the poll closed. */
  counts?: Record<string, number> | null;
  /** The verified outcome, when there is one. */
  result?: string | null;
};

const et = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "2-digit",
});
const etTime = (iso: string) => {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? `${et.format(t)} ET` : null;
};
const odds = (p: number) => (p > 0 ? `+${p}` : `${p}`);
/** "2h 15m" / "40m" until a close time, or null once it has passed. */
export const closesIn = (iso: string, now: number) => {
  const mins = Math.ceil((Date.parse(iso) - now) / 60000);
  if (!Number.isFinite(mins) || mins <= 0) return null;
  const h = Math.floor(mins / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h ? `${pad(h)}h ${pad(mins % 60)}m` : `${pad(mins)}m`;
};
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase() || "?";

/* ---------- Header + Daily Cards sheet ---------- */

export function ZoneDailyHeader({ canNavigate, cards }: { canNavigate: boolean; cards: ResearchPinsState }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const mq = matchMedia("(min-width: 1100px)");
    // Only where the shell has the header slot (The Zone); previews keep the inline button.
    const on = () => setDesktop(mq.matches && !!document.getElementById("vq-zone-cards-slot"));
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const { pins, status } = cards;
  const publicationPins = dailyPublicationPins(pins);
  const shortcuts = new Map(pins.flatMap(pin => { const sport = shortcutSport(pin); return sport ? [[zoneSportLabel(sport), pin] as const] : []; }));
  const groups = dailyCardGroups(canNavigate ? publicationPins : [], pins.map(shortcutSport).filter((s): s is ShortcutSport => s !== null));
  const close = () => {
    dialog.current?.close();
    trigger.current?.focus({ preventScroll: true });
  };
  return (
    <header className="zd-head">
      {/* As in the owner's mockup: a quiet eyebrow, not a big title. */}
      <div className="zd-eyebrow">
        <h1>The Zone</h1> <span aria-hidden="true">·</span> Daily sports conversation &amp; picks
      </div>
      {canNavigate && (
        <>
        {/* On The Zone's title line, not a band of its own under the header (Mike, Dec 29). */}
        {(() => {
          const button = (
            <button
              ref={trigger}
              type="button"
              className={desktop ? "zd-cards-trigger zq-cards-header" : "zd-cards-trigger"}
              aria-haspopup="dialog"
              onClick={() => dialog.current?.showModal()}
            >
              <Files size={desktop ? 15 : 14} aria-hidden="true" />
              Daily Cards
              {publicationPins.length > 0 && <small>{publicationPins.length}</small>}
            </button>
          );
          // Desktop: in the header beside the bell (Mike, Dec 30 mockup); phones: on the title line.
          return desktop ? <HeaderSlot id="vq-zone-cards-slot">{button}</HeaderSlot> : button;
        })()}
      {/* Rendered only with its trigger: a closed dialog's controls must not lead the page. */}
      <dialog
        ref={dialog}
        className="zd-sheet"
        aria-labelledby="zd-sheet-title"
        onClick={(e) => {
          // A tap on the backdrop (outside the sheet's box) closes it.
          if (e.target === e.currentTarget) close();
        }}
        onClose={() => trigger.current?.focus({ preventScroll: true })}
      >
        <div className="zd-sheet-head">
          <h2 id="zd-sheet-title">Daily Cards</h2>
          <button type="button" className="zd-close" aria-label="Close Daily Cards" onClick={close}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="zd-sheet-body">
          {status === "loading" ? (
            <p className="zd-quiet" role="status">Loading daily cards…</p>
          ) : status === "unavailable" ? (
            <p className="zd-quiet" role="status">{publicationPins.length
              ? "Some daily cards could not load. Showing available cards."
              : "Daily cards could not load. Use Sports Desk to open a desk."}</p>
          ) : publicationPins.length === 0 && (
            <p className="zd-quiet">No daily cards have been published yet today. Use Sports Desk to open a desk.</p>
          )}
          {groups.map(({ label, pins: list }) => (
            <section key={label} aria-label={label}>
              {/* A plain label: desks are reached from the Sports Desk menu. */}
              <h3>{label}</h3>
              {shortcuts.get(label) && (
                <Link className="zd-desk-shortcut" prefetch={false} href={shortcuts.get(label)!.href}
                  onClick={() => dialog.current?.close()}>
                  <b>{shortcuts.get(label)!.label}</b>
                  <small>Build your own · desk tool</small>
                </Link>
              )}
              {list.length > 0 && (
                <ul>
                  {list.map((pin) => (
                    <li key={pin.href}>
                      {/* A card opens as a PDF in a new tab (Mike, Dec 29), not in the feed. */}
                      {pin.pdf ? (
                        <a
                          href={pin.members ? pin.href : pin.pdf}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-pdf={pin.pdf}
                          onClick={(e) => {
                            if (pin.members && pin.pdf) {
                              e.preventDefault();
                              void openMemberPdf(pin.pdf, pin.href);
                            }
                            dialog.current?.close();
                          }}
                        >
                          <b>{pin.label}</b>
                          <small>{pin.detail}<span className="zd-pdf-tag">PDF</span></small>
                        </a>
                      ) : (
                        <Link prefetch={false} href={pin.href} onClick={() => dialog.current?.close()}>
                          <b>{pin.label}</b>
                          <small>{pin.detail}</small>
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      </dialog>
        </>
      )}
    </header>
  );
}

/* ---------- Line of the Day ---------- */

/** The two teams of a "Away vs Home" / "Away @ Home" matchup, as original VQ emblems. */
export function MatchupBadges({ matchup, sport }: { matchup: string; sport?: string | null }) {
  const teams = matchup.split(/\s+(?:vs\.?|@|at)\s+/i).map((t) => t.trim()).filter(Boolean);
  if (teams.length !== 2) return null;
  return (
    <span className="zq-badges" aria-hidden="true">
      {teams.map((t) => (
        <TeamBadge key={t} name={t} sport={sport} size={30} />
      ))}
    </span>
  );
}

export function BetOfDayCard({ pick }: { pick: BetOfDay | null }) {
  if (!pick) return <ResearchSpotlightCard spotlight={null} />;
  const seen = etTime(pick.observedAt);
  return (
    <section className="zd-card zd-bet" aria-labelledby="zd-bet-title">
      <div className="zd-card-top">
        <h2 id="zd-bet-title">
          Line of the Day<span className="zq-tab-sub" aria-hidden="true"> // Quantum Pick</span>
        </h2>
        {pick.verified && (
          <span className="zd-verified">
            <Star size={11} aria-hidden="true" /> Verified pick
          </span>
        )}
      </div>
      <div className="zq-lotd-match">
        <p className="zd-bet-matchup">{pick.matchup}</p>
        <MatchupBadges matchup={pick.matchup} />
      </div>
      <p className="zd-bet-line">
        <b>
          {pick.side}
          {pick.line ? ` ${pick.line}` : ""}
        </b>
        <span className="zd-dot" aria-hidden="true">•</span>
        <span className="zd-price">{odds(pick.price)}</span>
        <small>({pick.book})</small>
      </p>
      <p className="zd-bet-why">{pick.reasoning}</p>
      {pick.caveat && <p className="zd-caveat">{pick.caveat}</p>}
      <div className="zd-bet-foot">
        {/* Mockup: a chip, the pass rule, then View Research. The chip is the price's real
            observation time; no risk or unit size is shown because no source provides one. */}
        {seen && <span className="zd-chip">Seen {seen}</span>}
        <small className="zd-pass-rule">Pass when nothing qualifies</small>
        <Link className="zd-gold-link" href={pick.researchHref}>
          View Research <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

/* ---------- Trivia ---------- */

// A different question is a different mounted card: no previous reveal, pending request, or animation.
export function TriviaCard(props: { trivia: Trivia | null; onAnswer?: (id: string, choice: number) => Promise<Trivia>; now?: number }) {
  return props.trivia ? <TriviaCardSession key={props.trivia.id} {...props} trivia={props.trivia} /> : null;
}

function TriviaCardSession({
  trivia,
  onAnswer,
  now = Date.now(),
}: {
  trivia: Trivia;
  onAnswer?: (id: string, choice: number) => Promise<Trivia>;
  now?: number;
}) {
  const [state, setState] = useState(trivia);
  const [pending, setPending] = useState<number | null>(null);
  const [error, setError] = useState(false);
  // Animate only an answer given just now; a card that loads already answered shows the colours still.
  const [fresh, setFresh] = useState(false);
  useEffect(() => setState(trivia), [trivia]);
  useEffect(() => {
    if (!fresh) return;
    const timer = setTimeout(() => setFresh(false), 2600);
    return () => clearTimeout(timer);
  }, [fresh]);
  // Two (true/false) to four choices.
  if (!state || state.choices.length < 2 || state.choices.length > 4) return null;
  const done = state.answered;
  const right = !!done && done.choice === done.correct;
  const closed = !!state.closesAt && !(Date.parse(state.closesAt) > now);
  const closes = state.closesAt ? etTime(state.closesAt) : null;
  const answer = async (choice: number) => {
    if (!onAnswer || done || pending !== null || (state.closesAt && !(Date.parse(state.closesAt) > Date.now()))) return;
    setPending(choice);
    setError(false);
    try {
      const next = await onAnswer(state.id, choice);
      if (next.id !== state.id || !next.answered) throw new Error("Answer state does not match question");
      setState(next);
      setFresh(true);
    } catch {
      setError(true);
    } finally {
      setPending(null);
    }
  };
  return (
    <section
      className="zd-card zd-trivia"
      aria-labelledby="zd-trivia-title"
      data-result={done ? (right ? "right" : "wrong") : undefined}
      data-fresh={done && fresh ? true : undefined}
    >
      <div className="zd-card-top">
        <h2 id="zd-trivia-title">
          <Brain size={14} aria-hidden="true" className="zd-ico-trivia" /> Sports Trivia{" "}
          <span>· Daily challenge</span>
        </h2>
      </div>
      <p className="zd-prompt">{state.prompt}</p>
      <div className="zd-choices" role="group" aria-label="Answers">
        {state.choices.map((c, i) => (
          <button
            key={i}
            type="button"
            disabled={!!done || closed || pending !== null || !onAnswer}
            aria-pressed={done ? done.choice === i : pending === i}
            data-answer={done && done.correct === i ? true : undefined}
            data-miss={done && done.choice === i && !right ? true : undefined}
            onClick={() => void answer(i)}
          >
            {done && done.correct === i && <Check size={15} strokeWidth={3} aria-hidden="true" />}
            {done && done.choice === i && !right && <X size={15} strokeWidth={3} aria-hidden="true" />}
            {c}
          </button>
        ))}
      </div>
      {error && (
        <p className="zd-error" role="alert">
          Couldn&rsquo;t confirm your answer. Refresh or try again.
        </p>
      )}
      {!done && !error && (
        <p className="zd-meta zd-foot">
          <span>{closed ? "Answering is closed" : `Vote to reveal${closes ? ` · Closes ${closes}` : ""}`}</span>
          {state.credit && (
            <a className="zd-credit" href={state.credit.href} target="_blank" rel="noopener noreferrer nofollow">
              {state.credit.label}
            </a>
          )}
        </p>
      )}
      {done && right && fresh && (
        // Gold and green sparks for a right answer; decoration only.
        <span className="zd-burst" aria-hidden="true">
          {Array.from({ length: 18 }, (_, i) => <i key={i} style={{ "--i": i } as React.CSSProperties} />)}
        </span>
      )}
      {done && (
        <div className="zd-reveal" role="status">
          <p className="zd-verdict">
            {right ? (
              <><b>You got it!</b> Come back tomorrow to keep it going.</>
            ) : (
              <><b>Not quite.</b> The marked answer was right. New question tomorrow.</>
            )}
          </p>
          <p>
            Your answer: <b>{state.choices[done.choice]}</b>
            {" · "}Answer: <b>{state.choices[done.correct]}</b>
          </p>
          <p>{done.explanation}</p>
          {done.source && (
            <a href={done.source.href} target="_blank" rel="noopener noreferrer">
              Source: {done.source.label}
            </a>
          )}
        </div>
      )}
    </section>
  );
}

/* ---------- This or That ---------- */

export function ThisOrThatCard(props: { poll: ThisOrThat | null; onVote?: (id: string, option: string) => Promise<ThisOrThat>; now?: number }) {
  return props.poll ? <ThisOrThatCardSession key={props.poll.id} {...props} poll={props.poll} /> : null;
}

function ThisOrThatCardSession({
  poll,
  onVote,
  now = Date.now(),
}: {
  poll: ThisOrThat;
  onVote?: (id: string, option: string) => Promise<ThisOrThat>;
  now?: number;
}) {
  const [state, setState] = useState(poll);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => setState(poll), [poll]);
  if (!state) return null;
  const closed =
    state.status !== "open" || !(Date.parse(state.closesAt) > now);
  const unavailable = state.options.some((o) => o.unavailable);
  const canVote = !closed && !unavailable && !state.mine && !!onVote;
  const counts = state.counts;
  const total = counts
    ? state.options.reduce((n, o) => n + (counts[o.id] || 0), 0)
    : 0;
  const reveal = !!counts && (!!state.mine || closed);
  const closes = etTime(state.closesAt);
  const vote = async (option: string) => {
    if (!canVote || pending || !(Date.parse(state.closesAt) > Date.now())) return;
    setPending(option);
    setError(false);
    try {
      const next = await onVote!(state.id, option);
      if (next.id !== state.id) throw new Error("Vote state does not match poll");
      setState(next);
    } catch {
      setError(true);
    } finally {
      setPending(null);
    }
  };
  const tie =
    reveal &&
    total > 0 &&
    (counts![state.options[0].id] || 0) === (counts![state.options[1].id] || 0);
  return (
    <section className="zd-card zd-tot" aria-labelledby="zd-tot-title">
      <div className="zd-card-top">
        <h2 id="zd-tot-title">
          <BarChart3 size={14} aria-hidden="true" className="zd-ico-poll" /> This or That{" "}
          <span>· Live quick poll</span>
        </h2>
        {/* The total arrives with the split: only once this member voted or the poll closed. */}
        {reveal && total > 0 && (
          <span className="zq-votes-cast" aria-hidden="true">
            {total.toLocaleString("en-US")} {total === 1 ? "vote" : "votes"} cast
          </span>
        )}
      </div>
      <p className="zd-prompt">{state.prompt}</p>
      <div className="zd-tot-options" role="group" aria-label="Choices">
        {state.options.map((o, idx) => {
          const n = counts?.[o.id] || 0;
          const pct = reveal && total > 0 ? Math.round((n / total) * 100) : null;
          const mine = state.mine === o.id;
          return (
            <button
              key={o.id}
              type="button"
              className="zd-tot-option"
              disabled={!canVote || !!pending}
              aria-pressed={mine || pending === o.id}
              data-mine={mine || undefined}
              data-side={idx === 0 ? "a" : "b"}
              data-revealed={pct !== null || undefined}
              onClick={() => void vote(o.id)}
            >
              <span className="zd-tot-row">
                {state.sport && o.detail ? (
                  <TeamBadge name={o.detail} abbr={o.detail} sport={state.sport} size={30} className="zd-tot-face" />
                ) : (
                  <span className="zd-initials" aria-hidden="true">
                    {initials(o.name)}
                  </span>
                )}
                <span className="zd-tot-name">
                  <span className="zd-tot-title">
                    <b>
                      {mine && <Check size={13} aria-label="Your pick" />}
                      {initials(o.name)}
                    </b>
                  </span>
                  <small>
                    {`${initials(o.name)} · `}
                    {o.name}
                    {o.detail ? ` (${o.detail})` : ""}
                  </small>
                  {o.note && <small className="zd-note">{o.note}</small>}
                </span>
              </span>
              {pct !== null && (
                <i
                  className="zd-bar"
                  aria-hidden="true"
                  style={{ ["--zd-pct" as string]: `${pct}%` }}
                />
              )}
              {pct !== null && <span className="zd-tot-pct">{pct}%</span>}
            </button>
          );
        })}
        <span className="zq-vs" aria-hidden="true">VS</span>
      </div>
      {error && (
        <p className="zd-error" role="alert">
          Couldn&rsquo;t confirm your vote. Refresh or try again.
        </p>
      )}
      {/* The vs marker sits between the two choices on wider phones. */}
      <p className="zd-meta zd-tot-foot" role="status">
        {state.status === "canceled"
          ? "This matchup was canceled, so the poll is closed."
          : unavailable && !closed
            ? "A player in this poll was reported unavailable, so voting is closed."
            : [
                !closed && closesIn(state.closesAt, now) ? `Closes in ${closesIn(state.closesAt, now)}` : null,
                reveal
                  ? total === 0
                    ? "No votes yet"
                    : `${total.toLocaleString("en-US")} ${total === 1 ? "vote" : "votes"} cast${tie ? " · tied" : ""}`
                  : canVote
                    ? "Tap to cast your vote"
                    : closed
                      ? "Voting is closed"
                      : null,
                state.result ? `Result: ${state.result}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
      </p>
      {/* NFL options come from season history; nothing confirms who is active today (Elo, #602). */}
      {state.sport === "nfl" && !state.result && state.status !== "canceled" && (
        <p className="zd-meta zd-tot-basis">
          Each team&rsquo;s season leader so far, not a confirmed starter. If either doesn&rsquo;t play, the poll is void.
        </p>
      )}
    </section>
  );
}
