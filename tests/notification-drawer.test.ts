import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { drawerCounts,drawerPage,drawerDestination,relativeActivityTime,removeExactVersion } from "../src/lib/notification-drawer.ts";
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
 assert.deepEqual(removeExactVersion([row,newRow],id,row.updated_at),[newRow]);
 assert.equal(drawerDestination("/community/oldUser"),"/community");
 assert.equal(drawerDestination("/community?view=following&sport=nfl"),"/community?sport=nfl");
 assert.equal(drawerDestination("/community?post="+id+"#comment-"+other),"/community?post="+id+"#comment-"+other);
 assert.equal(drawerDestination("//evil.test"),"/notifications");
 assert.equal(drawerDestination("javascript:alert(1)"),"/notifications");
 assert.equal(relativeActivityTime(row.updated_at,Date.parse("2026-12-28T20:14:00Z")),"14m");
});
test("disposable database exact snapshot dismissal and recipient isolation",()=>{
 const result=spawnSync(process.execPath,["tests/sql/notification-drawer.mjs"],{encoding:"utf8",timeout:60000});
 assert.equal(result.status,0,result.stdout+result.stderr);
});
