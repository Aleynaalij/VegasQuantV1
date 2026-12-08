-- Private Premier League over/under paper-trading log (Mike, Dec 8). Admin-only: nothing here
-- reaches members, selections, grading or publication. Before each match the soccer-paper function
-- records the goals model's over/under 2.5 call against the prices on file then (FanDuel when it
-- quotes the line, otherwise the other books), and grades it after full time. The point is to test
-- the backtest's thin, unproven edge on live prices before anyone trusts it.
--
-- private.soccer_model_matches is the model's history (ESPN score, shots, red cards and starting
-- XIs), loaded by the function from ESPN's public match summaries; no data is committed to git.
begin;

create table private.soccer_model_matches (
  espn_id text primary key,
  kickoff timestamptz not null,
  home text not null,
  away text not null,
  hg integer not null check (hg >= 0),
  ag integer not null check (ag >= 0),
  -- Shot counts are null on a feed gap; the model then uses goals for that match.
  hs integer check (hs >= 0),
  as_ integer check (as_ >= 0),
  hst integer check (hst >= 0),
  ast integer check (ast >= 0),
  red boolean not null default false,
  home_xi text[] not null default '{}',
  away_xi text[] not null default '{}',
  updated_at timestamptz not null default now()
);
create index soccer_model_matches_kickoff on private.soccer_model_matches (kickoff);

create table private.soccer_paper_trades (
  game_id uuid primary key references public.sports_games(id) on delete cascade,
  espn_id text not null,
  kickoff timestamptz not null,
  home text not null,
  away text not null,
  logged_at timestamptz not null default now(),
  lineups_confirmed boolean not null,
  home_missing integer,
  away_missing integer,
  lam_home double precision not null,
  lam_away double precision not null,
  p_over double precision not null check (p_over between 0 and 1),
  line numeric not null default 2.5,
  -- Every book's over/under 2.5 price on file at log time: [{book, over, under, observed_at}].
  prices jsonb not null default '[]',
  ref_book text,
  ref_over integer,
  ref_under integer,
  pick text check (pick in ('over','under')),
  edge double precision,
  model jsonb not null,
  result text check (result in ('over','under')),
  hg integer,
  ag integer,
  profit double precision,
  graded_at timestamptz
);
create index soccer_paper_trades_kickoff on private.soccer_paper_trades (kickoff desc);

alter table private.soccer_model_matches enable row level security;
alter table private.soccer_paper_trades enable row level security;
revoke all on private.soccer_model_matches, private.soccer_paper_trades from public, anon, authenticated;

-- What the function needs this run: model history, completed matches missing from it, matches
-- kicking off within 75 minutes that are not logged yet (with prices), and ungraded calls.
create function public.soccer_paper_work() returns jsonb language sql stable security definer set search_path='' as $$
with recent as (
  select g.id, g.provider_id, g.start_time, g.payload
  from public.sports_games g
  where g.sport = 'soccer' and g.start_time > now() - interval '14 days' and g.start_time < now() + interval '75 minutes'
),
fanduel as (
  select distinct on (m.game_id, m.payload->>'direction') m.game_id, m.payload->>'direction' dir, (m.payload->>'odds')::integer odds, m.observed_at
  from public.sports_markets m join recent r on r.id = m.game_id
  where m.payload->>'market' = 'totals' and (m.payload->>'line')::numeric = 2.5 and m.observed_at > now() - interval '3 hours'
  order by m.game_id, m.payload->>'direction', m.observed_at desc
),
books as (
  select distinct on (q.game_id, q.book) q.game_id, q.book, q.observed_at, q.payload
  from public.sports_book_quotes q join recent r on r.id = q.game_id
  where q.market = 'totals' and q.observed_at > now() - interval '3 hours'
  order by q.game_id, q.book, q.observed_at desc
),
prices as (
  select game_id, jsonb_agg(p order by p->>'book') prices from (
    select game_id, jsonb_build_object('book','FanDuel',
      'over', max(odds) filter (where dir = 'Over'), 'under', max(odds) filter (where dir = 'Under'),
      'observed_at', max(observed_at)) p
    from fanduel group by game_id
    union all
    select b.game_id, jsonb_build_object('book', b.book,
      'over', (select (o->>'price')::integer from jsonb_array_elements(b.payload->'outcomes') o where o->>'name' = 'Over' and (o->>'point')::numeric = 2.5),
      'under', (select (o->>'price')::integer from jsonb_array_elements(b.payload->'outcomes') o where o->>'name' = 'Under' and (o->>'point')::numeric = 2.5),
      'observed_at', b.observed_at)
    from books b where b.book <> 'FanDuel'
  ) x where p->>'over' is not null and p->>'under' is not null
  group by game_id
)
select jsonb_build_object(
  'history', coalesce((select jsonb_agg(jsonb_build_object('espn_id', espn_id, 'kickoff', kickoff, 'home', home, 'away', away,
      'hg', hg, 'ag', ag, 'hs', hs, 'as', as_, 'hst', hst, 'ast', ast, 'red', red, 'home_xi', home_xi, 'away_xi', away_xi))
    from private.soccer_model_matches where kickoff > now() - interval '1200 days'), '[]'),
  'missing', coalesce((select jsonb_agg(r.provider_id) from recent r
    where coalesce((r.payload->>'completed')::boolean, false)
      and not exists (select 1 from private.soccer_model_matches h where h.espn_id = r.provider_id)), '[]'),
  'upcoming', coalesce((select jsonb_agg(jsonb_build_object('game_id', r.id, 'espn_id', r.provider_id, 'kickoff', r.start_time,
      'home', r.payload->'home'->>'name', 'away', r.payload->'away'->>'name', 'prices', coalesce(p.prices, '[]')))
    from recent r left join prices p on p.game_id = r.id
    where r.start_time > now() and not coalesce((r.payload->>'completed')::boolean, false)
      and not exists (select 1 from private.soccer_paper_trades t where t.game_id = r.id)), '[]'),
  'ungraded', coalesce((select jsonb_agg(jsonb_build_object('game_id', t.game_id, 'pick', t.pick,
      'price', case t.pick when 'over' then t.ref_over when 'under' then t.ref_under end, 'hg', h.hg, 'ag', h.ag))
    from private.soccer_paper_trades t join private.soccer_model_matches h on h.espn_id = t.espn_id
    where t.graded_at is null), '[]')
)
$$;

-- Writes from the function: history rows (upsert), new calls (first log wins) and grades.
create function public.soccer_paper_save(p jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_matches integer := 0; v_trades integer := 0; v_grades integer := 0;
begin
  insert into private.soccer_model_matches (espn_id, kickoff, home, away, hg, ag, hs, as_, hst, ast, red, home_xi, away_xi)
  select m->>'espn_id', (m->>'kickoff')::timestamptz, m->>'home', m->>'away', (m->>'hg')::integer, (m->>'ag')::integer,
    (m->>'hs')::integer, (m->>'as')::integer, (m->>'hst')::integer, (m->>'ast')::integer, coalesce((m->>'red')::boolean, false),
    coalesce(array(select jsonb_array_elements_text(m->'home_xi')), '{}'), coalesce(array(select jsonb_array_elements_text(m->'away_xi')), '{}')
  from jsonb_array_elements(coalesce(p->'matches', '[]')) m
  on conflict (espn_id) do update set kickoff = excluded.kickoff, home = excluded.home, away = excluded.away, hg = excluded.hg, ag = excluded.ag,
    hs = excluded.hs, as_ = excluded.as_, hst = excluded.hst, ast = excluded.ast, red = excluded.red,
    home_xi = excluded.home_xi, away_xi = excluded.away_xi, updated_at = now();
  get diagnostics v_matches = row_count;

  insert into private.soccer_paper_trades (game_id, espn_id, kickoff, home, away, lineups_confirmed, home_missing, away_missing,
    lam_home, lam_away, p_over, prices, ref_book, ref_over, ref_under, pick, edge, model)
  select (t->>'game_id')::uuid, t->>'espn_id', (t->>'kickoff')::timestamptz, t->>'home', t->>'away', (t->>'lineups_confirmed')::boolean,
    (t->>'home_missing')::integer, (t->>'away_missing')::integer, (t->>'lam_home')::float8, (t->>'lam_away')::float8, (t->>'p_over')::float8,
    coalesce(t->'prices', '[]'), t->>'ref_book', (t->>'ref_over')::integer, (t->>'ref_under')::integer, t->>'pick', (t->>'edge')::float8, t->'model'
  from jsonb_array_elements(coalesce(p->'trades', '[]')) t
  on conflict (game_id) do nothing;
  get diagnostics v_trades = row_count;

  update private.soccer_paper_trades s set result = g->>'result', hg = (g->>'hg')::integer, ag = (g->>'ag')::integer,
    profit = (g->>'profit')::float8, graded_at = now()
  from jsonb_array_elements(coalesce(p->'grades', '[]')) g
  where s.game_id = (g->>'game_id')::uuid and s.graded_at is null;
  get diagnostics v_grades = row_count;

  return jsonb_build_object('matches', v_matches, 'trades', v_trades, 'grades', v_grades);
end $$;

revoke all on function public.soccer_paper_work(), public.soccer_paper_save(jsonb) from public, anon, authenticated;
grant execute on function public.soccer_paper_work(), public.soccer_paper_save(jsonb) to service_role;

-- Admin review: the newest 200 calls for the table, the record fields of every call (so the
-- record covers the whole experiment, not a rolling window) and the model's history size.
create function private.soccer_paper_review() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or not coalesce(private.is_admin(), false) or not coalesce(private.age_member_allowed(), false) then
    raise exception 'Verified admin access required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'history', (select count(*) from private.soccer_model_matches),
    'record', coalesce((select jsonb_agg(jsonb_build_object('p_over', p_over, 'ref_over', ref_over, 'ref_under', ref_under,
      'pick', pick, 'result', result, 'profit', profit)) from private.soccer_paper_trades), '[]'),
    'trades', coalesce((select jsonb_agg(to_jsonb(t) - 'model' - 'espn_id' order by t.kickoff desc, t.game_id)
      from (select * from private.soccer_paper_trades order by kickoff desc, game_id limit 200) t), '[]'));
end $$;
create function public.soccer_paper_review() returns jsonb language sql security invoker set search_path='' as $$select private.soccer_paper_review()$$;
revoke all on function private.soccer_paper_review(), public.soccer_paper_review() from public, anon, authenticated, service_role;
grant execute on function private.soccer_paper_review(), public.soccer_paper_review() to authenticated;

-- Every 15 minutes, after sports-sync (:08/:23/:38/:53) has stored the latest prices and lineups' kickoff times.
do $$ begin
 if exists (select 1 from pg_extension where extname = 'pg_cron') then
  perform cron.schedule('soccer-paper-trades', '4,19,34,49 * * * *', $job$
   select net.http_post(url:='https://uowearboulykfcwnuirn.supabase.co/functions/v1/soccer-paper',headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='vq_source_sync_token')),body:='{}'::jsonb,timeout_milliseconds:=120000);
  $job$);
 end if;
end $$;

commit;
