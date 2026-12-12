-- Boxing fighter profiles (Mike, Dec 12: headshots, then "last 5 fights ... good data like UFC").
-- ESPN has no boxing feed. boxing-fighters matches each fighter on the desk to one Wikidata person
-- (exact name, a boxer, kickboxer or MMA fighter) and reads:
--   - the English Wikipedia article: division, height, reach, stance, record and the recent fights
--     from the professional record table (CC BY-SA, credited on the desk with a link);
--   - the Commons photo when there is one: only CC0, public domain, CC BY, CC BY-SA, with credit.
-- Every match starts 'pending': nothing shows on /boxing until an MFA-verified admin confirms it is
-- the right fighter at /admin/boxing-fighters. After that, the profile is refreshed from the same
-- article every few days (records change after each fight); the identity and photo stay as approved.
-- A fighter with no single match is stored as 'none' with the reason and keeps initials.
begin;

create table private.boxing_fighters (
  id uuid primary key default gen_random_uuid(),
  name_key text not null unique check (name_key ~ '^[a-z0-9 ]{1,120}$'),
  name text not null check (length(name) between 1 and 120),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'none')),
  reason text check (reason is null or length(reason) <= 120),
  wikidata_id text check (wikidata_id is null or wikidata_id ~ '^Q[0-9]{1,12}$'),
  wikidata_label text check (wikidata_label is null or length(wikidata_label) <= 200),
  wikidata_description text check (wikidata_description is null or length(wikidata_description) <= 300),
  wiki_title text check (wiki_title is null or length(wiki_title) <= 200),
  wiki_url text check (wiki_url is null or wiki_url ~ '^https://en\.wikipedia\.org/wiki/'),
  profile jsonb check (profile is null or (jsonb_typeof(profile) = 'object' and pg_column_size(profile) <= 16000)),
  file_page text check (file_page is null or file_page ~ '^https://commons\.wikimedia\.org/wiki/File:'),
  thumb_url text check (thumb_url is null or thumb_url ~ '^https://(upload|thumb)\.wikimedia\.org/[^?#[:space:]]+$'),
  license text check (license is null or length(license) <= 60),
  license_url text check (license_url is null or license_url ~ '^https://'),
  author text check (author is null or length(author) <= 200),
  restrictions text check (restrictions is null or length(restrictions) <= 200),
  check (status = 'none' or (wikidata_id is not null and (wiki_url is not null or thumb_url is not null))),
  check ((thumb_url is null) = (file_page is null) and (thumb_url is null) = (license is null)),
  checked_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
revoke all on private.boxing_fighters from public, anon, authenticated;

-- Every fighter on the desk, and what is already stored (by folded name), so boxing-fighters can
-- pick who needs a first lookup and which approved profiles are due a refresh. Service role only.
create function private.boxing_fighter_todo() returns jsonb language sql stable security definer
set search_path = '' as $$
  select jsonb_build_object(
    'names', coalesce((select jsonb_agg(f.n order by f.n) from (
      select b.away n from public.boxing_bouts b union select b.home from public.boxing_bouts b) f), '[]'::jsonb),
    'known', coalesce((select jsonb_agg(jsonb_build_object('name_key', h.name_key, 'status', h.status,
      'checked_at', h.checked_at, 'wikidata_id', h.wikidata_id, 'wiki_title', h.wiki_title))
      from private.boxing_fighters h), '[]'::jsonb))
$$;

-- One lookup result. A first lookup replaces a pending or 'none' row; an approved or rejected row is
-- a reviewer's decision and is never replaced. A refresh ('refresh': true) only updates the profile
-- of an approved fighter, and only from the same Wikidata person.
create function private.ingest_boxing_fighter(p jsonb) returns jsonb language plpgsql security definer
set search_path = '' as $$
declare rec private.boxing_fighters;
begin
  if coalesce((p->>'refresh')::boolean, false) then
    update private.boxing_fighters set profile = p->'profile', checked_at = now()
    where name_key = p->>'name_key' and status = 'approved' and wikidata_id = p->>'wikidata_id'
      and jsonb_typeof(p->'profile') = 'object'
    returning * into rec;
    return jsonb_build_object('stored', rec.id is not null, 'status', 'refreshed');
  end if;
  insert into private.boxing_fighters as h (name_key, name, status, reason, wikidata_id, wikidata_label,
    wikidata_description, wiki_title, wiki_url, profile, file_page, thumb_url, license, license_url, author,
    restrictions, checked_at)
  values (p->>'name_key', p->>'name', case when p->>'status' = 'pending' then 'pending' else 'none' end,
    nullif(p->>'reason', ''), nullif(p->>'wikidata_id', ''), nullif(p->>'wikidata_label', ''),
    nullif(p->>'wikidata_description', ''), nullif(p->>'wiki_title', ''), nullif(p->>'wiki_url', ''),
    case when jsonb_typeof(p->'profile') = 'object' then p->'profile' end,
    nullif(p->>'file_page', ''), nullif(p->>'thumb_url', ''), nullif(p->>'license', ''),
    nullif(p->>'license_url', ''), nullif(p->>'author', ''), nullif(p->>'restrictions', ''), now())
  on conflict (name_key) do update set
    name = excluded.name, status = excluded.status, reason = excluded.reason,
    wikidata_id = excluded.wikidata_id, wikidata_label = excluded.wikidata_label,
    wikidata_description = excluded.wikidata_description, wiki_title = excluded.wiki_title,
    wiki_url = excluded.wiki_url, profile = excluded.profile, file_page = excluded.file_page,
    thumb_url = excluded.thumb_url, license = excluded.license, license_url = excluded.license_url,
    author = excluded.author, restrictions = excluded.restrictions, checked_at = now()
  where h.status in ('pending', 'none')
  returning * into rec;
  return jsonb_build_object('stored', rec.id is not null, 'status', rec.status);
end $$;

create function public.boxing_fighter_todo() returns jsonb language sql security invoker
set search_path = '' as $$ select private.boxing_fighter_todo() $$;
create function public.ingest_boxing_fighter(p jsonb) returns jsonb language sql security invoker
set search_path = '' as $$ select private.ingest_boxing_fighter(p) $$;
revoke all on function private.boxing_fighter_todo(), public.boxing_fighter_todo(),
  private.ingest_boxing_fighter(jsonb), public.ingest_boxing_fighter(jsonb) from public, anon, authenticated;
grant execute on function private.boxing_fighter_todo(), public.boxing_fighter_todo(),
  private.ingest_boxing_fighter(jsonb), public.ingest_boxing_fighter(jsonb) to service_role;

-- The desk: approved fighters only, with what the profile and the credit lines need.
create function public.boxing_fighters() returns jsonb language sql stable security definer
set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', h.name, 'wiki_title', h.wiki_title,
    'wiki_url', h.wiki_url, 'profile', h.profile, 'thumb_url', h.thumb_url, 'file_page', h.file_page,
    'license', h.license, 'license_url', h.license_url, 'author', h.author) order by h.name), '[]'::jsonb)
  from private.boxing_fighters h where h.status = 'approved'
$$;
revoke all on function public.boxing_fighters() from public;
grant execute on function public.boxing_fighters() to anon, authenticated;

-- Admin queue: everything waiting, everything live, the last 40 rejected, and the no-match count.
create function public.boxing_fighter_queue() returns jsonb language plpgsql stable security definer
set search_path = '' as $$
begin
  perform private.require_headline_admin();
  return jsonb_build_object(
    'rows', coalesce((select jsonb_agg(to_jsonb(h) - 'reviewed_by' order by
        case h.status when 'pending' then 0 when 'approved' then 1 else 2 end, h.name)
      from (
        select * from private.boxing_fighters where status in ('pending', 'approved')
        union all
        (select * from private.boxing_fighters where status = 'rejected' order by reviewed_at desc limit 40)) h), '[]'::jsonb),
    'unmatched', (select count(*) from private.boxing_fighters where status = 'none'));
end $$;

-- Approve, reject, or take an approved fighter down (reject).
create function public.boxing_fighter_review(p_id uuid, p_action text) returns jsonb language plpgsql
security definer set search_path = '' as $$
declare uid uuid := private.require_headline_admin(); rec private.boxing_fighters;
begin
  if p_action not in ('approve', 'reject') then
    raise exception 'Unknown action' using errcode = '22023';
  end if;
  update private.boxing_fighters set
    status = case when p_action = 'approve' then 'approved' else 'rejected' end,
    reviewed_by = uid, reviewed_at = now()
  where id = p_id and status <> 'none' and (p_action = 'reject' or status = 'pending')
  returning * into rec;
  if rec.id is null then
    raise exception 'Fighter not found or not waiting for review' using errcode = 'P0002';
  end if;
  return to_jsonb(rec) - 'reviewed_by';
end $$;
revoke all on function public.boxing_fighter_queue(), public.boxing_fighter_review(uuid, text) from public, anon;
grant execute on function public.boxing_fighter_queue(), public.boxing_fighter_review(uuid, text) to authenticated;

commit;
