import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import fs from "node:fs";
const db=new PGlite();
const A="00000000-0000-4000-8000-0000000000ad",M="00000000-0000-4000-8000-00000000000b",R="00000000-0000-4000-8000-0000000000ee";
await db.exec(`
  create role anon; create role authenticated; create role service_role;
  create schema private; create schema auth;
  grant usage on schema private,auth to anon,authenticated,service_role;
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('aal',current_setting('request.jwt.claim.aal',true))$$;
  create table private.test_admins(uid uuid primary key, age_allowed boolean);
  insert into private.test_admins values ('${A}',true),('${R}',false);
  -- Mirrors existing approved admin/AAL2 and age/session boundary; independent synthetic roles.
  create function private.is_admin() returns boolean language sql stable security definer set search_path='' as $$
    select coalesce(auth.jwt()->>'aal','aal1')='aal2' and exists(select 1 from private.test_admins where uid=auth.uid() and age_allowed)
  $$;
`);
await db.exec(fs.readFileSync("supabase/migrations/20261231035510_zone_live_broadcast_runtime.sql","utf8"));
const role=async(r,uid="",aal="aal1")=>{
  await db.exec("reset role; set role "+r+"; set request.jwt.claim.sub = '"+uid+"'; set request.jwt.claim.aal = '"+aal+"';");
};
const value=async(sql,args=[])=> (await db.query(sql,args)).rows[0]?.value;
const read=()=>value("select public.zone_live_broadcast_read() as value");
const admin=()=>value("select public.zone_live_broadcast_admin_read() as value");
const schedule=(revision,id="VQTEST00001",start="-1 minute",end="2 hours",approved=true)=>value("select public.zone_live_broadcast_schedule($1,$2,now()+$3::interval,now()+$4::interval,$5) as value",[revision,id,start,end,approved]);
const stop=(revision)=>value("select public.zone_live_broadcast_stop($1) as value",[revision]);
const denied=async(fn,code)=>assert.rejects(fn,e=>e.code===code);
try {
  await role("anon");assert.equal(await read(),null);
  await denied(admin,"42501");await denied(()=>schedule(0),"42501");await denied(()=>stop(0),"42501");
  await denied(()=>db.query("select * from private.zone_live_broadcast_events"),"42501");
  await role("authenticated",M,"aal2");assert.equal(await read(),null);
  await denied(admin,"42501");await denied(()=>schedule(0),"42501");await denied(()=>stop(0),"42501");
  await role("authenticated",A,"aal1");await denied(admin,"42501");await denied(()=>schedule(0),"42501");
  await role("authenticated",R,"aal2");await denied(admin,"42501");await denied(()=>schedule(0),"42501");
  await role("authenticated",A,"aal2");
  const blank=await admin();assert.deepEqual(blank,{revision:0,current:null,history:[]});
  await denied(()=>schedule(0,"https://youtube.com"),"22023");
  await denied(()=>schedule(0,"VQTEST00001\n"),"22023");
  await denied(()=>schedule(0,"VQTEST00001","-1 minute","2 hours",false),"22023");
  await denied(()=>schedule(0,"VQTEST00001","25 hours","26 hours"),"22023");
  await denied(()=>schedule(0,"VQTEST00001","-1 minute","13 hours"),"22023");
  await denied(()=>schedule(0,"VQTEST00001","-2 hours","-1 hour"),"22023");
  await denied(()=>value("select public.zone_live_broadcast_schedule(0,'VQTEST00001','infinity'::timestamptz,now()+interval '2 hours',true) as value"),"22023");
  const first=await schedule(0);assert.equal(first.revision,1);assert.equal(first.actor_id,A);assert.equal(first.action,"schedule");
  assert.equal((await admin()).history.length,1);
  await denied(()=>schedule(0),"40001");await denied(()=>schedule(1),"55000");
  await denied(()=>db.query("delete from private.zone_live_broadcast_events"),"42501");
  await denied(()=>db.query("update private.zone_live_broadcast_events set approved=false"),"42501");
  await denied(()=>db.query("insert into private.zone_live_broadcast_events(previous_revision,action,actor_id,approved) values(0,'stop','"+A+"',false)"),"42501");
  for(const [r,uid] of [["anon",""],["authenticated",M]]){
    await role(r,uid);
    const publicRow=await read();
    assert.deepEqual(Object.keys(publicRow).sort(),["checked_at_ms","ends_at_ms","revision","starts_at_ms","video_id"]);
    assert.equal(publicRow.video_id,"VQTEST00001");assert.equal(publicRow.revision,1);
    assert.ok(publicRow.starts_at_ms<=publicRow.checked_at_ms && publicRow.ends_at_ms>publicRow.checked_at_ms);
    await denied(()=>db.query("select * from private.zone_live_broadcast_events"),"42501");
  }
  await role("authenticated",A,"aal2");const stopped=await stop(1);
  assert.equal(stopped.revision,2);assert.equal(stopped.previous_revision,1);assert.equal(stopped.action,"stop");
  await denied(()=>schedule(1),"40001");
  await role("anon");assert.equal(await read(),null,"stop never resurrects an older active event");
  await role("authenticated",A,"aal2");const future=await schedule(2,"VQTEST00002","1 hour","2 hours");
  assert.equal(future.revision,3);assert.equal((await admin()).history.length,3);
  await role("anon");const scheduled=await read();assert.equal(scheduled.video_id,"VQTEST00002");assert.ok(scheduled.starts_at_ms>scheduled.checked_at_ms);
  await role("authenticated",A,"aal2");await denied(()=>stop(2),"40001");
  // A historical expiry fixture is inserted by the isolated test owner only, never via the app.
  await db.exec("reset role");
  await db.query("insert into private.zone_live_broadcast_events(previous_revision,action,actor_id,video_id,starts_at,ends_at,approved) values(3,'schedule',$1,'VQTEST00003',now()-interval '2 hours',now()-interval '1 hour',true)",[A]);
  await role("anon");assert.equal(await read(),null,"expired latest never resurrects scheduled/active earlier rows");
  await role("service_role");await denied(()=>db.query("select * from private.zone_live_broadcast_events"),"42501");
  await db.exec("reset role");
  assert.equal(await value("select count(*)::integer as value from private.zone_live_broadcast_events"),4);
  console.log("ok runtime broadcast RLS/grants, AAL2, owner approval, bounded schedule, CAS, stop, expiry and audit");
}finally{await db.close();}
