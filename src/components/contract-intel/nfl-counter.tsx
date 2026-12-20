import type { CounterInput } from "@/lib/nfl-counter";
import { counter, type Reading } from "@/lib/nfl-counter";
import type { CreditBox } from "@/lib/nfl-credit";
import { useEffect, useState } from "react";

// Carry only public box scores across client navigation. No registry or
// viewer data is cached, and the desk uses the existing public Game Room route.
const recent = new Map<string, CreditBox>();
export function deskTotal(b: CounterInput, now: number, box?: CreditBox) {
  return (
    counter(
      b,
      box ?? recent.get([b.event, b.athlete, b.metric].join("/")),
      undefined,
      now,
      true,
    ).current ?? b.value
  );
}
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
  children,
}: {
  baseline: CounterInput;
  box?: CreditBox;
  delayed?: boolean;
  desk?: boolean;
  children?: (
    value: number,
    status: string,
    details: React.ReactNode,
  ) => React.ReactNode;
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
            box ?? (desk ? recent.get(cacheKey) : undefined),
            old,
            time,
            delayed || (desk && !box),
          ).last,
      );
    };
    tick();
    const timer = setInterval(tick, 15000);
    return () => clearInterval(timer);
  }, [b, box, delayed, desk, cacheKey]);
  const { current, credit, last, stale } = counter(b, box, prior, now, delayed);
  const status = b.final
    ? "NFL final"
    : last
      ? last.phase === "post"
        ? "Provisional final"
        : stale
          ? "Delayed"
          : "Live · ESPN"
      : now < b.start
        ? "Pregame"
        : "Through W" + b.throughWeek;
  const details = (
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
        {current !== null && (
          <p>
            Week {b.week} credited · {credit}
          </p>
        )}
        {current === null && now >= b.start && <p>Game credit unavailable</p>}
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
    </>
  );
  const value = current ?? b.value;
  if (children) return children(value, status, details);
  return (
    <>
      <progress
        aria-label="Season progress"
        value={Math.min(b.threshold, Math.max(0, value))}
        max={b.threshold}
      />
      <b>
        {value} of {b.threshold} ·{" "}
        {value >= b.threshold
          ? "Stat target reached"
          : b.threshold - value + " remaining"}
      </b>
      {details}
      <small>Payment unconfirmed.</small>
    </>
  );
}
