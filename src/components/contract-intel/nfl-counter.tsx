import type { CounterInput } from "@/lib/nfl-counter";
import { counter, type Reading } from "@/lib/nfl-counter";
import type { CreditBox } from "@/lib/nfl-credit";
import { useEffect, useState } from "react";

// Carry only public box scores across client navigation. No registry or
// viewer data is cached, and the desk makes no extra provider requests.
const recent = new Map<string, CreditBox>();
const stamp = (at: number) =>
  new Date(at).toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  }) + " ET";

export function Counter({
  baseline: b,
  box,
  delayed = false,
  desk = false,
}: {
  baseline: CounterInput;
  box?: CreditBox;
  delayed?: boolean;
  desk?: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  const cacheKey = [b.event, b.athlete, b.metric].join("/");
  const [prior, setPrior] = useState<Reading | undefined>(
    () => counter(b, recent.get(cacheKey), undefined, now, true).last,
  );
  useEffect(() => {
    const previous = recent.get(cacheKey);
    const time = Date.now();
    if (
      !desk &&
      box &&
      box.observed > (previous?.observed ?? 0) &&
      counter(b, box, counter(b, previous, undefined, time).last, time).last
        ?.observed === box.observed
    ) {
      recent.set(cacheKey, box);
      if (recent.size > 256) recent.delete(recent.keys().next().value!);
    }
    const tick = () => {
      const time = Date.now();
      setNow(time);
      setPrior(
        (old) =>
          counter(
            b,
            desk ? recent.get(cacheKey) : box,
            old,
            time,
            delayed || desk,
          ).last,
      );
    };
    tick();
    const timer = setInterval(tick, 15000);
    return () => clearInterval(timer);
  }, [b, box, delayed, desk, cacheKey]);
  const { current, credit, remaining, last, stale } = counter(
    b,
    box,
    prior,
    now,
    delayed,
  );
  return (
    <>
      {b.kind !== "reported" && (
        <>
          <p>
            {b.compensation === "bonus" ? "Bonus" : "Future salary escalator"} ·{" "}
            {b.basis} ·{" "}
            {b.amount === null
              ? "Undisclosed"
              : "$" + b.amount.toLocaleString("en-US")}
          </p>
          <p>{b.qualifier}</p>
        </>
      )}
      {b.availability && (
        <a href={b.availability.source}>
          {b.availability.status} · {stamp(Date.parse(b.availability.at))}
        </a>
      )}
      <a href={b.source}>
        NFL through Week {b.throughWeek} · {b.value} · {stamp(b.before)}
      </a>
      <div aria-live="polite">
        {current !== null && remaining !== null ? (
          <>
            <progress
              aria-label="Season progress"
              value={Math.max(0, current)}
              max={b.threshold}
            />
            <b>
              {current} of {b.threshold} ·{" "}
              {remaining === 0
                ? "Stat target reached"
                : remaining + " remaining"}
            </b>
            <p>
              Week {b.week} credited · {credit}
            </p>
          </>
        ) : (
          <p>
            Pregame baseline · {Math.max(0, b.threshold - b.value)} remaining ·
            {now < b.start ? "Awaiting kickoff" : "Game credit unavailable"}
          </p>
        )}
        {last && (
          <small>
            {stale ? "Delayed · " : ""}Provisional ESPN box score ·{" "}
            {stamp(last.observed)}
            {last.phase === "post" ? " · Final pending NFL review" : ""}
          </small>
        )}
        {b.final && (
          <a href={b.final.gamebook}>NFL gamebook reconciled · {stamp(b.at)}</a>
        )}
      </div>
      {desk && !b.final && (
        <a href={"/matchups/" + b.slug}>Open Game Room ↗</a>
      )}
      <small>Other conditions may apply. Payment unconfirmed.</small>
    </>
  );
}
