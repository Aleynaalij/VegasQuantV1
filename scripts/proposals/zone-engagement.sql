-- DESIGN PROPOSAL ONLY, outside supabase/migrations. No migration, publication,
-- feature authoring role or activation authorized. Existing community polls untouched.
begin;
create table private.zone_feature_v1 (
 id uuid primary key,
 kind text not null check(kind in ('trivia','this-or-that')),
 question text not null check(length(btrim(question)) between 1 and 140),
 options jsonb not null check(jsonb_typeof(options)='array' and jsonb_array_length(options)=case when kind='trivia' then 4 else 2 end),
 answer smallint,
 explanation text,
 source_label text,
 -- Internal independently reviewed source receipt. Not exposed to member.
 evidence_receipt text not null check(evidence_receipt ~ '^[a-f0-9]{64}$'),
 approved_at timestamptz not null,
 opens_at timestamptz not null,
 closes_at timestamptz not null,
 visible_until timestamptz not null,
 cancelled boolean not null default false,
 game_id uuid references public.games(id),
 player_ids text[],
 available_checked_at timestamptz,
 available_until timestamptz,
 check(approved_at<=opens_at and opens_at<closes_at and closes_at<=visible_until),
 check(visible_until<=closes_at+interval '24 hours'),
 check((kind='trivia' and answer is not null and answer between 0 and 3 and explanation is not null
  and length(btrim(explanation)) between 1 and 600 and source_label is not null and length(btrim(source_label)) between 1 and 180
  and game_id is null and player_ids is null and available_checked_at is null and available_until is null)
 or (kind='this-or-that' and answer is null and explanation is null and source_label is null
  and game_id is not null and player_ids is not null and array_lower(player_ids,1)=1 and cardinality(player_ids)=2 and player_ids[1] is not null and player_ids[2] is not null
  and player_ids[1]<>player_ids[2] and available_checked_at is not null and available_until is not null
  and available_checked_at<=approved_at and available_checked_at>=opens_at-interval '8 hours'
  and available_until>=closes_at and available_until<=available_checked_at+interval '8 hours'))
);
alter table private.zone_feature_v1 enable row level security;
revoke all on private.zone_feature_v1 from public,anon,authenticated;
-- Individually approved explicit event participation receipts, never inferred from
-- roster presence or absence on an injury report. No approved writer in this draft.
create table private.zone_feature_subject_v1 (
 feature_id uuid not null references private.zone_feature_v1(id) on delete cascade,
 option_index smallint not null check(option_index in (0,1)),
 player_id text not null check(length(player_id) between 1 and 80),
 game_id uuid not null references public.games(id),
 option_label text not null,
 team text not null,
 status text not null check(status in ('ACTIVE','UNAVAILABLE','UNKNOWN')),
 observed_at timestamptz not null,
 valid_until timestamptz not null check(valid_until>observed_at and valid_until<=observed_at+interval '8 hours'),
 receipt_sha text not null check(receipt_sha ~ '^[a-f0-9]{64}$'),
 primary key(feature_id,option_index),
 unique(feature_id,player_id)
);
alter table private.zone_feature_subject_v1 enable row level security;
revoke all on private.zone_feature_subject_v1 from public,anon,authenticated;
create table private.zone_feature_vote_v1 (
 feature_id uuid not null references private.zone_feature_v1(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 option_index smallint not null check(option_index between 0 and 3),
 voted_at timestamptz not null default clock_timestamp(),
 primary key(feature_id,user_id)
);
alter table private.zone_feature_vote_v1 enable row level security;
revoke all on private.zone_feature_vote_v1 from public,anon,authenticated;
-- Trusted authoring is not included. Reject malformed option content before projection.
create function private.zone_feature_options_valid_v1(p_options jsonb) returns boolean
language sql immutable set search_path='' as $$
 select case when jsonb_typeof(p_options)='array' then
  (select count(*)=count(distinct lower(btrim(value#>>'{}'))) and
   coalesce(bool_and(jsonb_typeof(value)='string' and length(value#>>'{}') between 1 and 60
    and btrim(value#>>'{}')=value#>>'{}' and (value#>>'{}') !~ '[[:cntrl:]]'),false)
   from jsonb_array_elements(p_options))
 else false end;
$$;
revoke all on function private.zone_feature_options_valid_v1(jsonb) from public,anon,authenticated;
-- For a poll, exact approved event and explicit positive availability evidence
-- are required. The author/reviewer must invalidate the row on new contrary
-- evidence; a live verified availability writer is not part of this proposal.
create function private.zone_feature_eligible_v1(f private.zone_feature_v1,p_now timestamptz) returns boolean
language sql stable set search_path='' as $$
 select not f.cancelled and f.approved_at<=p_now and f.opens_at<=p_now and p_now<f.visible_until
  and private.zone_feature_options_valid_v1(f.options)
  and (f.kind='trivia' or exists(select 1 from public.games g where g.id=f.game_id
   and not g.kickoff_tbd and g.kickoff>=f.closes_at
   and f.available_checked_at<=p_now and f.available_until>=f.closes_at
   and (p_now>=f.closes_at or (p_now<g.kickoff and p_now<f.available_until))
   and (select count(*)=2 and count(distinct s.player_id)=2
     from private.zone_feature_subject_v1 s where s.feature_id=f.id
      and s.game_id=g.id and s.status='ACTIVE' and s.player_id=f.player_ids[s.option_index+1]
      and s.option_label=f.options->>s.option_index
      and s.team in (g.home_abbreviation,g.away_abbreviation)
      and s.observed_at<=f.approved_at and s.observed_at>=f.available_checked_at
      and s.valid_until>=f.closes_at and (p_now>=f.closes_at or s.valid_until>p_now))));
$$;
revoke all on function private.zone_feature_eligible_v1(private.zone_feature_v1,timestamptz) from public,anon,authenticated;
create function private.zone_feature_view_v1(f private.zone_feature_v1,p_actor uuid,p_now timestamptz)
returns jsonb language plpgsql stable set search_path='' as $$
declare mine integer; counts jsonb; total bigint; closed boolean := p_now>=f.closes_at;
begin
 select option_index into mine from private.zone_feature_vote_v1 where feature_id=f.id and user_id=p_actor;
 if mine is not null then
  select jsonb_agg((select count(*) from private.zone_feature_vote_v1 v where v.feature_id=f.id and v.option_index=i.n) order by i.n)
   into counts from generate_series(0,jsonb_array_length(f.options)-1) i(n);
  select count(*) into total from private.zone_feature_vote_v1 where feature_id=f.id;
 end if;
 return jsonb_build_object('state',case when closed then 'closed' when mine is null then 'open' else 'voted' end,
  'id',f.id,'kind',f.kind,'question',f.question,'options',f.options,'closesAt',f.closes_at,
  'mine',mine,'counts',counts,'total',total,
  'answer',case when mine is not null and f.kind='trivia' then f.answer else null end,
  'explanation',case when mine is not null and f.kind='trivia' then f.explanation else null end,
  'source',case when mine is not null and f.kind='trivia' then f.source_label else null end);
end $$;
revoke all on function private.zone_feature_view_v1(private.zone_feature_v1,uuid,timestamptz) from public,anon,authenticated;
create function private.read_zone_feature_v1(p_kind text) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=auth.uid(); f private.zone_feature_v1; n integer; at timestamptz:=statement_timestamp();
begin
 if actor is null or not coalesce(private.age_member_allowed(),false) then return jsonb_build_object('state','auth-required'); end if;
 if p_kind not in ('trivia','this-or-that') then return jsonb_build_object('state','unavailable'); end if;
 select count(*) into n from private.zone_feature_v1 z where z.kind=p_kind and private.zone_feature_eligible_v1(z,at);
 if n<>1 then return jsonb_build_object('state','unavailable'); end if;
 select * into f from private.zone_feature_v1 z where z.kind=p_kind and private.zone_feature_eligible_v1(z,at);
 if f.id is null then return jsonb_build_object('state','unavailable'); end if;
 return private.zone_feature_view_v1(f,actor,at);
end $$;
revoke all on function private.read_zone_feature_v1(text) from public,anon,authenticated;
grant execute on function private.read_zone_feature_v1(text) to authenticated;
create function public.read_zone_feature_v1(p_kind text) returns jsonb
language sql stable security invoker set search_path='' as $$select private.read_zone_feature_v1(p_kind)$$;
revoke all on function public.read_zone_feature_v1(text) from public,anon,authenticated;
grant execute on function public.read_zone_feature_v1(text) to authenticated;
create function private.vote_zone_feature_v1(p_id uuid,p_option integer) returns jsonb
language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); f private.zone_feature_v1; prior integer; at timestamptz;
begin
 if actor is null or not coalesce(private.age_member_allowed(),false) or not coalesce(private.community_reaction_actor_allowed(),false) then
  raise exception using errcode='42501',message='Featured vote unavailable';
 end if;
 select * into f from private.zone_feature_v1 where id=p_id for update;
 at:=clock_timestamp();
 if not found or not coalesce(private.zone_feature_eligible_v1(f,at),false) or at>=f.closes_at or
  (select count(*) from private.zone_feature_v1 z where z.kind=f.kind and private.zone_feature_eligible_v1(z,at))<>1 then
  raise exception using errcode='22023',message='Featured vote unavailable';
 end if;
 if p_option is null or p_option<0 or p_option>=jsonb_array_length(f.options) then
  raise exception using errcode='22023',message='Unknown option';
 end if;
 insert into private.zone_feature_vote_v1(feature_id,user_id,option_index) values(f.id,actor,p_option)
 on conflict(feature_id,user_id) do nothing;
 select option_index into prior from private.zone_feature_vote_v1 where feature_id=f.id and user_id=actor;
 if prior is distinct from p_option then
  raise exception using errcode='22023',message='Featured vote already recorded';
 end if;
 return private.zone_feature_view_v1(f,actor,at);
end $$;
revoke all on function private.vote_zone_feature_v1(uuid,integer) from public,anon,authenticated;
grant execute on function private.vote_zone_feature_v1(uuid,integer) to authenticated;
create function public.vote_zone_feature_v1(p_id uuid,p_option integer) returns jsonb
language sql security invoker set search_path='' as $$select private.vote_zone_feature_v1(p_id,p_option)$$;
revoke all on function public.vote_zone_feature_v1(uuid,integer) from public,anon,authenticated;
grant execute on function public.vote_zone_feature_v1(uuid,integer) to authenticated;
commit;
