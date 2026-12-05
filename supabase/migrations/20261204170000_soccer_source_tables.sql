begin;

create table public.soccer_competitions (
  key text primary key,
  name text not null
);
insert into public.soccer_competitions values
  ('soccer_epl','EPL'), ('soccer_fa_cup','FA Cup'),
  ('soccer_spain_la_liga','La Liga'), ('soccer_france_ligue_one','Ligue 1'),
  ('soccer_italy_serie_a','Serie A'), ('soccer_italy_coppa_italia','Coppa Italia'),
  ('soccer_germany_bundesliga','Bundesliga'), ('soccer_uefa_champs_league','UEFA Champions League'),
  ('soccer_uefa_europa_league','UEFA Europa League'), ('soccer_portugal_primeira_liga','Liga Portugal'),
  ('soccer_turkey_super_league','Süper Lig'), ('soccer_netherlands_eredivisie','Eredivisie'),
  ('soccer_saudi_arabia_pro_league','Saudi Pro League'), ('soccer_spl','Scottish Premiership'),
  ('soccer_brazil_campeonato','Brasileirão Série A');

create table public.soccer_teams (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_team_id text not null,
  name text not null,
  unique (provider, provider_team_id)
);

create table public.soccer_players (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_player_id text not null,
  name text not null,
  photo_url text,
  photo_attribution text,
  photo_rights_url text,
  unique (provider, provider_player_id),
  check ((photo_url is null and photo_attribution is null and photo_rights_url is null)
    or (photo_url is not null and photo_url like 'https://%' and
        nullif(btrim(photo_attribution),'') is not null and photo_rights_url is not null and
        photo_rights_url like 'https://%'))
);

create table public.soccer_matches (
  id uuid primary key default gen_random_uuid(),
  competition_key text not null references public.soccer_competitions,
  season text not null,
  provider text not null,
  provider_match_id text not null,
  home_team_id uuid not null references public.soccer_teams,
  away_team_id uuid not null references public.soccer_teams,
  kickoff timestamptz not null,
  status text not null check (status in ('scheduled','live','final','postponed','cancelled')),
  source_url text not null check (source_url like 'https://%'),
  retrieved_at timestamptz not null,
  check (home_team_id <> away_team_id),
  unique (provider, provider_match_id)
);
create index soccer_matches_competition_kickoff on public.soccer_matches (competition_key, kickoff);
create index soccer_matches_home_kickoff on public.soccer_matches (home_team_id, kickoff desc);
create index soccer_matches_away_kickoff on public.soccer_matches (away_team_id, kickoff desc);

-- Regulation-only match facts. Null means the source has not verified that statistic.
create table public.soccer_match_results (
  match_id uuid primary key references public.soccer_matches,
  home_goals integer check (home_goals >= 0),
  away_goals integer check (away_goals >= 0),
  home_corners integer check (home_corners >= 0),
  away_corners integer check (away_corners >= 0),
  total_cards integer check (total_cards >= 0),
  source_url text not null check (source_url like 'https://%'),
  retrieved_at timestamptz not null,
  check ((home_goals is null) = (away_goals is null))
);

create table public.soccer_player_results (
  match_id uuid not null references public.soccer_match_results,
  player_id uuid not null references public.soccer_players,
  team_side text not null check (team_side in ('home','away')),
  minutes integer check (minutes between 0 and 90),
  goals integer check (goals >= 0),
  shots_on_target integer check (shots_on_target >= 0),
  source_url text not null check (source_url like 'https://%'),
  retrieved_at timestamptz not null,
  primary key (match_id, player_id)
);
create index soccer_player_results_player on public.soccer_player_results (player_id, match_id);

-- Store each exact paired bookmaker observation. Each market settles in regulation.
create table public.soccer_quotes (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references public.soccer_matches,
  player_id uuid references public.soccer_players,
  provider text not null,
  book text not null,
  market text not null check (market in ('match_goals','match_corners','match_cards','player_shots_on_target')),
  period text not null check (period = 'regulation'),
  card_unit text,
  line numeric not null check (line > 0 and line <= 200 and mod(line * 2, 1) = 0),
  over_price integer not null check (over_price between -100000 and -100 or over_price between 100 and 100000),
  under_price integer not null check (under_price between -100000 and -100 or under_price between 100 and 100000),
  source_url text not null check (source_url like 'https://%'),
  observed_at timestamptz not null,
  retrieved_at timestamptz not null,
  check (observed_at <= retrieved_at),
  check ((market = 'player_shots_on_target') = (player_id is not null)),
  check (case when market = 'match_cards' then card_unit is not distinct from 'count' else card_unit is null end),
  unique nulls not distinct (match_id, player_id, provider, book, market, period, line, observed_at)
);
create index soccer_quotes_match_recency on public.soccer_quotes (match_id, market, observed_at desc);

do $$
declare relation text;
begin
  foreach relation in array array['soccer_competitions','soccer_teams','soccer_players',
    'soccer_matches','soccer_match_results','soccer_player_results','soccer_quotes']
  loop
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', relation);
    execute format('grant select on public.%I to authenticated, service_role', relation);
    execute format('grant insert on public.%I to service_role', relation);
    execute format('create policy member_read on public.%I for select to authenticated using ((select private.has_membership()) and (select private.age_member_allowed()))', relation);
  end loop;
end;
$$;

-- Mutable metadata and results can be corrected by the ingest role. Quotes are append-only.
grant update on public.soccer_teams, public.soccer_players, public.soccer_matches,
  public.soccer_match_results, public.soccer_player_results to service_role;

commit;
