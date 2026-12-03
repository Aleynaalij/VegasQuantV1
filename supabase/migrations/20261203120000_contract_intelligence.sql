-- VQ Contract Intelligence: a verified, auditable registry of publicly disclosed NFL/NBA contract
-- incentives and their progress. NOT APPLIED TO PRODUCTION: applying it needs the CEO's explicit go.
-- Design (docs/contract-intelligence/README.md):
--  * Facts live here only with a cited public source. Unknown thresholds and payouts stay null with
--    a disclosed=false flag: nothing is filled in or estimated.
--  * Verification is derived from the linked sources, never typed in: a contradicting source marks
--    the incentive contradicted and pulls it from publication; a primary source (team, league,
--    public contract) verifies; two independent publishers corroborate; one is single-source.
--  * Only an admin can publish, only a verified, recently checked incentive on an active contract,
--    and every change to an incentive is written to an append-only revision log.
--  * Members read published incentives only (membership + age gates); visitors read nothing.
--    Ingestion (service role) can add sources and unverified records but never publish.

create table public.contract_sources (
 id uuid primary key default gen_random_uuid(),
 url text not null check (url ~ '^https://[^\s]+$' and length(url) <= 2000),
 publisher text not null check (length(publisher) between 2 and 120),
 kind text not null check (kind in ('team_announcement','league_publication','public_contract','cba',
  'journalist','aggregator','provider_feed')),
 title text check (length(title) <= 300),
 published_at timestamptz,
 retrieved_at timestamptz not null,
 content_sha256 text check (content_sha256 ~ '^[a-f0-9]{64}$'),
 -- How we may use it: cite-and-link only, a licensed feed (name it), or a public record.
 license_basis text not null check (license_basis ~ '^(cite_and_link|public_record|licensed_feed:[a-z0-9_-]{2,40})$'),
 notes text check (length(notes) <= 1000),
 created_by uuid default auth.uid(),
 created_at timestamptz not null default now(),
 check (published_at is null or published_at <= retrieved_at + interval '1 day'),
 check (retrieved_at <= created_at + interval '5 minutes')
);
-- The same URL can be retrieved again later (that is how an incentive is re-verified).
create unique index contract_sources_url_retrieval on public.contract_sources (url, retrieved_at);

-- One row per real player per league, keyed by the league's own id so names never decide identity.
create table public.contract_players (
 id uuid primary key default gen_random_uuid(),
 league text not null check (league in ('nfl','nba')),
 league_player_id text not null,
 display_name text not null check (length(display_name) between 2 and 80),
 espn_id text check (espn_id ~ '^\d{1,12}$'),
 created_at timestamptz not null default now(),
 unique (league, league_player_id),
 -- NFL: GSIS id (nflverse); NBA: the NBA person id.
 check ((league = 'nfl' and league_player_id ~ '^\d{2}-\d{7}$') or (league = 'nba' and league_player_id ~ '^\d{1,10}$'))
);
create unique index contract_players_espn on public.contract_players (league, espn_id) where espn_id is not null;

create table public.contracts (
 id uuid primary key default gen_random_uuid(),
 player_id uuid not null references public.contract_players(id),
 team text not null check (team ~ '^[A-Z]{2,3}$'),
 signed_at date,
 effective_from date not null,
 effective_to date not null,
 status text not null default 'active' check (status in ('active','amended','terminated','expired')),
 supersedes uuid references public.contracts(id),
 source_id uuid not null references public.contract_sources(id),
 created_at timestamptz not null default now(),
 check (effective_to >= effective_from)
);
create index contracts_player on public.contracts (player_id, effective_from);

create table public.contract_incentives (
 id uuid primary key default gen_random_uuid(),
 contract_id uuid not null references public.contracts(id),
 season integer not null check (season between 2000 and 2100),
 category text not null check (category in (
  'passing_yards','passing_tds','receiving_yards','receiving_tds','receptions','rushing_yards','rushing_tds',
  'sacks','interceptions','tackles','snap_pct','games_played','games_started','playoffs','pro_bowl','all_pro',
  'team_performance','escalator','roster_bonus',
  'points','rebounds','assists','minutes','threes_made','fg_pct','three_pct','ft_pct','points_per_game',
  'rebounds_per_game','assists_per_game','all_star','all_nba','defensive_award','mvp','championship','other')),
 -- total: a season count; per_game: a season average; percentage: a rate (snap %, FG %);
 -- award / team_outcome: a yes/no event with no statistical progress.
 measure text not null check (measure in ('total','per_game','percentage','award','team_outcome')),
 threshold numeric check (threshold >= 0),
 threshold_disclosed boolean not null default false,
 payout_usd numeric check (payout_usd >= 0 and payout_usd <= 100000000),
 payout_disclosed boolean not null default false,
 tier integer not null default 1 check (tier between 1 and 10),
 -- Every condition the payout depends on, e.g. {"kind":"team","text":"Team makes the playoffs"}.
 conditions jsonb not null default '[]' check (jsonb_typeof(conditions) = 'array' and jsonb_array_length(conditions) <= 10),
 team_dependent boolean not null default false,
 cap_treatment text not null default 'unknown' check (cap_treatment in ('ltbe','nltbe','unknown')),
 verification_status text not null default 'unverified' check (verification_status in
  ('unverified','single_source','corroborated','primary_verified','contradicted')),
 incentive_status text not null default 'active' check (incentive_status in ('active','achieved','unattainable','voided','expired')),
 published boolean not null default false,
 last_verified_at timestamptz,
 revision integer not null default 1,
 created_by uuid default auth.uid(),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 check (threshold_disclosed = (threshold is not null)),
 check (payout_disclosed = (payout_usd is not null)),
 check (measure in ('award','team_outcome') or threshold_disclosed or not published),
 check (measure <> 'percentage' or threshold is null or threshold <= 100)
);
-- Voided rows step aside so a corrected record can take their key (Codex, #339).
create unique index contract_incentives_unique on public.contract_incentives
 (contract_id, season, category, measure, coalesce(threshold, -1), tier) where incentive_status <> 'voided';
create index contract_incentives_published on public.contract_incentives (season, category) where published;

create table public.contract_incentive_sources (
 incentive_id uuid not null references public.contract_incentives(id),
 source_id uuid not null references public.contract_sources(id),
 stance text not null check (stance in ('supports','contradicts')),
 excerpt text check (length(excerpt) <= 300),
 created_at timestamptz not null default now(),
 primary key (incentive_id, source_id)
);

-- Append-only: every insert and update to an incentive, with the whole row before and after.
create table public.contract_incentive_revisions (
 id bigint generated always as identity primary key,
 incentive_id uuid not null references public.contract_incentives(id),
 revision integer not null,
 changed_at timestamptz not null default now(),
 changed_by uuid,
 before jsonb,
 after jsonb not null
);
create index contract_incentive_revisions_incentive on public.contract_incentive_revisions (incentive_id, revision);

-- Progress snapshots, reconciled from stat feeds (nflverse / NBA box scores), append-only.
create table public.contract_incentive_progress (
 id bigint generated always as identity primary key,
 incentive_id uuid not null references public.contract_incentives(id),
 as_of timestamptz not null,
 stat_value numeric not null check (stat_value >= 0),
 games_played integer not null check (games_played >= 0),
 games_remaining integer not null check (games_remaining >= 0),
 stat_source text not null check (stat_source in ('nflverse','nba_box_scores','espn','manual_admin')),
 computed jsonb not null default '{}' check (jsonb_typeof(computed) = 'object'),
 recorded_at timestamptz not null default now(),
 unique (incentive_id, as_of),
 check (as_of <= recorded_at + interval '5 minutes')
);

-- Verification from the linked sources. Deterministic; see the header.
create function private.contract_verification(p_incentive uuid) returns text language sql stable security definer set search_path = '' as $$
 select case
  when bool_or(l.stance = 'contradicts') then 'contradicted'
  when bool_or(l.stance = 'supports' and s.kind in ('team_announcement','league_publication','public_contract')) then 'primary_verified'
  when count(distinct lower(s.publisher)) filter (where l.stance = 'supports') >= 2 then 'corroborated'
  when count(*) filter (where l.stance = 'supports') >= 1 then 'single_source'
  else 'unverified' end
 from public.contract_incentive_sources l join public.contract_sources s on s.id = l.source_id
 where l.incentive_id = p_incentive
$$;

-- Freshness comes from the evidence: the newest retrieval among the supporting sources, never the
-- moment a link was added, so re-linking old sources cannot refresh a stale incentive (Codex, #339).
create function private.contract_evidence_at(p_incentive uuid) returns timestamptz language sql stable security definer set search_path = '' as $$
 select max(s.retrieved_at) from public.contract_incentive_sources l join public.contract_sources s on s.id = l.source_id
 where l.incentive_id = p_incentive and l.stance = 'supports'
$$;

create function private.contract_sources_changed() returns trigger language plpgsql security definer set search_path = '' as $$
declare v text; target uuid := coalesce(new.incentive_id, old.incentive_id);
begin
 -- Take the incentive's row lock before reading the evidence: concurrent link changes then queue up,
 -- and each one recomputes from the links committed before it, so a stale snapshot can never
 -- overwrite a contradiction (Codex, #339). The next statement reads with a fresh snapshot.
 perform 1 from public.contract_incentives where id = target for update;
 v := coalesce(private.contract_verification(target), 'unverified');
 update public.contract_incentives set verification_status = v,
  published = case when v in ('corroborated','primary_verified') then published else false end,
  last_verified_at = case when v in ('corroborated','primary_verified') then private.contract_evidence_at(target) end
 where id = target;
 return null;
end $$;
create trigger contract_sources_changed after insert or update or delete on public.contract_incentive_sources
 for each row execute function private.contract_sources_changed();

create function private.contract_incentive_guard() returns trigger language plpgsql security definer set search_path = '' as $$
declare c record;
begin
 if tg_op = 'UPDATE' then
  new.revision := old.revision + 1;
  new.updated_at := now();
  new.created_at := old.created_at;
  new.created_by := old.created_by;
  -- Verification comes from the sources trigger only (it runs with the trigger depth above 1).
  -- The terms are what the sources verified, so they never change in place: a corrected or
  -- amended incentive is a new record and the old one is voided (Codex, #339).
  if (new.contract_id, new.season, new.category, new.measure, new.threshold, new.threshold_disclosed, new.payout_usd,
      new.payout_disclosed, new.tier, new.conditions, new.team_dependent)
     is distinct from (old.contract_id, old.season, old.category, old.measure, old.threshold, old.threshold_disclosed,
      old.payout_usd, old.payout_disclosed, old.tier, old.conditions, old.team_dependent) then
   raise exception 'Incentive terms are immutable: void it and record the corrected terms as a new incentive';
  end if;
  -- Verification and its timestamp come from the sources trigger only (trigger depth above 1):
  -- re-verifying means linking a freshly retrieved source, not editing a date.
  if pg_trigger_depth() < 2 and (new.verification_status is distinct from old.verification_status
   or new.last_verified_at is distinct from old.last_verified_at) then
   raise exception 'Verification is derived from sources';
  end if;
 elsif new.verification_status <> 'unverified' or new.published then
  raise exception 'A new incentive starts unverified and unpublished';
 else
  new.revision := 1;
  new.last_verified_at := null;
  new.created_at := now();
  new.updated_at := now();
 end if;
 if new.published and not coalesce(old.published, false) then
  if not private.is_admin() then raise exception 'Only an admin can publish an incentive'; end if;
  select status, effective_from, effective_to into c from public.contracts where id = new.contract_id;
  if new.verification_status not in ('corroborated','primary_verified') then raise exception 'Only a verified incentive can be published'; end if;
  if c.status is distinct from 'active' then raise exception 'The contract is not active'; end if;
  if new.last_verified_at is null or new.last_verified_at < now() - interval '14 days' then raise exception 'Re-verify the incentive before publishing'; end if;
  if new.incentive_status = 'voided' then raise exception 'A voided incentive cannot be published'; end if;
 end if;
 if new.incentive_status = 'voided' then new.published := false; end if;
 return new;
end $$;
create trigger contract_incentive_guard before insert or update on public.contract_incentives
 for each row execute function private.contract_incentive_guard();

create function private.contract_incentive_log() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 insert into public.contract_incentive_revisions (incentive_id, revision, changed_by, before, after)
 values (new.id, new.revision, auth.uid(), case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new));
 return null;
end $$;
create trigger contract_incentive_log after insert or update on public.contract_incentives
 for each row execute function private.contract_incentive_log();

-- One active contract per player at a time: a new deal supersedes the old one (which becomes
-- 'amended') or starts after it ends.
create function private.contract_overlap_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 -- Serialize contract writes per player, so two concurrent inserts cannot each miss the other's
 -- uncommitted contract (Codex, #339). The check below then reads with a fresh snapshot.
 perform 1 from public.contract_players where id = new.player_id for update;
 if new.status = 'active' and exists (
  select 1 from public.contracts o where o.player_id = new.player_id and o.id <> new.id
   and o.status = 'active'
   -- The predecessor is exempt only on insert, where it is amended just below. On a later status
   -- change (say, reactivating the replacement) it is checked like any other contract (Codex, #339).
   and (tg_op = 'UPDATE' or o.id is distinct from new.supersedes)
   and daterange(o.effective_from, o.effective_to, '[]') && daterange(new.effective_from, new.effective_to, '[]')) then
  raise exception 'Overlapping active contract for this player';
 end if;
 -- A deal can only supersede the same player's contract (Codex, #339): a wrong reference would
 -- otherwise amend, and unpublish, another player's records.
 if new.supersedes is not null and not exists (
  select 1 from public.contracts o where o.id = new.supersedes and o.player_id = new.player_id) then
  raise exception 'A contract can only supersede the same player''s contract';
 end if;
 if tg_op = 'INSERT' and new.supersedes is not null then
  update public.contracts set status = 'amended' where id = new.supersedes and status = 'active';
 end if;
 return new;
end $$;
create trigger contract_overlap_guard before insert or update on public.contracts
 for each row execute function private.contract_overlap_guard();

-- A contract that stops being active (superseded, terminated, expired) takes its incentives off
-- publication at once (Codex, #339).
create function private.contract_status_changed() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if new.status <> 'active' and old.status = 'active' then
  update public.contract_incentives set published = false where contract_id = new.id and published;
 end if;
 return null;
end $$;
create trigger contract_status_changed after update of status on public.contracts
 for each row execute function private.contract_status_changed();

create trigger contract_revisions_immutable before update or delete on public.contract_incentive_revisions
 for each row execute function private.immutable();
create trigger contract_progress_immutable before update or delete on public.contract_incentive_progress
 for each row execute function private.immutable();
create trigger contract_sources_immutable before update or delete on public.contract_sources
 for each row execute function private.immutable();

-- The review queue: everything not publishable as it stands, plus published rows whose evidence is
-- past 14 days (members stop seeing them at 30), so the clock surfaces them (Codex, #339).
create view public.contract_review_queue with (security_invoker = true) as
 select i.id, i.contract_id, i.season, i.category, i.verification_status, i.incentive_status, i.last_verified_at,
  case when i.verification_status = 'contradicted' then 'contradicted'
   when i.verification_status in ('unverified','single_source') then 'needs_sources'
   when i.last_verified_at is null or i.last_verified_at < now() - interval '14 days' then 'stale'
   when not i.threshold_disclosed and i.measure not in ('award','team_outcome') then 'threshold_undisclosed'
   else 'ready' end as reason
 from public.contract_incentives i
 where i.incentive_status <> 'voided'
  and (not i.published or i.last_verified_at is null or i.last_verified_at < now() - interval '14 days');

do $$ declare t text; begin
 foreach t in array array['contract_sources','contract_players','contracts','contract_incentives',
  'contract_incentive_sources','contract_incentive_revisions','contract_incentive_progress'] loop
  execute format('alter table public.%I enable row level security', t);
  execute format('revoke all on public.%I from public, anon, authenticated', t);
  execute format('create policy admin_read on public.%I for select to authenticated using ((select private.is_admin()))', t);
 end loop;
end $$;
revoke all on public.contract_review_queue from public, anon, authenticated;
grant select on public.contract_review_queue to authenticated;

grant select, insert on public.contract_sources, public.contract_players, public.contracts,
 public.contract_incentive_sources, public.contract_incentive_progress to authenticated;
grant select, insert, update on public.contract_incentives to authenticated;
grant update (status) on public.contracts to authenticated;
grant delete on public.contract_incentive_sources to authenticated;
grant select on public.contract_incentive_revisions to authenticated;

create policy admin_write on public.contract_sources for insert to authenticated with check ((select private.is_admin()));
create policy admin_write on public.contract_players for insert to authenticated with check ((select private.is_admin()));
create policy admin_write on public.contracts for insert to authenticated with check ((select private.is_admin()));
create policy admin_status on public.contracts for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_write on public.contract_incentives for insert to authenticated with check ((select private.is_admin()));
create policy admin_update on public.contract_incentives for update to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));
create policy admin_write on public.contract_incentive_sources for insert to authenticated with check ((select private.is_admin()));
create policy admin_unlink on public.contract_incentive_sources for delete to authenticated using ((select private.is_admin()));
create policy admin_write on public.contract_incentive_progress for insert to authenticated with check ((select private.is_admin()));

-- Members: published incentives that are still fresh, on an active contract, with only the rows they
-- rest on. The contract check is a definer function so the two policies do not recurse.
create function private.contract_active(p_contract uuid) returns boolean language sql stable security definer set search_path = '' as $$
 select exists (select 1 from public.contracts where id = p_contract and status = 'active')
$$;
revoke all on function private.contract_active(uuid) from public, anon;
grant execute on function private.contract_active(uuid) to authenticated;
create policy member_read on public.contract_incentives for select to authenticated using (
 published and verification_status in ('corroborated','primary_verified') and last_verified_at > now() - interval '30 days'
 and (select private.has_membership()) and (select private.age_member_allowed())
 and (select private.contract_active(contract_id)));
create policy member_read on public.contract_incentive_progress for select to authenticated using (
 exists (select 1 from public.contract_incentives i where i.id = incentive_id));
create policy member_read on public.contracts for select to authenticated using (
 exists (select 1 from public.contract_incentives i where i.contract_id = contracts.id));
create policy member_read on public.contract_players for select to authenticated using (
 exists (select 1 from public.contracts c where c.player_id = contract_players.id));
create policy member_read on public.contract_incentive_sources for select to authenticated using (
 stance = 'supports' and exists (select 1 from public.contract_incentives i where i.id = incentive_id));
create policy member_read on public.contract_sources for select to authenticated using (
 exists (select 1 from public.contract_incentive_sources l where l.source_id = contract_sources.id));

-- Ingestion runs as the service role: it adds sources, players, contracts, unverified incentives,
-- source links and progress. It cannot publish (the guard requires an admin) or delete anything.
grant select, insert on public.contract_sources, public.contract_players, public.contracts,
 public.contract_incentives, public.contract_incentive_sources, public.contract_incentive_progress to service_role;
grant update on public.contract_incentives to service_role;
grant select on public.contract_incentive_revisions, public.contract_review_queue to service_role;

revoke all on function private.contract_verification(uuid), private.contract_evidence_at(uuid), private.contract_sources_changed(),
 private.contract_status_changed(),
 private.contract_incentive_guard(), private.contract_incentive_log(), private.contract_overlap_guard()
 from public, anon, authenticated;
