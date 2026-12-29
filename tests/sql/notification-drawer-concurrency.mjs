// Ephemeral PostgreSQL only. Deliberately rejects external hosts / database names.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import fs from "node:fs";
if(process.env.PGHOST!=="127.0.0.1" || process.env.PGDATABASE!=="vq_notification_test" || process.env.PGUSER!=="postgres")
 throw Error("Refusing non-disposable notification database");
function run(sql,onLine){
 return new Promise(resolve=>{
  const p=spawn("psql",["-X","-qAt","-v","ON_ERROR_STOP=1"],{env:{...process.env},stdio:["pipe","pipe","pipe"]});
  let out="",err="";
  p.stdout.on("data",b=>{out+=b;onLine?.(out)});
  p.stderr.on("data",b=>err+=b);
  p.on("error",e=>resolve({code:1,out,err:String(e)}));
  p.on("close",code=>resolve({code,out,err}));
  p.stdin.end(sql);
 });
}
async function ok(sql){const r=await run(sql);assert.equal(r.code,0,r.err);return r.out.trim()}
const A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222",ID="33333333-3333-4333-8333-333333333333",ID2="44444444-4444-4444-8444-444444444444",OLD="2026-12-28T20:00:00Z",NEW="2026-12-28T20:01:00Z";
const auth=(uid=A,live=true)=>`set role authenticated; select set_config('app.uid','${uid}',false); select set_config('app.live','${live?'1':'0'}',false);\n`;
const json=out=>JSON.parse(out.trim().split("\n").filter(s=>s.startsWith("{")).at(-1));
await ok(`
 create role anon; create role authenticated; create schema private; create schema auth;
 grant usage on schema public,private,auth to authenticated,anon;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
 create function private.member_prop_lay_session_live() returns boolean language sql stable as $$select coalesce(current_setting('app.live',true),'')='1'$$;
 create table public.notifications(id uuid primary key,recipient_id uuid not null references auth.users(id),type text not null, actor_id uuid, updated_at timestamptz not null,event_count integer not null default 1,read_at timestamptz,viewed_at timestamptz,eligible boolean not null default true);
 create table private.notification_deliveries(id int primary key,notification_id uuid references public.notifications(id) on delete cascade);
 alter table public.notifications enable row level security;
 grant select,update(read_at,viewed_at) on public.notifications to authenticated;
 create policy own_read on public.notifications for select to authenticated using(recipient_id=auth.uid() and eligible);
 create policy own_update on public.notifications for update to authenticated using(recipient_id=auth.uid()) with check(recipient_id=auth.uid());
 insert into auth.users values('${A}'),('${B}');
 insert into public.notifications(id,recipient_id,type,updated_at) values('${ID}','${A}','reply','${OLD}');
 insert into private.notification_deliveries values(1,'${ID}');
`);
await ok(fs.readFileSync("scripts/proposals/notification-drawer.sql","utf8"));
// Two tabs with the same exact visible set must reuse one token and unchanged TTL.
const open=auth()+"begin;select public.notification_drawer_page_v1();select pg_sleep(0.4);commit;";
const same=await Promise.all([run(open),run(open)]);
assert(same.every(x=>x.code===0),JSON.stringify(same));
assert.equal(json(same[0].out).snapshot,json(same[1].out).snapshot);
assert.equal(json(same[0].out).snapshot_at,json(same[1].out).snapshot_at);
assert.equal(await ok(`select count(*) from private.notification_drawer_snapshot_v1 where recipient_id=\x27${A}\x27`),"1");
// Six direct insert captures plus two true connections competing for final eighth slot.
await ok(auth()+Array.from({length:6},()=>"insert into private.notification_drawer_snapshot_v1(recipient_id) values(auth.uid());").join("\n"));
const take=auth()+"begin;insert into private.notification_drawer_snapshot_v1(recipient_id) values(auth.uid());select pg_sleep(0.4);commit;";
const pair=await Promise.all([run(take),run(take)]);
assert.equal(pair.filter(x=>x.code===0).length,1,JSON.stringify(pair));
assert.match(pair.find(x=>x.code!==0).err,/refresh limit/);
assert.equal(await ok(`select count(*) from private.notification_drawer_snapshot_v1 where recipient_id='${A}'`),"8");
assert.equal(json(await ok(auth(B)+"select public.notification_drawer_page_v1();")).counts.unread,0);
// Two simultaneous same-version dismissals: exactly one receipt, no double count.
const dismiss=auth()+`select public.notification_drawer_dismiss_v1('${ID}','${OLD}',1,null);`;
const receipts=await Promise.all([run(dismiss),run(dismiss)]);
assert(receipts.every(x=>x.code===0),JSON.stringify(receipts));
assert.deepEqual(receipts.map(x=>json(x.out).dismissed).sort(),[0,1]);
assert.equal(await ok("select count(*) from public.notifications"),"1");
assert.equal(await ok("select count(*) from private.notification_deliveries"),"1");
// A separate undismissed row is required to exercise the UPDATE lock, not a pre-existing receipt.
await ok(`insert into public.notifications(id,recipient_id,type,updated_at) values(\x27${ID2}\x27,\x27${A}\x27,\x27reply\x27,\x27${OLD}\x27);`);
// Clear disposable expired snapshots before capturing the newly changed set.
await ok(`update private.notification_drawer_snapshot_v1 set captured_at=now()-interval \x2711 minutes\x27 where recipient_id=\x27${A}\x27`);
const prior=json(await ok(auth()+"select public.notification_drawer_page_v1();"));
// Hold a same-timestamp emitter update open; event_count distinguishes the grouped version.
let held;const marker=new Promise(r=>held=r);
const writer=run(`begin;update public.notifications set event_count=event_count+1,read_at=null,viewed_at=null where id='${ID2}';select 'holding';select pg_sleep(1);commit;`,out=>{if(out.includes("holding"))held()});
await Promise.race([marker,new Promise((_,reject)=>setTimeout(()=>reject(Error("writer marker missing")),5000))]);
const stale=await run(auth()+`select public.notification_drawer_dismiss_v1(\x27${ID2}\x27,\x27${OLD}\x27,1,null);`);assert.equal(stale.code,0,stale.err);assert.equal(json(stale.out).dismissed,0);
assert.equal((await writer).code,0);
assert.equal(json(await ok(auth()+"select public.notification_drawer_counts_v1();")).unread,1);
const changed=json(await ok(auth()+"select public.notification_drawer_page_v1();"));
assert.notEqual(changed.snapshot,prior.snapshot);assert.equal(changed.items[0].event_count,2);
assert.equal(json(await ok(auth()+`select public.notification_drawer_dismiss_v1(null,null,null,\x27${prior.snapshot}\x27);`)).dismissed,0);
assert.equal(json(await ok(auth()+"select public.notification_drawer_counts_v1();")).unread,1);
const denied=await run(auth(A,false)+"select public.notification_drawer_counts_v1();");
assert.notEqual(denied.code,0);assert.match(denied.err,/Session unavailable/);
const deniedWrite=await run(auth(A,false)+`select public.notification_drawer_dismiss_v1('${ID2}','${OLD}',2,null);`);
assert.notEqual(deniedWrite.code,0);assert.match(deniedWrite.err,/Session unavailable/);
assert.equal(await ok("select count(*) from private.notification_deliveries"),"1");
console.log("PASS true PostgreSQL connections: same-set reuse, 8-slot contention, exact receipt race, concurrent same-time grouped replacement, revoked synthetic session, no physical deletion");
