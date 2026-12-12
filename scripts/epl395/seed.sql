-- Only ever loaded by the disposable networkless Docker database.
insert into private.memberships(user_id,season,plan,expires_at)
select id,'2026','full',now()+interval '60 minutes' from auth.users where email='member@fixture.invalid';
insert into private.age_checks(user_id,state,policy_version,consent_version,checked_at)
select id,'verified',1,'2026-10-14',now() from auth.users where email in ('member@fixture.invalid','free@fixture.invalid');
do $$
declare
 publisher uuid:=gen_random_uuid(); gid uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid();
 kickoff timestamptz:=now()+interval '2 hours';
begin
 if kickoff<=now() or kickoff>=now()+interval '10 days' then raise exception 'Outside relative fixture window'; end if;
 if (select count(*) from private.memberships)<>1 or exists(select 1 from private.admin_users)
 or (select count(*) from private.age_checks)<>2 then raise exception 'Unexpected principals'; end if;
 insert into auth.users(id,raw_app_meta_data,banned_until) values(publisher,'{"publisher":"vq_dealer"}','infinity');
 insert into private.zone_automation values('vq_dealer',publisher);
 insert into public.community_profiles(user_id,username) values(publisher,'TheDealer');
 insert into public.community_profiles(user_id,username,avatar)
 select id,case when email='member@fixture.invalid' then 'FixtureMember' else 'FixtureFree' end,'⚽'
 from auth.users where email in ('member@fixture.invalid','free@fixture.invalid');
 insert into public.community_posts(user_id,author_name,sport,kind,title,body,card,created_at)
 values(publisher,'TheDealer','soccer','talk','Synthetic EPL research','Fixture only','vq-publication:v1',now());
 insert into public.sports_games(id,sport,provider_id,slug,start_time,payload)
 values(gid,'soccer','901','synthetic-epl-901',kickoff,jsonb_build_object('sport','soccer','slug','synthetic-epl-901',
 'start_time',kickoff,'start_time_tbd',false,'completed',false,'status','STATUS_SCHEDULED',
 'home',jsonb_build_object('name','Fixture United','abbreviation','FIX'),
 'away',jsonb_build_object('name','Sample Town','abbreviation','SAM')));
 insert into private.sports_sources(id,url,sha256,retrieved_at,body)
 values(sid,'https://fixture.invalid',encode(sha256(convert_to('{}','UTF8')),'hex'),now(),'{}');
 insert into public.sports_markets(game_id,source_id,fingerprint,observed_at,expires_at,payload)
 select gid,sid,k,now()-interval '5 minutes',exp,jsonb_build_object('game_id',gid,'sport','soccer','market',market,
 'book','FanDuel','period','full_game','settlement','regulation_90','side',side,'direction',dir,'line',line,
 'selection',sel,'odds',odds,'observed_at',now()-interval '5 minutes','expires_at',exp)
 from (values ('a','h2h','home',null,null,'Fixture United',120,now()+interval '25 minutes'),
 ('b','h2h','away',null,null,'Sample Town',210,now()+interval '25 minutes'),
 ('c','h2h','draw',null,null,'Draw',240,now()+interval '25 minutes'),
 ('d','totals',null,'Over',2.5,'Over',-110,now()-interval '1 minute'),
 ('e','totals',null,'Under',2.5,'Under',-110,now()-interval '1 minute')) x(k,market,side,dir,line,sel,odds,exp);
 insert into public.sports_book_quotes(game_id,book,market,observed_at,payload,fingerprint)
 select gid,book,m,t,jsonb_build_object('book',book,'market',m,'outcomes',
 jsonb_build_array(jsonb_build_object('name',n,'description',p,'point',pt,'price',165))),p
 from (values ('BetMGM','player_goal_scorer_anytime',now()-interval '5 minutes','Yes','Sample Striker',null),
 ('BetRivers','player_shots_on_target',now()-interval '5 minutes','Over','Sample Winger',1.5),
 ('Caesars','player_goal_scorer_anytime',now()-interval '26 hours','Yes','Stale Player',null)) x(book,m,t,n,p,pt);
end $$;
-- One synthetic current scorer for the shared Home read. No job or provider.
do $$
declare
 gid uuid:=gen_random_uuid(); kickoff timestamptz:=now()+interval '2 hours';
begin
 insert into public.sports_games(id,sport,provider_id,slug,start_time,payload)
 values(gid,'nhl','902','synthetic-nhl-902',kickoff,jsonb_build_object('sport','nhl','slug','synthetic-nhl-902',
 'start_time',kickoff,'start_time_tbd',false,'completed',false,'status','STATUS_SCHEDULED','season',2026,
 'home',jsonb_build_object('name','Home Ice','provider_id','11','abbreviation','HOM'),
 'away',jsonb_build_object('name','Away Ice','provider_id','12','abbreviation','AWY')));
 insert into public.sports_markets(game_id,source_id,fingerprint,observed_at,expires_at,payload)
 select gid,id,'skater',now()-interval '1 minute',now()+interval '24 minutes',jsonb_build_object(
 'game_id',gid,'sport','nhl','book','FanDuel','market','player_goal_scorer_anytime','player','Fixture Skater',
 'direction','Yes','odds',155,'observed_at',now()-interval '1 minute','expires_at',now()+interval '24 minutes')
 from private.sports_sources where url='https://fixture.invalid';
 insert into public.nhl_scorer_snapshots values(gid,now(),array['skater']);
end $$;
