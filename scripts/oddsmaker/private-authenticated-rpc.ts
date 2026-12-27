import {createCipheriv,createDecipheriv,randomBytes,hkdfSync} from "node:crypto";
import {createServer,type IncomingMessage,type ServerResponse} from "node:http";
const LIMIT=24*1024*1024;
type Config={mode:"OFFLINE_SYNTHETIC"|"PROTECTED";runId:string;key:Uint8Array;route:string};
type Packet={id:string;iv:string;tag:string;data:string};
const json=(v:unknown)=>JSON.stringify(v);
function check(c:Config){if(c.key.byteLength!==32||!/^\d+:1$/.test(c.runId)||!/^\/v1\/(broker|witness)$/.test(c.route)||!["OFFLINE_SYNTHETIC","PROTECTED"].includes(c.mode))throw Error("PRIVATE_RPC_CONFIG");}
function cipherKey(c:Config,direction:string){return Buffer.from(hkdfSync("sha256",c.key,Buffer.from(c.runId),Buffer.from(c.route+":"+direction),32));}
function seal(c:Config,id:string,direction:string,value:unknown):Packet{
 const iv=randomBytes(12),cipher=createCipheriv("aes-256-gcm",cipherKey(c,direction),iv);
 cipher.setAAD(Buffer.from(json([c.runId,c.route,id,direction])));
 const plaintext=Buffer.from(json(value));if(plaintext.length>LIMIT/2)throw Error("PRIVATE_RPC_SIZE");
 const data=Buffer.concat([cipher.update(plaintext),cipher.final()]);
 return {id,iv:iv.toString("base64"),tag:cipher.getAuthTag().toString("base64"),data:data.toString("base64")};
}
function open(c:Config,p:Packet,id:string,direction:string):unknown{
 if(!p||Object.keys(p).sort().join(",")!=="data,id,iv,tag"||p.id!==id||! /^[a-f0-9]{32}$/.test(id)||typeof p.data!=="string"||p.data.length>LIMIT||typeof p.iv!=="string"||typeof p.tag!=="string")throw Error("PRIVATE_RPC_PACKET");
 const iv=Buffer.from(p.iv,"base64"),tag=Buffer.from(p.tag,"base64");if(iv.length!==12||tag.length!==16)throw Error("PRIVATE_RPC_PACKET");
 const d=createDecipheriv("aes-256-gcm",cipherKey(c,direction),iv);d.setAAD(Buffer.from(json([c.runId,c.route,id,direction])));d.setAuthTag(tag);
 return JSON.parse(Buffer.concat([d.update(Buffer.from(p.data,"base64")),d.final()]).toString("utf8"));
}
async function readBounded(s:AsyncIterable<Uint8Array|string>){const chunks:Buffer[]=[];let n=0;for await(const chunk of s){const b=Buffer.from(chunk);n+=b.length;if(n>LIMIT)throw Error("PRIVATE_RPC_SIZE");chunks.push(b);}return Buffer.concat(chunks);}
function finish(res:ServerResponse,status:number,body:string){res.writeHead(status,{"content-type":"application/json","cache-control":"no-store","content-length":Buffer.byteLength(body)});res.end(body);}
/** Private-network or reviewed TLS ingress only. The server's app-layer key
 * mutually authenticates encrypted request/response separately from TLS. No
 * public request data reaches a handler without a verified envelope. */
export function privateRpcServer(c:Config,handler:(body:unknown,signal:AbortSignal)=>Promise<unknown>){
 check(c);const server=createServer({requestTimeout:15000},async(req:IncomingMessage,res:ServerResponse)=>{
  const ctl=new AbortController(),timeout=setTimeout(()=>ctl.abort(),15000);res.on("close",()=>ctl.abort());
  try{
   if(req.method!=="POST"||req.url!==c.route||req.headers["content-type"]!=="application/json"||Number(req.headers["content-length"])>LIMIT)throw Error("PRIVATE_RPC_REQUEST");
   const p=JSON.parse((await readBounded(req)).toString("utf8")) as Packet,body=open(c,p,p.id,"request");
   if(ctl.signal.aborted)throw Error("PRIVATE_RPC_ABORTED");
   const result=await handler(body,ctl.signal);if(ctl.signal.aborted)throw Error("PRIVATE_RPC_ABORTED");
   finish(res,200,json(seal(c,p.id,"response",result)));
  }catch{if(!res.headersSent)finish(res,400,'{"error":"PRIVATE_RPC_DENIED"}');}
  finally{clearTimeout(timeout);}
 });server.headersTimeout=10000;return server;
}
/** Exact pinned destination, no redirects or automatic retry. Protected mode
 * requires HTTPS; HTTP is permitted only for an explicit loopback fixture. */
export function privateRpcClient(c:Config,endpoint:string){
 check(c);const u=new URL(endpoint);
 if(u.pathname!==c.route||u.search||u.hash||u.username||u.password||(u.protocol!=="https:"&&(c.mode!=="OFFLINE_SYNTHETIC"||u.protocol!=="http:"||u.hostname!=="127.0.0.1")))throw Error("PRIVATE_RPC_DESTINATION");
 return async(body:unknown,signal:AbortSignal)=>{
  if(signal.aborted)throw Error("PRIVATE_RPC_ABORTED");
  const id=randomBytes(16).toString("hex"),packet=json(seal(c,id,"request",body));
  const ctl=new AbortController(),abort=()=>ctl.abort(),timer=setTimeout(abort,15000);signal.addEventListener("abort",abort,{once:true});
  if(signal.aborted)abort();
  try{
   const r=await fetch(u.href,{method:"POST",redirect:"error",cache:"no-store",headers:{"content-type":"application/json"},body:packet,signal:ctl.signal});
   if(r.status!==200||r.redirected||r.url!==u.href||!r.body)throw Error("PRIVATE_RPC_DENIED");
   const rd=r.body.getReader(),chunks:Uint8Array[]=[];let n=0;try{while(true){const x=await rd.read();if(x.done)break;n+=x.value.byteLength;if(n>LIMIT)throw Error("PRIVATE_RPC_SIZE");chunks.push(x.value);}}finally{if(n>LIMIT)void rd.cancel().catch(()=>{});rd.releaseLock();}
   if(ctl.signal.aborted)throw Error("PRIVATE_RPC_ABORTED");
   return open(c,JSON.parse(Buffer.concat(chunks).toString("utf8")) as Packet,id,"response");
  }catch{throw Error("PRIVATE_RPC_HELD_NO_RETRY");}finally{clearTimeout(timer);signal.removeEventListener("abort",abort);}
 };
}
