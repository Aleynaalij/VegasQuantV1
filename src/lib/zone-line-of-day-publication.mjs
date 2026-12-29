import { reviewCandidate } from "./zone-line-of-day.mjs";

const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const date=x=>typeof x==="string"?Date.parse(x):NaN;
const clean=x=>typeof x==="string"&&x===x.trim()&&x.length>0&&!/[\r\n\t]/.test(x);
const ETDay=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York"});
const ET=new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"America/New_York"});

/** Server-only config is an explicit owner-reviewed evidence packet, never client input.
 * No configured packet = no eligible publication. This is a shape check, not authentication
 * of the reviewer or the sources. Deployment/config approval is separate from this draft.
 */
export function parseLineReviewPackets(value){
  if(typeof value!=="string"||value.length>150000)return [];
  try{
    const parsed=JSON.parse(value);
    if(!Array.isArray(parsed)||parsed.length>10||parsed.some(p=>!p||!uuid(p.selectionId)||!uuid(p.game?.id)||!["nhl","ncaab"].includes(p.game.sport)))return [];
    if(new Set(parsed.map(p=>p.selectionId)).size!==parsed.length||new Set(parsed.map(p=>p.game.id)).size!==parsed.length)return [];
    return parsed;
  }catch{return []}
}

/** The RPC envelope is from the normal member RLS reader, not the service role.
 * Bind the exact current quote pair, not a price copied from a publication's body.
 * Reject publications whose underlying quote ID was superseded, removed or expired.
 */
export function lineOfDayFromReviewedSelection(packet,page,rows,now){
  if(!packet||!page||page.access!==true||page.version!==1||page.sport!==packet.game?.sport||!["nhl","ncaab"].includes(page.sport)||
    !Number.isFinite(date(page.generated_at))||date(page.generated_at)>now||now-date(page.generated_at)>=2*60000||!Array.isArray(page.games)||!Array.isArray(page.selections)||!Array.isArray(page.markets)||!Array.isArray(rows))return null;
  const g=packet.game;
  const selected=page.selections.filter(s=>s?.id===packet.selectionId);
  const matches=page.games.filter(x=>x?.id===g.id);
  if(selected.length!==1||matches.length!==1)return null;
  const s=selected[0], stored=matches[0];
  if(s.classification!=="QUALITATIVE_EDITORIAL"||s.game_id!==g.id||!uuid(s.id)||!uuid(s.market_id)||
    !Number.isFinite(date(s.published_at))||date(s.published_at)>now||ETDay.format(date(s.published_at))!==ETDay.format(now)||date(s.expires_at)<=now||
    !Number.isFinite(date(s.expires_at))||!clean(packet.shortReason)||packet.shortReason.length>210||
    !clean(packet.reviewer)||packet.reviewedWhy!==s.why||packet.reviewedRisk!==s.risk||
    typeof s.why!=="string"||typeof s.risk!=="string"||!s.why.includes(packet.shortReason)||
    !Number.isFinite(date(packet.approvedAt))||date(packet.approvedAt)<date(s.published_at)||date(packet.approvedAt)>now||
    !Number.isFinite(date(packet.reviewExpiresAt))||date(packet.reviewExpiresAt)<=now)return null;
  if(stored.sport!==g.sport||stored.provider_id!==g.providerId||stored.start_time!==g.start||
    stored.start_time_tbd!==false||stored.completed!==false||stored.status!==g.status||
    stored.away?.name!==g.away||stored.home?.name!==g.home||!Number.isFinite(date(stored.source?.retrieved_at))||
    date(stored.source.retrieved_at)>now||now-date(stored.source.retrieved_at)>=30*60000)return null;
  const pair=page.markets.filter(m=>m?.game_id===g.id&&m.market==="h2h"&&m.book==="FanDuel");
  if(pair.length!==2||new Set(pair.map(m=>m.id)).size!==2||rows.length!==2||!Array.isArray(packet.expectedQuoteIds)||
    packet.expectedQuoteIds.length!==2||new Set(packet.expectedQuoteIds).size!==2)return null;
  const ids=pair.map(m=>m.id).sort();
  if(!ids.every((id,i)=>id===packet.expectedQuoteIds.slice().sort()[i])||!ids.includes(s.market_id)||
    !rows.every(r=>ids.includes(r.id)&&r.game_id===g.id))return null;
  const published=s.market;
  const same=pair.find(m=>m.id===s.market_id);
  if(!published||!same||published.id!==same.id||published.game_id!==g.id||
    published.side!==packet.side||same.side!==packet.side||published.selection!==same.selection||
    published.odds!==same.odds||published.observed_at!==same.observed_at||
    published.market!=="h2h"||published.period!=="full_game"||
    published.line!==null||published.book!=="FanDuel")return null;
  const aligned=pair.every(m=>{const a=rows.find(r=>r.id===m.id)?.payload;return a&&a.game_id===m.game_id&&a.book===m.book&&
    a.market===m.market&&a.side===m.side&&a.odds===m.odds&&a.selection===m.selection&&a.observed_at===m.observed_at&&
    a.expires_at===m.expires_at&&a.source?.sha256===m.source?.sha256;});
  if(!aligned)return null;
  const r=reviewCandidate({...packet,rows,rowsComplete:true},now);
  if(r.state!=="REVIEW_ONLY"||r.price!==same.odds||r.selection!==same.selection||
    !r.sourcePacket.context.some(x=>x.kind==="support"&&x.side===packet.side&&x.detail===packet.shortReason))return null;
  // A refresh changes the quote identity, requiring renewed review. Never silently substitute.
  const expiry=Math.min(date(r.expiresAt),date(s.expires_at),date(packet.reviewExpiresAt),
    date(stored.source.retrieved_at)+30*60000,date(stored.start_time));
  if(!Number.isFinite(expiry)||expiry<=now)return null;
  const day=ET.format(date(stored.start_time));
  return {line:{id:s.id,sport:g.sport,eventId:g.providerId,matchup:g.away+" @ "+g.home,market:"Moneyline",
    selectionLabel:r.selection,side:r.side,threshold:null,americanPrice:r.price,book:"FanDuel",
    quotedAt:r.observedAt,expiresAt:new Date(expiry).toISOString(),startAt:g.start,reasoning:packet.shortReason,
    gamblyText:g.sport.toUpperCase()+": "+r.selection+" moneyline ("+g.away+" @ "+g.home+", "+day+" ET)"},
    // Private comparison factors only; the HTTP response never exposes these.
    evidenceCount:r.supportingDimensions.length,moderateRisks:r.risks.filter(x=>x.severity==="moderate").length};
}
export function bestReviewedLine(items){
  return items.filter(Boolean).slice().sort((a,b)=>b.evidenceCount-a.evidenceCount||
    a.moderateRisks-b.moderateRisks||date(b.line.quotedAt)-date(a.line.quotedAt)||
    date(a.line.startAt)-date(b.line.startAt)||a.line.id.localeCompare(b.line.id))[0]?.line??null;
}
