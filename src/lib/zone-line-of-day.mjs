/**
 * Offline reviewer shortlist only. No reader, publisher, UI or wager integration.
 * Inputs are already-authorized, complete per-game source snapshots, plus a human's
 * source-checked contextual packet. This validates structure, not source authenticity.
 */
export const LINE_REVIEW_POLICY = "team-h2h-shadow-v1";
const MIN=60000, DAY=24*60*MIN, PRICE=30*MIN, SCHEDULE=6*MIN;
const SPORTS=["nba","nfl","nhl","ncaab"];
const ET=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York"});
const time=x=>typeof x==="string"?Date.parse(x):NaN;
const validAt=(t,now,ttl)=>Number.isFinite(t)&&t<=now&&now-t<ttl;
const str=x=>typeof x==="string"&&x.trim().length>0;
const uid=x=>typeof x==="string"&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const hash=x=>typeof x==="string"&&/^[0-9a-f]{64}$/i.test(x);
const odds=x=>Number.isInteger(x)&&Math.abs(x)>=100;
const host=url=>{try{const u=new URL(url);return u.protocol==="https:"&&!u.username&&!u.password?u.hostname:null}catch{return null}};
const sub=(name,domain)=>name===domain||name?.endsWith("."+domain);
const norm=s=>typeof s==="string"?s.trim().replace(/\s+/g," ").toLowerCase():"";
const cmp=(a,b)=>a<b?-1:a>b?1:0;
const official=(sport,url)=>{const h=host(url);return sport==="nba"?sub(h,"nba.com"):sport==="nfl"?sub(h,"nfl.com"):sport==="nhl"?sub(h,"nhl.com"):sport==="ncaab"?sub(h,"ncaa.com")||sub(h,"ncaa.org"):false};
const validGame=(g,now)=>g&&SPORTS.includes(g.sport)&&uid(g.id)&&typeof g.providerId==="string"&&/^[1-9]\d*$/.test(g.providerId??"")&&str(g.away)&&str(g.home)&&norm(g.away)!==norm(g.home)&&g.tbd===false&&/^(STATUS_)?(SCHEDULED|PRE_GAME|PREGAME)$/i.test(g.status??"")&&time(g.start)>now&&ET.format(time(g.start))===ET.format(now)&&validAt(time(g.scheduleObservedAt),now,SCHEDULE)&&official(g.sport,g.scheduleUrl);
const pair=(items,game)=>{
  if(!Array.isArray(items)||items.length!==2||items.some(o=>!o||!str(o.name)||!odds(o.price)))return null;
  const away=items.filter(o=>norm(o.name)===norm(game.away));
  const home=items.filter(o=>norm(o.name)===norm(game.home));
  return away.length===1&&home.length===1?{away:away[0].price,home:home[0].price}:null;
};
const latest=(rows,now)=>{
  if(!Array.isArray(rows)||rows.length===0||rows.some(r=>!r||!Number.isFinite(time(r.observed_at))||time(r.observed_at)>now))return null;
  const t=Math.max(...rows.map(r=>time(r.observed_at)));
  return rows.filter(r=>time(r.observed_at)===t);
};
/** Input: complete exact game/FanDuel/h2h rows, latest included even if incomplete.
 * NBA/NFL rows are nba_observations/source_observations; NHL/NCAAB sports_markets rows.
 * Never fill omitted outcomes using older rows. Exact name joins only; no fuzzy identity.
 */
export function teamMoneyline(game,rows,now){
  if(!validGame(game,now)||!Array.isArray(rows)||rows.length>500)return null;
  const relevant=rows.filter(r=>r?.game_id===game.id&&r.payload?.book==="FanDuel"&&r.payload?.market==="h2h");
  const top=latest(relevant,now);
  if(!top||!validAt(time(top[0].observed_at),now,PRICE))return null;
  const observed=time(top[0].observed_at);
  if(game.sport==="nba"||game.sport==="nfl"){
    if(top.length!==1)return null; // ties/ambiguity are holds
    const r=top[0],p=r.payload;
    if(r.kind!=="odds"||!uid(r.id)||!hash(r.fingerprint)||!sub(host(r.source),"the-odds-api.com")||
      norm(p.away_team)!==norm(game.away)||norm(p.home_team)!==norm(game.home)||!str(p.event_id)||
      !Number.isFinite(time(p.tipoff))||Math.abs(time(p.tipoff)-time(game.start))>15*MIN||
      time(p.provider_updated_at)!==observed||!Number.isFinite(time(r.recorded_at))||time(r.recorded_at)<observed||time(r.recorded_at)>now)return null;
    const prices=pair(p.outcomes,game);
    return prices&&{prices,observed,expiry:Math.min(observed+PRICE,time(game.start)),ids:[r.id],receipts:[r.fingerprint],storedSource:r.source};
  }
  if(top.length!==2)return null;
  if(top.some(r=>{const p=r.payload,s=p.source;return !uid(r.id)||!hash(r.fingerprint)||p.game_id!==game.id||p.sport!==game.sport||p.period!=="full_game"||
    p.settlement!==(game.sport==="nhl"?"including_overtime_shootout":"including_overtime")||p.line!==null||p.player!==null||p.athlete_id!==null||p.direction!==null||
    !["home","away"].includes(p.side)||norm(p.selection)!==norm(game[p.side])||time(p.observed_at)!==observed||!Number.isFinite(time(r.expires_at))||
    time(r.expires_at)!==time(p.expires_at)||time(r.expires_at)<=now||!hash(s?.sha256)||!sub(host(s?.url),"the-odds-api.com")||
    !validAt(time(s?.retrieved_at),now,PRICE)||time(s.retrieved_at)<observed}))return null;
  const [a,b]=top;
  if(a.id===b.id||a.payload.side===b.payload.side||a.payload.source.sha256!==b.payload.source.sha256||
    a.payload.source.url!==b.payload.source.url||a.payload.source.retrieved_at!==b.payload.source.retrieved_at)return null;
  const prices=pair(top.map(r=>({name:r.payload.selection,price:r.payload.odds})),game);
  const ordered=top.slice().sort((a,b)=>cmp(a.payload.side,b.payload.side));
  return prices&&{prices,observed,expiry:Math.min(observed+PRICE,time(game.start),...top.map(r=>time(r.expires_at))),ids:ordered.map(r=>r.id),receipts:ordered.map(r=>r.payload.source.sha256),storedSource:a.payload.source.url};
}
/** Packets are human supplied, not authenticated approval. Even a successful gate
 * returns REVIEW_ONLY, NEVER a published or verified recommendation. */
export function reviewCandidate(input,now){
  const hold=reason=>({state:"HOLD",reason});
  if(!Number.isFinite(now)||!input||!validGame(input.game,now))return hold("schedule");
  const g=input.game;
  if(input.market!=="h2h"||!["away","home"].includes(input.side)||input.player!=null)return hold("unsupported-market");
  if(input.rowsComplete!==true)return hold("incomplete-read");
  const q=teamMoneyline(g,input.rows,now);
  if(!q)return hold("quote");
  const c=input.bookEvidence;
  if(!c||!sub(host(c.url),"fanduel.com")||!hash(c.sha256)||c.gameId!==g.id||c.providerId!==g.providerId||c.market!=="h2h"||c.book!=="FanDuel"||
    c.away!==q.prices.away||c.home!==q.prices.home||!validAt(time(c.observedAt),now,PRICE)||c.sha256===q.receipts[0])return hold("corroboration");
  const e=input.context;
  if(!Array.isArray(e)||e.length>20)return hold("context");
  const valid=e.every(x=>x&&x.gameId===g.id&&x.providerId===g.providerId&&official(g.sport,x.url)&&hash(x.sha256)&&
    validAt(time(x.observedAt),now,DAY)&&ET.format(time(x.observedAt))===ET.format(now)&&str(x.detail)&&
    ["support","risk","availability"].includes(x.kind)&&["form","matchup","rest","roster","injury","weather","venue","goalie","qb"].includes(x.dimension));
  if(!valid)return hold("context");
  const support=e.filter(x=>x.kind==="support"&&x.side===input.side);
  const risk=e.filter(x=>x.kind==="risk"&&x.side===input.side);
  const availability=e.filter(x=>x.kind==="availability");
  if(new Set(support.map(x=>x.dimension)).size<2||!risk.length||risk.some(x=>!["low","moderate","material"].includes(x.severity)))return hold("context");
  // Availability concerns on either team block if unresolved; a roster-active flag is not clearance.
  if(availability.length!==2||new Set(availability.map(x=>x.side)).size!==2||
    availability.some(x=>!["away","home"].includes(x.side)||x.status!=="reviewed-no-unresolved-material-change"||!["roster","injury","goalie","qb"].includes(x.dimension)))return hold("availability");
  if(risk.some(x=>x.severity==="material"))return hold("material-risk");
  const expiry=Math.min(q.expiry,time(c.observedAt)+PRICE,time(g.scheduleObservedAt)+SCHEDULE,
    ...e.map(x=>time(x.observedAt)+DAY),time(g.start));
  if(expiry<=now)return hold("expired");
  return {state:"REVIEW_ONLY",policy:LINE_REVIEW_POLICY,sport:g.sport,gameId:g.id,providerId:g.providerId,start:g.start,
    market:"h2h",book:"FanDuel",side:input.side,selection:g[input.side],line:null,price:q.prices[input.side],
    oppositePrice:q.prices[input.side==="away"?"home":"away"],observedAt:new Date(q.observed).toISOString(),
    expiresAt:new Date(expiry).toISOString(),quoteIds:q.ids,quoteReceipts:q.receipts,
    supportingDimensions:[...new Set(support.map(x=>x.dimension))].sort(),risks:risk.map(x=>({...x})),
    sourcePacket:{scheduleUrl:g.scheduleUrl,storedQuoteSource:q.storedSource,bookEvidence:{...c},context:e.map(x=>({...x}))}};
}
/** Bounded deterministic shortlist by evidence completeness, risk and recency ONLY.
 * Duplicate contradictory game entries are held; no winner or publication is selected.
 */
export function editorialShortlist(inputs,now){
  if(!Array.isArray(inputs)||inputs.length>200)return {state:"UNAVAILABLE",reviews:[],holds:[]};
  const counts=new Map();
  for(const x of inputs){const k=x?.game?.sport+":"+x?.game?.id;counts.set(k,(counts.get(k)??0)+1)}
  const reviews=[],holds=[];
  for(const x of inputs){
    const k=x?.game?.sport+":"+x?.game?.id;
    const r=counts.get(k)!==1?{state:"HOLD",reason:"duplicate-game"}:reviewCandidate(x,now);
    if(r.state==="REVIEW_ONLY")reviews.push(r);else holds.push({game:k,reason:r.reason});
  }
  reviews.sort((a,b)=>b.supportingDimensions.length-a.supportingDimensions.length||
    a.risks.filter(x=>x.severity==="moderate").length-b.risks.filter(x=>x.severity==="moderate").length||
    time(b.observedAt)-time(a.observedAt)||time(a.start)-time(b.start)||cmp(a.sport,b.sport)||cmp(a.gameId,b.gameId));
  holds.sort((a,b)=>cmp(a.game,b.game)||cmp(a.reason,b.reason));
  const perSport=new Map();
  return {state:"REVIEW_ONLY",reviews:reviews.filter(x=>{const n=perSport.get(x.sport)??0;perSport.set(x.sport,n+1);return n<3}).slice(0,5),holds};
}
