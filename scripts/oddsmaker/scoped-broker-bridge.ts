import type {BrokerDispatchRequest,ScopedCredentialBroker} from "./protected-shadow-runner.ts";
// Authenticated private transport is an explicit deployment boundary. Neither the
// runner nor wire client receives broker keys. A local/mock exchange is test-only.
type WireRequest=Omit<BrokerDispatchRequest,"signal">;
type WireResponse={ok:true;status:number;url:string;quota:Record<string,string>;body:Uint8Array}|{ok:false;code:"BROKER_HELD_NO_RETRY"};
const MAX=8*1024*1024;
type Exchange=(request:WireRequest,signal:AbortSignal)=>Promise<WireResponse>;
export function brokerBridgeClient(exchange:Exchange):ScopedCredentialBroker{
 return {async dispatchAuthorized(req){
  const {signal,...wire}=req;
  if(signal.aborted)throw Error("BROKER_BRIDGE_ABORT");
  // The caller may not supply arbitrary destinations: server rederives exact scope.
  const result=await exchange(structuredClone(wire),signal);
  if(signal.aborted||result.ok!==true||result.url!==req.redactedUrl||!Number.isSafeInteger(result.status)||result.status<200||result.status>599||!(result.body instanceof Uint8Array)||result.body.byteLength<1||result.body.byteLength>MAX)throw Error("BROKER_BRIDGE_HELD_NO_RETRY");
  const headers=new Headers();for(const name of ["x-requests-last","x-requests-used","x-requests-remaining"]){const v=result.quota[name];if(typeof v==="string"&&/^\d{1,12}$/.test(v))headers.set(name,v);}
  const r=new Response(Buffer.from(result.body),{status:result.status,headers});Object.defineProperty(r,"url",{value:result.url});return r;
 }};
}
// Serve only behind independent authenticated, encrypted, bounded RPC transport.
// Reject any raw secret fields; no exception, upstream URL or private key on wire.
export function brokerBridgeHandler(broker:ScopedCredentialBroker):Exchange{
 return async(wire,signal)=>{
  try{
   if(!wire||Object.keys(wire).sort().join(",")!==["approval","claimId","credits","manifest","method","ordinal","pilotId","plan","redactedUrl","redirect","retry","sourceHash","stage"].sort().join(",")||signal.aborted)throw Error("BROKER_WIRE_SCHEMA");
   const r=await broker.dispatchAuthorized({...wire,signal});if(signal.aborted||r.redirected||r.url!==wire.redactedUrl)throw Error("BROKER_RESPONSE_SCOPE");
   const raw=new Uint8Array(await r.arrayBuffer());if(raw.byteLength<1||raw.byteLength>MAX)throw Error("BROKER_RESPONSE_SIZE");
   const quota:Record<string,string>={};for(const name of ["x-requests-last","x-requests-used","x-requests-remaining"]){const v=r.headers.get(name);if(v!==null&&/^\d{1,12}$/.test(v))quota[name]=v;}
   return {ok:true,status:r.status,url:wire.redactedUrl,body:raw,quota};
  }catch{return {ok:false,code:"BROKER_HELD_NO_RETRY"};}
 };
}
