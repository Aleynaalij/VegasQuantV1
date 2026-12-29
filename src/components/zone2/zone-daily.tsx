"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, BarChart3, Brain, Check, Menu, Star, X } from "lucide-react";
import TeamBadge from "@/components/team-badge";
import type { ResearchPinsState } from "@/lib/zone-sheet-pins";
import { openMemberPdf } from "@/lib/open-card-pdf";
import "./zone-daily.css";
import "./zone-trivia-feedback.css";
import { dailyDeskGroups, dailyPublicationPins, isDailyDeskShortcut } from "@/lib/zone-daily-desks";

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
  return h ? `${h}h ${mins % 60}m` : `${mins}m`;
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
  const { pins, status } = cards;
  const publicationPins = dailyPublicationPins(pins);
  const shortcut = pins.find(isDailyDeskShortcut);
  const groups = dailyDeskGroups(canNavigate ? publicationPins : []);
  // Keep the shell portal, now in its dedicated row below the top bar.
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById("vq-zone-topbar-slot")), []);
  const portal = (node: React.ReactNode) => (slot ? createPortal(node, slot) : node);
  const close = () => {
    dialog.current?.close();
    trigger.current?.focus();
  };
  return (
    <header className="zd-head">
      {/* As in the owner's mockup: a quiet eyebrow, not a big title. */}
      <div className="zd-eyebrow">
        <h1>The Zone</h1> <span aria-hidden="true">·</span> Daily sports conversation &amp; picks
      </div>
      {canNavigate && (
        <>
        {portal(<button
          ref={trigger}
          type="button"
          className="zd-cards-trigger"
          aria-haspopup="dialog"
          onClick={() => dialog.current?.showModal()}
        >
          Daily Cards
          {publicationPins.length > 0 && <small>{publicationPins.length}</small>}
          <Menu size={15} aria-hidden="true" />
        </button>)}
      {/* Rendered only with its trigger: a closed dialog's controls must not lead the page. */}
      <dialog
        ref={dialog}
        className="zd-sheet"
        aria-labelledby="zd-sheet-title"
        onClick={(e) => {
          // A tap on the backdrop (outside the sheet's box) closes it.
          if (e.target === e.currentTarget) close();
        }}
        onClose={() => trigger.current?.focus()}
      >
        <div className="zd-sheet-head">
          <h2 id="zd-sheet-title">Daily Cards</h2>
          <button type="button" className="zd-close" aria-label="Close Daily Cards" onClick={close}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="zd-sheet-body">
          {status === "loading" ? (
            <p className="zd-quiet" role="status">Loading daily cards… Sports desks are available.</p>
          ) : status === "unavailable" ? (
            <p className="zd-quiet" role="status">{publicationPins.length
              ? "Some daily cards could not load. Showing available cards."
              : "Daily cards could not load. Sports desks are available."}</p>
          ) : publicationPins.length === 0 && (
            <p className="zd-quiet">No daily cards have been published yet today.</p>
          )}
          {groups.map(({ label, href, pins: list }) => (
            <section key={label} aria-label={label}>
              <h3>
                {href ? (
                  <Link className="zd-desk-link" prefetch={false} href={href}
                    onClick={() => dialog.current?.close()}>
                    {label}<span aria-hidden="true">→</span>
                  </Link>
                ) : label}
              </h3>
              {label === "NHL" && shortcut && (
                <Link className="zd-desk-shortcut" prefetch={false} href={shortcut.href}
                  onClick={() => dialog.current?.close()}>
                  <b>{shortcut.label}</b>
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

/* ---------- Bet of the Day ---------- */

export function BetOfDayCard({ pick }: { pick: BetOfDay | null }) {
  if (!pick)
    return (
      <section className="zd-card zd-bet zd-pass" aria-labelledby="zd-bet-title">
        <div className="zd-card-top">
          <h2 id="zd-bet-title">Line of the Day</h2>
          <span className="zd-pass-tag">Pass</span>
        </div>
        <p>No research card is approved as today&rsquo;s Line of the Day. A pass is a valid decision.</p>
      </section>
    );
  const seen = etTime(pick.observedAt);
  return (
    <section className="zd-card zd-bet" aria-labelledby="zd-bet-title">
      <div className="zd-card-top">
        {pick.verified && (
          <span className="zd-verified">
            <Star size={11} aria-hidden="true" /> Verified pick
          </span>
        )}
        <h2 id="zd-bet-title">Line of the Day</h2>
      </div>
      <p className="zd-bet-matchup">{pick.matchup}</p>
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
          <span>· Quick poll</span>
        </h2>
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
                    {pct !== null && <span className="zd-tot-pct">{pct}%</span>}
                  </span>
                  <small>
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
            </button>
          );
        })}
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
            : reveal
              ? total === 0
                ? "No votes yet."
                : `${total.toLocaleString("en-US")} ${total === 1 ? "vote" : "votes"} cast${tie ? " · tied" : ""}`
              : canVote
                ? "Vote to see how members split."
                : closed
                  ? "Voting is closed."
                  : null}
        {state.result ? ` · Result: ${state.result}` : ""}
        {!closed && closesIn(state.closesAt, now) ? ` · Closes in ${closesIn(state.closesAt, now)}` : ""}
      </p>
    </section>
  );
}
