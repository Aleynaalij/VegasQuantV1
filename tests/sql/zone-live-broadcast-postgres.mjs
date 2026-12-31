import pg from "pg";
import assert from "node:assert/strict";
import fs from "node:fs";
const client=new pg.Client({host:"127.0.0.1",port:54391,user:"broadcast_test",password:"synthetic-only-local",database:"broadcast_test"});
await client.connect();
const db={exec:sql=>client.query(sql),query:(sql,args)=>client.query(sql,args),close:()=>client.end()};
const A="00000000-0000-4000-8000-0000000000ad",M="00000000-0000-4000-8000-00000000000b",R="00000000-0000-4000-8000-0000000000ee";
await db.exec(fs.readFileSync("tests/sql/zone-live-broadcast-postgres-schema.sql","utf8"));
const migration=process.argv[2];
assert.match(migration,/^supabase\/migrations\/[0-9]{14}_zone_live_broadcast_runtime\.sql$/);
await db.exec(fs.readFileSync(migration,"utf8"));
const sessions={[A]:"00000000-0000-4000-8000-000000001111",[M]:"00000000-0000-4000-8000-000000003333",[R]:"00000000-0000-4000-8000-000000004444"};
const role=async(r,uid="",aal="aal1",session=sessions[uid])=>{
  assert.ok(["anon","authenticated","service_role"].includes(r));
  await db.exec("reset role; set role "+r);
  await db.query("select set_config('request.jwt.claim.sub','',false),set_config('request.jwt.claim','',false),set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:uid||null,aal,session_id:session??null})]);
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
  for(const session of ["00000000-0000-4000-8000-000000002222","00000000-0000-4000-8000-000000003333","00000000-0000-4000-8000-000000005555",null]){
    await role("authenticated",A,"aal2",session);
    await denied(admin,"42501");await denied(()=>schedule(0),"42501");await denied(()=>stop(0),"42501");
  }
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
  await role("service_role");await denied(read,"42501");await denied(admin,"42501");await denied(()=>schedule(4),"42501");await denied(()=>stop(4),"42501");await denied(()=>db.query("select * from private.zone_live_broadcast_events"),"42501");
  await db.exec("reset role");
  assert.equal(await value("select count(*)::integer as value from private.zone_live_broadcast_events"),4);
  console.log("PostgreSQL engine: "+await value("select version() as value"));
  console.log("ok actual Postgres runtime grants, catalog guard logic, AAL2, expired/mismatched/revoked/absent sessions, age-policy version, owner approval, CAS, stop, expiry and audit");
}finally{await db.close();}
