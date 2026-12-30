/** Client-side defense-in-depth for an independently qualified, server-published line.
 * This cannot certify a quote. Only the authoritative server reader may return one.
 * NBA editorial display and current transfer are distinct: an approved recorded quote may
 * remain visible until display expiry, but no stale quote may be transferred. */
type CommonLine = {
  id:string;eventId:string;matchup:string;selectionLabel:string;
  americanPrice:number;book:"FanDuel";quotedAt:string;expiresAt:string;startAt:string;reasoning:string;
};
export type QualifiedMoneyline=CommonLine&{
  sport:"nhl"|"ncaab";market:"Moneyline";side:"home"|"away";threshold:null;gamblyText:string;
};
export type QualifiedNBARebounds=CommonLine&{
  sport:"nba";market:"Rebounds";athleteId:string;team:string;side:"over"|"under";threshold:number;
  quoteExpiresAt:string;transferEligible:boolean;gamblyText:string|null;availabilityLabel:"Availability reviewed; lineup unconfirmed";quoteStatus:"reviewed-last-seen"|"review-required";
};
export type QualifiedLine=QualifiedMoneyline|QualifiedNBARebounds;
const validText=(s:unknown,max:number):s is string=>typeof s==="string"&&s.trim()===s&&s.length>0&&s.length<=max&&!/[\x00-\x1f\x7f]/.test(s);
const eastern=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York"});
const gameDate=new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"America/New_York"});
export function parseQualifiedLine(raw:unknown, now=Date.now()):QualifiedLine|null {
  if(!raw||typeof raw!=="object")return null;
  const v=raw as Record<string,unknown>;
  if(!validText(v.id,128)||!validText(v.eventId,128)||!validText(v.matchup,160)||!validText(v.selectionLabel,100)||
    v.book!=="FanDuel"||!validText(v.reasoning,220)||
    typeof v.americanPrice!=="number"||!Number.isSafeInteger(v.americanPrice)||Math.abs(v.americanPrice)<100||
    !validText(v.quotedAt,40)||!validText(v.expiresAt,40)||!validText(v.startAt,40))return null;
  const quoted=Date.parse(v.quotedAt),expiry=Date.parse(v.expiresAt),start=Date.parse(v.startAt);
  if(!Number.isFinite(now)||!Number.isFinite(quoted)||!Number.isFinite(expiry)||!Number.isFinite(start)||
    quoted>now||expiry<=now||start<=now||expiry>start||quoted>=expiry||
    eastern.format(start)!==eastern.format(now))return null;
  const common:CommonLine={id:v.id,eventId:v.eventId,matchup:v.matchup,selectionLabel:v.selectionLabel,
    americanPrice:v.americanPrice,book:v.book,quotedAt:v.quotedAt,expiresAt:v.expiresAt,startAt:v.startAt,reasoning:v.reasoning};
  if(v.sport==="nhl"||v.sport==="ncaab"){
    if(v.market!=="Moneyline"||(v.side!=="home"&&v.side!=="away")||v.threshold!==null||!validText(v.gamblyText,260))return null;
    return {...common,sport:v.sport,market:v.market,side:v.side,threshold:null,gamblyText:v.gamblyText};
  }
  if(v.sport!=="nba"||v.market!=="Rebounds"||!validText(v.athleteId,20)||!/^\d+$/.test(v.athleteId)||
    !validText(v.team,4)||!/^[A-Z]{2,4}$/.test(v.team))return null;
  if((v.side!=="over"&&v.side!=="under")||typeof v.threshold!=="number"||v.threshold<=0||v.threshold>100||
    v.threshold%1!==0.5||!validText(v.quoteExpiresAt,40)||v.availabilityLabel!=="Availability reviewed; lineup unconfirmed"||(v.quoteStatus!=="reviewed-last-seen"&&v.quoteStatus!=="review-required")||typeof v.transferEligible!=="boolean"||
    (v.transferEligible&&v.quoteStatus!=="reviewed-last-seen")||
    (v.transferEligible?!validText(v.gamblyText,260):v.gamblyText!==null))return null;
  const quoteExpiry=Date.parse(v.quoteExpiresAt);
  if(!Number.isFinite(quoteExpiry)||quoteExpiry<=quoted||quoteExpiry>expiry)return null;
  const copy=`NBA: ${v.selectionLabel} ${v.side==="over"?"Over":"Under"} ${v.threshold} rebounds (${v.matchup}, ${gameDate.format(start)} ET)`;
  if(v.transferEligible&&v.gamblyText!==copy)return null;
  return {...common,sport:"nba",market:"Rebounds",athleteId:v.athleteId,team:v.team,side:v.side,threshold:v.threshold,
    quoteExpiresAt:v.quoteExpiresAt,transferEligible:v.transferEligible,gamblyText:v.gamblyText as string|null,availabilityLabel:v.availabilityLabel,quoteStatus:v.quoteStatus};
}
export const sameQualifiedLine=(a:QualifiedLine,b:QualifiedLine)=>JSON.stringify(a)===JSON.stringify(b);
export const lineSelectionLabel=(line:QualifiedLine)=>line.sport==="nba"?
  `${line.selectionLabel} ${line.side==="over"?"Over":"Under"} ${line.threshold} ${line.market}`:
  `${line.selectionLabel} ${line.market}`;
export function canTransferQualifiedLine(line:QualifiedLine,now=Date.now()):boolean{
  const parsed=parseQualifiedLine(line,now);
  if(!parsed)return false;
  return parsed.sport!=="nba"||(parsed.transferEligible&&parsed.quoteStatus==="reviewed-last-seen"&&typeof parsed.gamblyText==="string"&&Date.parse(parsed.quoteExpiresAt)>now);
}
