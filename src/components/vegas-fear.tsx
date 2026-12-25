"use client";

import { useEffect, useState } from "react";
import MembersOnly from "./members-only";
import { ChevronsUpDown, RefreshCw } from "lucide-react";
import SportIcon from "./sport-icon";
import { useRouter, useSearchParams } from "next/navigation";
import { Shell } from "./ui";
import { onUserChange } from "@/lib/auth-user";
import {
  fearAccess,
  fearDetail,
  fearSchedule,
  supportedFearSport,
} from "@/lib/vegas-fear-reader";
import {
  bookWindowMinutes,
  pressureActivity,
  fearSports,
  historyHours,
  marketKeys,
  markets,
  quoteAgeMinutes,
  type FearQuote,
} from "@/lib/vegas-fear";
import "@/app/vegas-fear/fear.css";

const dates = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
const when = (time: number) => dates.format(time) + " ET";
// Game start times read like a schedule; observation stamps above keep their seconds.
const kickoffs = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const kickoff = (time: number) => kickoffs.format(time) + " ET";
const price = (value: number) => (value > 0 ? "+" + value : String(value));
const selection = (q: FearQuote) =>
  [q.player, q.selection].filter(Boolean).join(" · ");
const names = {
  nfl: "NFL",
  nba: "NBA",
  nhl: "NHL",
  ncaab: "College basketball",
};

type Data = Awaited<ReturnType<typeof fearSchedule>> & {
  access: Awaited<ReturnType<typeof fearAccess>>;
  detail: Awaited<ReturnType<typeof fearDetail>> | null;
};

function Quote({ label, quote }: { label: string; quote: FearQuote }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        {quote.line === null ? "" : `Line ${quote.line} · `}
        {price(quote.odds)}
      </dd>
      <dd>Observed {when(quote.observed)}</dd>
      <dd>Received {when(quote.received)}</dd>
      <dd>
        <a href={quote.source} target="_blank" rel="noreferrer">
          {quote.provider} source ↗
        </a>
      </dd>
    </div>
  );
}

function ObservationAge({ latest }: { latest: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 1000);
    return () => clearInterval(tick);
  }, []);
  const age = Math.max(0, Math.floor((now - latest) / 1000));
  return (
    <>
      {age < 60
        ? age + "s ago"
        : age < 3600
          ? Math.floor(age / 60) + "m ago"
          : Math.floor(age / 3600) + "h ago"}
    </>
  );
}

export default function VegasFear() {
  const params = useSearchParams(),
    router = useRouter();
  const sport =
    fearSports.find((value) => value === params.get("sport")) || "nfl";
  const eventId = params.get("event") || "",
    market = params.get("market") || "";
  const request = JSON.stringify([sport, eventId]);
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(0);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{
    request: string;
    data?: Data;
    error?: boolean;
  } | null>(null);
  const data = result?.request === request ? result.data : undefined;
  const error = result?.request === request && result.error;

  useEffect(() => {
    let live = true,
      generation = 0;
    let activeRead: AbortController | undefined;
    let pending = false;
    async function load(quiet = false) {
      if (quiet && (pending || document.hidden)) return;
      pending = true;
      setBusy(true);
      const ticket = ++generation;
      activeRead?.abort();
      const controller = new AbortController();
      activeRead = controller;
      if (!quiet) {
        setResult(null);
        setChecked(0);
      }
      try {
        if (!supportedFearSport(sport)) return;
        const now = Date.now();
        const [access, schedule] = await Promise.all([
          fearAccess(),
          fearSchedule(sport, now),
        ]);
        if (!live || ticket !== generation) return;
        const event = schedule.events.find(
          (candidate) => candidate.id === eventId,
        );
        const detail =
          (access === "allowed" || access === "tester") && event && !event.tbd
            ? await fearDetail(
                event,
                now,
                undefined,
                controller.signal,
                access === "tester",
              )
            : null;
        if (live && ticket === generation) {
          setNow(Date.now());
          setChecked(Date.now());
          setResult({ request, data: { ...schedule, access, detail } });
        }
      } catch {
        if (live && ticket === generation) setResult({ request, error: true });
      } finally {
        if (live && ticket === generation) {
          pending = false;
          setBusy(false);
        }
      }
    }
    void load();
    const poll = () => {
      if (supportedFearSport(sport)) void load(true);
    };
    const timer = setInterval(poll, 15000);
    const clock = setInterval(() => {
      if (!document.hidden) setNow(Date.now());
    }, 15000);
    document.addEventListener("visibilitychange", poll);
    const stop = onUserChange(() => {
      void load();
    });
    return () => {
      live = false;
      clearInterval(timer);
      clearInterval(clock);
      document.removeEventListener("visibilitychange", poll);
      activeRead?.abort();
      stop();
    };
  }, [sport, eventId, request, retry]);

  const event = data?.events.find((item) => item.id === eventId);
  const detail = data?.detail;
  const incompleteMarket = detail?.marketTruncated || detail?.marketError;
  const tapes =
    detail?.evidence.tapes.filter(
      (t) => !market || t.latest.market === market,
    ) || [];
  const dispersion =
    detail?.evidence.dispersion.filter(
      (d) => !market || d.low.market === market,
    ) || [];
  const update = (field: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(field, value);
    else next.delete(field);
    if (field === "sport") {
      next.delete("event");
      next.delete("market");
    }
    router.push(`/vegas-fear?${next}`);
  };

  const active =
    tapes.length > 0 &&
    !!detail &&
    !detail.evidence.ambiguous &&
    !!event &&
    Date.parse(event.start) > now;
  const activity = pressureActivity(
    active ? tapes : [],
    event?.home ?? "",
    now,
    !!incompleteMarket,
  );
  const tracked = [
    ...new Set(
      tapes
        .filter(
          (t) => !t.stale && now - t.latest.observed <= quoteAgeMinutes * 60000,
        )
        .map((t) => t.latest.book),
    ),
  ];
  const unit =
    (
      {
        player_rebounds: "REB",
        player_assists: "AST",
        player_threes: "3PM",
        player_points_rebounds_assists: "PRA",
      } as Record<string, string>
    )[activity.unit] ?? "PTS";
  // Guests never load observations, so the live counters and the refresh control only showed
  // dashes and a button that did nothing for them (audit, Dec 25).
  // A reload clears data for a moment; keep the last known access so a guest's controls don't
  // flash back in between.
  const [lastAccess, setLastAccess] = useState<Data["access"] | undefined>();
  useEffect(() => {
    if (data) setLastAccess(data.access);
  }, [data]);
  const access = data?.access ?? lastAccess;
  const guest = !!access && access !== "allowed" && access !== "tester";
  const status = !supportedFearSport(sport)
    ? "Unavailable"
    : error
      ? "Offline"
      : !data
        ? "Connecting"
        : !detail
          ? "Schedule"
          : !active
            ? "Awaiting history"
            : incompleteMarket
              ? "Partial feed"
              : activity.moves.length
                ? "Active"
                : "Monitoring";
  return (
    <Shell active="intelligence">
      <div className="fear-page">
        <header className="fear-hero">
          <p className="fear-kicker">
            Vegas Fear • Real-time line steam &amp; pressure
          </p>
          <div className="fear-grid-wave" aria-hidden="true">
            <svg viewBox="0 0 320 112" preserveAspectRatio="none">
              <path
                d="M0 91 Q24 90 42 72 T92 74 T148 56 T204 49 T257 36 T320 14"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
              />
            </svg>
          </div>
          <h1>Market pressure</h1>
          <span className="fear-pulse" data-moving={activity.moves.length > 0}>
            {status}
            {active &&
              ` • ${activity.moves.length} selection change${activity.moves.length === 1 ? "" : "s"}`}
          </span>
          <p>
            Compare collected prices and line changes for upcoming games. Every
            observation keeps its book, source and timestamp.
          </p>
          {guest ? null : (
          <dl className="fear-stats">
            <div>
              <dt>Steam alerts</dt>
              <dd>
                {active && !incompleteMarket ? activity.signals.size : "—"}
              </dd>
            </div>
            <div>
              <dt>Avg shift</dt>
              <dd>
                {activity.average == null ? (
                  "—"
                ) : (
                  <>
                    {activity.average > 0 ? "+" : ""}
                    {activity.average.toFixed(2)} <small>{unit}</small>
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt>Books tracked</dt>
              <dd>{active ? activity.books : "—"}</dd>
            </div>
            <div>
              <dt>Updated</dt>
              <dd title={activity.latest ? when(activity.latest) : undefined}>
                {activity.latest ? (
                  <ObservationAge latest={activity.latest} />
                ) : (
                  "—"
                )}
              </dd>
            </div>
          </dl>
          )}
        </header>
        <section
          className="fear-panel fear-controls"
          aria-label="Market pressure filters"
        >
          <label>
            <span id="fear-sport-label">Sport</span>
            <SportIcon sport={sport} className="fear-ball" />
            <select
              aria-labelledby="fear-sport-label"
              value={sport}
              onChange={(e) => update("sport", e.target.value)}
            >
              {fearSports.map((value) => (
                <option key={value} value={value}>
                  {names[value]}
                  {value === sport && data
                    ? ` · ${data.events.length}${data.truncated ? "+" : ""} upcoming`
                    : ""}
                </option>
              ))}
            </select>
            <ChevronsUpDown size={16} aria-hidden="true" />
          </label>
          {supportedFearSport(sport) && (
            <>
              <label>
                <span id="fear-event-label">
                  Event<span aria-hidden="true"> / Matchup</span>
                </span>
                <select
                  aria-labelledby="fear-event-label"
                  value={eventId}
                  onChange={(e) => update("event", e.target.value)}
                >
                  <option value="">Select an event</option>
                  {eventId && !event && (
                    <option value={eventId}>Selected event</option>
                  )}
                  {data?.events.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.away} at {item.home} ·{" "}
                      {item.tbd ? "Time TBD" : kickoff(Date.parse(item.start))}
                    </option>
                  ))}
                </select>
                <ChevronsUpDown size={16} aria-hidden="true" />
              </label>
              <label>
                <span id="fear-market-label">
                  Market
                  {active && (
                    <small aria-hidden="true" className="fear-coverage">
                      {activity.books} recent{" "}
                      {activity.books === 1 ? "book" : "books"}
                    </small>
                  )}
                </span>
                <select
                  aria-labelledby="fear-market-label"
                  value={market}
                  onChange={(e) => update("market", e.target.value)}
                >
                  <option value="">
                    All supported markets
                    {!market && tracked.length
                      ? ` · ${tracked.length} books`
                      : ""}
                  </option>
                  {marketKeys(sport).map((value) => (
                    <option key={value} value={value}>
                      {markets[value]}
                      {market === value && tracked.length
                        ? ` · ${tracked.join(", ")}`
                        : ""}
                    </option>
                  ))}
                  {market && !marketKeys(sport).includes(market) && (
                    <option value={market}>Unavailable market</option>
                  )}
                </select>
                <ChevronsUpDown size={16} aria-hidden="true" />
              </label>
              {guest ? null : (
              <button
                type="button"
                onClick={() => setRetry((x) => x + 1)}
                disabled={busy || (!data && !error)}
                aria-busy={busy}
              >
                <span>
                  <RefreshCw size={17} aria-hidden="true" />
                  {error ? "Retry" : "Refresh Live Sources"}
                </span>
                <small>
                  Auto-refresh 15s
                  {checked && data
                    ? " • Last refresh " +
                      new Date(checked).toLocaleTimeString("en-US", {
                        timeZone: "America/New_York",
                      }) +
                      " ET"
                    : ""}
                </small>
              </button>
              )}
            </>
          )}
        </section>
        {!supportedFearSport(sport) && (
          <p className="fear-panel">
            Market pressure isn&rsquo;t tracked for {names[sport]} yet.
          </p>
        )}
        {supportedFearSport(sport) && !data && !error && (
          <p className="fear-panel" role="status">
            Checking schedule and access…
          </p>
        )}
        {error && (
          <p className="fear-panel" role="alert">
            Schedule or access could not be checked. Retry to load the view.
          </p>
        )}
        {data && (
          <>
            {data.truncated && (
              <p className="fear-panel">
                Schedule results reached the display limit. Additional games may
                be available later.
              </p>
            )}
            {!data.events.length && (
              <p className="fear-panel">
                No upcoming events returned for this sport.
              </p>
            )}
            {eventId && !event && (
              <p className="fear-panel">
                This event is outside the loaded schedule.
              </p>
            )}
            {data.access !== "allowed" && data.access !== "tester" && (
              <MembersOnly title="Market observations">
                How this game&rsquo;s prices moved, observation by observation.
              </MembersOnly>
            )}
            {event?.tbd && (
              <p className="fear-panel">
                Market history is unavailable until the event time is confirmed.
              </p>
            )}
          </>
        )}
        {supportedFearSport(sport) &&
          data &&
          (data.access === "allowed" || data.access === "tester") && (
            <section
              className="fear-panel fear-feed"
              aria-label="Active pressure alerts"
            >
              <h2>🔥 Active pressure alerts ({names[sport]})</h2>
              {incompleteMarket && (
                <p>Partial history. Steam alerts are withheld.</p>
              )}
              {!activity.moves.length ? (
                <p role="status">
                  {!event
                    ? "Listening for market steam… Select an event to view book changes."
                    : !active
                      ? "Waiting for verified market history."
                      : "No recent changes for this selection. Listening for market steam…"}
                </p>
              ) : (
                <div className="fear-scroll">
                  {activity.moves.map(({ to, from, points, shift, group }) => {
                    const values = shift
                      ? points.map((p) => p.line!)
                      : points
                          .filter((p) => p.line === to.line)
                          .map((p) => p.odds);
                    const low = Math.min(...values),
                      range = Math.max(...values) - low;
                    return (
                      <details key={group + to.book}>
                        <summary>
                          <span>
                            {event?.away} @ {event?.home} · {markets[to.market]}
                            <strong>
                              {to.book} · {selection(to)}{" "}
                              {shift ? `${from.line} → ${to.line}` : to.line}
                            </strong>
                          </span>
                          <svg viewBox="0 0 100 32" aria-hidden="true">
                            <path
                              d="M0 16 H100"
                              stroke="currentColor"
                              strokeDasharray="3 3"
                              opacity=".35"
                            />
                            <polyline
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              points={values
                                .map(
                                  (v, i) =>
                                    `${(i * 100) / (values.length - 1)},${29 - (26 * (v - low)) / range}`,
                                )
                                .join(" ")}
                            />
                          </svg>
                          <span>
                            <strong>
                              {shift ? (
                                <>
                                  {shift > 0 ? "+" : ""}
                                  {Number(shift.toFixed(3))} line
                                </>
                              ) : null}
                              {(!shift || from.odds !== to.odds) && (
                                <span className="fear-price">
                                  {price(from.odds)} → {price(to.odds)}
                                </span>
                              )}
                            </strong>
                            {activity.signals.has(group) ? "Steam · " : ""}
                            {new Date(to.observed).toLocaleTimeString("en-US", {
                              timeZone: "America/New_York",
                            })}{" "}
                            ET
                          </span>
                        </summary>
                        <dl>
                          <Quote label="Previous" quote={from} />
                          <Quote label="Changed" quote={to} />
                        </dl>
                      </details>
                    );
                  })}
                </div>
              )}
              <details className="fear-method">
                <summary>How activity is counted</summary>
                <p>
                  Selected event and market, last 30 minutes by source time.
                  Each selection shows its latest change per book. Steam
                  requires two books moving the same selection’s line in the
                  same direction within 15 minutes. The average uses one line
                  change per book, market and player, with spreads shown from
                  the home side. Mixed markets and price-only moves have no
                  combined line average. Updated shows the newest observation
                  age.
                </p>
              </details>
            </section>
          )}
        {event && detail && (
          <>
            <section className="fear-panel" aria-labelledby="fear-tape">
              <h2 id="fear-tape">
                {event.away} at {event.home}
              </h2>
              <p>
                Full game · Up to {historyHours} hours requested · Fetch started{" "}
                {when(detail.fetchedAt)}
              </p>
              <p>
                Loaded {detail.marketCoverage.rows} snapshots across{" "}
                {detail.marketCoverage.markets} markets and{" "}
                {detail.marketCoverage.books} books.
                {detail.marketCoverage.earliest !== null &&
                detail.marketCoverage.latest !== null
                  ? ` Observed ${when(detail.marketCoverage.earliest)} to ${when(detail.marketCoverage.latest)}.`
                  : " No usable observation timestamps in the loaded window."}
              </p>
              <p>
                First observed means the earliest eligible quote in the loaded
                subset. Markets and books may have gaps.
              </p>
              {detail.marketError && (
                <p role="alert">
                  Quote source unavailable. Any shown comparisons use only
                  successfully loaded pages. Refresh sources to retry.
                </p>
              )}
              {detail.marketTruncated && (
                <p>
                  Quote history reached the query limit. Earlier observations or
                  markets may be missing. Movement uses only the loaded subset.
                </p>
              )}
              {detail.evidence.excluded > 0 && (
                <p>
                  {detail.evidence.excluded} snapshots excluded for missing,
                  conflicting or invalid evidence.
                </p>
              )}
              {detail.evidence.ambiguous && (
                <p>
                  Multiple provider event identities were found. Comparisons are
                  unavailable.
                </p>
              )}
              {!tapes.length && !detail.marketError && (
                <p>
                  {incompleteMarket
                    ? "Movement unavailable in the loaded subset for this selection."
                    : "Movement unavailable. No eligible quote history for this selection."}
                </p>
              )}
              <div className="fear-grid">
                {tapes.map(({ first, latest, observations, stale }) => (
                  <article
                    className="fear-quote"
                    key={JSON.stringify([
                      latest.provider,
                      latest.book,
                      latest.market,
                      latest.selection,
                      latest.player,
                    ])}
                  >
                    <p className="fear-kicker">
                      {latest.book} · {markets[latest.market]}
                    </p>
                    <h3>{selection(latest)}</h3>
                    <p>
                      {stale ? "Older snapshot" : "Recent at fetch"} ·{" "}
                      {observations} observation{observations === 1 ? "" : "s"}
                    </p>
                    <dl>
                      <Quote
                        label={
                          incompleteMarket
                            ? "First observed in loaded subset"
                            : "First observed"
                        }
                        quote={first}
                      />
                      {observations > 1 && (
                        <Quote label="Latest observed" quote={latest} />
                      )}
                    </dl>
                    {observations < 2 ? (
                      <p>
                        Movement unavailable. A second observation is needed.
                      </p>
                    ) : (
                      <p>
                        {Math.round((latest.observed - first.observed) / 1000)}{" "}
                        seconds between observations.{" "}
                        {first.line !== latest.line
                          ? `Line moved from ${first.line} to ${latest.line}. Price comparison unavailable across thresholds.`
                          : `Same threshold price from ${price(first.odds)} to ${price(latest.odds)}.`}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            </section>
            <section className="fear-panel">
              <h2>Comparable book prices</h2>
              <p>
                Same event, market, selection and threshold. Quotes must be
                within {quoteAgeMinutes} minutes of the fetch and{" "}
                {bookWindowMinutes} minutes of the newest quote.
              </p>
              {detail.marketTruncated ? (
                <p>Dispersion unavailable with truncated book coverage.</p>
              ) : detail.marketError ? (
                <p>Dispersion unavailable with incomplete quote coverage.</p>
              ) : dispersion.length ? (
                <ul>
                  {dispersion.map(({ quotes, low, high }) => (
                    <li
                      key={JSON.stringify([
                        low.market,
                        low.selection,
                        low.player,
                        low.line,
                      ])}
                    >
                      {markets[low.market]} · {selection(low)}
                      {low.line === null ? "" : ` · ${low.line}`} ·{" "}
                      {quotes.length} books · {price(low.odds)} to{" "}
                      {price(high.odds)}
                      <ul>
                        {quotes.map((q) => (
                          <li key={q.book}>
                            {q.book} {price(q.odds)} · {when(q.observed)}
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>
                  Dispersion unavailable. At least two comparable current books
                  are needed.
                </p>
              )}
            </section>
            <section className="fear-panel">
              <h2>Reported availability</h2>
              <p>
                Exact event reports with source dates. Coverage is partial and
                may be older. Lineup and weather comparisons are unavailable.
              </p>
              {detail.contextError && (
                <p role="alert">
                  Availability source could not load. Refresh sources to retry.
                </p>
              )}
              {detail.contextTruncated && (
                <p>Report results reached the query limit.</p>
              )}
              {!detail.reports.length && !detail.contextError && (
                <p>No dated injury reports returned.</p>
              )}
              <ul>
                {detail.reports.map((report) => (
                  <li key={JSON.stringify([report.team, report.player])}>
                    {report.player} · {report.team} · Reported {report.status} ·{" "}
                    {when(report.observed)} ·{" "}
                    <a href={report.source} target="_blank" rel="noreferrer">
                      Source ↗
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </Shell>
  );
}
