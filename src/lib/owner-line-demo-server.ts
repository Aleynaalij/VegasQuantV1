import { productionOwnerConfig, verifyProductionOwner } from "./production-owner-preview";

/** No live picks, market data, stored publications, wager links or mutation. Synthetic UI proof. */
export async function ownerLineDemoResponse(req: Request, env: Record<string,string|undefined>, request: typeof fetch = fetch) {
  const headers = { "Cache-Control":"private, no-store", Vary:"Authorization, Origin", "X-Robots-Tag":"noindex", "X-Content-Type-Options":"nosniff" };
  const deny=()=>Response.json({enabled:false},{status:404,headers});
  const config=productionOwnerConfig(env);
  const url=new URL(req.url);
  if(!config || req.method!=="POST" || req.headers.get("origin")!==url.origin ||
    !["https://vegasquant.app","https://www.vegasquant.app","https://vegas-quant-v1.vercel.app"].includes(url.origin)) return deny();
  const token=req.headers.get("authorization")?.match(/^Bearer (\S+)$/)?.[1]??null;
  if(!await verifyProductionOwner(env,token,request)) return deny();
  try {
    // Read-only existing RPC independently rejects revoked/expired sessions via the database guard.
    // Only verify its response contract; notification counts are never returned to this caller.
    const live=await request(config.url+"/rest/v1/rpc/notification_drawer_counts_v1",{
      method:"POST",headers:{apikey:config.key,Authorization:"Bearer "+token,"Content-Type":"application/json"},body:"{}",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(5000)
    });
    if(!live.ok)return deny();
    const counts=await live.json();
    if(!["unread","unviewed","messages"].every(k=>Number.isSafeInteger(counts?.[k])&&counts[k]>=0)) return deny();
    return Response.json({enabled:true, demo:{
      matchup:"Sample City vs Example Bay", line:"Sample City Moneyline", price:"−110", book:"Mock sportsbook",
      reasoning:"Illustrative matchup context only; no real team, quote or recommendation.",
      research:"This fictional fixture demonstrates the card layout and simulated handoff. No live odds, availability or player evidence was used."
    }},{headers});
  } catch { return deny(); }
}
