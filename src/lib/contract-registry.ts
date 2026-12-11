/**
 * Admin entry for the Contract Intelligence registry: turns form fields into rows for the tables in
 * supabase/migrations/20261203120000_contract_intelligence.sql. The checks here mirror the
 * database's own so an admin sees a plain message before a write. The database stays the authority:
 * verification is derived from linked sources, only an admin can publish, and terms never change.
 */
import { NFL_TEAMS } from "./contract-progress";

export const SOURCE_KINDS = [
  "team_announcement",
  "league_publication",
  "public_contract",
  "cba",
  "journalist",
  "aggregator",
  "provider_feed",
] as const;
export const SOURCE_KIND_LABEL: Record<(typeof SOURCE_KINDS)[number], string> = {
  team_announcement: "Team announcement (primary)",
  league_publication: "League publication (primary)",
  public_contract: "Public contract (primary)",
  cba: "Collective bargaining agreement",
  journalist: "Journalist report",
  aggregator: "Aggregator (e.g. Over the Cap, Spotrac)",
  provider_feed: "Licensed provider feed",
};

export const CATEGORIES = [
  "passing_yards", "passing_tds", "receiving_yards", "receiving_tds", "receptions", "rushing_yards", "rushing_tds",
  "sacks", "interceptions", "tackles", "snap_pct", "games_played", "games_started", "playoffs", "pro_bowl", "all_pro",
  "team_performance", "escalator", "roster_bonus",
  "points", "rebounds", "assists", "minutes", "threes_made", "fg_pct", "three_pct", "ft_pct", "points_per_game",
  "rebounds_per_game", "assists_per_game", "all_star", "all_nba", "defensive_award", "mvp", "championship", "other",
] as const;
export const MEASURES = ["total", "per_game", "percentage", "award", "team_outcome"] as const;
export const CONDITION_KINDS = ["team", "eligibility", "award", "other"] as const;
export const CAP_TREATMENTS = ["unknown", "ltbe", "nltbe"] as const;

export type Form = Record<string, string | boolean | undefined>;
export type Parsed<T> = { ok: true; row: T } | { ok: false; errors: string[] };

const str = (f: Form, k: string) => (typeof f[k] === "string" ? (f[k] as string).trim() : "");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validDate = (s: string) => DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const done = <T>(errors: string[], row: T): Parsed<T> => (errors.length ? { ok: false, errors } : { ok: true, row });

/** A number from a form field, or null when blank. Commas and a leading $ are allowed. */
export function numberField(v: string): number | null | "invalid" {
  const s = v.replace(/[$,\s]/g, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : "invalid";
}

export type SourceRow = {
  url: string;
  publisher: string;
  kind: string;
  title: string | null;
  published_at: string | null;
  retrieved_at: string;
  license_basis: string;
  notes: string | null;
};

export function parseSource(f: Form, now: Date): Parsed<SourceRow> {
  const e: string[] = [];
  const url = str(f, "url");
  if (!/^https:\/\/[^\s]+$/.test(url) || url.length > 2000) e.push("Source URL must be an https:// link.");
  const publisher = str(f, "publisher");
  if (publisher.length < 2 || publisher.length > 120) e.push("Publisher is required (2–120 characters).");
  const kind = str(f, "kind");
  if (!(SOURCE_KINDS as readonly string[]).includes(kind)) e.push("Choose the kind of source.");
  const title = str(f, "title");
  if (title.length > 300) e.push("Title is at most 300 characters.");
  const published = str(f, "published_at");
  if (published && !validDate(published)) e.push("Published date must be YYYY-MM-DD.");
  if (published && validDate(published) && Date.parse(`${published}T00:00:00Z`) > now.getTime() + 86400000)
    e.push("Published date cannot be in the future.");
  const license = str(f, "license_basis");
  if (!/^(cite_and_link|public_record|licensed_feed:[a-z0-9_-]{2,40})$/.test(license))
    e.push("License basis must be cite_and_link, public_record or licensed_feed:<name>.");
  const notes = str(f, "notes");
  if (notes.length > 1000) e.push("Notes are at most 1,000 characters.");
  return done(e, {
    url,
    publisher,
    kind,
    title: title || null,
    published_at: published ? `${published}T00:00:00Z` : null,
    retrieved_at: now.toISOString(),
    license_basis: license,
    notes: notes || null,
  });
}

export type PlayerRow = { league: "nfl" | "nba"; league_player_id: string; display_name: string; espn_id: string | null };

export function parsePlayer(f: Form): Parsed<PlayerRow> {
  const e: string[] = [];
  const league = str(f, "league");
  if (league !== "nfl" && league !== "nba") e.push("Choose NFL or NBA.");
  const id = str(f, "league_player_id");
  if (league === "nfl" && !/^\d{2}-\d{7}$/.test(id)) e.push("NFL player id is the GSIS id, like 00-0033873.");
  if (league === "nba" && !/^\d{1,10}$/.test(id)) e.push("NBA player id is the NBA person id (digits).");
  const name = str(f, "display_name");
  if (name.length < 2 || name.length > 80) e.push("Player name is required (2–80 characters).");
  const espn = str(f, "espn_id");
  if (espn && !/^\d{1,12}$/.test(espn)) e.push("ESPN id is digits only.");
  return done(e, { league: league as PlayerRow["league"], league_player_id: id, display_name: name, espn_id: espn || null });
}

export type ContractRow = {
  team: string;
  signed_at: string | null;
  effective_from: string;
  effective_to: string;
  supersedes: string | null;
};

export function parseContract(f: Form): Parsed<ContractRow> {
  const e: string[] = [];
  const team = str(f, "team").toUpperCase();
  if (!/^[A-Z]{2,3}$/.test(team)) e.push("Team is the 2–3 letter code (NFL: nflverse codes, e.g. KC, LA, LV).");
  // NFL contracts use nflverse codes, which the progress job matches games on (Elo, #340).
  if (str(f, "league") === "nfl" && /^[A-Z]{2,3}$/.test(team) && !NFL_TEAMS.has(team))
    e.push(`${team} is not an nflverse team code (e.g. LA for the Rams, LV for the Raiders, WAS for Washington).`);
  const signed = str(f, "signed_at");
  if (signed && !validDate(signed)) e.push("Signed date must be YYYY-MM-DD.");
  const from = str(f, "effective_from");
  const to = str(f, "effective_to");
  if (!validDate(from)) e.push("Contract start date is required (YYYY-MM-DD).");
  if (!validDate(to)) e.push("Contract end date is required (YYYY-MM-DD).");
  if (validDate(from) && validDate(to) && to < from) e.push("Contract end date is before its start date.");
  const sup = str(f, "supersedes");
  if (sup && !UUID.test(sup)) e.push("Supersedes must be the id of the player's earlier contract.");
  return done(e, { team, signed_at: signed || null, effective_from: from, effective_to: to, supersedes: sup || null });
}

export type IncentiveRow = {
  season: number;
  category: string;
  measure: string;
  threshold: number | null;
  threshold_disclosed: boolean;
  payout_usd: number | null;
  payout_disclosed: boolean;
  tier: number;
  conditions: { kind: string; text: string }[];
  team_dependent: boolean;
  cap_treatment: string;
};

/** Conditions, one per line: "team: Team makes the playoffs". A line without a known kind is "other". */
export function parseConditions(text: string): { kind: string; text: string }[] {
  return text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const m = l.match(/^(team|eligibility|award|other)\s*:\s*(.+)$/i);
      return m ? { kind: m[1].toLowerCase(), text: m[2].trim() } : { kind: "other", text: l };
    });
}

export function parseIncentive(f: Form): Parsed<IncentiveRow> {
  const e: string[] = [];
  const season = Number(str(f, "season"));
  if (!Number.isInteger(season) || season < 2000 || season > 2100) e.push("Season is a year, like 2026.");
  const category = str(f, "category");
  if (!(CATEGORIES as readonly string[]).includes(category)) e.push("Choose a category.");
  const measure = str(f, "measure");
  if (!(MEASURES as readonly string[]).includes(measure)) e.push("Choose a measure.");
  const t = numberField(str(f, "threshold"));
  if (t === "invalid" || (typeof t === "number" && t < 0)) e.push("Threshold must be a number, or blank when undisclosed.");
  if (measure === "percentage" && typeof t === "number" && t > 100) e.push("A percentage threshold is at most 100.");
  const p = numberField(str(f, "payout_usd"));
  if (p === "invalid" || (typeof p === "number" && (p < 0 || p > 100000000)))
    e.push("Payout must be a dollar amount up to $100M, or blank when undisclosed.");
  const tier = Number(str(f, "tier") || "1");
  if (!Number.isInteger(tier) || tier < 1 || tier > 10) e.push("Tier is 1–10.");
  const conditions = parseConditions(str(f, "conditions"));
  if (conditions.length > 10) e.push("At most 10 conditions.");
  if (conditions.some((c) => c.text.length > 300)) e.push("Each condition is at most 300 characters.");
  const cap = str(f, "cap_treatment") || "unknown";
  if (!(CAP_TREATMENTS as readonly string[]).includes(cap)) e.push("Choose a cap treatment.");
  const threshold = typeof t === "number" ? t : null;
  const payout = typeof p === "number" ? p : null;
  return done(e, {
    season,
    category,
    measure,
    threshold,
    threshold_disclosed: threshold != null,
    payout_usd: payout,
    payout_disclosed: payout != null,
    tier,
    conditions,
    team_dependent: f.team_dependent === true || f.team_dependent === "on",
    cap_treatment: cap,
  });
}

export type LinkRow = { stance: "supports" | "contradicts"; excerpt: string | null };

export function parseLink(f: Form): Parsed<LinkRow> {
  const e: string[] = [];
  const stance = str(f, "stance") || "supports";
  if (stance !== "supports" && stance !== "contradicts") e.push("The source either supports or contradicts the terms.");
  const excerpt = str(f, "excerpt");
  if (excerpt.length > 300) e.push("Excerpt is at most 300 characters (quote the key line only).");
  return done(e, { stance: stance as LinkRow["stance"], excerpt: excerpt || null });
}

export const QUEUE_REASON: Record<string, string> = {
  contradicted: "A source contradicts the terms",
  needs_sources: "Needs a primary source or a second publisher",
  stale: "Evidence older than 14 days: link a fresh retrieval",
  threshold_undisclosed: "Threshold undisclosed: cannot be published",
  ready: "Verified and ready to publish",
};

/** Why an incentive cannot be published because of its contract, or null when the contract is active. */
export const publishBlock = (contractStatus: string) =>
  contractStatus === "active" ? null : `Contract is ${contractStatus || "unknown"}: incentives on it cannot be published`;

/** Publishing is offered only where the database guard would accept it, including an active contract (Codex, #340). */
export const canPublish = (reason: string, published: boolean, contractStatus: string) =>
  reason === "ready" && !published && publishBlock(contractStatus) === null;
