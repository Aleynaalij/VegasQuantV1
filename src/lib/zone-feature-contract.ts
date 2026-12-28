/** New featured Zone state. Ordinary community feed polls are a different contract:
 * their RPC exposes aggregate totals pre-vote and permits toggles, and lacks expiry. */
export type FeaturedKind = "trivia" | "this-or-that";
export type FeaturedView =
  | { state:"auth-required" | "loading" | "error" | "unavailable" }
  | { state:"open"; id:string; kind:FeaturedKind; question:string; options:string[]; closesAt:string;
      mine:null; counts:null; total:null; answer:null; explanation:null; source:null }
  | { state:"voted" | "closed"; id:string; kind:FeaturedKind; question:string; options:string[]; closesAt:string;
      mine:number|null; counts:number[]|null; total:number|null; answer:number|null; explanation:string|null; source:string|null };
const obj=(v:unknown):Record<string,unknown>=>v && typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const finiteCount=(x:unknown):x is number=>typeof x==="number"&&Number.isSafeInteger(x)&&x>=0;
const clean=(x:unknown,max:number):x is string=>typeof x==="string"&&x.trim()===x&&x.length>0&&x.length<=max&&!/[\u0000-\u001f\u007f]/.test(x);
const time=(x:unknown)=>typeof x==="string"&&/(?:Z|[+-]\d\d:\d\d)$/.test(x)?Date.parse(x):NaN;
/** Validate a future server projection. It never generates a question, choice,
 * reward, answer, vote count or player eligibility. Pre-vote payload leaks fail closed. */
export function featuredView(input:unknown, now:number):FeaturedView {
  const v=obj(input);
  if (["auth-required","loading","error","unavailable"].includes(String(v.state)))
    return {state:v.state as "auth-required"|"loading"|"error"|"unavailable"};
  if (!["open","voted","closed"].includes(String(v.state)) ||
      !clean(v.id,36)||!uuid.test(v.id)||!clean(v.question,140) ||
      (v.kind!=="trivia"&&v.kind!=="this-or-that") || !Array.isArray(v.options) ||
      v.options.length!==(v.kind==="trivia"?4:2)||!v.options.every(x=>clean(x,60))||
      new Set(v.options.map(x=>x.toLowerCase())).size!==v.options.length ||
      !Number.isFinite(now)||!Number.isFinite(time(v.closesAt))) return {state:"unavailable"};
  // Client clock is only a display safety guard; server is authoritative for mutation.
  if (v.state==="open" && time(v.closesAt)<=now) return {state:"unavailable"};
  const base={id:v.id,kind:v.kind as FeaturedKind,question:v.question,options:v.options as string[],closesAt:v.closesAt as string};
  if(v.state==="open") {
    if ([v.mine,v.counts,v.total,v.answer,v.explanation,v.source].some(x=>x!==null)) return {state:"unavailable"};
    return {...base,state:"open",mine:null,counts:null,total:null,answer:null,explanation:null,source:null};
  }
  if(v.state==="closed" && time(v.closesAt)>now) return {state:"unavailable"};
  const n=base.options.length;
  const validIndex=(x:unknown):x is number=>finiteCount(x)&&x<n;
  if(v.state==="voted"&&!validIndex(v.mine)) return {state:"unavailable"};
  if(v.state==="closed" && v.mine!==null&&!validIndex(v.mine)) return {state:"unavailable"};
  // No result reveal to anyone who has not voted, even after close.
  if(v.mine===null) {
    if([v.counts,v.total,v.answer,v.explanation,v.source].some(x=>x!==null)) return {state:"unavailable"};
    return {...base,state:"closed",mine:null,counts:null,total:null,answer:null,explanation:null,source:null};
  }
  if (!Array.isArray(v.counts)||v.counts.length!==n||!v.counts.every(finiteCount)||
      !finiteCount(v.total)||v.total!==v.counts.reduce((a,b)=>a+b,0)||v.counts[v.mine as number]<1)
    return {state:"unavailable"};
  if(v.kind==="trivia") {
    if(!validIndex(v.answer)||!clean(v.explanation,600)||!clean(v.source,180)) return {state:"unavailable"};
  } else if(v.answer!==null||v.explanation!==null||v.source!==null) return {state:"unavailable"};
  return {...base,state:v.state as "voted"|"closed",mine:v.mine as number,counts:v.counts,total:v.total,
    answer:v.answer as number|null,explanation:v.explanation as string|null,source:v.source as string|null};
}
/** No automatic Bet of the Day authorization exists. Oddsmaker stays HOLD.
 * Never infer a verified recommendation from a title, ranking, L5 or feed popularity. */
export const betOfDay = () => ({state:"pass" as const,reason:"No qualifying independently verified current research."});
/** Rights-safe original text identity. No URL lookup or third-party image fetch. */
export function originalIdentityBadge(name:unknown, abbreviation?:unknown): string {
  if (typeof abbreviation==="string" && /^[A-Z0-9]{2,4}$/.test(abbreviation)) return abbreviation;
  if (typeof name!=="string") return "VQ";
  const parts=name.trim().split(/\s+/).filter(Boolean).map(x=>x.replace(/[^\p{L}\p{N}]/gu,"")).filter(Boolean);
  return (parts.length>1 ? [...parts[0]][0]+[...parts.at(-1)!][0] : [...(parts[0]??"")].slice(0,2).join("")).toUpperCase() || "VQ";
}
