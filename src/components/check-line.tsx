"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { outTonight, tonightAvailability } from "@/lib/nba-availability";
import { nameKey } from "@/lib/nba-research-tab";
import { pointsDefenseContext, threshold } from "@/lib/check-points";
import { nbaWhen } from "@/lib/nba-home";
import type { Slate } from "@/lib/nba-tonight";
import type { PropRow } from "@/lib/nba-props";
import "./research/answer.css";

export default function CheckLine({
  slate,
  rows,
  game,
  now,
}: {
  slate: Slate;
  rows: PropRow[];
  game: string;
  now: number;
}) {
  const params = useSearchParams();
  const selected = params.get("check") ?? "";
  const raw = params.get("threshold") ?? "";
  const update = (k: string, v: string) => {
    const url = new URL(location.href);
    if (v) url.searchParams.set(k, v);
    else url.searchParams.delete(k);
    window.history.replaceState(null, "", url);
  };
  const games = slate.games.filter(
    (g) =>
      (game === "all" || game === g.id) &&
      g.status === "STATUS_SCHEDULED" &&
      !g.tipoff_tbd &&
      Date.parse(g.tipoff) > now,
  );
  const options = games
    .flatMap((g) =>
      slate.lines
        .filter((p) => p.team === g.home_team || p.team === g.away_team)
        .map((p) => ({ p, g, key: g.id + ":" + p.athlete_id })),
    )
    .sort((a, b) => a.p.player.localeCompare(b.p.player));
  const pick = options.find((x) => x.key === selected);
  const line = threshold(raw);
  function answer() {
    if (!pick)
      return (
        <p>
          {selected
            ? "That player or game is no longer available for this slate."
            : !games.length
              ? "No upcoming game in this selection."
              : !options.length
                ? "No recorded player histories."
                : "Choose a player to compare a points threshold."}
        </p>
      );
    const { p, g } = pick;
    const opponent = p.team === g.home_team ? g.away_team : g.home_team;
    const injuries = slate.injuries.get(p.team) ?? [];
    const held =
      outTonight(injuries, p.team).has(nameKey(p.player)) ||
      slate.scratches.get(g.id)?.some((x) => x.team === p.team);
    const mins = held
      ? null
      : tonightAvailability(p, slate.lines, injuries, g.tipoff)?.minutes;
    const quote = rows.find(
      (r) =>
        r.game.id === g.id &&
        r.player.athlete_id === p.athlete_id &&
        r.trend.market === "player_points",
    );
    const fresh =
      quote &&
      !quote.stale &&
      quote.trend.observedAt &&
      Date.parse(quote.trend.observedAt) <= now
        ? quote.trend
        : null;
    const target = line ?? fresh?.line;
    const ctx = slate.check
      ? pointsDefenseContext(
          slate.check.samples.get(p.athlete_id) ?? [],
          slate.check.history,
          opponent,
          g.tipoff,
          target ?? 0,
        )
      : null;
    const split = ctx?.tonight ? ctx.splits[ctx.tonight] : null;
    const rate = ctx?.rate ?? ctx?.baselineRate;
    const projection =
      mins && rate != null ? Number((mins * rate).toFixed(1)) : null;
    return (
      <>
        <b>
          {p.team} vs {opponent} ·{" "}
          {nbaWhen(g.tipoff, {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
          })}{" "}
          ET
        </b>
        <p>
          Last recorded team ·{" "}
          {held
            ? "Rotation hold"
            : mins != null
              ? mins.toFixed(1) + " projected minutes"
              : "Minutes unavailable"}
        </p>
        <div className="vq-compare">
          <div>
            {ctx?.rate != null ? "VQ · matchup estimate" : "Season baseline"}
            <strong>
              {projection == null
                ? "Projection unavailable"
                : projection + " PTS"}
            </strong>
          </div>
          <div>
            FanDuel · full game
            <strong>
              {fresh
                ? fresh.line + " PTS"
                : quote
                  ? "Stale quote"
                  : "No current line"}
            </strong>
            {fresh?.observedAt &&
              new Date(fresh.observedAt).toLocaleString("en-US", {
                timeZone: "America/New_York",
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
              })}
            {fresh ? " ET" : null}
          </div>
        </div>
        {projection != null && (
          <p>
            {fresh && (
              <>
                VQ minus FanDuel {projection > fresh.line ? "+" : ""}
                {(projection - fresh.line).toFixed(1)} PTS.{" "}
              </>
            )}
            {ctx?.rate != null
              ? "Projected minutes × scoring per minute against similar defenses, blended with four games of season form."
              : "Limited matchup evidence. Projected minutes × season points per minute only."}
          </p>
        )}
        {ctx && (
          <p>
            {ctx.tonight
              ? ctx.tonight + " defense · " + split?.games + " comparable games"
              : "Defense tier unavailable"}{" "}
            · {ctx.season} recorded games.{" "}
            {ctx.recent.length > 0 && (
              <>Recent points, newest first — {ctx.recent.join(" · ")}.</>
            )}
          </p>
        )}
        {raw && line == null ? (
          <p role="alert">Enter a nonnegative points threshold.</p>
        ) : (
          target != null &&
          split &&
          split.games > 0 && (
            <p>
              {line != null ? "Your threshold" : "Posted line"} {target} ·{" "}
              {split.overs} over / {split.pushes} push /{" "}
              {split.games - split.overs - split.pushes} under. Historical
              outcomes only.
            </p>
          )
        )}
        <details>
          <summary>How we compare defenses</summary>
          <p>
            Confirmed regular-season boxes. Defenses are grouped in thirds by
            points allowed per possession before each game day ET. At least 20
            teams need five games each. Adjustments require five player games
            and three comparable games totaling 45 minutes. Missing scores are
            excluded. This experimental estimate is separate from the main
            ranking.
          </p>
        </details>
        <Link
          href={
            "/nba/props/player?game=" +
            g.id +
            "&athlete=" +
            encodeURIComponent(p.athlete_id) +
            "&stat=pts"
          }
        >
          Player details →
        </Link>
      </>
    );
  }
  return (
    <section className="vq-answer">
      <h3>Check a line · Full-game points</h3>
      <div className="vq-fields">
        <label>
          Player
          <select
            value={pick ? selected : ""}
            onChange={(e) => update("check", e.target.value)}
          >
            <option value="">Select player</option>
            {options.map(({ p, key }) => (
              <option key={key} value={key}>
                {p.player} · {p.team}
              </option>
            ))}
          </select>
        </label>
        <label>
          Your threshold
          <input
            value={raw}
            inputMode="decimal"
            placeholder="e.g. 20.5"
            maxLength={6}
            onChange={(e) => update("threshold", e.target.value)}
          />
        </label>
      </div>
      {answer()}
      {!pick && !options.length && (
        <Link href="/nba">View current matchups →</Link>
      )}
      <Link href="/nba?tab=cheat-sheet">NBA Cheat Sheet →</Link>
    </section>
  );
}
