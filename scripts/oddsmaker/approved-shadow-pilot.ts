import {fingerprint,type Pick} from "../../src/lib/oddsmaker-receipt.ts";
import {OddsApiShadowBatch, type ExactShadowCandidate, type ShadowBatch, type ShadowRequest} from "./odds-api-shadow-evidence.ts";
const MARKETS:Record<string,Record<string,string>>={nba:{player_points:"points",player_rebounds:"rebounds",player_assists:"assists",player_threes:"threes"},nfl:{passing_yards:"passing_yards",rushing_yards:"rushing_yards",receiving_yards:"receiving_yards",receptions:"receptions"}};
const PROVIDER:Record<string,string>={points:"player_points_alternate",rebounds:"player_rebounds_alternate",assists:"player_assists_alternate",threes:"player_threes_alternate",passing_yards:"player_pass_yds_alternate",rushing_yards:"player_rush_yds_alternate",receiving_yards:"player_reception_yds_alternate",receptions:"player_receptions_alternate"};
export type TrustedShadowMaterial={pick:Pick;rawDraftId:string;sourceObservationId:string;originalReceiptHash:string;fixtureId:string;subjectId:string;providerEventId:string;athleteName:string;home:string;away:string;providerLine:string;sourceBook:"fanduel"|"draftkings";sourcePrice:number;sourceStartsAt:string};
type Bound=ExactShadowCandidate&{rawDraftId:string;fixtureId:string;subjectId:string;sourceObservationId:string;originalReceiptHash:string};
type Plan={sport:"nba"|"nfl";eventId:string;url:string;credits:number;candidates:Bound[]};
/** This interface is strictly the independent source-materializer output. The
 * actual runtime must independently authenticate original bytes, stable subject
 * mapping and provider event IDs. No public/client request body may supply it. */
export function boundShadowPlan(groups:readonly (readonly TrustedShadowMaterial[])[]):Plan[]{
 const sha=/^[a-f0-9]{64}$/;
 if(groups.length<1||groups.length>2)throw Error("ODDSMAKER_SHADOW_GROUPS");
 const plans=groups.map(group=>{
  if(group.length<1||group.length>64)throw Error("ODDSMAKER_SHADOW_GROUPS");
  const candidates=group.map((m):Bound=>{
   const p=m.pick,sport=p.sport as "nba"|"nfl",market=MARKETS[sport]?.[p.market];
   const side=p.side==="over"||p.side==="at_least"?"Over":p.side==="under"?"Under":null;
   const exactLine=p.side==="at_least"?Number(p.line)-0.5:Number(p.line);
   if(!market||!side||p.period!=="full"||!sha.test(m.rawDraftId)||!sha.test(m.originalReceiptHash)||!m.sourceObservationId||
    p.fixtureId!==m.fixtureId||p.subjectId!==m.subjectId||!m.athleteName||!m.home||!m.away||m.home===m.away||
    !/^[a-f0-9]{32}$/.test(m.providerEventId)||p.book.toLowerCase()!==m.sourceBook||p.americanOdds!==m.sourcePrice||
    Date.parse(p.startsAt)!==Date.parse(m.sourceStartsAt)||!Number.isFinite(exactLine)||String(exactLine)!==m.providerLine)
    throw Error("ODDSMAKER_SHADOW_MATERIALIZATION_MISMATCH");
   return {candidateFingerprint:fingerprint(p),eventId:m.providerEventId,sport,startsAt:p.startsAt,home:m.home,away:m.away,player:m.athleteName,market,period:"full" as const,side,point:m.providerLine,price:p.americanOdds,book:m.sourceBook,rawDraftId:m.rawDraftId,fixtureId:m.fixtureId,subjectId:m.subjectId,sourceObservationId:m.sourceObservationId,originalReceiptHash:m.originalReceiptHash};
  });
  const first=candidates[0],keys=[...new Set(candidates.map(c=>PROVIDER[c.market]))].sort();
  if(keys.length<1||keys.length>4||candidates.some(c=>c.sport!==first.sport||c.eventId!==first.eventId||c.home!==first.home||c.away!==first.away||c.startsAt!==first.startsAt))throw Error("ODDSMAKER_SHADOW_GROUP_SCOPE");
  const url=new URL("https://api.the-odds-api.com/v4/sports/"+(first.sport==="nba"?"basketball_nba":"americanfootball_nfl")+"/events/"+first.eventId+"/odds");
  url.searchParams.set("bookmakers","fanduel,draftkings");url.searchParams.set("markets",keys.join(","));url.searchParams.set("oddsFormat","american");url.searchParams.set("dateFormat","iso");
  return {sport:first.sport,eventId:first.eventId,url:url.href,credits:keys.length,candidates} satisfies Plan;
 });
 if(new Set(plans.map(p=>p.sport)).size!==plans.length||plans.reduce((n,x)=>n+x.credits,0)>8||new Set(plans.flatMap(x=>x.candidates.map(c=>c.candidateFingerprint))).size!==plans.flatMap(x=>x.candidates).length)throw Error("ODDSMAKER_SHADOW_CAP");
 return plans;
}
export type CommittedBudgetSql={queryCommitted<T>(statement:string,params:readonly unknown[]):Promise<{rows:T[]}>};
// The actual transport must resolve the fixed secret reference privately, make
// exactly one GET, use redirect:'error', no retry, and abort on timeout.
// No built-in network or secret reader is implemented or called here.
export type StrictShadowTransport=(request:ShadowRequest&{method:"GET";redirect:"error";retry:0})=>Promise<{status:number;body:Uint8Array;redirected:boolean;finalRedactedUrl:string}>;
export async function runApprovedShadowPilot(sql:CommittedBudgetSql,approvalId:string,material:readonly (readonly TrustedShadowMaterial[])[],transport:StrictShadowTransport,clock:()=>string,timeoutMs=10000):Promise<ShadowBatch>{
 const plan=boundShadowPlan(material);
 // SQL executor must commit before it returns; no enclosing transaction is allowed
 // to undo the charged reservation after an upstream dispatch. Deployment-stage
 // runtime/role review must prove that property. No automatic retry/resume.
 const claims=await sql.queryCommitted<{claim:string}>("select private.oddsmaker_claim_shadow($1::uuid,$2::jsonb) claim",[approvalId,JSON.stringify(plan)]);
 const claim=claims.rows[0]?.claim;
 if(claims.rows.length!==1||!claim)throw Error("ODDSMAKER_SHADOW_CLAIM_MISSING");
 const sender=new OddsApiShadowBatch(async request=>{
  const index=plan.findIndex(x=>x.url===request.url);
  if(index<0)throw Error("ODDSMAKER_SHADOW_UNAPPROVED_URL");
  const reserved=await sql.queryCommitted<{credits:number}>("select private.oddsmaker_reserve_shadow($1::uuid,$2::uuid,$3::integer,$4) credits",[approvalId,claim,index,request.url]);
  if(reserved.rows.length!==1||reserved.rows[0].credits!==plan[index].credits)throw Error("ODDSMAKER_SHADOW_RESERVATION_FAILED");
  if(request.signal.aborted)throw Error("ODDSMAKER_SHADOW_ABORTED");
  const response=await transport({...request,method:"GET",redirect:"error",retry:0});
  if(response.redirected||response.finalRedactedUrl!==request.url)throw Error("ODDSMAKER_SHADOW_REDIRECT");
  return {status:response.status,body:response.body};
 },clock,timeoutMs);
 return sender.run(plan.map(p=>({candidates:p.candidates})));
}
