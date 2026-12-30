const uuid=x=>typeof x==="string"&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
const hash=x=>typeof x==="string"&&/^[0-9a-f]{64}$/i.test(x);
const date=x=>typeof x==="string"?Date.parse(x):NaN;
const text=x=>typeof x==="string"&&x===x.trim()&&x.length>0&&!/[\r\n\t]/.test(x);
const observed=x=>typeof x==="number"&&Number.isInteger(x)&&Math.abs(x)>=100&&Math.abs(x)<=10000;
const sameTime=(a,b)=>Number.isFinite(date(a))&&date(a)===date(b);
const ETDay=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York"});
const ET=new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"America/New_York"});
const leagueReport=x=>typeof x==="string"&&/^https:\/\/ak-static\.cms\.nba\.com\/referee\/injury\/Injury-Report_\d{4}-\d{2}-\d{2}_\d{2}_\d{2}(?:AM|PM)\.pdf$/.test(x);
const bookSource=(x,event)=>x==="https://api.the-odds-api.com/v4/sports/basketball_nba/events/"+event+"/odds";
const number=x=>typeof x==="number"?x:typeof x==="string"&&/^[0-9]+(?:\.[0-9]+)?$/.test(x)?Number(x):NaN;
export function parseNBAPropPacket(value){
  if(typeof value!=="string"||value.length>15000)return null;
  try{
    const p=JSON.parse(value);
    return p?.kind==="nba-editorial-prop-v1"&&p.game?.sport==="nba"&&uuid(p.game.id)&&uuid(p.selectionId)&&uuid(p.originalQuote?.id)&&uuid(p.reviewedQuote?.id)&&
      p.market==="player_rebounds"&&["Over","Under"].includes(p.direction)&&text(p.player)&&/^[0-9]+$/.test(p.athleteId)&&/^[A-Z]{2,4}$/.test(p.team)&&
      Number.isFinite(p.threshold)&&p.threshold>0&&p.threshold%1===0.5&&text(p.reviewer)&&text(p.shortReason)&&p.shortReason.length<=180&&
      typeof p.reviewedRationale==="string"&&typeof p.reviewedRisk==="string"&&typeof p.reviewedUnknowns==="string"&&
      p.reviewedRationale.includes(p.shortReason)&&p.reviewedRisk.length>0&&p.reviewedUnknowns.length>0&&
      hash(p.originalQuote.fingerprint)&&hash(p.reviewedQuote.fingerprint)&&observed(p.originalQuote.odds)&&observed(p.reviewedQuote.odds)&&
      Number.isFinite(date(p.approvedAt))&&Number.isFinite(date(p.evidenceReviewedAt))&&Number.isFinite(date(p.reviewExpiresAt))&&p.availability&&
      p.availability.status==="not-listed-lineup-unconfirmed"&&p.availability.athleteId===p.athleteId&&p.availability.team===p.team&&p.availability.gameId===p.game.id&&
      p.availability.bothTeamsReported===true&&leagueReport(p.availability.url)&&hash(p.availability.sha256)&&
      Number.isFinite(date(p.availability.checkedAt))&&Number.isFinite(date(p.availability.reportAt))&&
      date(p.availability.reportAt)<=date(p.availability.checkedAt)&&p.game.scheduleUrl==="https://www.espn.com/nba/game/_/gameId/"+p.game.providerId&&
      /^[0-9]+$/.test(p.game.providerId)&&/^[0-9a-f]{32}$/i.test(p.game.quoteEventId)&&text(p.game.away)&&text(p.game.home)&&
      /^[A-Z]{2,4}$/.test(p.game.awayCode)&&/^[A-Z]{2,4}$/.test(p.game.homeCode)&&p.game.awayCode!==p.game.homeCode&&
      [p.game.awayCode,p.game.homeCode].includes(p.team)&&uuid(p.historyGameId)&&text(p.publicationKey)&&Number.isFinite(date(p.publishedAt))&&Number.isFinite(date(p.publicationExpiresAt))&&
      (p.supersedesId===null||uuid(p.supersedesId))&&Number.isFinite(date(p.game.startAt))?p:null;
  }catch{return null;}
}
function validQuote(row,anchor,p,now){
  const g=p.game,q=row?.payload;
  if(!row||row.id!==anchor.id||row.fingerprint!==anchor.fingerprint||row.game_id!==g.id||row.kind!=="prop"||row.provider!=="The Odds API NBA props"||
    !bookSource(row.source,g.quoteEventId)||q?.book!=="FanDuel"||q.market!==p.market||q.event_id!==g.quoteEventId||
    q.away_team!==g.away||q.home_team!==g.home||!Number.isFinite(date(q.tipoff))||Math.abs(date(q.tipoff)-date(g.startAt))>15*60000||
    !sameTime(row.observed_at,anchor.observedAt)||!sameTime(row.recorded_at,anchor.recordedAt)||!sameTime(row.observed_at,q.provider_updated_at)||
    date(row.observed_at)>date(row.recorded_at)||date(row.recorded_at)>now||!Array.isArray(q.outcomes)||q.outcomes.length>500)return false;
  const xs=q.outcomes.filter(x=>x?.description===p.player);
  return xs.length===2&&xs.every(x=>x.point===p.threshold&&observed(x.price))&&
    xs.filter(x=>x.name==="Over").length===1&&xs.filter(x=>x.name==="Under").length===1&&xs.find(x=>x.name===p.direction)?.price===anchor.odds;
}
/** An explicitly owner-reviewed, immutable NBA editorial is not a live bet.
 * Keep approved last-seen observation (not price of original publication) even if the latest
 * snapshot changes, with an explicit re-review status and no transfer. Never infer game participation from no injury listing.
 * Transfer is separately gated; a stale observed editorial can remain useful before kickoff. */
export function nbaEditorialLine(p,publication,game,original,reviewed,latest,changedInjury,history,now){
  if(!Number.isFinite(now)||!p||!publication||!game||!Array.isArray(latest)||latest.length>2||!Array.isArray(changedInjury)||changedInjury.some(row=>{const status=row?.payload?.status;return typeof status!=="string"||!["available","active","probable"].includes(status.toLowerCase());})||
    !history||history.athlete_id!==p.athleteId||history.player!==p.player||history.game_id!==p.historyGameId||history.team!==(p.team===p.game.awayCode?p.game.away:p.game.home)||history.played!==true)return null;
  const g=p.game,s=publication,a=p.availability;
  if(s.id!==p.selectionId||s.publication_key!==p.publicationKey||s.game_id!==g.id||s.player!==p.player||s.market!==p.market||
    s.direction!==p.direction||number(s.line)!==p.threshold||s.book!=="FanDuel"||s.analysis_kind!=="QUALITATIVE_EDITORIAL"||
    s.quote_observation_id!==p.originalQuote.id||s.evidence?.athlete_id!==p.athleteId||s.supersedes_id!==p.supersedesId||
    s.rationale!==p.reviewedRationale||s.risk!==p.reviewedRisk||s.unknowns!==p.reviewedUnknowns||s.odds!==p.originalQuote.odds||
    !sameTime(s.quote_observed_at,p.originalQuote.observedAt)||!sameTime(s.quote_recorded_at,p.originalQuote.recordedAt)||
    !sameTime(s.published_at,p.publishedAt)||!sameTime(s.expires_at,p.publicationExpiresAt)||s.quote_source_url!==original?.source||
    !Number.isFinite(date(s.published_at))||date(s.published_at)>date(p.approvedAt)||date(p.approvedAt)>date(p.evidenceReviewedAt)||date(p.evidenceReviewedAt)>now||
    date(p.approvedAt)<date(p.reviewedQuote.recordedAt)||date(p.reviewedQuote.observedAt)<date(p.originalQuote.observedAt)||date(a.checkedAt)>date(p.evidenceReviewedAt)||date(a.reportAt)>date(a.checkedAt)||
    ETDay.format(date(a.reportAt))!==ETDay.format(now)||ETDay.format(date(s.published_at))!==ETDay.format(now))return null;
  if(game.id!==g.id||game.provider_id!==g.providerId||!sameTime(game.tipoff,g.startAt)||game.tipoff_tbd!==false||
    game.status!=="STATUS_SCHEDULED"||game.away_score!==null||game.home_score!==null||game.away_team!==g.away||game.home_team!==g.home||
    game.away_abbreviation!==g.awayCode||game.home_abbreviation!==g.homeCode||game.source!==g.scheduleUrl)return null;
  if(!validQuote(original,p.originalQuote,p,now)||!validQuote(reviewed,p.reviewedQuote,p,now))return null;
  const latestExact=latest.length>0&&validQuote(latest[0],p.reviewedQuote,p,now)&&
    (latest.length===1||date(latest[0].observed_at)>date(latest[1].observed_at));
  const quoteStatus=latestExact?"reviewed-last-seen":"review-required";
  const expiry=Math.min(date(s.expires_at),date(p.reviewExpiresAt),date(game.tipoff),date(a.reportAt)+8*60*60000);
  const quoteExpiresAt=Math.min(expiry,date(reviewed.observed_at)+30*60000);
  if(!Number.isFinite(expiry)||expiry<=now||!Number.isFinite(quoteExpiresAt))return null;
  // No independent quote/affirmative participation evidence in this first adapter.
  // Today's owner-approved card can display, but can never offer a handoff.
  const transferEligible=false;
  return {id:s.id,sport:"nba",eventId:g.providerId,matchup:g.away+" @ "+g.home,market:"Rebounds",selectionLabel:p.player,
    athleteId:p.athleteId,team:p.team,side:p.direction.toLowerCase(),threshold:p.threshold,americanPrice:p.reviewedQuote.odds,book:"FanDuel",
    quotedAt:new Date(date(reviewed.observed_at)).toISOString(),quoteStatus,quoteExpiresAt:new Date(quoteExpiresAt).toISOString(),
    expiresAt:new Date(expiry).toISOString(),startAt:new Date(date(game.tipoff)).toISOString(),
    reasoning:p.shortReason,availabilityLabel:"Availability reviewed; lineup unconfirmed",transferEligible,gamblyText:null};
}
