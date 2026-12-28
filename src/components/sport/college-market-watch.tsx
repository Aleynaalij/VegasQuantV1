"use client";

import { gameHubPath } from "@/lib/game-hub-path";
import Link from "next/link";
import { useMemo, useState } from "react";
import { collegeMarketCoverage, collegeMarketWatch } from "@/lib/college-market-watch";
import type { SportPage } from "@/lib/sport-contract";
import TeamBadge from "@/components/team-badge";
import "./college-market-watch.css";

const eastern = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const signed = (value: number) => (value > 0 ? `+${value}` : String(value));

type Quote = { current: boolean; observedAt: string } | null;

/**
 * When each price was seen. One line when every quoted market shares a time and is current;
 * otherwise one line per market, so an older snapshot is never passed off as current.
 */
function Quoted({ markets }: { markets: [string, Quote][] }) {
  const quoted = markets.filter((m): m is [string, NonNullable<Quote>] => m[1] !== null);
  if (!quoted.length) return null;
  const same =
    quoted.every(([, q]) => q.current) &&
    new Set(quoted.map(([, q]) => q.observedAt)).size === 1;
  const when = (iso: string) => (
    <time dateTime={iso}>{eastern.format(new Date(iso))} ET</time>
  );
  return same ? (
    <small className="college-watch-quoted">Quoted {when(quoted[0][1].observedAt)}</small>
  ) : (
    <ul className="college-watch-quoted">
      {quoted.map(([label, q]) => (
        <li key={label}>
          {label}: {q.current ? "Quoted" : "Older snapshot · refresh needed"} {when(q.observedAt)}
        </li>
      ))}
    </ul>
  );
}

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
                {/* One row per team, Spread · Total · Moneyline across (Elo's NCAAB brief). */}
                <table className="college-watch-matrix">
                  <caption className="sr-only">
                    FanDuel spread, total and moneyline for{" "}
                    {game.away.short_name || game.away.name} and{" "}
                    {game.home.short_name || game.home.name}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">
                        <span className="sr-only">Team</span>
                      </th>
                      <th scope="col">Spread</th>
                      <th scope="col">Total</th>
                      <th scope="col">
                        <span aria-hidden="true">ML</span>
                        <span className="sr-only">Moneyline</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(["away", "home"] as const).map((side) => {
                      const team = game[side];
                      const sp = spread?.[side];
                      const ml = moneyline?.[side];
                      const tot = total?.[side === "away" ? "over" : "under"];
                      return (
                        <tr key={side}>
                          <th scope="row">
                            <span className="college-watch-team">
                            <TeamBadge
                              name={team.name}
                              abbr={team.abbreviation}
                              sport="ncaab"
                              espnId={/^\d+$/.test(team.provider_id) ? team.provider_id : null}
                              size={24}
                            />
                            <span>
                              {team.abbreviation || team.short_name || team.name}
                            </span>
                            </span>
                          </th>
                          <td>
                            {sp ? (
                              <>
                                <b>{sp.line !== null ? signed(sp.line) : "—"}</b>
                                <small>{signed(sp.odds)}</small>
                              </>
                            ) : (
                              <span aria-label="Unavailable">—</span>
                            )}
                          </td>
                          <td>
                            {tot ? (
                              <>
                                <b>
                                  {side === "away" ? "O" : "U"} {tot.line}
                                </b>
                                <small>{signed(tot.odds)}</small>
                              </>
                            ) : (
                              <span aria-label="Unavailable">—</span>
                            )}
                          </td>
                          <td>
                            {ml ? (
                              <b>{signed(ml.odds)}</b>
                            ) : (
                              <span aria-label="Unavailable">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <Quoted
                  markets={[
                    ["Spread", spread],
                    ["Total", total],
                    ["Moneyline", moneyline],
                  ]}
                />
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

