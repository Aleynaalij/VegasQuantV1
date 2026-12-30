// Line of the Day from what Vegas Quant already published: today's latest NBA editorial pick.
// Reads only published rows (member RLS); never creates, prices or grades a pick. The line stays
// up until midnight Eastern on its game day, through tip-off and the final.
const ETDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
const ETHour = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "numeric", hourCycle: "h23" });
const date = (x) => (typeof x === "string" ? Date.parse(x) : NaN);
const text = (x, max) => typeof x === "string" && x.trim().length > 0 && x.length <= max && !/[\x00-\x1f\x7f]/.test(x);
const iso = (ms) => new Date(ms).toISOString();

/** The first instant of the next Eastern calendar day after `ms` (handles EST/EDT). */
export function easternMidnightAfter(ms) {
  const [y, m, d] = ETDay.format(ms).split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
  for (const offset of ["-05:00", "-04:00"]) {
    const t = Date.parse(`${next}T00:00:00${offset}`);
    if (ETDay.format(t) === next && ETHour.format(t) === "00:00") return t;
  }
  return NaN;
}

const MARKETS = {
  player_points: "Points", player_rebounds: "Rebounds", player_assists: "Assists", player_threes: "3-Pointers",
  player_blocks: "Blocks", player_steals: "Steals", player_turnovers: "Turnovers",
  player_points_rebounds_assists: "Pts + Reb + Ast", player_points_rebounds: "Pts + Reb",
  player_points_assists: "Pts + Ast", player_rebounds_assists: "Reb + Ast",
};
export function marketLabel(market) {
  if (typeof market !== "string" || !/^player_[a-z_]{1,40}$/.test(market)) return null;
  return MARKETS[market] ?? market.slice(7).split("_").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
}
const gameState = (status) =>
  status === "STATUS_SCHEDULED" ? "upcoming" : /FINAL/.test(status || "") ? "final" :
  /POSTPONED|CANCELED|CANCELLED|SUSPENDED/.test(status || "") ? null : "live";

/** First sentence of the published rationale, trimmed to the card's 220 characters. */
function shortReason(rationale) {
  if (typeof rationale !== "string") return null;
  const flat = rationale.replace(/\s+/g, " ").trim();
  const first = flat.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? flat;
  return first.length <= 220 ? first : first.slice(0, 219).replace(/\s+\S*$/, "") + "…";
}

/**
 * Today's line: the most recently published pick whose game is on today's Eastern date and that no
 * later pick superseded. `picks` rows carry the joined `game` (nba_games). Null only when nothing
 * qualifying was published today.
 */
export function publishedLineOfDay(picks, now) {
  if (!Array.isArray(picks) || !Number.isFinite(now)) return null;
  const today = ETDay.format(now);
  const superseded = new Set(picks.map((p) => p?.supersedes_id).filter(Boolean));
  const ordered = [...picks].sort((a, b) => date(b?.published_at) - date(a?.published_at));
  for (const p of ordered) {
    const g = p?.game, start = date(g?.tipoff), published = date(p?.published_at), threshold = Number(p?.line);
    const label = marketLabel(p?.market), state = gameState(g?.status), reasoning = shortReason(p?.rationale);
    if (!p || superseded.has(p.id) || !g || g.id !== p.game_id || !Number.isFinite(start) || ETDay.format(start) !== today ||
      !Number.isFinite(published) || published > now || !label || !state || !reasoning ||
      !["Over", "Under"].includes(p.direction) || !Number.isFinite(threshold) || threshold <= 0 || threshold > 500 ||
      !Number.isSafeInteger(p.odds) || Math.abs(p.odds) < 100 || p.book !== "FanDuel" ||
      !text(p.player, 100) || !text(g.away_team, 70) || !text(g.home_team, 70) || !text(String(g.provider_id ?? ""), 128)) continue;
    const expires = easternMidnightAfter(start);
    if (!Number.isFinite(expires) || expires <= now) continue;
    return {
      kind: "published", id: p.id, sport: "nba", eventId: String(g.provider_id), matchup: `${g.away_team} @ ${g.home_team}`,
      selectionLabel: p.player, market: label, side: p.direction === "Over" ? "over" : "under", threshold,
      americanPrice: p.odds, book: "FanDuel", quotedAt: iso(published), startAt: iso(start), expiresAt: iso(expires),
      reasoning, gameState: state, gamblyText: null,
    };
  }
  return null;
}
