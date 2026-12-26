"use client";

import { gameHubPath } from "@/lib/game-hub-path";
import Link from "next/link";
import { useMemo, useState } from "react";
import { collegeMarketCoverage, collegeMarketWatch } from "@/lib/college-market-watch";
import type { SportPage } from "@/lib/sport-contract";
import "./college-market-watch.css";

const eastern = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const signed = (value: number) => (value > 0 ? `+${value}` : String(value));

export default function CollegeMarketWatch({
  page,
  now,
}: {
  page: SportPage;
  now: number;
}) {
  const games = useMemo(() => collegeMarketWatch(page, now), [page, now]);
  const coverage = useMemo(() => collegeMarketCoverage(page, now), [page, now]);
  const [expanded, setExpanded] = useState(false);
  if (!coverage) return null;
  return (
    <section className="college-watch" aria-labelledby="college-watch-title">
      <header>
        <h2 id="college-watch-title">Men’s college basketball market watch</h2>
        <p>
          FanDuel moneylines, spreads and game totals for upcoming games. These
          are sportsbook prices, not Vegas Quant picks or projections.
        </p>
        <p className="tabular-nums">
          {coverage.current} of {coverage.eligible} eligible upcoming games in the loaded schedule have
          a current paired FanDuel market. Moneyline {coverage.moneyline} · Spread {coverage.spread} ·
          Total {coverage.total}. {coverage.olderOnly > 0 && `${coverage.olderOnly} older-only.`}
        </p>
      </header>
      {!games.length ? (
        <p role="status">
          {/* On the tabbed desk the schedule is on another tab, so don't point "below". */}
          {coverage.eligible === 0
            ? "No eligible upcoming games in the loaded schedule."
            : "No usable paired FanDuel prices in the loaded data. This does not establish whether the book has posted lines."}
        </p>
      ) : (
        <ul className="college-watch-games">
          {games
            .slice(0, expanded ? games.length : 6)
            .map(({ game, moneyline, spread, total }) => (
              <li key={game.id}>
                <Link
                  className="college-watch-link"
                  href={gameHubPath("ncaab", game.slug)}
                  prefetch={false}
                >
                  <b>
                    {game.away.short_name || game.away.name}
                    {game.neutral_site === true ? " vs. " : " at "}
                    {game.home.short_name || game.home.name}
                  </b>
                  <span>
                    {eastern.format(new Date(game.start_time))} ET · Game Hub
                  </span>
                </Link>
                <dl>
                  {(["Moneyline", "Spread"] as const).map((label) => {
                    const pair = label === "Moneyline" ? moneyline : spread;
                    return (
                      <div key={label}>
                        <dt>{label}</dt>
                        {pair ? (
                          <dd>
                            <span>
                              {game.away.abbreviation ||
                                game.away.short_name ||
                                game.away.name}{" "}
                              {label === "Spread" && pair.away.line !== null
                                ? `${signed(pair.away.line)} (${signed(pair.away.odds)})`
                                : signed(pair.away.odds)}
                            </span>
                            <span>
                              {game.home.abbreviation ||
                                game.home.short_name ||
                                game.home.name}{" "}
                              {label === "Spread" && pair.home.line !== null
                                ? `${signed(pair.home.line)} (${signed(pair.home.odds)})`
                                : signed(pair.home.odds)}
                            </span>
                            <small>
                              {pair.current
                                ? "Quoted"
                                : "Older snapshot · refresh needed"}{" "}
                              <time dateTime={pair.observedAt}>
                                {eastern.format(new Date(pair.observedAt))} ET
                              </time>
                            </small>
                          </dd>
                        ) : (
                          <dd>Unavailable</dd>
                        )}
                      </div>
                    );
                  })}
                  <div>
                    <dt>Total</dt>
                    {total ? (
                      <dd>
                        <span>
                          O {total.over.line} ({signed(total.over.odds)})
                        </span>
                        <span>
                          U {total.under.line} ({signed(total.under.odds)})
                        </span>
                        <small>
                          {total.current
                            ? "Quoted"
                            : "Older snapshot · refresh needed"}{" "}
                          <time dateTime={total.observedAt}>
                            {eastern.format(new Date(total.observedAt))} ET
                          </time>
                        </small>
                      </dd>
                    ) : (
                      <dd>Unavailable</dd>
                    )}
                  </div>
                </dl>
              </li>
            ))}
        </ul>
      )}
      {games.length > 6 && (
        <button
          type="button"
          className="vq-btn ghost"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? "Show fewer games"
            : `Show all ${games.length} quoted games`}
        </button>
      )}
    </section>
  );
}

