-- REVIEW-ONLY integration candidate. NOT in automatic migrations. Never execute in production
-- before independent exact-SHA review, backup, privilege/custody and explicit activation approval.
-- Requires a separately provisioned, non-publisher role vq_oddsmaker_verifier (NOLOGIN in fixtures).
-- No signing key, credentials, API, webhook or scheduler is provisioned here.
begin;
create table private.oddsmaker_nba_policy (
 singleton boolean primary key check(singleton), mode text not null check(mode in ('OFF','ENFORCE')),
 policy_version bigint not null check(policy_version>0), publisher_principal text not null check(length(trim(publisher_principal))>0), max_quote_seconds integer not null check(max_quote_seconds between 1 and 28800),
 max_availability_seconds integer not null check(max_availability_seconds between 1 and 28800),
 max_review_seconds integer not null check(max_review_seconds between 1 and 28800),
 max_market_evidence_seconds integer not null check(max_market_evidence_seconds between 1 and 28800),
 max_availability_evidence_seconds integer not null check(max_availability_evidence_seconds between 1 and 28800),
 max_matchup_evidence_seconds integer not null check(max_matchup_evidence_seconds between 1 and 86400)
);
insert into private.oddsmaker_nba_policy values (true,'OFF',1,'nba-research-publisher',900,900,900,900,900,3600);
create table private.oddsmaker_nba_keys (
 key_id text primary key check(length(trim(key_id))>0), principal text not null check(length(trim(principal))>0), key_fingerprint text unique not null check(key_fingerprint ~ '^[a-f0-9]{64}$'),
 revoked_at timestamptz
);
-- Trusted verifier can only create permits through the function below; the policy and key registry
-- are separately administered. The original signed receipt is retained, not a mutable boolean.
create table private.oddsmaker_nba_permits (
 receipt_id text primary key, candidate_fingerprint text unique not null check(candidate_fingerprint ~ '^[a-f0-9]{64}$'),
 key_id text not null references private.oddsmaker_nba_keys(key_id), reviewer_principal text not null,
 attested_key_fingerprint text not null check(attested_key_fingerprint ~ '^[a-f0-9]{64}$'),
 subject_id text not null, game_id uuid not null, observation_id uuid not null, market text not null,
 observation_fingerprint text not null, expected_row jsonb not null,
 rpc_payload jsonb not null, signed_receipt bytea not null, signature bytea not null,
 reviewed_at timestamptz not null, expires_at timestamptz not null, availability_at timestamptz not null,
 effective_expires_at timestamptz not null, policy_version bigint not null, policy_snapshot jsonb not null,
 attested_at timestamptz not null default clock_timestamp()
);
create index oddsmaker_nba_permits_lookup on private.oddsmaker_nba_permits(game_id,observation_id,market);
create table private.oddsmaker_nba_revoked_receipts (
 receipt_id text primary key references private.oddsmaker_nba_permits(receipt_id), revoked_at timestamptz not null default clock_timestamp()
);
create table private.oddsmaker_nba_consumption (
 receipt_id text primary key references private.oddsmaker_nba_permits(receipt_id),
 game_id uuid not null, subject_id text not null, market text not null, publication_id bigint unique not null
   references public.nba_research_legs(id),
 consumed_at timestamptz not null default clock_timestamp(),
 unique(game_id,subject_id,market)
);
revoke all on private.oddsmaker_nba_policy, private.oddsmaker_nba_keys, private.oddsmaker_nba_permits,
 private.oddsmaker_nba_revoked_receipts, private.oddsmaker_nba_consumption
 from public, anon, authenticated, service_role, vq_oddsmaker_verifier;
create function private.oddsmaker_nba_policy_version_step() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.policy_version is distinct from old.policy_version+1 then raise exception 'ODDSMAKER_POLICY_VERSION_STEP'; end if;
 return new;
end $$;
revoke all on function private.oddsmaker_nba_policy_version_step() from public, anon, authenticated, service_role, vq_oddsmaker_verifier;
create trigger oddsmaker_nba_policy_version_step before update on private.oddsmaker_nba_policy
 for each row execute function private.oddsmaker_nba_policy_version_step();
-- Ordinary mutation is denied even to the SQL owner unless the explicit administrative
-- trust boundary disables the protection. Evidence/consumption are append-only; key
-- retirement goes only from not revoked to revoked, never rewrites principal or public key.
create function private.oddsmaker_nba_immutable() returns trigger
language plpgsql set search_path='' as $$
begin raise exception 'ODDSMAKER_IMMUTABLE_LEDGER'; end $$;
revoke all on function private.oddsmaker_nba_immutable() from public, anon, authenticated, service_role, vq_oddsmaker_verifier;
create trigger oddsmaker_nba_permits_immutable before update or delete on private.oddsmaker_nba_permits
 for each row execute function private.oddsmaker_nba_immutable();
create trigger oddsmaker_nba_consumption_immutable before update or delete on private.oddsmaker_nba_consumption
 for each row execute function private.oddsmaker_nba_immutable();
create trigger oddsmaker_nba_revoked_receipts_immutable before update or delete on private.oddsmaker_nba_revoked_receipts
 for each row execute function private.oddsmaker_nba_immutable();
create function private.oddsmaker_nba_key_retire_only() returns trigger
language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'ODDSMAKER_KEY_IMMUTABLE'; end if;
 if new.key_id is distinct from old.key_id or new.principal is distinct from old.principal
 or new.key_fingerprint is distinct from old.key_fingerprint or old.revoked_at is not null
 or new.revoked_at is null then raise exception 'ODDSMAKER_KEY_IMMUTABLE'; end if;
 return new;
end $$;
revoke all on function private.oddsmaker_nba_key_retire_only() from public, anon, authenticated, service_role, vq_oddsmaker_verifier;
create trigger oddsmaker_nba_keys_retire_only before update or delete on private.oddsmaker_nba_keys
 for each row execute function private.oddsmaker_nba_key_retire_only();
create trigger oddsmaker_nba_permits_no_truncate before truncate on private.oddsmaker_nba_permits
 for each statement execute function private.oddsmaker_nba_immutable();
create trigger oddsmaker_nba_consumption_no_truncate before truncate on private.oddsmaker_nba_consumption
 for each statement execute function private.oddsmaker_nba_immutable();
create trigger oddsmaker_nba_revocation_no_truncate before truncate on private.oddsmaker_nba_revoked_receipts
 for each statement execute function private.oddsmaker_nba_immutable();
create trigger oddsmaker_nba_keys_no_truncate before truncate on private.oddsmaker_nba_keys
 for each statement execute function private.oddsmaker_nba_immutable();
-- Private tables do not need API access. Owner/superuser remains an explicitly trusted boundary.
-- Existing publishers do not require DDL/erase powers; ordinary INSERT behavior in OFF is unchanged.
revoke truncate, trigger on public.nba_research_legs from public, anon, authenticated, service_role;
revoke insert, update, delete, truncate, trigger on public.nba_research_legs from vq_oddsmaker_verifier;

-- Build the exact row expected from the current live RPC, independently recomputing original guards.
-- Called inside both attestation and unavoidable insert trigger. SHARE excludes ordinary observation
-- ingestion and row update until the transaction commits (fail closed on deadlock/timeout).
-- Production lock-order/load validation required; no stress test or live install authorized.
create function private.oddsmaker_nba_expected(p jsonb) returns jsonb
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare g public.nba_games; o public.nba_observations; price integer; line numeric;
 vals numeric[]; v numeric; cleared integer:=0; med numeric; be numeric; first_price integer; h jsonb;
 exact_keys constant text[]:=array['observation_id','player','market','book','odds','line','history','why','risk','sources'];
begin
 if current_setting('transaction_isolation') is distinct from 'read committed' then raise exception 'ODDSMAKER_UNSAFE_SNAPSHOT'; end if;
 if jsonb_typeof(p) is distinct from 'object' or (select count(*) from jsonb_object_keys(p))<>10
   or not (p ?& exact_keys) then raise exception 'ODDSMAKER_INVALID_PAYLOAD'; end if;
 lock table public.nba_observations in share mode;
 select * into o from public.nba_observations where id=(p->>'observation_id')::uuid and kind='prop';
 if not found then raise exception 'ODDSMAKER_UNKNOWN_OBSERVATION'; end if;
 select * into g from public.nba_games where id=o.game_id for share;
 if not found or g.season_type is distinct from 2 or g.tipoff_tbd or g.status is distinct from 'STATUS_SCHEDULED'
    or g.tipoff<=clock_timestamp() then raise exception 'ODDSMAKER_CLOSED_GAME'; end if;
 if o.observed_at is null or o.observed_at > clock_timestamp() or o.recorded_at > clock_timestamp()
  or o.observed_at < clock_timestamp()-interval '8 hours' or o.recorded_at < clock_timestamp()-interval '8 hours'
 then raise exception 'ODDSMAKER_STALE_OBSERVATION'; end if;
 if p->>'market' is distinct from o.payload->>'market' or p->>'book' is distinct from o.payload->>'book'
  or p->>'market' is null or p->>'book' is null or p->>'player' is null then raise exception 'ODDSMAKER_MARKET_MISMATCH'; end if;
 if exists(select 1 from public.nba_observations n where n.game_id=o.game_id and n.kind='prop'
  and n.payload->>'book'=o.payload->>'book' and n.payload->>'market'=o.payload->>'market'
  and n.id<>o.id and n.recorded_at>=o.recorded_at) then raise exception 'ODDSMAKER_NEW_OR_CONFLICTING_QUOTE'; end if;
 price:=(p->>'odds')::integer; line:=(p->>'line')::numeric;
 if price is null or line is null or price not between -249 and -150
  or not exists(select 1 from jsonb_array_elements(o.payload->'outcomes') x where x->>'name'='Over'
    and x->>'description'=p->>'player' and (x->>'point')::numeric=line and (x->>'price')::int=price)
 then raise exception 'ODDSMAKER_PRICE_MISMATCH'; end if;
 select (x->>'price')::int into first_price from public.nba_observations f, jsonb_array_elements(f.payload->'outcomes') x
 where f.game_id=o.game_id and f.kind='prop' and f.payload->>'book'=o.payload->>'book'
  and f.payload->>'market'=o.payload->>'market' and x->>'name'='Over' and x->>'description'=p->>'player'
  and (x->>'point')::numeric=line order by f.recorded_at limit 1;
 if first_price is null or price-first_price>=15 then raise exception 'ODDSMAKER_MOVED_PRICE'; end if;
 if jsonb_typeof(p->'history') is distinct from 'array' or jsonb_array_length(p->'history')<5
  or (select count(distinct x->>'date') from jsonb_array_elements(p->'history') x)<>jsonb_array_length(p->'history')
 then raise exception 'ODDSMAKER_HISTORY'; end if;
 for h in select value from jsonb_array_elements(p->'history') loop
  if jsonb_typeof(h->'value') is distinct from 'number' or coalesce(h->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
   or (h->>'date')::date >= (g.tipoff at time zone 'America/New_York')::date then raise exception 'ODDSMAKER_HISTORY'; end if;
  v:=(h->>'value')::numeric; vals:=vals||v; if v>line then cleared:=cleared+1; end if;
 end loop;
 select percentile_cont(0.5) within group(order by x) into med from unnest(vals) x;
 be:=100.0*abs(price)/(abs(price)+100);
 if 100.0*cleared/array_length(vals,1)<be+5 or med<=line then raise exception 'ODDSMAKER_HISTORY_THRESHOLD'; end if;
 if coalesce(trim(p->>'why'),'')='' or coalesce(trim(p->>'risk'),'')='' or jsonb_typeof(p->'sources') is distinct from 'array'
 then raise exception 'ODDSMAKER_ANALYSIS_MISSING'; end if;
 return jsonb_build_object('game_id',g.id,'observation_id',o.id,'player',p->>'player','market',p->>'market',
 'line',line,'book',p->>'book','odds',price,'quote_observed_at',o.observed_at,'history',p->'history',
 'cleared',cleared,'sample',array_length(vals,1),'median',med,'break_even',round(be,1),
 'edge_points',round(100.0*cleared/array_length(vals,1)-be,1),'why',p->>'why','risk',p->>'risk',
 'sources',p->'sources','expires_at',g.tipoff);
end $$;
revoke all on function private.oddsmaker_nba_expected(jsonb) from public, anon, authenticated, service_role, vq_oddsmaker_verifier;

-- This attestation function is a trust boundary, NOT an in-database Ed25519 verifier.
-- Only independently administered vq_oddsmaker_verifier may execute; it MUST have verified
-- the whole exact subject/candidate/payload and fresh signed receipt against a trusted registry
-- out-of-process. NO actual verifier key/custody exists yet. Owner is administrative trust boundary.
create function private.oddsmaker_attest_nba_research(p jsonb, subject_id text, observation_fingerprint text,
 key_fingerprint text, signed_receipt bytea, signature bytea, availability_at timestamptz) returns text
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare policy private.oddsmaker_nba_policy; k private.oddsmaker_nba_keys; b jsonb; expected jsonb;
 o public.nba_observations; reviewed timestamptz; expiry timestamptz; t timestamptz:=clock_timestamp();
 effective timestamptz; e jsonb; retrieved timestamptz; role_limit integer;
begin
 select * into policy from private.oddsmaker_nba_policy where singleton for share;
 if not found or policy.mode is distinct from 'ENFORCE' then raise exception 'ODDSMAKER_ATTEST_NOT_ENABLED'; end if;
 expected:=private.oddsmaker_nba_expected(p);
 select * into o from public.nba_observations where id=(expected->>'observation_id')::uuid;
 if coalesce(trim(subject_id),'')='' or observation_fingerprint is null or o.fingerprint is distinct from observation_fingerprint
  or octet_length(signature) is distinct from 64 or octet_length(signed_receipt) not between 1 and 100000
 then raise exception 'ODDSMAKER_ATTEST_IDENTITY'; end if;
 b:=convert_from(signed_receipt,'UTF8')::jsonb;
 if jsonb_typeof(b) is distinct from 'array' or jsonb_array_length(b)<>10
  or b->>0 is distinct from 'oddsmaker-receipt/v1' or b->>5 is distinct from 'SUPPORT'
  or coalesce(trim(b->>1),'')='' or coalesce(b->>2,'') !~ '^[a-f0-9]{64}$' then raise exception 'ODDSMAKER_ATTEST_RECEIPT'; end if;
 select * into k from private.oddsmaker_nba_keys where key_id=b->>4 for share;
 if not found or k.revoked_at is not null or k.principal is distinct from b->>3
  or k.principal=policy.publisher_principal or k.key_fingerprint is distinct from key_fingerprint
 then raise exception 'ODDSMAKER_ATTEST_SIGNER'; end if;
 t:=clock_timestamp();
 reviewed:=to_timestamp((b->>8)::double precision/1000);
 expiry:=to_timestamp((b->>9)::double precision/1000);
 if availability_at is null or reviewed is null or expiry is null or availability_at>reviewed
  or availability_at<t-policy.max_availability_seconds*interval '1 second'
  or reviewed<o.observed_at or reviewed>t or reviewed<t-policy.max_review_seconds*interval '1 second'
  or expiry<=t or expiry>(expected->>'expires_at')::timestamptz
  or expiry>reviewed+policy.max_review_seconds*interval '1 second'
  or o.observed_at<t-policy.max_quote_seconds*interval '1 second'
 then raise exception 'ODDSMAKER_ATTEST_STALE'; end if;
 -- Bind the exact policy version and role-specific source validity to the retained receipt.
 -- Receipt signatures and URL/content authority must still be checked by the verifier.
 if jsonb_typeof(b->7) is distinct from 'array' or jsonb_array_length(b->7) not between 3 and 32
  or (select count(distinct x->>0) from jsonb_array_elements(b->7) x)<>3
 then raise exception 'ODDSMAKER_EVIDENCE_ROLES'; end if;
 effective:=least(expiry,(expected->>'expires_at')::timestamptz,
  o.observed_at+policy.max_quote_seconds*interval '1 second',
  availability_at+policy.max_availability_seconds*interval '1 second',
  reviewed+policy.max_review_seconds*interval '1 second');
 for e in select value from jsonb_array_elements(b->7) loop
  if jsonb_typeof(e) is distinct from 'array' or jsonb_array_length(e)<>4 then raise exception 'ODDSMAKER_EVIDENCE_SHAPE'; end if;
  role_limit:=case e->>0 when 'MARKET' then policy.max_market_evidence_seconds
   when 'AVAILABILITY' then policy.max_availability_evidence_seconds
   when 'MATCHUP' then policy.max_matchup_evidence_seconds else null end;
  retrieved:=to_timestamp((e->>2)::double precision/1000);
  if role_limit is null or retrieved is null or retrieved>reviewed
   or (e->>0='MARKET' and retrieved<o.observed_at)
   or (e->>0='AVAILABILITY' and retrieved<availability_at) then raise exception 'ODDSMAKER_EVIDENCE_TIME'; end if;
  effective:=least(effective,retrieved+role_limit*interval '1 second');
 end loop;
 if effective<=t then raise exception 'ODDSMAKER_EVIDENCE_EXPIRED'; end if;
 insert into private.oddsmaker_nba_permits(receipt_id,candidate_fingerprint,key_id,reviewer_principal,attested_key_fingerprint,
 subject_id,game_id,observation_id,market,observation_fingerprint,expected_row,rpc_payload,signed_receipt,
 signature,reviewed_at,expires_at,availability_at,effective_expires_at,policy_version,policy_snapshot)
 values(b->>1,b->>2,k.key_id,k.principal,k.key_fingerprint,subject_id,o.game_id,o.id,p->>'market',observation_fingerprint,
 expected,p,signed_receipt,signature,reviewed,expiry,availability_at,effective,policy.policy_version,to_jsonb(policy));
 return b->>1;
end $$;
revoke all on function private.oddsmaker_attest_nba_research(jsonb,text,text,text,bytea,bytea,timestamptz)
 from public, anon, authenticated, service_role;
grant usage on schema private to vq_oddsmaker_verifier;
grant execute on function private.oddsmaker_attest_nba_research(jsonb,text,text,text,bytea,bytea,timestamptz) to vq_oddsmaker_verifier;

-- Actual insertion boundary, catches existing RPC, direct SQL and legacy writer. No caller enable bit.
create function private.oddsmaker_nba_research_after_insert() returns trigger
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare policy private.oddsmaker_nba_policy; permit private.oddsmaker_nba_permits; k private.oddsmaker_nba_keys;
 matching integer; expected jsonb; o public.nba_observations; t timestamptz;
begin
 select * into policy from private.oddsmaker_nba_policy where singleton for share;
 if not found then raise exception 'ODDSMAKER_POLICY_NOT_VERIFIED'; end if;
 if policy.mode='OFF' then return new; end if;
 if policy.mode is distinct from 'ENFORCE' then raise exception 'ODDSMAKER_POLICY_NOT_VERIFIED'; end if;
 if current_setting('transaction_isolation') is distinct from 'read committed' then raise exception 'ODDSMAKER_UNSAFE_SNAPSHOT'; end if;
 t:=clock_timestamp(); expected:=to_jsonb(new)-array['id','published_at'];
 if new.published_at is distinct from transaction_timestamp() then raise exception 'ODDSMAKER_PUBLICATION_TIMESTAMP'; end if;
 -- Freeze relevant observations before selecting the permit and validating the current row.
 lock table public.nba_observations in share mode;
 lock table private.oddsmaker_nba_permits, private.oddsmaker_nba_revoked_receipts in share mode;
 select count(*) into matching from private.oddsmaker_nba_permits p
 where p.observation_id=new.observation_id and p.game_id=new.game_id and p.market=new.market
  and p.expected_row=expected and p.effective_expires_at>t
  and not exists(select 1 from private.oddsmaker_nba_revoked_receipts r where r.receipt_id=p.receipt_id)
  and not exists(select 1 from private.oddsmaker_nba_consumption c where c.receipt_id=p.receipt_id);
 if matching<>1 then raise exception 'ODDSMAKER_MISSING_OR_AMBIGUOUS_PERMIT'; end if;
 select p.* into permit from private.oddsmaker_nba_permits p where p.observation_id=new.observation_id
  and p.game_id=new.game_id and p.market=new.market and p.expected_row=expected and p.effective_expires_at>t
  and not exists(select 1 from private.oddsmaker_nba_revoked_receipts r where r.receipt_id=p.receipt_id)
  and not exists(select 1 from private.oddsmaker_nba_consumption c where c.receipt_id=p.receipt_id)
 for update;
 if not found then raise exception 'ODDSMAKER_MISSING_OR_AMBIGUOUS_PERMIT'; end if;
 if permit.policy_version is distinct from policy.policy_version or permit.policy_snapshot is distinct from to_jsonb(policy)
 then raise exception 'ODDSMAKER_POLICY_VERSION_CHANGED'; end if;
 select * into k from private.oddsmaker_nba_keys where key_id=permit.key_id for share;
 if not found or k.revoked_at is not null or k.principal is distinct from permit.reviewer_principal
  or k.key_fingerprint is distinct from permit.attested_key_fingerprint
  or k.principal=policy.publisher_principal then raise exception 'ODDSMAKER_REVIEWER_REVOKED'; end if;
 -- SHARE locks serialize attestation and revocation insertions; row lock serializes receipt reuse.
 if exists(select 1 from private.oddsmaker_nba_revoked_receipts where receipt_id=permit.receipt_id)
   or exists(select 1 from private.oddsmaker_nba_consumption where receipt_id=permit.receipt_id)
 then raise exception 'ODDSMAKER_RECEIPT_NO_LONGER_VALID'; end if;
 if private.oddsmaker_nba_expected(permit.rpc_payload) is distinct from expected then raise exception 'ODDSMAKER_CANDIDATE_CHANGED'; end if;
 select * into o from public.nba_observations where id=new.observation_id;
 t:=clock_timestamp();
 if o.fingerprint is distinct from permit.observation_fingerprint or o.observed_at>t or
   o.observed_at<t-policy.max_quote_seconds*interval '1 second' or
   permit.availability_at>permit.reviewed_at or permit.availability_at<t-policy.max_availability_seconds*interval '1 second'
   or permit.reviewed_at>t or permit.reviewed_at<t-policy.max_review_seconds*interval '1 second'
   or permit.effective_expires_at<=t or permit.expires_at<=t or permit.expires_at>new.expires_at or permit.expires_at>permit.reviewed_at+policy.max_review_seconds*interval '1 second'
   or new.expires_at<=t
 then raise exception 'ODDSMAKER_STALE_RECEIPT'; end if;
 -- Any pre-gate legacy original for this exact game/market is conservatively held until
 -- authoritative athlete reconciliation. Do not implicitly invent IDs or overwrite legacy rows.
 if exists(select 1 from public.nba_research_legs l where l.game_id=new.game_id and l.market=new.market and l.id<>new.id
  and not exists(select 1 from private.oddsmaker_nba_consumption c where c.publication_id=l.id))
 then raise exception 'ODDSMAKER_LEGACY_IDENTITY_UNRECONCILED'; end if;
 insert into private.oddsmaker_nba_consumption(receipt_id,game_id,subject_id,market,publication_id)
 values(permit.receipt_id,new.game_id,permit.subject_id,new.market,new.id);
 -- AFTER INSERT runs only if a new row was actually inserted (ON CONFLICT DO NOTHING
 -- does not fire it). Immediate FK binds consumption to that now-existing row. Any
 -- later failure rolls back both the publication and consumption.
 return new;
end $$;
revoke all on function private.oddsmaker_nba_research_after_insert() from public, anon, authenticated, service_role, vq_oddsmaker_verifier;
create trigger oddsmaker_nba_research_gate after insert on public.nba_research_legs
 for each row execute function private.oddsmaker_nba_research_after_insert();
commit;
