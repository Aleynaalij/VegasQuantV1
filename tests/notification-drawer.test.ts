import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { drawerCounts,drawerPage,dismissalReceipt,legacyNotificationPage,readNotificationCounts,drawerDestination,relativeActivityTime,removeExactVersion } from "../src/lib/notification-drawer.ts";
import type { NotificationRow } from "../src/lib/notifications.ts";
const uid="11111111-1111-4111-8111-111111111111",other="22222222-2222-4222-8222-222222222222",id="33333333-3333-4333-8333-333333333333";
const row:NotificationRow={id,recipient_id:uid,actor_id:other,actor_name:"Synthetic user",actor_avatar:null,type:"reply",content_id:null,message:"Synthetic reply",priority:"high",deep_link:"/community?post="+id,event_count:1,actor_names:["Synthetic user"],created_at:"2026-12-28T20:00:00Z",updated_at:"2026-12-28T20:00:00Z",read_at:null,viewed_at:null};
test("drawer validates exact recipient, snapshot, count and records",()=>{
 const response={items:[row],snapshot:id,snapshot_at:row.updated_at,counts:{unread:154,unviewed:154,messages:0}};
 assert.equal(drawerPage(response,uid)?.counts.unread,154);
 assert.equal(drawerPage(response,other),null);
 assert.equal(drawerPage(response,uid,other),null);
 assert.equal(drawerPage({...response,items:[row,row]},uid),null);
 assert.equal(drawerPage({...response,items:[{...row,updated_at:"invalid"}]},uid),null);
 assert.equal(drawerCounts({unread:0,unviewed:0,messages:1}),null);
});
test("version removal does not hide updated same ID and exact links survive",()=>{
 const newRow={...row,updated_at:"2026-12-28T20:01:00Z"};
 assert.deepEqual(removeExactVersion([row,newRow],id,row.updated_at,row.event_count),[newRow]);
 const sameTime={...row,event_count:2};
 assert.deepEqual(removeExactVersion([row,sameTime],id,row.updated_at,row.event_count),[sameTime]);
 assert.equal(drawerPage({items:[{...row,event_count:0}],snapshot:id,snapshot_at:row.updated_at,counts:{unread:1,unviewed:1,messages:0}},uid),null);
 assert.equal(drawerDestination("/community/oldUser"),"/community/oldUser");
 assert.equal(drawerDestination("/community?view=following&sport=nfl"),"/community?view=following&sport=nfl");
 assert.equal(drawerDestination("/community?post="+id+"#comment-"+other),"/community?post="+id+"#comment-"+other);
 assert.equal(drawerDestination("//evil.test"),"/notifications");
 assert.equal(drawerDestination("javascript:alert(1)"),"/notifications");
 assert.equal(relativeActivityTime(row.updated_at,Date.parse("2026-12-28T20:14:00Z")),"14m");
});
test("disposable database exact snapshot dismissal and recipient isolation",()=>{
 const result=spawnSync(process.execPath,["tests/sql/notification-drawer.mjs"],{encoding:"utf8",timeout:60000});
 assert.equal(result.status,0,result.stdout+result.stderr);
});


test("legacy counts only on explicitly missing v1 or registry opt-out",async()=>{
 const counts={unread:1,unviewed:1,messages:0};
 for(const code of ["PGRST202","42883","42501","503","XX000",undefined]){
  const calls:string[]=[];
  const result=await readNotificationCounts(async name=>{
   calls.push(name);return name==="notification_counts"?{data:counts}:{data:null,error:{code,message:code==="42883"?"function public.notification_drawer_counts_v1() does not exist":undefined}};
  },true);
  const missing=code==="PGRST202"||code==="42883";
  assert.deepEqual(calls,missing?["notification_drawer_counts_v1","notification_counts"]:["notification_drawer_counts_v1"]);
  assert.deepEqual(result,missing?{mode:"legacy",counts}:{mode:"unavailable",counts:null});
 }
 const calls:string[]=[];
 assert.deepEqual(await readNotificationCounts(async name=>{calls.push(name);return {data:counts}},false),{mode:"legacy",counts});
 assert.deepEqual(calls,["notification_counts"]);
 assert.deepEqual(await readNotificationCounts(async()=>({data:{unread:"1"}}),true),{mode:"unavailable",counts:null});
 assert.deepEqual(await readNotificationCounts(async()=>{throw Error("offline")},true),{mode:"unavailable",counts:null});
 assert.deepEqual(await readNotificationCounts(async()=>({data:counts}),true),{mode:"v1",counts});
 assert.deepEqual(await readNotificationCounts(async()=>({data:null,error:{code:"42501"}}),false),{mode:"unavailable",counts:null});
 const internal:string[]=[];
 assert.deepEqual(await readNotificationCounts(async name=>{internal.push(name);return {data:null,error:{code:"42883",message:"function private.member_prop_lay_session_live() does not exist"}}},true),{mode:"unavailable",counts:null});
 assert.deepEqual(internal,["notification_drawer_counts_v1"]);
});
test("legacy inbox is bounded and never accepts foreign or duplicate rows",()=>{
 const page={items:[row],snapshot_at:row.updated_at};
 assert.deepEqual(legacyNotificationPage(page,uid),page);
 assert.equal(legacyNotificationPage(page,other),null);
 assert.equal(legacyNotificationPage({...page,items:[row,row]},uid),null);
 assert.equal(legacyNotificationPage({...page,snapshot_at:"bad"},uid),null);
});

test("exact dismissal receipt accepts zero race but rejects malformed or impossible single counts",()=>{
 const counts={unread:2,unviewed:2,messages:0};
 assert.deepEqual(dismissalReceipt({dismissed:0,counts},true),{dismissed:0,counts});
 assert.deepEqual(dismissalReceipt({dismissed:1,counts},true),{dismissed:1,counts});
 assert.equal(dismissalReceipt({dismissed:2,counts},true),null);
 assert.equal(dismissalReceipt({dismissed:-1,counts},false),null);
 assert.equal(dismissalReceipt({dismissed:"1",counts},true),null);
 assert.equal(dismissalReceipt({dismissed:1,counts:null},true),null);
 assert.equal(dismissalReceipt({dismissed:2,counts},false)?.dismissed,2);
});
