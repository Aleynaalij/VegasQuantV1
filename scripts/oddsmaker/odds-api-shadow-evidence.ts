import { createHash } from "node:crypto";

// Offline-only shadow adapter. No network implementation, environment reads, credentials or publisher.
// A future approved server transport must resolve this fixed reference privately; never log authenticated URLs.
export const REVIEW_SECRET_REFERENCE = "ODDS_API_REVIEWER_SECRET" as const;
export const MAX_SHADOW_CREDITS = 8;
export const MAX_EVENT_REQUESTS = 2;
const MAX_BYTES = 8 * 1024 * 1024;
const SHA = /^[a-f0-9]{64}$/;
const MARKET = {
  nba: {
    points: "player_points_alternate",
    rebounds: "player_rebounds_alternate",
    assists: "player_assists_alternate",
    threes: "player_threes_alternate",
  },
  nfl: {
    passing_yards: "player_pass_yds_alternate",
    rushing_yards: "player_rush_yds_alternate",
    receiving_yards: "player_reception_yds_alternate",
    receptions: "player_receptions_alternate",
  },
} as const;
type Sport = keyof typeof MARKET;
export type ExactShadowCandidate = {
  candidateFingerprint: string;
  eventId: string; sport: Sport; startsAt: string; home: string; away: string;
  player: string; market: string; period: "full"; side: "Over" | "Under";
  point: string; price: number; book: "fanduel" | "draftkings";
};
type EventRequest = {
  candidates: readonly ExactShadowCandidate[];
};
export type ShadowRequest = Readonly<{
  url: string; secretReference: typeof REVIEW_SECRET_REFERENCE; signal: AbortSignal;
}>;
export type ShadowTransport = (request: ShadowRequest) => Promise<{
  status: number; body: Uint8Array;
}>;
export type ShadowReceipt = {
  candidateFingerprint: string; classification: "SAME_UPSTREAM_RECHECK";
  publisherPermit: false; disposition: "SHADOW_RECHECK" | "HOLD"; reason: string;
  eventId: string; book: string; market: string; player: string; period: "full";
  side: string; point: string; price: number; providerObservedAt?: string;
  retrievedAt?: string; rawSha256?: string; redactedSourceUrl?: string;
  observationGranularity: "MARKET_LEVEL" | "UNAVAILABLE";
};
export type ShadowBatch = {
  receipts: ShadowReceipt[]; requestsAttempted: number; creditsReserved: number; publisherPermit: false;
};
const hash = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
function date(value: unknown): number {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) return NaN;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return NaN;
  const canonical = value.replace(/Z$/, value.includes(".") ? "Z" : ".000Z").replace(/\.(\d{1,2})Z$/, (_, f: string) => "." + f.padEnd(3, "0") + "Z");
  return new Date(parsed).toISOString() === canonical ? parsed : NaN;
}
function atom(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 256 && value === value.trim();
}
function point(value: unknown): value is string {
  return typeof value === "string" && /^-?(?:0|[1-9]\d*)(?:\.\d*[1-9])?$/.test(value) && value !== "-0" && Number.isFinite(Number(value));
}
function odds(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && Math.abs(value) >= 100;
}
function asRow(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
function rows(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(asRow).filter((x): x is Record<string, unknown> => !!x) : [];
}
function marketKey(c: ExactShadowCandidate): string | undefined {
  if (c.sport !== "nba" && c.sport !== "nfl") return undefined;
  const map = MARKET[c.sport] as Readonly<Record<string,string>>;
  return Object.hasOwn(map,c.market) ? map[c.market] : undefined;
}
function valid(c: ExactShadowCandidate, now: number): boolean {
  return SHA.test(c.candidateFingerprint) && /^[a-f0-9]{32}$/.test(c.eventId)
    && atom(c.player) && atom(c.home) && atom(c.away) && c.home !== c.away
    && c.period === "full" && ["Over", "Under"].includes(c.side) && point(c.point)
    && odds(c.price) && ["fanduel", "draftkings"].includes(c.book)
    && !!marketKey(c) && date(c.startsAt) > now;
}
function receipt(c: ExactShadowCandidate, reason: string, metadata: Partial<Pick<ShadowReceipt,
  "providerObservedAt" | "retrievedAt" | "rawSha256" | "redactedSourceUrl">> = {}): ShadowReceipt {
  return { candidateFingerprint: c.candidateFingerprint, classification: "SAME_UPSTREAM_RECHECK",
    publisherPermit: false, disposition: reason === "EXACT_MATCH_SHADOW_ONLY" ? "SHADOW_RECHECK" : "HOLD",
    reason, eventId: c.eventId, book: c.book, market: marketKey(c) ?? c.market,
    player: c.player, period: c.period, side: c.side, point: c.point, price: c.price,
    observationGranularity: metadata.providerObservedAt ? "MARKET_LEVEL" : "UNAVAILABLE", ...metadata };
}
function verify(c: ExactShadowCandidate, raw: unknown, fetchedAt: string, rawSha256: string,
  redactedSourceUrl: string): ShadowReceipt {
  const metadata = {retrievedAt:fetchedAt,rawSha256,redactedSourceUrl};
  const r = asRow(raw);
  const sportKey = c.sport === "nba" ? "basketball_nba" : "americanfootball_nfl";
  if (!r || r.id !== c.eventId || r.sport_key !== sportKey || r.home_team !== c.home ||
      r.away_team !== c.away || date(r.commence_time) !== date(c.startsAt)) return receipt(c,"FIXTURE_MISMATCH",metadata);
  const books = rows(r.bookmakers).filter(b=>b.key===c.book);
  if (books.length!==1) return receipt(c,"BOOK_UNAVAILABLE_OR_AMBIGUOUS",metadata);
  const markets = rows(books[0].markets).filter(m=>m.key===marketKey(c));
  if (markets.length!==1) return receipt(c,"MARKET_UNAVAILABLE_OR_AMBIGUOUS",metadata);
  const observed = date(markets[0].last_update), retrieved = date(fetchedAt);
  if (!Number.isFinite(observed) || !Number.isFinite(retrieved) || observed>retrieved || retrieved>=date(c.startsAt))
    return receipt(c,"INVALID_SOURCE_TIME",metadata);
  const timed = {...metadata,providerObservedAt:new Date(observed).toISOString()};
  const ageLimit = date(c.startsAt)-retrieved<=60*60_000 ? 5*60_000 : 15*60_000;
  if (retrieved-observed>ageLimit) return receipt(c,"STALE_SOURCE_TIME",timed);
  // Outcome must match the requested actor, period-specific market, direction and decimal threshold.
  // No fuzzy names, no equivalent other book/market or conversion of ambiguous milestones.
  const matching = rows(markets[0].outcomes).filter(o=>o.description===c.player && o.name===c.side &&
      typeof o.point==="number" && Number.isFinite(o.point) && String(o.point)===c.point);
  if (matching.length!==1) return receipt(c,"EXACT_OUTCOME_MISSING_OR_AMBIGUOUS",timed);
  if (!odds(matching[0].price) || matching[0].price!==c.price) return receipt(c,"PRICE_CHANGED",timed);
  return receipt(c,"EXACT_MATCH_SHADOW_ONLY",timed);
}

// Per-instance budget reservation occurs before dispatch, including timeout or failed request.
// Sealed once run starts, so no implicit retry even after a timeout; durable production budget is separate.
export class OddsApiShadowBatch {
  private used = false;
  constructor(private readonly transport: ShadowTransport, private readonly clock: () => string,
              private readonly timeoutMs = 10_000) {}
  async run(input: readonly EventRequest[]): Promise<ShadowBatch> {
    if (this.used) throw new Error("SHADOW_BATCH_ALREADY_USED");
    this.used = true;
    const all = input.flatMap(g=>g.candidates);
    const halt = (reason:string):ShadowBatch=>({receipts:all.map(c=>receipt(c,reason)),requestsAttempted:0,creditsReserved:0,publisherPermit:false});
    const initial = date(this.clock());
    if (!Number.isFinite(initial) || !Number.isSafeInteger(this.timeoutMs) || this.timeoutMs<=0 || this.timeoutMs>10_000 ||
      input.length<1 || input.length>MAX_EVENT_REQUESTS || all.length<1 || all.length>64 ||
      new Set(all.map(c=>c.candidateFingerprint)).size!==all.length) return halt("INVALID_OR_OVER_BUDGET_BATCH");
    const plans = input.map(g=>{
      const c = g.candidates[0];
      const keys = [...new Set(g.candidates.map(x=>marketKey(x)))].sort();
      return {c,keys,candidates:g.candidates};
    });
    if (plans.some(p=>!p.c || p.keys.length<1 || p.keys.length>4 ||
      p.candidates.some(c=>!valid(c,initial)||c.sport!==p.c.sport||c.eventId!==p.c.eventId||
        c.home!==p.c.home||c.away!==p.c.away||date(c.startsAt)!==date(p.c.startsAt))) ||
        new Set(plans.map(p=>p.c?.sport)).size!==plans.length ||
        plans.reduce((n,p)=>n+p.keys.length,0)>MAX_SHADOW_CREDITS) return halt("INVALID_OR_OVER_BUDGET_BATCH");
    const result: ShadowBatch = {receipts:[],requestsAttempted:0,creditsReserved:0,publisherPermit:false};
    for (const p of plans) {
      const now = date(this.clock());
      if (!Number.isFinite(now)||now<initial||now>=date(p.c.startsAt)) {
        result.receipts.push(...p.candidates.map(c=>receipt(c,"CLOSED_OR_INVALID_CLOCK")));
        continue;
      }
      const sportKey = p.c.sport==="nba"?"basketball_nba":"americanfootball_nfl";
      const url = new URL("https://api.the-odds-api.com/v4/sports/"+sportKey+"/events/"+p.c.eventId+"/odds");
      url.searchParams.set("bookmakers","fanduel,draftkings");
      url.searchParams.set("markets",p.keys.join(","));
      url.searchParams.set("oddsFormat","american");
      url.searchParams.set("dateFormat","iso");
      result.creditsReserved += p.keys.length; // both US books are one group of up to ten.
      result.requestsAttempted++;
      const abort = new AbortController();
      let timer: ReturnType<typeof setTimeout>|undefined;
      try {
        const response = await Promise.race([this.transport({url:url.href,secretReference:REVIEW_SECRET_REFERENCE,signal:abort.signal}),
          new Promise<never>((_,reject)=>{timer=setTimeout(()=>{abort.abort();reject(new Error("TIMEOUT"));},this.timeoutMs);})]);
        const retrievedAt=this.clock();
        if (!(date(retrievedAt)>=now)) throw new Error("CLOCK_REVERSED");
        if (response.status!==200||!(response.body instanceof Uint8Array)||response.body.byteLength<1||response.body.byteLength>MAX_BYTES)
          throw new Error("INVALID_RESPONSE");
        const rawSha256=hash(response.body);
        const raw: unknown=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(response.body));
        result.receipts.push(...p.candidates.map(c=>verify(c,raw,retrievedAt,rawSha256,url.href)));
      } catch {
        // Do not log transport errors; they may contain credentials or authenticated URL.
        result.receipts.push(...p.candidates.map(c=>receipt(c,"TRANSPORT_OR_PARSE_FAILURE")));
      } finally { if(timer) clearTimeout(timer); }
    }
    return result;
  }
}

// Contract only for separately administered official fact capture. The adapter has no access to official
// source or authentication; shape validation never proves identity, custody, independence or truth.
export type OfficialFactReceipt = Readonly<{
  fixtureId: string; subjectId: string; role: "AVAILABILITY" | "MATCHUP";
  originalPublishedAt: string; retrievedAt: string; sourceUrl: string; rawSha256: string;
  sourcePrincipal: string; factualClaim: string; verification: "UNVERIFIED_CAPTURE";
  publisherPermit: false;
}>;
export function officialFactReceipt(input: Omit<OfficialFactReceipt,"verification"|"publisherPermit">): OfficialFactReceipt {
  const u=new URL(input.sourceUrl);
  const officialLeague=u.hostname==="nba.com"||u.hostname.endsWith(".nba.com")||u.hostname==="nfl.com"||u.hostname.endsWith(".nfl.com");
  // Team-owned domains must be verified against a separately maintained approved source registry.
  if(u.protocol!=="https:"||u.username||u.password||u.hash||!officialLeague||!SHA.test(input.rawSha256)||
    !Number.isFinite(date(input.originalPublishedAt))||!Number.isFinite(date(input.retrievedAt))||
    date(input.originalPublishedAt)>date(input.retrievedAt)||!atom(input.fixtureId)||!atom(input.subjectId)||
    !atom(input.sourcePrincipal)||!atom(input.factualClaim)||!["AVAILABILITY","MATCHUP"].includes(input.role)) throw new Error("INVALID_OFFICIAL_FACT_ENVELOPE");
  return Object.freeze({...input,verification:"UNVERIFIED_CAPTURE",publisherPermit:false});
}
