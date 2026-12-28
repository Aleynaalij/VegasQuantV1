import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import fs from "node:fs";
const db=new PGlite();
await db.exec(`
 create role anon; create role authenticated;create schema private;create schema auth;
 grant usage on schema public,private,auth to authenticated,anon;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
 create table public.notifications(id uuid primary key,recipient_id uuid not null references auth.users(id),type text not null,
  actor_id uuid, updated_at timestamptz not null,read_at timestamptz,viewed_at timestamptz,eligible boolean not null default true);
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
const as=async actor=>{await db.exec("reset role; set role authenticated");await db.query("select set_config('app.uid',$1,false)",[actor]);};
const page=async (t=null,b=null,i=null)=>(await db.query("select public.notification_drawer_page_v1($1,$2,$3) x",[t,b,i])).rows[0].x;
const dismiss=async(i=null,v=null,t=null)=>(await db.query("select public.notification_drawer_dismiss_v1($1,$2,$3) x",[i,v,t])).rows[0].x;
await db.exec("set role anon");
await assert.rejects(db.query("select public.notification_drawer_page_v1()"));
await as(A);
// The app role cannot supply arbitrary metadata, malformed/oversized JSON, a token or slot.
for(const sql of [
 "insert into private.notification_drawer_snapshot_v1(recipient_id,versions) values(auth.uid(),'[]')",
 "insert into private.notification_drawer_snapshot_v1(recipient_id,versions) values(auth.uid(),'{}')",
 "insert into private.notification_drawer_snapshot_v1(recipient_id,versions) select auth.uid(),jsonb_agg(x) from generate_series(1,10001) x",
 "insert into private.notification_drawer_snapshot_v1(recipient_id,slot) values(auth.uid(),1)",
 "insert into private.notification_drawer_snapshot_v1(recipient_id,captured_at) values(auth.uid(),now())",
 "insert into private.notification_drawer_snapshot_v1(recipient_id,token) values(auth.uid(),gen_random_uuid())",
]) await assert.rejects(db.exec(sql),/permission denied/i);
await assert.rejects(db.query("insert into private.notification_drawer_snapshot_v1(recipient_id) values($1)",[B]),/Invalid recipient|row-level security/);
const direct=(await db.query("insert into private.notification_drawer_snapshot_v1(recipient_id) values(auth.uid()) returning token,versions,slot")).rows[0];
assert.equal(direct.versions.length,155);assert.equal(direct.slot,1);
assert(!direct.versions.some(v=>v.id===id(156)||v.id===id(157)));
const s=await page();assert.equal(s.items.length,40);assert.equal(s.counts.unread,154);
const last=s.items.at(-1);const next=await page(s.snapshot,last.updated_at,last.id);assert.equal(next.items.length,40);assert(!next.items.some(n=>s.items.some(p=>p.id===n.id)));
await as(B);await assert.rejects(dismiss(null,null,s.snapshot));assert.equal((await page()).counts.unread,1);
assert.equal((await dismiss(id(1),s.items[0].updated_at)).dismissed,0);
await db.exec("reset role");
await db.query("update public.notifications set updated_at=clock_timestamp(), read_at=null, viewed_at=null where id=$1",[id(155)]);
await db.query("insert into public.notifications(id,recipient_id,type,updated_at) values($1,$2,'reply',now()-interval '2 days')",[id(158),A]); // late arrival with even older timestamp
await as(A);const cleared=await dismiss(null,null,s.snapshot);
assert.equal(cleared.dismissed,154);assert.equal(cleared.counts.unread,2);
const after=await page();assert.deepEqual(after.items.map(n=>n.id).sort(),[id(155),id(158)].sort());
assert.equal((await dismiss(null,null,s.snapshot)).dismissed,0);
const current=after.items.find(n=>n.id===id(155));
assert.equal((await dismiss(current.id,current.updated_at)).dismissed,1);
assert.equal((await dismiss(current.id,current.updated_at)).dismissed,0);
await db.exec("reset role");
assert.equal((await db.query("select count(*)::int n from public.notifications")).rows[0].n,158);
assert.equal((await db.query("select count(*)::int n from private.notification_deliveries")).rows[0].n,1);
await as(B);assert.equal((await page()).counts.unread,1);
// Per-owner cap is enforced for direct recipient-only INSERT as well as RPC.
await as(A);
let slots=(await db.query("select count(*)::int n from private.notification_drawer_snapshot_v1")).rows[0].n;
for(;slots<120;slots++)await db.exec("insert into private.notification_drawer_snapshot_v1(recipient_id) values(auth.uid())");
await assert.rejects(page(),/refresh limit/);
await assert.rejects(db.exec("insert into private.notification_drawer_snapshot_v1(recipient_id) values(auth.uid())"),/refresh limit/);
await as(B);assert.equal((await page()).counts.unread,1);
await db.exec("reset role");
await db.query("update private.notification_drawer_snapshot_v1 set captured_at=now()-interval '11 minutes' where recipient_id=$1",[A]);
await as(A);await assert.rejects(page(s.snapshot),/expired/);assert.equal((await page()).items.length,1);
await db.close();
console.log("pass: 154 unread, pagination, clear-all old read/unread, same-ID version, late arrival, retry, role/recipient isolation, history/delivery retained, direct metadata denial, exact generated set, recipient cap and expiry");
