// Actual local Supabase GoTrue JWTs + PostgREST RPCs, synthetic records only.
// No cloud credentials, no direct SQL with forged auth claims, no production access.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const drawerSha="418e0fe40583610074d1f5a2d6122880fe6bec105e5ec55242fee4aab70064f3";
const guardMd5="c55640116d9077b10a50b1ee84f02a66";
const fail=(label)=>{throw new Error(label)};
assert.equal(process.env.GITHUB_ACTIONS,"true","CI local runner required");
assert.equal(process.env.VQ_LOCAL_AUTH_TEST,"1","explicit disposable test flag required");
for(const name of ["SUPABASE_ACCESS_TOKEN","SUPABASE_DB_PASSWORD","SUPABASE_PROJECT_ID","SUPABASE_PROJECT_REF","NEXT_PUBLIC_SUPABASE_URL","SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY","SUPABASE_SECRET_KEY"]){
  if(process.env[name])fail("Refusing preconfigured cloud credential or endpoint: "+name);
}
const temp=fs.realpathSync(process.env.RUNNER_TEMP);
const report=fs.realpathSync(process.argv[2]);
assert.equal(path.dirname(path.dirname(report)),temp,"local fixture directory required");
assert.match(path.basename(path.dirname(report)),/^vq-notification-auth-/);
assert.equal(path.basename(report),"local-status.json");
const status=JSON.parse(fs.readFileSync(report,"utf8"));
const api=new URL(status.API_URL),database=new URL(status.DB_URL);
assert.equal(api.origin,"http://127.0.0.1:54321","loopback API only");
assert.equal(api.pathname,"/");assert.equal(api.search,"");assert.equal(api.hash,"");
assert.equal(database.hostname,"127.0.0.1","loopback DB only");
assert.equal(database.port,"54322");
assert.equal(database.pathname,"/postgres");assert.equal(database.username,"postgres");
assert.ok(["postgresql:","postgres:"].includes(database.protocol));
assert.equal(database.search,"");assert.equal(database.hash,"");
assert.ok(typeof status.ANON_KEY==="string"&&typeof status.SERVICE_ROLE_KEY==="string");
const anon=status.ANON_KEY,service=status.SERVICE_ROLE_KEY;
const dbEnv={PATH:process.env.PATH,PGHOST:"127.0.0.1",PGPORT:"54322",PGDATABASE:"postgres",PGUSER:"postgres",
  PGPASSWORD:decodeURIComponent(database.password),PGCONNECT_TIMEOUT:"5",PGSSLMODE:"disable"};
function sql(label,q){
  try{return execFileSync("psql",["-X","-qAt","-v","ON_ERROR_STOP=1"],{env:dbEnv,input:q,encoding:"utf8",stdio:["pipe","pipe","pipe"]}).trim()}
  catch{fail("Local SQL failed: "+label)}
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const fixed="2026-12-28T20:00:00Z";
const body=(value)=>JSON.stringify(value);
async function request(label,suffix,{method="POST",token=anon,key=anon,data,headers={}}={}){
  assert.ok(/^\/(auth|rest)\/v1\//.test(suffix),"actual local auth/rest paths only");
  const target=new URL(suffix,api);assert.equal(target.origin,api.origin);
  let response;
  try{response=await fetch(target,{method,headers:{apikey:key,Authorization:"Bearer "+token,"Content-Type":"application/json",...headers},body:data===undefined?undefined:body(data),redirect:"error",signal:AbortSignal.timeout(20000)})}catch{fail("Local HTTP failed: "+label)}
  const payload=await response.json().catch(()=>null);
  return {status:response.status,ok:response.ok,payload};
}
function success(label,r){if(!r.ok)fail(label+" failed HTTP "+r.status+" code "+(r.payload?.code??"unknown"));return r.payload}
function denial(label,r,codes,statuses){assert.ok(!r.ok&&statuses.includes(r.status)&&codes.includes(r.payload?.code),label+" denial: HTTP "+r.status+" code "+(r.payload?.code??"unknown"))}
const rpc=(token,name,data={})=>request(name,"/rest/v1/rpc/notification_drawer_"+name+"_v1",{token,data});
const count=async(token)=>success("counts",await rpc(token,"counts"));
const page=async(token,p_token=null,p_before=null,p_id=null)=>success("page",await rpc(token,"page",{p_token,p_before,p_id}));
const dismiss=async(token,p_id=null,p_version=null,p_event_count=null,p_snapshot=null)=>success("dismiss",await rpc(token,"dismiss",{p_id,p_version,p_event_count,p_snapshot}));
const drawer=fs.readFileSync(new URL("../../scripts/proposals/notification-drawer.sql",import.meta.url),"utf8");
assert.equal(createHash("sha256").update(drawer).digest("hex"),drawerSha,"reviewed drawer bytes");
const baseline=fs.readFileSync(new URL("./notification-drawer-auth-fixture.sql",import.meta.url),"utf8");
assert.equal(sql("empty local project","select (to_regclass('public.notifications') is null and case when to_regnamespace('private') is null then true else to_regprocedure('private.member_prop_lay_session_live()') is null end)::text"),"true");
assert.equal(sql("no existing users","select count(*) from auth.users"),"0");
sql("synthetic baseline",baseline);
assert.equal(sql("exact guard fingerprint","select md5(pg_get_functiondef('private.member_prop_lay_session_live()'::regprocedure))"),guardMd5);
sql("exact reviewed drawer",drawer);
sql("local PostgREST cache reload","notify pgrst, 'reload schema'");
const localPw=randomBytes(24).toString("base64url")+"Aa1!";
async function user(email){
  let a=success("local create user",await request("create user","/auth/v1/admin/users",{token:service,key:service,data:{email,password:localPw,email_confirm:true}}));
  assert.ok(uuid.test(a?.id??""),"synthetic Auth UUID");
  let signed=success("local password sign-in",await request("password sign-in","/auth/v1/token?grant_type=password",{data:{email,password:localPw}}));
  assert.ok(typeof signed?.access_token==="string","actual GoTrue JWT");
  const token=signed.access_token,claims=JSON.parse(Buffer.from(token.split(".")[1],"base64url").toString("utf8"));
  assert.equal(claims.sub,a.id);assert.equal(claims.role,"authenticated");assert.ok(uuid.test(claims.session_id??""),"live JWT exact session");
  assert.ok(claims.exp>Date.now()/1000);
  assert.equal(sql("actual session exists","select count(*) from auth.sessions where id='"+claims.session_id+"' and user_id='"+a.id+"'"),"1");
  return {id:a.id,token,session:claims.session_id,exp:claims.exp};
}
const A=await user("vq-owner-fixture@example.invalid"),B=await user("vq-other-fixture@example.invalid");
assert.notEqual(A.id,B.id);
sql("synthetic seeded rows",
  "insert into public.notifications(id,recipient_id,type,updated_at) select ('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'"+A.id+"','comment','"+fixed+"' from generate_series(1,45) i;"+
  "insert into public.notifications(id,recipient_id,type,updated_at,eligible) values('"+id(46)+"','"+A.id+"','pick','"+fixed+"',false),('"+id(47)+"','"+B.id+"','reply','"+fixed+"',true);"+
  "insert into private.notification_deliveries values(1,'"+id(1)+"')");
let state;
for(let attempt=0;attempt<20;attempt++){
  const r=await rpc(A.token,"counts");
  if(r.ok){state=r.payload;break}
  if(r.payload?.code!=="PGRST202")fail("RPC unavailable HTTP "+r.status+" code "+(r.payload?.code??"unknown"));
  await new Promise(resolve=>setTimeout(resolve,250));
}
assert.ok(state,"PostgREST schema cache ready");assert.equal(state.unread,45);
for(const name of ["counts","page","dismiss"]){
  const args=name==="dismiss"?{p_id:id(1),p_version:fixed,p_event_count:1,p_snapshot:null}:{};
  denial("guest "+name,await rpc(anon,name,args),["42501","PGRST202"],[401,403,404]);
}
let first=await page(A.token);assert.equal(first.items.length,40);assert.equal(first.counts.unread,45);
assert.ok(first.items.every(n=>n.recipient_id===A.id&&n.id!==id(46)));
let same=await page(A.token);assert.equal(same.snapshot,first.snapshot);assert.equal(same.snapshot_at,first.snapshot_at);
let last=first.items.at(-1),next=await page(A.token,first.snapshot,last.updated_at,last.id);
assert.equal(next.items.length,5);assert.ok(next.items.every(n=>n.recipient_id===A.id&&!first.items.some(x=>x.id===n.id)));
assert.equal((await count(B.token)).unread,1);
denial("foreign snapshot",await rpc(B.token,"page",{p_token:first.snapshot,p_before:null,p_id:null}),["P0001"],[400]);
denial("foreign Clear",await rpc(B.token,"dismiss",{p_id:null,p_version:null,p_event_count:null,p_snapshot:first.snapshot}),["P0001"],[400]);
assert.equal((await dismiss(B.token,id(1),fixed,1)).dismissed,0);
assert.equal((await count(A.token)).unread,45);
const forbidden=await request("private schema","/rest/v1/notification_drawer_snapshot_v1",{token:A.token,headers:{"Content-Profile":"private"},data:{recipient_id:A.id,slot:1,ids:[]}});
denial("private metadata direct API",forbidden,["PGRST106","42501"],[400,403,406]);
assert.equal(sql("column ACL","select (has_column_privilege('authenticated','private.notification_drawer_snapshot_v1','recipient_id','INSERT') and not has_column_privilege('authenticated','private.notification_drawer_snapshot_v1','slot','INSERT') and not has_column_privilege('authenticated','private.notification_drawer_snapshot_v1','ids','INSERT'))::text"),"true");
sql("same-clock grouped update and late arrival",
  "update public.notifications set event_count=2 where id='"+id(45)+"';insert into public.notifications(id,recipient_id,type,updated_at) values('"+id(48)+"','"+A.id+"','reply','"+fixed+"')");
assert.equal((await dismiss(A.token,id(45),fixed,1)).dismissed,0);
const clear=await dismiss(A.token,null,null,null,first.snapshot);assert.equal(clear.dismissed,44);assert.equal(clear.counts.unread,2);
const changed=await page(A.token);assert.deepEqual(changed.items.map(x=>x.id).sort(),[id(45),id(48)]);
assert.equal(changed.items.find(x=>x.id===id(45)).event_count,2);
assert.equal((await dismiss(A.token,id(45),fixed,2)).dismissed,1);
assert.equal((await dismiss(A.token,id(45),fixed,2)).dismissed,0);
assert.equal((await count(B.token)).unread,1);
console.log("PASS: two actual Auth JWTs, guest/foreign denial, exact typed snapshot, late event and same-clock grouped receipts, >40 Clear, direct metadata denial");

const logout=await request("local signout","/auth/v1/logout?scope=local",{token:A.token});
assert.ok(logout.ok,"actual GoTrue signout");
assert.equal(sql("revoked session gone","select count(*) from auth.sessions where id='"+A.session+"'"),"0");
assert.ok(A.exp>Date.now()/1000,"revoked JWT remains cryptographically unexpired");
for(const name of ["counts","page","dismiss"]){
  const args=name==="dismiss"?{p_id:id(48),p_version:fixed,p_event_count:1,p_snapshot:null}:{};
  denial("revoked "+name,await rpc(A.token,name,args),["42501"],[403]);
}
assert.equal((await count(B.token)).unread,1,"other account still live after local signout");
// Force only the disposable auth.sessions row's time-box expiry. Real B JWT stays unexpired;
// the exact production guard must refuse this server-side expired session independently of JWT exp.
sql("synthetic time-box expiration","update auth.sessions set not_after=now()-interval '1 second' where id='"+B.session+"'");
assert.ok(B.exp>Date.now()/1000,"session-expired JWT remains cryptographically unexpired");
for(const name of ["counts","page","dismiss"]){
  const args=name==="dismiss"?{p_id:id(47),p_version:fixed,p_event_count:1,p_snapshot:null}:{};
  denial("time-box expired "+name,await rpc(B.token,name,args),["42501"],[403]);
}
assert.equal(sql("original history retained","select count(*) from public.notifications"),"48");
assert.equal(sql("delivery retained","select count(*) from private.notification_deliveries"),"1");
assert.equal(sql("foreign/late rows unchanged","select count(*) from public.notifications where id in ('"+id(46)+"','"+id(47)+"','"+id(48)+"') and read_at is null and viewed_at is null"),"3");
console.log("PASS: actual GoTrue revocation and expired local session with still-unexpired JWT, no cross-owner mutation or physical history deletion");
