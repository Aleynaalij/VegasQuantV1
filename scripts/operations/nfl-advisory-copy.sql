-- Review-only advisory sink. No production migration or writer trigger.
-- Install only in an explicitly approved disposable fixture.
begin;
create schema if not exists private;
create table private.vq_nfl_advisory_copies (
 id text primary key check(id~'^[a-f0-9]{64}$'),
 publication_key text not null,
 ordinal integer not null check(ordinal between 0 and 11),
 record jsonb not null,
 recorded_at timestamptz not null default clock_timestamp()
);
comment on table private.vq_nfl_advisory_copies is 'Unverified observational copy before NFL candidate release INSERT attempt. Not a publication, independent verification, or permit.';
revoke all on private.vq_nfl_advisory_copies from public,anon,authenticated,service_role;
alter table private.vq_nfl_advisory_copies enable row level security;
-- Existing producer service-role may append only via this exact scoped RPC.
-- No consumer reader, approval, publisher modification, or privileges granted.
create function public.vq_record_nfl_advisory_copies(p_records jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare r jsonb; k text; inserted_count int:=0;duplicate_count int:=0;row_count int;
begin
 if jsonb_typeof(p_records) is distinct from 'array' or jsonb_array_length(p_records) not between 1 and 12 or octet_length(p_records::text)>262144 then raise exception 'ADVISORY_COPY_BOUNDS';end if;
 for r in select value from jsonb_array_elements(p_records) loop
  if jsonb_typeof(r) is distinct from 'object' or r->>'version' is distinct from 'vq-nfl-advisory-copy/v1'
  or r->>'sport' is distinct from 'nfl' or r->>'classification' is distinct from 'NORMALIZED_STORED_REFERENCE_ONLY'
  or r->'independentMarketCorroboration' is distinct from 'false'::jsonb or r->'publisherPermit' is distinct from 'false'::jsonb
  or coalesce(r->>'disposition','') not in ('HOLD','NOT_EVALUATED') or coalesce(r->>'publicationKey','') !~ '^research-board-[a-f0-9-]{36}-[0-9]{10}$'
  or coalesce(r->>'ordinal','') !~ '^(?:[0-9]|1[01])$' or jsonb_typeof(r->'candidate') is distinct from 'object'
  or jsonb_typeof(r->'identity') is distinct from 'object' or r#>>'{identity,subjectVerification}' is distinct from 'NAME_ONLY'
  or jsonb_typeof(r->'reasons') is distinct from 'array' or jsonb_typeof(r->'storedQuotes') is distinct from 'array'
  or (r->'candidate'->>'game_id') is distinct from (r->'identity'->>'fixtureId')
  or (r->'candidate'->>'name') is distinct from (r->'identity'->>'playerName')
  or (r->'candidate'->>'book') is distinct from (r->'identity'->>'book')
  or (r->'candidate'->>'odds') is distinct from (r->'identity'->>'price')
  or (r->'candidate'->>'quote_observed_at') is distinct from (r->'identity'->>'observedAt')
  then raise exception 'ADVISORY_COPY_SCOPE';end if;
  -- Exact release/leaf identity and full candidate version. Re-evaluation time
  -- is deliberately excluded so the same attempted copy is not duplicated.
  k:=encode(sha256(convert_to(jsonb_build_array(r->>'publicationKey',r->'ordinal',r->'identity',r->'candidate')::text,'UTF8')),'hex');
  insert into private.vq_nfl_advisory_copies(id,publication_key,ordinal,record) values(k,r->>'publicationKey',(r->>'ordinal')::int,r) on conflict(id) do nothing;
  get diagnostics row_count=ROW_COUNT;
  if row_count=1 then inserted_count:=inserted_count+1;else duplicate_count:=duplicate_count+1;end if;
 end loop;
 return jsonb_build_object('inserted',inserted_count,'duplicates',duplicate_count);
end $$;
revoke all on function public.vq_record_nfl_advisory_copies(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.vq_record_nfl_advisory_copies(jsonb) to service_role;
commit;
