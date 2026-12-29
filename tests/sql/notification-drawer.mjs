import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import fs from "node:fs";
const db=new PGlite();
await db.exec(`
 create role anon;create role authenticated;create schema private;create schema auth;
 grant usage on schema public,private,auth to authenticated,anon;
 create table auth.users(id uuid primary key);
 create function private.member_prop_lay_session_live() returns boolean language sql stable as $$select coalesce(current_setting('app.live',true),'')='1'$$;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
 create table public.notifications(id uuid primary key,recipient_id uuid not null references auth.users(id),type text not null,
  actor_id uuid,updated_at timestamptz not null,event_count integer not null default 1,read_at timestamptz,viewed_at timestamptz,eligible boolean not null default true);
 create table private.notification_deliveries(id int primary key,notification_id uuid references public.notifications(id) on delete cascade);
 alter table public.notifications enable row level security;
 grant select,update(read_at,viewed_at) on public.notifications to authenticated;
 create policy own_read on public.notifications for select to authenticated using(recipient_id=auth.uid() and eligible);
 create policy own_update on public.notifications for update to authenticated using(recipient_id=auth.uid()) with check(recipient_id=auth.uid());
`);
await db.exec(fs.readFileSync("scripts/proposals/notification-drawer.sql","utf8"));
const A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222";
await db.query("insert into auth.users values($1),($2)",[A,B]);
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
for(let n=1;n<=155;n++)await db.query("insert into public.notifications(id,recipient_id,type,updated_at,read_at) values($1,$2,'comment',now()-interval '1 day',case when $3::int=155 then now() else null end)",[id(n),A,n]);
await db.query("insert into public.notifications(id,recipient_id,type,updated_at,eligible) values($1,$2,'pick',now(),false),($3,$4,'reply',now(),true)",[id(156),A,id(157),B]);
await db.query("insert into private.notification_deliveries values(1,$1)",[id(1)]);
const as=async actor=>{await db.exec("reset role;set role authenticated");await db.query("select set_config('app.uid',$1,false),set_config('app.live','1',false)",[actor])};
const page=async(t=null,b=null,i=null)=>(await db.query("select public.notification_drawer_page_v1($1,$2,$3) x",[t,b,i])).rows[0].x;
const dismiss=async(i=null,v=null,t=null,events=i?1:null)=>(await db.query("select public.notification_drawer_dismiss_v1($1,$2,$3,$4) x",[i,v,events,t])).rows[0].x;
await db.exec("set role anon");await assert.rejects(db.query("select public.notification_drawer_page_v1()"));
await as(A);
for(const sql of [
 "insert into private.notification_drawer_snapshot_v1(recipient_id,ids) values(auth.uid(),'{}'::uuid[])",
 "insert into private.notification_drawer_snapshot_v1(recipient_id,versions) values(auth.uid(),'{}'::timestamptz[])",
 "insert into private.notification_drawer_snapshot_v1(recipient_id,event_counts) values(auth.uid(),'{}'::integer[])",
 "insert into private.notification_drawer_snapshot_v1(recipient_id,slot) values(auth.uid(),1)",
 "insert into private.notification_drawer_snapshot_v1(recipient_id,captured_at) values(auth.uid(),now())",
 "insert into private.notification_drawer_snapshot_v1(recipient_id,token) values(auth.uid(),gen_random_uuid())",
])await assert.rejects(db.exec(sql),/permission denied/i);
await assert.rejects(db.query("insert into private.notification_drawer_snapshot_v1(recipient_id) values($1)",[B]),/Invalid recipient|row-level security/);
const direct=(await db.query("insert into private.notification_drawer_snapshot_v1(recipient_id) values(auth.uid()) returning token,cardinality(ids) ids_count,cardinality(versions) versions_count,cardinality(event_counts) events_count,slot")).rows[0];
assert.equal(direct.ids_count,155);assert.equal(direct.versions_count,155);assert.equal(direct.events_count,155);assert.equal(direct.slot,1);
assert.equal((await db.query("select count(*)::int n from private.notification_drawer_snapshot_v1 where token=$1 and ($2::uuid=any(ids) or $3::uuid=any(ids))",[direct.token,id(156),id(157)])).rows[0].n,0);
const s=await page();assert.equal(s.items.length,40);assert.equal(s.counts.unread,154);
assert.equal(s.snapshot,direct.token);
const same=await page();assert.equal(same.snapshot,s.snapshot);assert.equal(same.snapshot_at,s.snapshot_at);
assert.equal((await db.query("select count(*)::int n from private.notification_drawer_snapshot_v1")).rows[0].n,1);
const last=s.items.at(-1);const next=await page(s.snapshot,last.updated_at,last.id);assert.equal(next.items.length,40);assert(!next.items.some(n=>s.items.some(p=>p.id===n.id)));
await db.query("select set_config('app.live','0',false)");
await assert.rejects(db.query("select public.notification_drawer_counts_v1()"),/Session unavailable/);
await assert.rejects(page(),/Session unavailable/);await assert.rejects(dismiss(null,null,s.snapshot),/Session unavailable/);
await assert.rejects(db.exec("insert into private.notification_drawer_snapshot_v1(recipient_id) values(auth.uid())"),/Invalid recipient\/session|row-level security/);
assert.equal((await db.query("select count(*)::int n from private.notification_drawer_snapshot_v1")).rows[0].n,0);
await as(B);await assert.rejects(dismiss(null,null,s.snapshot));const dormant=await page();assert.equal(dormant.counts.unread,1);
assert.equal((await dismiss(id(1),s.items[0].updated_at)).dismissed,0);
await db.exec("reset role");
// Two changed grouped versions: one timestamp changes; the other changes ONLY event_count.
const sameOld=(await db.query("select updated_at::text updated_at from public.notifications where id=$1",[id(154)])).rows[0].updated_at;
await db.query("update public.notifications set updated_at=clock_timestamp(),event_count=event_count+1,read_at=null,viewed_at=null where id=$1",[id(155)]);
await db.query("update public.notifications set event_count=event_count+1,read_at=null,viewed_at=null where id=$1",[id(154)]);
await db.query("insert into public.notifications(id,recipient_id,type,updated_at) values($1,$2,'reply',now()-interval '2 days')",[id(158),A]);
// Simulate expiry of a dormant recipient without touching that actor's rows.
await db.query("update private.notification_drawer_snapshot_v1 set captured_at=now()-interval '11 minutes' where recipient_id=$1",[B]);
await as(A);const changed=await page();assert.notEqual(changed.snapshot,s.snapshot);
const cleared=await dismiss(null,null,s.snapshot);assert.equal(cleared.dismissed,153);assert.equal(cleared.counts.unread,3);
const after=await page();assert.deepEqual(after.items.map(n=>n.id).sort(),[id(154),id(155),id(158)].sort());
assert.equal((await dismiss(null,null,s.snapshot)).dismissed,0);
assert.equal((await dismiss(id(154),sameOld,null,1)).dismissed,0);
const current=after.items.find(n=>n.id===id(154));assert.equal(current.event_count,2);
assert.equal((await dismiss(current.id,current.updated_at,null,current.event_count)).dismissed,1);
assert.equal((await dismiss(current.id,current.updated_at,null,current.event_count)).dismissed,0);
const nextCurrent=after.items.find(n=>n.id===id(155));assert.equal((await dismiss(nextCurrent.id,nextCurrent.updated_at,null,nextCurrent.event_count)).dismissed,1);
await db.exec("reset role");
assert.equal((await db.query("select count(*)::int n from public.notifications")).rows[0].n,158);
assert.equal((await db.query("select count(*)::int n from private.notification_deliveries")).rows[0].n,1);
// Ordinary A captures did not and cannot delete dormant B. Proposed bounded maintenance
// is tested solely in this disposable DB, not installed or scheduled in the migration.
assert.equal((await db.query("select count(*)::int n from private.notification_drawer_snapshot_v1 where recipient_id=$1 and captured_at<now()-interval '10 minutes'",[B])).rows[0].n,1);
await db.exec("with expired as (select token from private.notification_drawer_snapshot_v1 where captured_at<statement_timestamp()-interval '10 minutes' order by captured_at limit 100 for update skip locked) delete from private.notification_drawer_snapshot_v1 s using expired e where s.token=e.token");
assert.equal((await db.query("select count(*)::int n from private.notification_drawer_snapshot_v1 where recipient_id=$1",[B])).rows[0].n,0);
await as(B);await assert.rejects(page(dormant.snapshot),/expired/);assert.equal((await page()).counts.unread,1);
// Eight-slot hard cap for direct inserts; unchanged page reuses an existing set even when full.
await as(A);const stable=await page();
let slots=(await db.query("select count(*)::int n from private.notification_drawer_snapshot_v1")).rows[0].n;
for(;slots<8;slots++)await db.exec("insert into private.notification_drawer_snapshot_v1(recipient_id) values(auth.uid())");
await assert.rejects(db.exec("insert into private.notification_drawer_snapshot_v1(recipient_id) values(auth.uid())"),/refresh limit/);
assert.deepEqual((await page()).items.map(n=>n.id),stable.items.map(n=>n.id));
await db.exec("reset role");
await db.query("insert into public.notifications(id,recipient_id,type,updated_at) values($1,$2,'reply',now())",[id(159),A]);
await as(A);await assert.rejects(page(),/refresh limit/);
await db.exec("reset role");
await db.query("update private.notification_drawer_snapshot_v1 set captured_at=now()-interval '11 minutes' where recipient_id=$1",[A]);
await as(A);await assert.rejects(page(s.snapshot),/expired/);assert.equal((await page()).items.length,2);
await db.exec("reset role");
const bytes=(await db.query("select pg_column_size(array_agg(md5(i::text)::uuid))+pg_column_size(array_agg(now()+i*interval '1 second'))+pg_column_size(array_agg(i)) n from generate_series(1,10000) i")).rows[0].n;
assert(bytes<300000,bytes);assert(bytes*8<2400000,bytes*8);
assert.equal((await db.query("select count(*)::int n from public.notifications")).rows[0].n,159);
assert.equal((await db.query("select count(*)::int n from private.notification_deliveries")).rows[0].n,1);
await db.close();
console.log("pass: exact typed set reuse/TTL, same-clock event_count, session, 8-slot cap, dormant expiry/prune rehearsal, byte budget, history/delivery retained");
