-- Disposable review only. Not a migration. No hosted apply.
begin;
create role vq_oddsmaker_nfl_verifier nologin noinherit;
create table private.oddsmaker_nfl_policy (
 singleton boolean primary key check(singleton), mode text not null check(mode in ('OFF','ENFORCE')),
 version bigint not null check(version>0), publisher_principal text not null,
 max_quote_seconds integer not null check(max_quote_seconds between 1 and 28800)
);
insert into private.oddsmaker_nfl_policy values(true,'OFF',1,'publisher',900);
create table private.oddsmaker_nfl_keys (
 key_id text primary key, principal text not null, fingerprint text unique not null check(fingerprint ~ '^[a-f0-9]{64}$'),
 revoked_at timestamptz
);
create table private.oddsmaker_nfl_reviews (
 review_id text primary key, kind text not null check(kind in ('candidate_releases','official_picks')),
 original jsonb not null, inventory jsonb not null, outcome text not null check(outcome in ('READY','ALL_HELD','INFRASTRUCTURE_HOLD','UNSUPPORTED')),
 output jsonb, manifest text not null, batch_authorization jsonb, policy jsonb not null,
 expires_at timestamptz, created_at timestamptz not null default clock_timestamp(),
 check((outcome='READY')=(output is not null and batch_authorization is not null and expires_at is not null))
);
create unique index oddsmaker_nfl_batch_id on private.oddsmaker_nfl_reviews((batch_authorization->>'id')) where batch_authorization is not null;
create table private.oddsmaker_nfl_receipts (
 receipt_id text primary key, review_id text not null references private.oddsmaker_nfl_reviews,
 disposition text not null check(disposition in ('SUPPORT','HOLD','CHALLENGE')),
 identity text not null, version text not null, key_id text not null references private.oddsmaker_nfl_keys,
 key_fingerprint text not null, principal text not null, signed_bytes text not null, signature text not null,
 effective_expires_at timestamptz not null, source jsonb not null, original_index integer not null check(original_index>=0),
 unique(review_id,original_index)
);
create table private.oddsmaker_nfl_revocations(receipt_id text primary key, revoked_at timestamptz not null default clock_timestamp());
create table private.oddsmaker_nfl_publications (
 review_id text primary key references private.oddsmaker_nfl_reviews,
 candidate_id uuid unique references public.candidate_releases(id),
 official_id uuid unique references public.official_picks(id),
 check(num_nonnulls(candidate_id,official_id)=1)
);
create table private.oddsmaker_nfl_consumption(
 receipt_id text primary key references private.oddsmaker_nfl_receipts,
 identity text unique not null, review_id text not null references private.oddsmaker_nfl_publications,
 output_index integer not null, unique(review_id,output_index)
);
create function private.oddsmaker_nfl_immutable() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'ODDSMAKER_IMMUTABLE'; end $$;
create function private.oddsmaker_nfl_retire_key() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op<>'UPDATE' or old.revoked_at is not null or new.revoked_at is null
 or (to_jsonb(new)-'revoked_at') is distinct from (to_jsonb(old)-'revoked_at') then raise exception 'ODDSMAKER_KEY_IMMUTABLE'; end if; return new;
end $$;
create trigger oddsmaker_nfl_key_retire before update or delete on private.oddsmaker_nfl_keys for each row execute function private.oddsmaker_nfl_retire_key();
do $$ declare tab text; begin
 foreach tab in array array['oddsmaker_nfl_reviews','oddsmaker_nfl_receipts','oddsmaker_nfl_revocations','oddsmaker_nfl_publications','oddsmaker_nfl_consumption','oddsmaker_nfl_keys'] loop
 execute format('revoke all on private.%I from public,anon,authenticated,service_role,vq_oddsmaker_nfl_verifier',tab);
 execute format('create trigger no_erase before truncate on private.%I for each statement execute function private.oddsmaker_nfl_immutable()',tab);
 if tab<>'oddsmaker_nfl_keys' then execute format('create trigger immutable before update or delete on private.%I for each row execute function private.oddsmaker_nfl_immutable()',tab); end if;
 end loop;
end $$;
revoke all on private.oddsmaker_nfl_policy from public,anon,authenticated,service_role,vq_oddsmaker_nfl_verifier;
revoke truncate,trigger on public.candidate_releases,public.official_picks,public.edge_releases from public,anon,authenticated,service_role;
revoke insert,update,delete,truncate,trigger on public.candidate_releases,public.official_picks,public.edge_releases from vq_oddsmaker_nfl_verifier;

-- Five-row shape checks and exact database source comparison. Independently verified
-- provider original + athlete/availability still require separate verifier custody.
create function private.oddsmaker_nfl_check_source(s jsonb, sec integer) returns void
language plpgsql security definer set search_path='' as $$
declare o public.source_observations; g public.games; a public.analysis_versions;
begin
 lock table public.source_observations in share mode;
 select * into o from public.source_observations where id=(s->>'observation_id')::uuid;
 if not found or o.kind is distinct from 'odds' or to_jsonb(o) is distinct from s->'observation'
 or o.observed_at>clock_timestamp() or o.observed_at<clock_timestamp()-sec*interval '1 second'
 or o.recorded_at>clock_timestamp() then raise exception 'ODDSMAKER_SOURCE_CHANGED'; end if;
 select * into g from public.games where id=o.game_id for share;
 if not found or upper(g.sport)<>'NFL' or g.kickoff_tbd or g.kickoff<=clock_timestamp()
 or to_jsonb(g) is distinct from s->'game' then raise exception 'ODDSMAKER_GAME_CHANGED'; end if;
 if exists(select 1 from public.source_observations n where n.game_id=o.game_id and n.kind='odds'
 and n.payload->>'book'=o.payload->>'book' and n.payload->>'market'=o.payload->>'market'
 and n.id<>o.id and n.recorded_at>=o.recorded_at) then raise exception 'ODDSMAKER_NEW_QUOTE'; end if;
 if s ? 'analysis' then
 select * into a from public.analysis_versions where id=(s#>>'{analysis,id}')::uuid for share;
 if not found or a.game_id<>g.id or to_jsonb(a) is distinct from s->'analysis' then raise exception 'ODDSMAKER_ANALYSIS_CHANGED'; end if;
 end if;
end $$;

-- Restricted attestation ingress. This role MUST verify Ed25519, original provider evidence,
-- exact authoritative identity, role-specific age and batch signature in a separate trusted process.
-- SQL does not pretend to independently perform Ed25519. No signer credentials provisioned.
create function private.oddsmaker_nfl_register(p jsonb) returns text
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare pol private.oddsmaker_nfl_policy; k private.oddsmaker_nfl_keys;
 a jsonb; v jsonb; x jsonb; n integer; orig jsonb; expected jsonb:='[]'; exp timestamptz;
begin
 select * into pol from private.oddsmaker_nfl_policy where singleton for share;
 if not found or pol.mode<>'ENFORCE' or current_setting('transaction_isolation')<>'read committed' then raise exception 'ODDSMAKER_NOT_ENABLED'; end if;
 if p->>'kind' not in ('candidate_releases','official_picks') or p->>'outcome' not in ('READY','ALL_HELD','INFRASTRUCTURE_HOLD','UNSUPPORTED')
 or jsonb_typeof(p->'inventory') is distinct from 'array' or jsonb_typeof(p->'receipts') is distinct from 'array'
 then raise exception 'ODDSMAKER_INVALID_REVIEW'; end if;
 orig:=case when p->>'kind'='candidate_releases' then p#>'{original,candidates}' else jsonb_build_array(p->'original') end;
 if jsonb_typeof(orig) is distinct from 'array' or jsonb_array_length(orig)<>jsonb_array_length(p->'inventory') then raise exception 'ODDSMAKER_INVENTORY'; end if;
 for v,n in select value,(ordinality-1)::int from jsonb_array_elements(p->'inventory') with ordinality loop
 if (v->>'index')::int is distinct from n or coalesce(v->>'outcome','') not in ('SUPPORT','HOLD','CHALLENGE','INVALID','PENDING','DUPLICATE') then raise exception 'ODDSMAKER_INVENTORY'; end if;
 if v->>'outcome' in ('SUPPORT','HOLD','CHALLENGE') then
 select value into x from jsonb_array_elements(p->'receipts') where (value->>'index')::int=n;
 if not found or x->>'receipt_id' is distinct from v->>'receiptId' or x->>'disposition' is distinct from v->>'outcome'
 or x->>'identity' is distinct from v->>'identity' or x->>'version' is distinct from v->>'version' then raise exception 'ODDSMAKER_RECEIPT_INVENTORY'; end if;
 if v->>'outcome'='SUPPORT' then expected:=expected||jsonb_build_array(orig->n); end if;
 end if;
 end loop;
 if (select count(*) from jsonb_array_elements(p->'inventory') i where i->>'outcome' in ('SUPPORT','HOLD','CHALLENGE'))<>jsonb_array_length(p->'receipts') then raise exception 'ODDSMAKER_RECEIPT_INVENTORY'; end if;
 a:=p->'authorization';
 if p->>'outcome'='ALL_HELD' and (jsonb_array_length(expected)<>0 or exists(select 1 from jsonb_array_elements(p->'inventory') i where i->>'outcome' in ('INVALID','PENDING'))) then raise exception 'ODDSMAKER_ALL_HELD_INVALID'; end if;
 if p->>'outcome'='READY' then
 if jsonb_array_length(expected)=0 or exists(select 1 from jsonb_array_elements(p->'inventory') i where i->>'outcome' in ('INVALID','PENDING'))
 or (p->>'kind'='candidate_releases' and (p#>'{output,candidates}' is distinct from expected
 or ((p->'output')-array['candidates','title']) is distinct from ((p->'original')-array['candidates','title'])))
 or (p->>'kind'='official_picks' and p->'output' is distinct from orig->0)
 then raise exception 'ODDSMAKER_OUTPUT_MISMATCH'; end if;
 select * into k from private.oddsmaker_nfl_keys where key_id=a->>'keyId' for share;
 if not found or k.revoked_at is not null or k.principal=pol.publisher_principal or k.principal is distinct from a->>'reviewerId'
 or k.fingerprint is distinct from a->>'keyFingerprint' or a->>'manifest' is distinct from p->>'manifest'
 or octet_length(decode(a->>'signature','base64')) is distinct from 64
 or (convert_from(decode(a->>'signedBytes','base64'),'UTF8')::jsonb->>2) is distinct from p->>'manifest'
 or (convert_from(decode(a->>'signedBytes','base64'),'UTF8')::jsonb->>4) is distinct from k.key_id then raise exception 'ODDSMAKER_BATCH_SIGNER'; end if;
 exp:=(p->>'expires_at')::timestamptz;
 if exp is null or exp<=clock_timestamp() or exp>(a->>'expiresAt')::timestamptz then raise exception 'ODDSMAKER_EXPIRED'; end if;
 elsif p->'output' is not null or a is not null then raise exception 'ODDSMAKER_WITHHELD_OUTPUT'; end if;
 insert into private.oddsmaker_nfl_reviews(review_id,kind,original,inventory,outcome,output,manifest,batch_authorization,policy,expires_at)
 values(p->>'review_id',p->>'kind',p->'original',p->'inventory',p->>'outcome',p->'output',p->>'manifest',a,to_jsonb(pol),exp);
 for x in select value from jsonb_array_elements(p->'receipts') loop
 select * into k from private.oddsmaker_nfl_keys where key_id=x->>'key_id' for share;
 if not found or k.revoked_at is not null or k.principal=pol.publisher_principal or k.principal is distinct from x->>'principal' or k.fingerprint is distinct from x->>'key_fingerprint'
 or octet_length(decode(x->>'signature','base64')) is distinct from 64
 or (convert_from(decode(x->>'signed_bytes','base64'),'UTF8')::jsonb->>1) is distinct from x->>'receipt_id'
 or (convert_from(decode(x->>'signed_bytes','base64'),'UTF8')::jsonb->>2) is distinct from x->>'version'
 or (convert_from(decode(x->>'signed_bytes','base64'),'UTF8')::jsonb->>4) is distinct from k.key_id
 or (convert_from(decode(x->>'signed_bytes','base64'),'UTF8')::jsonb->>5) is distinct from x->>'disposition'
 or (x->>'effective_expires_at')::timestamptz<=clock_timestamp()
 or exists(select 1 from private.oddsmaker_nfl_revocations where receipt_id=x->>'receipt_id')
 then raise exception 'ODDSMAKER_RECEIPT_SIGNER'; end if;
 if p->>'outcome'='READY' then perform private.oddsmaker_nfl_check_source(x->'source',pol.max_quote_seconds); end if;
 insert into private.oddsmaker_nfl_receipts values(x->>'receipt_id',p->>'review_id',x->>'disposition',x->>'identity',x->>'version',k.key_id,k.fingerprint,k.principal,x->>'signed_bytes',x->>'signature',(x->>'effective_expires_at')::timestamptz,x->'source',(x->>'index')::integer);
 end loop;
 return p->>'review_id';
end $$;

create function private.oddsmaker_nfl_after_insert() returns trigger
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare pol private.oddsmaker_nfl_policy; review private.oddsmaker_nfl_reviews; rec private.oddsmaker_nfl_receipts; k private.oddsmaker_nfl_keys;
 r jsonb:=to_jsonb(new)-array['id','created_at']; item jsonb; sport text; any_nfl boolean:=false; unknown boolean:=false; n integer:=0;
begin
 select * into pol from private.oddsmaker_nfl_policy where singleton for share;
 if not found then raise exception 'ODDSMAKER_POLICY_MISSING'; end if;
 if pol.mode='OFF' then return new; end if;
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'ODDSMAKER_UNSAFE_SNAPSHOT'; end if;
 if tg_table_name='candidate_releases' then
 for item in select value from jsonb_array_elements(r->'candidates') loop
 select upper(g.sport) into sport from public.games g where g.id=coalesce(nullif(item->>'game_id','')::uuid,(select game_id from public.challenge_stages where id=(r->>'stage_id')::uuid));
 if sport is null then unknown:=true; elsif sport='NFL' then any_nfl:=true; end if;
 end loop;
 else
 select upper(g.sport) into sport from public.games g where g.id=(r->>'game_id')::uuid;
 any_nfl:=sport='NFL'; unknown:=sport is null;
 end if;
 if unknown then raise exception 'ODDSMAKER_UNKNOWN_SPORT'; end if;
 if not any_nfl then return new; end if;
 if new.created_at is distinct from transaction_timestamp() then raise exception 'ODDSMAKER_TIMESTAMP'; end if;
 lock table private.oddsmaker_nfl_reviews,private.oddsmaker_nfl_revocations in share mode;
 begin
 select * into strict review from private.oddsmaker_nfl_reviews v where v.kind=tg_table_name and v.outcome='READY' and v.expires_at>clock_timestamp()
 and case when tg_table_name='candidate_releases' then to_jsonb(jsonb_populate_record(null::public.candidate_releases,v.output))-array['id','created_at']=r
 else to_jsonb(jsonb_populate_record(null::public.official_picks,v.output))-array['id','created_at']=r end
 and not exists(select 1 from private.oddsmaker_nfl_publications p where p.review_id=v.review_id)
 for update;
 exception when no_data_found then raise exception 'ODDSMAKER_MISSING_PERMIT';
 when too_many_rows then raise exception 'ODDSMAKER_AMBIGUOUS_PERMIT';
 end;
 if review.policy is distinct from to_jsonb(pol) then raise exception 'ODDSMAKER_MISSING_PERMIT'; end if;
 if (select count(*) from private.oddsmaker_nfl_reviews v where v.kind=tg_table_name and v.outcome='READY' and v.expires_at>clock_timestamp() and v.output=review.output and not exists(select 1 from private.oddsmaker_nfl_publications p where p.review_id=v.review_id))<>1 then raise exception 'ODDSMAKER_AMBIGUOUS_PERMIT'; end if;
 select * into k from private.oddsmaker_nfl_keys where key_id=review.batch_authorization->>'keyId' for share;
 if not found or k.revoked_at is not null or k.fingerprint is distinct from review.batch_authorization->>'keyFingerprint' then raise exception 'ODDSMAKER_BATCH_REVOKED'; end if;
 insert into private.oddsmaker_nfl_publications values(review.review_id,case when tg_table_name='candidate_releases' then new.id end,case when tg_table_name='official_picks' then new.id end);
 for rec in select q.* from private.oddsmaker_nfl_receipts q where q.review_id=review.review_id order by original_index loop
 select * into k from private.oddsmaker_nfl_keys where key_id=rec.key_id for share;
 if not found or k.revoked_at is not null or k.fingerprint is distinct from rec.key_fingerprint or rec.effective_expires_at<=clock_timestamp()
 or exists(select 1 from private.oddsmaker_nfl_revocations where receipt_id=rec.receipt_id) then raise exception 'ODDSMAKER_RECEIPT_REVOKED_OR_STALE'; end if;
 perform private.oddsmaker_nfl_check_source(rec.source,pol.max_quote_seconds);
 if rec.disposition='SUPPORT' then
 -- Until a separate authoritative legacy reconciliation exists, conservatively HOLD
 -- any prior ungated publication for the same fixture rather than assume athlete aliases.
 if exists(select 1 from public.official_picks o where o.game_id=(rec.source#>>'{game,id}')::uuid
   and not exists(select 1 from private.oddsmaker_nfl_publications p where p.official_id=o.id))
 or exists(select 1 from public.candidate_releases c cross join lateral jsonb_array_elements(c.candidates) i
   where i->>'game_id'=rec.source#>>'{game,id}' and not exists(select 1 from private.oddsmaker_nfl_publications p where p.candidate_id=c.id))
 then raise exception 'ODDSMAKER_LEGACY_IDENTITY_UNRECONCILED'; end if;
 insert into private.oddsmaker_nfl_consumption values(rec.receipt_id,rec.identity,review.review_id,n); n:=n+1;
 end if;
 end loop;
 if n<>(case when tg_table_name='candidate_releases' then jsonb_array_length(r->'candidates') else 1 end) or review.expires_at<=clock_timestamp() then raise exception 'ODDSMAKER_INCOMPLETE_PERMIT'; end if;
 return new;
end $$;
-- Reject conflicting exact physical keys ahead of existing BEFORE gate side effects in ENFORCE.
-- The existing uniqueness constraints still arbitrate concurrent inserts; full two-session
-- no-op behavior is a release blocker (an ordinary conflict cannot consume an AFTER receipt).
create function private.oddsmaker_nfl_conflict_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare p private.oddsmaker_nfl_policy; r jsonb:=to_jsonb(new); is_nfl boolean; lock_key bigint; fallback_game uuid;
begin
 select * into p from private.oddsmaker_nfl_policy where singleton for share;
 if not found then raise exception 'ODDSMAKER_POLICY_MISSING'; end if;
 if p.mode='OFF' then return new; end if;
 if current_setting('transaction_isolation') is distinct from 'read committed' then raise exception 'ODDSMAKER_UNSAFE_SNAPSHOT'; end if;
 -- Serialize both physical unique keys across all candidate/official writers in ENFORCE.
 -- Deterministic key order avoids inversion; collisions only over-serialize.
 for lock_key in select distinct hashtextextended(tg_table_name||':'||v,0) from unnest(array['id:'||new.id::text,
 case when tg_table_name='candidate_releases' then 'publication_key:'||(r->>'publication_key') else 'stage_id:'||(r->>'stage_id') end]) v where v is not null order by 1 loop
 perform pg_advisory_xact_lock(lock_key);
 end loop;
 if tg_table_name='candidate_releases' then
 -- The existing gate resolves nullable leaf game_id via the stage. Freeze that
 -- mapping before the first sport classification (and through the AFTER trigger).
 if exists(select 1 from jsonb_array_elements(r->'candidates') c where nullif(c->>'game_id','') is null) then
  select s.game_id into fallback_game from public.challenge_stages s where s.id=(r->>'stage_id')::uuid for share;
  if not found or fallback_game is null then raise exception 'ODDSMAKER_UNKNOWN_STAGE_GAME'; end if;
 end if;
 perform g.id from jsonb_array_elements(r->'candidates') c join public.games g on g.id=coalesce(nullif(c->>'game_id','')::uuid,fallback_game) order by g.id for share of g;
 if exists(select 1 from jsonb_array_elements(r->'candidates') c left join public.games g on g.id=coalesce(nullif(c->>'game_id','')::uuid,fallback_game) where g.id is null or g.sport is null) then raise exception 'ODDSMAKER_UNKNOWN_SPORT'; end if;
 select exists(select 1 from jsonb_array_elements(r->'candidates') c join public.games g on g.id=coalesce(nullif(c->>'game_id','')::uuid,fallback_game) where upper(g.sport)='NFL') into is_nfl;
 if is_nfl and exists(select 1 from public.candidate_releases where id=new.id or publication_key=new.publication_key) then raise exception 'ODDSMAKER_EXISTING_PUBLICATION'; end if;
 else
 perform g.id from public.games g where g.id=new.game_id and g.sport is not null for share;
 if not found then raise exception 'ODDSMAKER_UNKNOWN_SPORT'; end if;
 select exists(select 1 from public.games g where g.id=new.game_id and upper(g.sport)='NFL') into is_nfl;
 if is_nfl and exists(select 1 from public.official_picks where id=new.id or stage_id=new.stage_id) then raise exception 'ODDSMAKER_EXISTING_PUBLICATION'; end if;
 end if;
 return new;
end $$;
create trigger a00_oddsmaker_nfl_conflict_guard before insert on public.candidate_releases for each row execute function private.oddsmaker_nfl_conflict_guard();
create trigger a00_oddsmaker_nfl_conflict_guard before insert on public.official_picks for each row execute function private.oddsmaker_nfl_conflict_guard();
revoke all on function private.oddsmaker_nfl_conflict_guard() from public,anon,authenticated,service_role,vq_oddsmaker_nfl_verifier;
create function private.oddsmaker_nfl_edge_lineage() returns trigger language plpgsql security definer set search_path='' as $$
declare pol private.oddsmaker_nfl_policy;
begin
 select * into pol from private.oddsmaker_nfl_policy where singleton for share;
 if not found then raise exception 'ODDSMAKER_POLICY_MISSING'; end if;
 if pol.mode='OFF' then return new; end if;
 if exists(select 1 from public.official_picks p join public.games g on g.id=p.game_id where p.id=new.official_pick_id and upper(g.sport)='NFL')
 and not exists(select 1 from private.oddsmaker_nfl_publications p where p.official_id=new.official_pick_id) then raise exception 'ODDSMAKER_EDGE_LINEAGE_MISSING'; end if;
 return new;
end $$;
revoke all on function private.oddsmaker_nfl_check_source(jsonb,integer),private.oddsmaker_nfl_after_insert(),private.oddsmaker_nfl_edge_lineage(),private.oddsmaker_nfl_register(jsonb),private.oddsmaker_nfl_immutable(),private.oddsmaker_nfl_retire_key() from public,anon,authenticated,service_role,vq_oddsmaker_nfl_verifier;
grant usage on schema private to vq_oddsmaker_nfl_verifier;
grant execute on function private.oddsmaker_nfl_register(jsonb) to vq_oddsmaker_nfl_verifier;
create trigger a00_oddsmaker_nfl_boundary after insert on public.candidate_releases for each row execute function private.oddsmaker_nfl_after_insert();
create trigger a00_oddsmaker_nfl_boundary after insert on public.official_picks for each row execute function private.oddsmaker_nfl_after_insert();
create trigger a00_oddsmaker_nfl_edge_lineage before insert on public.edge_releases for each row execute function private.oddsmaker_nfl_edge_lineage();
commit;
