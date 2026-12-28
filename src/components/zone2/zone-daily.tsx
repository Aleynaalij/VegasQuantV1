"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BadgeCheck, LayoutGrid, X } from "lucide-react";
import type { ResearchPin } from "@/lib/zone-sheet-pins";
import "./zone-daily.css";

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
  /** Present only after this member answered: the server's record of it. */
  answered?: {
    choice: number;
    correct: number;
    explanation: string;
    source?: { label: string; href?: string } | null;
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
  prompt: string;
  options: [ThisOrThatOption, ThisOrThatOption];
  closesAt: string;
  status: "open" | "closed" | "canceled";
  /** This member's vote, if any. */
  mine?: string | null;
  /** Aggregate counts, sent only once this member voted. */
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
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase() || "?";

/* ---------- Header + Daily Cards sheet ---------- */

function pinGroup(pin: ResearchPin) {
  if (/nba/i.test(pin.href) || /^NBA\b/.test(pin.detail)) return "NBA";
  if (/nhl/i.test(pin.href) || /^NHL\b/.test(pin.detail)) return "NHL";
  return "Research";
}

export function ZoneDailyHeader({ pins, state = "ready", complete = true }: { pins: ResearchPin[] | null; state?: "auth-required" | "loading" | "error" | "ready"; complete?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const groups = new Map<string, ResearchPin[]>();
  for (const pin of pins || []) {
    const key = pinGroup(pin);
    groups.set(key, [...(groups.get(key) || []), pin]);
  }
  const close = () => {
    dialog.current?.close();
    trigger.current?.focus();
  };
  return (
    <header className="zd-head">
      <h1>The Zone</h1>
      {pins !== null && (
        <>
        <button
          ref={trigger}
          type="button"
          className="zd-cards-trigger"
          aria-haspopup="dialog"
          onClick={() => dialog.current?.showModal()}
        >
          <LayoutGrid size={15} aria-hidden="true" /> Daily Cards
          {pins.length > 0 && <small>{pins.length}</small>}
        </button>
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
          {groups.size === 0 ? (
            <p className="zd-quiet">{state === "loading" ? "Loading daily cards…" : state === "error" ? "Daily cards unavailable. Refresh the feed to retry." : complete ? "No daily cards have been published yet today." : "No supported current cards in the available results."}</p>
          ) : (
            [...groups].map(([group, list]) => (
              <section key={group} aria-label={group}>
                <h3>{group}</h3>
                <ul>
                  {list.map((pin) => (
                    <li key={pin.href}>
                      <Link prefetch={false} href={pin.href} onClick={() => dialog.current?.close()}>
                        <b>{pin.label}</b>
                        <small>{pin.detail}</small>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
          {state === "ready" && !complete && <p className="zd-quiet">Available publications only; completeness and source freshness are not verified.</p>}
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
          <h2 id="zd-bet-title">Bet of the Day</h2>
          <span className="zd-pass-tag">Pass</span>
        </div>
        <p>No research card is approved as today&rsquo;s Bet of the Day. A pass is a valid decision.</p>
      </section>
    );
  const seen = etTime(pick.observedAt);
  return (
    <section className="zd-card zd-bet" aria-labelledby="zd-bet-title">
      <div className="zd-card-top">
        <h2 id="zd-bet-title">Bet of the Day</h2>
        {pick.verified && (
          <span className="zd-verified">
            <BadgeCheck size={13} aria-hidden="true" /> Verified
          </span>
        )}
      </div>
      <p className="zd-bet-matchup">{pick.matchup}</p>
      <p className="zd-bet-line">
        <b>
          {pick.side}
          {pick.line ? ` ${pick.line}` : ""} {pick.market}
        </b>
        <span className="zd-price">{odds(pick.price)}</span>
      </p>
      <small className="zd-meta">
        {pick.book}
        {seen ? ` · price seen ${seen}` : ""}
      </small>
      <p className="zd-bet-why">{pick.reasoning}</p>
      {pick.caveat && <p className="zd-caveat">{pick.caveat}</p>}
      <Link className="zd-gold-link" href={pick.researchHref}>
        View Research <span aria-hidden="true">→</span>
      </Link>
    </section>
  );
}

/* ---------- Trivia ---------- */

export function TriviaCard({
  trivia,
  onAnswer,
}: {
  trivia: Trivia | null;
  onAnswer?: (id: string, choice: number) => Promise<Trivia>;
}) {
  const [state, setState] = useState(trivia);
  const [pending, setPending] = useState<number | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => setState(trivia), [trivia]);
  if (!state || state.choices.length !== 4) return null;
  const done = state.answered;
  const expired = !!state.closesAt && !(Date.parse(state.closesAt) > Date.now());
  const closes = state.closesAt ? etTime(state.closesAt) : null;
  const answer = async (choice: number) => {
    if (!onAnswer || done || expired || pending !== null) return;
    setPending(choice);
    setError(false);
    try {
      setState(await onAnswer(state.id, choice));
    } catch {
      setError(true);
    } finally {
      setPending(null);
    }
  };
  return (
    <section className="zd-card zd-trivia" aria-labelledby="zd-trivia-title">
      <div className="zd-card-top">
        <h2 id="zd-trivia-title">Sports Trivia</h2>
        {closes && !done && <small className="zd-meta">Closes {closes}</small>}
      </div>
      <p className="zd-prompt">{state.prompt}</p>
      <div className="zd-choices" role="group" aria-label="Answers">
        {state.choices.map((c, i) => (
          <button
            key={i}
            type="button"
            disabled={!!done || expired || pending !== null || !onAnswer}
            aria-pressed={done ? done.choice === i : pending === i}
            data-answer={done && done.correct === i ? true : undefined}
            onClick={() => void answer(i)}
          >
            <span aria-hidden="true">{"ABCD"[i]}</span> {c}
          </button>
        ))}
      </div>
      {error && (
        <p className="zd-error" role="alert">
          Your answer didn&rsquo;t save. Refresh before trying again.
        </p>
      )}
      {done && (
        <div className="zd-reveal" role="status">
          <p>
            Your answer: <b>{state.choices[done.choice]}</b>
            {" · "}Answer: <b>{state.choices[done.correct]}</b>
          </p>
          <p>{done.explanation}</p>
          {done.source && (done.source.href ? (
            <a href={done.source.href} target="_blank" rel="noopener noreferrer">
              Source: {done.source.label}
            </a>
          ) : <span>Source: {done.source.label}</span>)}
        </div>
      )}
    </section>
  );
}

/* ---------- This or That ---------- */

export function ThisOrThatCard({
  poll,
  onVote,
  now = Date.now(),
}: {
  poll: ThisOrThat | null;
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
  const reveal = !!counts && !!state.mine;
  const closes = etTime(state.closesAt);
  const vote = async (option: string) => {
    if (!canVote || pending) return;
    setPending(option);
    setError(false);
    try {
      setState(await onVote!(state.id, option));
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
        <h2 id="zd-tot-title">This or That</h2>
        <small className="zd-meta">
          {state.status === "canceled"
            ? "Canceled"
            : closed
              ? "Closed"
              : closes
                ? `Closes ${closes}`
                : null}
        </small>
      </div>
      <p className="zd-prompt">{state.prompt}</p>
      <div className="zd-tot-options" role="group" aria-label="Choices">
        {state.options.map((o) => {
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
              onClick={() => void vote(o.id)}
            >
              <span className="zd-initials" aria-hidden="true">
                {initials(o.name)}
              </span>
              <span className="zd-tot-name">
                <b>{o.name}</b>
                {o.detail && <small>{o.detail}</small>}
                {o.note && <small className="zd-note">{o.note}</small>}
              </span>
              {pct !== null && (
                <span className="zd-tot-pct">
                  {pct}%
                  <i
                    className="zd-bar"
                    aria-hidden="true"
                    style={{ ["--zd-pct" as string]: `${pct}%` }}
                  />
                </span>
              )}
            </button>
          );
        })}
      </div>
      {error && (
        <p className="zd-error" role="alert">
          Your vote didn&rsquo;t save. Refresh before trying again.
        </p>
      )}
      <p className="zd-meta zd-tot-foot" role="status">
        {state.status === "canceled"
          ? "This matchup was canceled, so the poll is closed."
          : unavailable && !closed
            ? "A player in this poll was reported unavailable, so voting is closed."
            : reveal
              ? total === 0
                ? "No votes yet."
                : `${total.toLocaleString("en-US")} ${total === 1 ? "vote" : "votes"}${tie ? " · tied" : ""}${state.mine ? " · your pick is marked" : ""}`
              : canVote
                ? "Vote to see how members split."
                : closed
                  ? "Voting is closed."
                  : null}
        {reveal && state.result ? ` · Result: ${state.result}` : ""}
      </p>
    </section>
  );
}

