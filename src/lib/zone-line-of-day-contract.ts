/** Client-side defense-in-depth for an already independently qualified, server-published line.
 * This cannot certify a quote. Only the authoritative server reader may return one. */
export type QualifiedLine = {
  id:string; sport:"nhl"|"ncaab"; eventId:string;
  matchup:string; market:"Moneyline"; selectionLabel:string; side:"home"|"away"; threshold:null;
  americanPrice:number; book:"FanDuel"; quotedAt:string; expiresAt:string; startAt:string;
  reasoning:string; gamblyText:string;
};
const validText=(s:unknown,max:number):s is string=>typeof s==="string"&&s.trim()===s&&s.length>0&&s.length<=max&&!/[\x00-\x1f\x7f]/.test(s);
export function parseQualifiedLine(raw:unknown, now=Date.now()):QualifiedLine|null {
  if(!raw||typeof raw!=="object")return null;
  const v=raw as Record<string,unknown>;
  if(!validText(v.id,128)||!validText(v.eventId,128)||typeof v.sport!=="string"||!["nhl","ncaab"].includes(v.sport)||
    !validText(v.matchup,160)||v.market!=="Moneyline"||!validText(v.selectionLabel,100)||(v.side!=="home"&&v.side!=="away")||
    v.book!=="FanDuel"||!validText(v.reasoning,220)||!validText(v.gamblyText,260)||
    v.threshold!==null||
    typeof v.americanPrice!=="number"||!Number.isSafeInteger(v.americanPrice)||Math.abs(v.americanPrice)<100||
    !validText(v.quotedAt,40)||!validText(v.expiresAt,40)||!validText(v.startAt,40))return null;
  const quoted=Date.parse(v.quotedAt),expiry=Date.parse(v.expiresAt),start=Date.parse(v.startAt);
  if(!Number.isFinite(now)||!Number.isFinite(quoted)||!Number.isFinite(expiry)||!Number.isFinite(start)||
    quoted>now||expiry<=now||start<=now||expiry>start||quoted>=expiry)return null;
  const eastern=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York"});
  if(eastern.format(start)!==eastern.format(now))return null;
  return {id:v.id,sport:v.sport as QualifiedLine["sport"],eventId:v.eventId,matchup:v.matchup,market:v.market,
    selectionLabel:v.selectionLabel,side:v.side,threshold:null,americanPrice:v.americanPrice,
    book:v.book,quotedAt:v.quotedAt,expiresAt:v.expiresAt,startAt:v.startAt,reasoning:v.reasoning,gamblyText:v.gamblyText};
}
export const sameQualifiedLine=(a:QualifiedLine,b:QualifiedLine)=>JSON.stringify(a)===JSON.stringify(b);
