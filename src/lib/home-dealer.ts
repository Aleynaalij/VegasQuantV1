import { gameZonePosts, type GameZonePost } from "./game-zone-posts";

export const HOME_DEALER_LIMIT = 3;
export type HomeDealerResult = {
  state: "ready" | "signed-out" | "error";
  posts: GameZonePost[];
};
type Reader = {
  authenticated: () => Promise<boolean>;
  feed: (
    sport: string,
    limit: number,
  ) => Promise<{ data: unknown; error: unknown }>;
};
/** Only the existing identity-verified Dealer RPC can supply these previews.
 * Its invoker rights retain community RLS. No author-name/card-tag inference.
 */
export async function readHomeDealer(
  reader: Reader,
  sport: string,
): Promise<HomeDealerResult> {
  try {
    if (!(await reader.authenticated()))
      return { state: "signed-out", posts: [] };
    const result = await reader.feed(sport, HOME_DEALER_LIMIT);
    if (result.error) return { state: "error", posts: [] };
    if (!Array.isArray(result.data)) return { state: "error", posts: [] };
    return {
      state: "ready",
      posts: gameZonePosts(result.data).slice(0, HOME_DEALER_LIMIT),
    };
  } catch {
    return { state: "error", posts: [] };
  }
}
export function homeDealerHref(
  zoneHref: string,
  post: Pick<GameZonePost, "id" | "sport">,
) {
  const [path, query = ""] = zoneHref.split("#")[0].split("?");
  const params = new URLSearchParams(query);
  params.set("sport", post.sport);
  params.set("post", post.id);
  params.delete("view"); // Direct post lookup must not be hidden by a feed mode.
  return `${path}?${params.toString()}#post-${encodeURIComponent(post.id)}`;
}

export type DealerTile = {
  /** What the publication is: "WR Research", "NHL Charts", "Matchup Cheat Sheet". */
  kind: string;
  away: string | null;
  home: string | null;
  /** The game day the title names ("Thu Dec 10"), when it names one. */
  when: string | null;
};
// "@" or "vs" always marks a matchup; plain "at" only between capitalised team names (≤4 words),
// so prose like "Look at the line" stays a title.
const TEAM = "[A-Z0-9][\\w.'&-]*(?:\\s[A-Z0-9][\\w.'&-]*){0,3}";
const MATCHUP = new RegExp(`^(.+?)\\s+(?:@|[vV][sS]\\.?)\\s+(.+)$|^(${TEAM})\\s+at\\s+(${TEAM})$`);
const DAY = /^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\b|^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d/i;

/** Splits a Dealer title ("WR Research · Vikings @ Patriots · Thu Dec 10") into the pieces a
 * Home card draws. Only the title is read; nothing is inferred beyond what it says. */
export function dealerTile(title: string): DealerTile {
  const parts = title
    .split(/\s+·\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  let away: string | null = null,
    home: string | null = null,
    when: string | null = null;
  const rest: string[] = [];
  for (const part of parts) {
    const m: RegExpMatchArray | null = away ? null : part.match(MATCHUP);
    if (m) {
      away = (m[1] ?? m[3]).trim();
      home = (m[2] ?? m[4]).trim();
    }
    else if (!when && DAY.test(part)) when = part;
    else rest.push(part);
  }
  return { kind: rest.join(" · ") || "Dealer research", away, home, when };
}
