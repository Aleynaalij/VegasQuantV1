import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import pg from "pg";
import { createClient } from "@supabase/supabase-js";
const status=Object.fromEntries(fs.readFileSync(process.argv[2],"utf8").split("\n").flatMap(line=>{const m=/^([A-Z_]+)="?([^"\r\n]+)"?$/.exec(line);return m?[[m[1],m[2]]]:[];}));
const loopback=(u,protocol,port)=>{const parsed=new URL(u);assert.ok(["127.0.0.1","localhost"].includes(parsed.hostname));assert.equal(parsed.protocol,protocol);assert.equal(parsed.port,port);return u;};
const api=loopback(status.API_URL,"http:","54321"),dbUrl=loopback(status.DB_URL,"postgresql:","54322");
assert.ok(status.ANON_KEY,"local anon key required");
const key=status.ANON_KEY;
const db=new pg.Client({connectionString:dbUrl});
const sdk=()=>createClient(api,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
const claim=session=>JSON.parse(Buffer.from(session.access_token.split(".")[1],"base64url").toString("utf8"));
const checked=(r,label)=>{assert.equal(r.error,null,label+(r.error?" ("+r.error.code+")":""));return r.data;};
const deny=async(client,name,args={})=>{const r=await client.rpc(name,args);assert.ok(r.error,"expected denial "+name);assert.equal(r.data,null);assert.equal(r.error.code,"42501");};
const id="VQTEST00001";
const schedule=(revision=0)=>({p_expected_revision:revision,p_video_id:id,p_starts_at:new Date(Date.now()-1000).toISOString(),p_ends_at:new Date(Date.now()+3600000).toISOString(),p_approved:true});
const totp=secret=>{
  const chars="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits=0,acc=0,bytes=[];
  for(const c of secret.toUpperCase().replace(/=+$/,"")){const n=chars.indexOf(c);assert.ok(n>=0,"valid base32");acc=(acc<<5)|n;bits+=5;if(bits>=8){bits-=8;bytes.push((acc>>bits)&255);}}
  const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const hash=crypto.createHmac("sha1",Buffer.from(bytes)).update(counter).digest(),offset=hash[hash.length-1]&15;
  return String((hash.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,"0");
};
async function signed(name){
  const c=sdk(),email=name+"@example.test",password=crypto.randomBytes(24).toString("hex");
  const user=checked(await c.auth.signUp({email,password}),"local signup");
  assert.ok(user.session,"local email confirmation disabled");
  await c.auth.signOut();
  const signin=checked(await c.auth.signInWithPassword({email,password}),"local password sign in");
  const token=claim(signin.session);
  assert.equal(token.aal,"aal1");assert.equal(token.sub,user.user.id);assert.ok(token.session_id);
  return {c,uid:user.user.id};
}
async function verified(c){
  const factor=checked(await c.auth.mfa.enroll({factorType:"totp",friendlyName:"isolated-test"}),"enroll local TOTP");
  const challenge=checked(await c.auth.mfa.challenge({factorId:factor.id}),"challenge local TOTP");
  // Avoid expiry crossing during request. A previous-step code is not assumed accepted.
  if(Date.now()%30000>27000)await new Promise(r=>setTimeout(r,31000-Date.now()%30000));
  checked(await c.auth.mfa.verify({factorId:factor.id,challengeId:challenge.id,code:totp(factor.totp.secret)}),"verify local TOTP");
  const session=checked(await c.auth.getSession(),"local session").session;
  assert.equal(claim(session).aal,"aal2");
  assert.equal((await c.auth.mfa.getAuthenticatorAssuranceLevel()).data.currentLevel,"aal2");
  return session;
}
await db.connect();
try{
  await db.query(fs.readFileSync("tests/sql/zone-live-gotrue-schema.sql","utf8"));
  await db.query(fs.readFileSync("supabase/migrations/20261231035510_zone_live_broadcast_runtime.sql","utf8"));
  await db.query("notify pgrst, 'reload schema'");
  const anon=sdk();
  let ready=false;
  for(let i=0;i<15;i++){const r=await anon.rpc("zone_live_broadcast_read");if(!r.error){assert.equal(r.data,null);ready=true;break;}await new Promise(r=>setTimeout(r,1000));}
  assert.ok(ready,"local PostgREST resolves new RPC");
  await deny(anon,"zone_live_broadcast_admin_read");await deny(anon,"zone_live_broadcast_schedule",schedule());await deny(anon,"zone_live_broadcast_stop",{p_expected_revision:0});
  const owner=await signed("owner"),member=await signed("member");
  await db.query("insert into private.admin_users values($1)",[owner.uid]);
  for(const uid of [owner.uid,member.uid])await db.query("insert into private.age_checks values($1,'verified','current')",[uid]);
  await deny(owner.c,"zone_live_broadcast_admin_read");await deny(owner.c,"zone_live_broadcast_schedule",schedule());
  await deny(member.c,"zone_live_broadcast_admin_read");await deny(member.c,"zone_live_broadcast_schedule",schedule());
  await verified(member.c);await deny(member.c,"zone_live_broadcast_admin_read");await deny(member.c,"zone_live_broadcast_schedule",schedule());
  const ownerSession=await verified(owner.c),jwt=claim(ownerSession);
  const localSession=await db.query("select user_id,not_after from auth.sessions where id=$1",[jwt.session_id]);
  assert.equal(localSession.rows[0]?.user_id,owner.uid);
  let initial=checked(await owner.c.rpc("zone_live_broadcast_admin_read"),"owner AAL2 admin read");
  assert.deepEqual(initial,{revision:0,current:null,history:[]});
  const first=checked(await owner.c.rpc("zone_live_broadcast_schedule",schedule()),"owner AAL2 schedule");
  assert.equal(first.revision,1);assert.equal(first.actor_id,owner.uid);
  for(const c of [anon,member.c]){
    const row=checked(await c.rpc("zone_live_broadcast_read"),"sanitized public receipt");
    assert.deepEqual(Object.keys(row).sort(),["checked_at_ms","ends_at_ms","revision","starts_at_ms","video_id"]);
    assert.equal(row.video_id,id);assert.equal(row.revision,1);
    assert.ok((await c.schema("private").from("zone_live_broadcast_events").select("*")).error);
  }
  await deny(member.c,"zone_live_broadcast_stop",{p_expected_revision:1});
  // A signed-looking JWT with altered signature must fail at the real API gateway/PostgREST.
  const parts=ownerSession.access_token.split(".");parts[2]=(parts[2][0]==="A"?"B":"A")+parts[2].slice(1);
  const tampered=await fetch(api+"/rest/v1/rpc/zone_live_broadcast_admin_read",{method:"POST",headers:{apikey:key,Authorization:"Bearer "+parts.join("."),"Content-Type":"application/json"},body:"{}"});
  assert.equal(tampered.status,401);
  // Policy-version invalidation while the same real AAL2 token is still signed in.
  await db.query("update private.age_checks set policy_version='old' where user_id=$1",[owner.uid]);
  await deny(owner.c,"zone_live_broadcast_admin_read");await deny(owner.c,"zone_live_broadcast_stop",{p_expected_revision:1});
  await db.query("update private.age_checks set policy_version='current' where user_id=$1",[owner.uid]);
  const stopped=checked(await owner.c.rpc("zone_live_broadcast_stop",{p_expected_revision:1}),"owner AAL2 stop");
  assert.equal(stopped.revision,2);assert.equal(checked(await anon.rpc("zone_live_broadcast_read"),"public stop"),null);
  const audit=checked(await owner.c.rpc("zone_live_broadcast_admin_read"),"owner audit");
  assert.deepEqual(audit.history.map(r=>r.action),["stop","schedule"]);
  // Actual auth.sessions expiry; no new JWT minted, protected RPC fails closed.
  await db.query("update auth.sessions set not_after=now()-interval '1 second' where id=$1",[jwt.session_id]);
  await deny(owner.c,"zone_live_broadcast_admin_read");await deny(owner.c,"zone_live_broadcast_schedule",schedule(2));
  await db.query("delete from auth.sessions where id=$1",[jwt.session_id]);
  await deny(owner.c,"zone_live_broadcast_admin_read");await deny(owner.c,"zone_live_broadcast_schedule",schedule(2));
  assert.equal(checked(await anon.rpc("zone_live_broadcast_read"),"public remains inactive"),null);
  assert.equal((await db.query("select count(*)::integer as n from private.zone_live_broadcast_events")).rows[0].n,2);
  console.log("PASS real local GoTrue password/TOTP MFA, signed AAL1/AAL2 JWTs, PostgREST public/denied/admin schedule/stop, tampered JWT, age-policy change, expired/deleted live auth.sessions, audit");
}finally{await db.end();}
