import { reviewCandidate } from "./zone-line-of-day.mjs";

const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const hash=x=>typeof x==="string"&&/^[0-9a-f]{64}$/i.test(x);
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
 * V1 requires exact current IDs. V2 permits a fresh complete identical-semantic pair only against independently packet-bound original receipts. Never reprice.
 */
export function lineOfDayFromReviewedSelection(packet,page,rows,now){
  if(!Number.isFinite(now)||!packet||!page||page.access!==true||page.version!==1||page.sport!==packet.game?.sport||!["nhl","ncaab"].includes(page.sport)||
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
  const originalIds=packet.expectedQuoteIds;
  if(pair.length!==2||new Set(pair.map(m=>m.id)).size!==2||!Array.isArray(originalIds)||
    originalIds.length!==2||new Set(originalIds).size!==2||!originalIds.every(uuid)||!pair.every(m=>uuid(m.id)))return null;
  const currentIds=pair.map(m=>m.id);
  const union=[...new Set([...originalIds,...currentIds])];
  // Reject missing/deleted, duplicate, foreign or unexpected rows; the stable
  // original selection remains the only publication and is never rewritten.
  if(rows.length!==union.length||rows.some(r=>!r||typeof r!=="object")||new Set(rows.map(r=>r.id)).size!==union.length||
    !rows.every(r=>union.includes(r.id)&&r.game_id===g.id)||!originalIds.includes(s.market_id))return null;
  const originals=originalIds.map(id=>rows.find(r=>r.id===id));
  const current=currentIds.map(id=>rows.find(r=>r.id===id));
  const equalFields=(a,b,fields)=>fields.every(k=>a?.[k]===b?.[k]);
  const identityFields=["game_id","sport","market","book","period","settlement","selection","side","line","player","athlete_id","direction","odds"];
  const envelopeFields=[...identityFields,"observed_at","expires_at"];
  const aligned=(a,b)=>a&&b&&equalFields(a,b,envelopeFields)&&equalFields(a.source,b.source,["sha256","url","retrieved_at"]);
  const original=originals.find(r=>r.id===s.market_id);
  const published=s.market;
  if(!published||!original||published.id!==original.id||published.side!==packet.side||
    !aligned(published,original.payload))return null;
  if(!pair.every(m=>aligned(m,current.find(r=>r.id===m.id)?.payload)))return null;
  const same=pair.find(m=>m.side===packet.side);
  if(!same)return null;
  const refresh=!currentIds.every(id=>originalIds.includes(id));
  let availabilityExpiry=Infinity;
  if(packet.receiptRefreshPolicy==="same-price-v2"){
    // Opt-in only: a legacy packet is not authority to attach a new receipt.
    // Preserve original exact fingerprints and receipt identities supplied at
    // approval, including both sides. Validate original at approval time.
    if(!Array.isArray(packet.originalQuoteAnchors)||
      packet.originalQuoteAnchors.length!==2||new Set(packet.originalQuoteAnchors.map(x=>x?.id)).size!==2||
      !originals.every(row=>{const a=packet.originalQuoteAnchors.find(x=>x?.id===row.id);
        return a&&hash(a.fingerprint)&&a.fingerprint===row.fingerprint&&hash(a.receiptSha256)&&
          a.receiptSha256===row.payload?.source?.sha256&&a.retrievedAt===row.payload.source.retrieved_at&&
          a.observedAt===row.observed_at&&a.expiresAt===row.expires_at;}))return null;
    const originalReview=reviewCandidate({...packet,rows:originals,rowsComplete:true},date(packet.approvedAt));
    if(originalReview.state!=="REVIEW_ONLY"||originalReview.price!==published.odds||
      originalReview.selection!==published.selection||date(s.published_at)<date(originalReview.observedAt))return null;
    // Same-day official availability is not automatically a fresh pregame
    // assessment. V2 additionally requires it within the price window.
    // Use the validated context from originalReview; never compute on untrusted malformed context.
    const availability=originalReview.sourcePacket.context.filter(x=>x.kind==="availability");
    availabilityExpiry=Math.min(...availability.map(x=>date(x.observedAt)+30*60000));
    if(availability.length!==2||!Number.isFinite(availabilityExpiry)||availabilityExpiry<=now)return null;
  }else if(refresh||packet.receiptRefreshPolicy!=null)return null;
  if(refresh){
    // Snapshot must be entirely newer, not a mixture or partial replacement.
    if(currentIds.some(id=>originalIds.includes(id))||
      !current.every(row=>date(row.observed_at)>date(originals[0].observed_at)&&
        row.payload?.source?.sha256!==originals[0].payload?.source?.sha256)||
      !current.every(row=>{const before=originals.find(r=>r.payload?.side===row.payload?.side);
        return before&&equalFields(before.payload,row.payload,identityFields);}))return null;
  }else if(!currentIds.includes(s.market_id))return null;
  const r=reviewCandidate({...packet,rows:current,rowsComplete:true},now);
  if(r.state!=="REVIEW_ONLY"||r.price!==same.odds||r.selection!==same.selection||
    !r.sourcePacket.context.some(x=>x.kind==="support"&&x.side===packet.side&&x.detail===packet.shortReason))return null;
  // Fresh receipt does not renew approval, publication, context or book evidence.
  const expiry=Math.min(date(r.expiresAt),date(s.expires_at),date(packet.reviewExpiresAt),
    date(stored.source.retrieved_at)+30*60000,date(stored.start_time),availabilityExpiry);
  if(!Number.isFinite(expiry)||expiry<=now)return null;
  const day=ET.format(date(stored.start_time));
  return {line:{id:s.id,sport:g.sport,eventId:g.providerId,matchup:g.away+" @ "+g.home,market:"Moneyline",
    selectionLabel:r.selection,side:r.side,threshold:null,americanPrice:r.price,book:"FanDuel",
    quotedAt:r.observedAt,expiresAt:new Date(expiry).toISOString(),startAt:g.start,reasoning:packet.shortReason,
    gamblyText:g.sport.toUpperCase()+": "+r.selection+" moneyline ("+g.away+" @ "+g.home+", "+day+" ET)"},
    // Private comparison factors only; the HTTP response never exposes these.
    evidenceCount:r.supportingDimensions.length,moderateRisks:r.risks.filter(x=>x.severity==="moderate").length,
    audit:{originalQuoteIds:originalIds.slice().sort(),originalReceipts:originals.map(row=>row.payload.source.sha256),
      currentQuoteIds:r.quoteIds,currentReceipts:r.quoteReceipts,receiptRefresh:refresh, originalFingerprints:originals.map(row=>row.fingerprint), currentFingerprints:current.map(row=>row.fingerprint)}};
}
export function bestReviewedLine(items){
  return items.filter(Boolean).slice().sort((a,b)=>b.evidenceCount-a.evidenceCount||
    a.moderateRisks-b.moderateRisks||date(b.line.quotedAt)-date(a.line.quotedAt)||
    date(a.line.startAt)-date(b.line.startAt)||a.line.id.localeCompare(b.line.id))[0]?.line??null;
}
