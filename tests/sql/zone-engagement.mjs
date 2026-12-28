import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";
const db=new PGlite();
await db.exec(`
create role anon; create role authenticated; create schema private; create schema auth;
grant usage on schema public,private,auth to anon,authenticated;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function private.age_member_allowed() returns boolean language sql stable as $$select current_setting('test.member',true)='yes'$$;
create function private.community_reaction_actor_allowed() returns boolean language sql stable as $$select current_setting('test.vote',true)='yes'$$;
create table public.games(id uuid primary key,kickoff timestamptz,kickoff_tbd boolean,home_abbreviation text,away_abbreviation text);
`);
await db.exec(fs.readFileSync("scripts/proposals/zone-engagement.sql","utf8"));
const A="11111111-1111-4111-8111-111111111111",B="22222222-2222-4222-8222-222222222222",T="33333333-3333-4333-8333-333333333333",P="44444444-4444-4444-8444-444444444444",G="55555555-5555-4555-8555-555555555555";
await db.query("insert into auth.users values($1),($2)",[A,B]);
await db.query("insert into public.games values($1,now()+interval '2 hours',false,'DET','NYG')",[G]);
await db.query(`insert into private.zone_feature_v1(id,kind,question,options,answer,explanation,source_label,evidence_receipt,approved_at,opens_at,closes_at,visible_until)
 values($1,'trivia','Synthetic question?','["A","B","C","D"]',2,'Synthetic explanation','Synthetic source',repeat('a',64),now()-interval '1 hour',now()-interval '1 minute',now()+interval '1 hour',now()+interval '2 hours')`,[T]);
await db.query(`insert into private.zone_feature_v1(id,kind,question,options,evidence_receipt,approved_at,opens_at,closes_at,visible_until,game_id,player_ids,available_checked_at,available_until)
 values($1,'this-or-that','Synthetic poll?','["A","B"]',repeat('b',64),now()-interval '1 hour',now()-interval '1 minute',now()+interval '1 hour',now()+interval '2 hours',$2,array['p1','p2'],now()-interval '2 hours',now()+interval '2 hours')`,[P,G]);
const role=async (actor,member="yes",vote="yes")=>{
 await db.exec("reset role; set role authenticated");
 await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('test.member',$2,false),set_config('test.vote',$3,false)",[actor,member,vote]);
};
const read=async kind=>(await db.query("select public.read_zone_feature_v1($1) v",[kind])).rows[0].v;
const vote=async (id,option)=>(await db.query("select public.vote_zone_feature_v1($1,$2) v",[id,option])).rows[0].v;
await db.exec("set role anon");
await assert.rejects(db.query("select public.read_zone_feature_v1('trivia')"));
await db.exec("reset role");
await role(A,"no");
assert.equal((await read("trivia")).state,"auth-required");
await assert.rejects(vote(T,1));
await role(A);
await assert.rejects(db.query("select * from private.zone_feature_v1"));
await assert.rejects(db.query("select * from private.zone_feature_vote_v1"));
await assert.rejects(db.query("select * from private.zone_feature_subject_v1"));
const pre=await read("trivia");
assert.equal(pre.state,"open");for(const k of ["counts","total","answer","explanation","source"])assert.equal(pre[k],null);
assert.equal((await read("this-or-that")).state,"unavailable");
await assert.rejects(vote(T,4));
const first=await vote(T,1);
assert.equal(first.state,"voted");assert.equal(first.total,1);assert.equal(first.mine,1);assert.equal(first.answer,2);
assert.equal((await vote(T,1)).total,1);
await assert.rejects(vote(T,2));
await role(B);
assert.equal((await read("trivia")).total,null);assert.equal((await read("trivia")).answer,null);
assert.equal((await vote(T,2)).total,2);
await db.exec("reset role");
await db.query(`insert into private.zone_feature_subject_v1 values
 ($1,0,'p1',$2,'A','DET','ACTIVE',now()-interval '90 minutes',now()+interval '2 hours',repeat('c',64)),
 ($1,1,'p2',$2,'B','NYG','ACTIVE',now()-interval '90 minutes',now()+interval '2 hours',repeat('d',64))`,[P,G]);
await role(A);
assert.equal((await read("this-or-that")).state,"open");
const p=await vote(P,0);assert.equal(p.answer,null);assert.deepEqual(p.counts,[1,0]);
await db.exec("reset role");
await db.query("update private.zone_feature_subject_v1 set status='UNAVAILABLE' where feature_id=$1 and option_index=1",[P]);
await role(B);assert.equal((await read("this-or-that")).state,"unavailable");await assert.rejects(vote(P,1));
await db.exec("reset role");
await db.query("update private.zone_feature_v1 set closes_at=now()-interval '1 second' where id=$1",[T]);
await role(A);assert.equal((await read("trivia")).state,"closed");await assert.rejects(vote(T,1));
await role(B,"yes","no");await assert.rejects(vote(T,1));
await db.exec("reset role");
assert.equal((await db.query("select count(*)::int n from private.zone_feature_vote_v1")).rows[0].n,3);
await db.close();
console.log("pass: private featured proposal, pre-vote spoiler denial, one vote and retry, close, unavailable participant, denied roles");
