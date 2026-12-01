-- =============================================================================
-- Migration: 20261220_71_l21_basis_alerts.sql   (verify id: l21_basis_alerts)
-- =============================================================================
-- PURPOSE (batch l21, library delivery 30-Nov-2026 §2.2, «تنبيه تغيّر السند»)
--
--   The owner's graph/alerts_accepted_20261130.json holds 561 accepted alerts
--   on 248 principles: the article a ruling relied on was later repealed or
--   replaced (effect instrument_repealed / instrument_superseded). The reader
--   shows, on the principle, ONLY his wording «تغيّر السند النظامي بعد صدور
--   الحكم» with the changing instrument and its link — never «باطل» or «ملغى»,
--   and never the instrument's date as an effective date (no date is stored).
--
--   library_graph.basis_alerts                one row per alert, keyed by HIS
--                                             edge_id (scripts/library-basis-alerts.mjs)
--   public.library_basis_alerts_load(p_rows jsonb, p_source_sha256 text)
--   public.library_basis_alerts_retire(p_source_sha256 text)
--       the importer's writes (upsert by edge_id; rows of an older file leave).
--       A table of its own: graph_rag_owner_edges_retire() retires every
--       owner_edges row of another file, so the alerts must never go there.
--   public.library_basis_alerts_resolve()
--       principle: from_doc = the collection's id, else its frontmatter id
--         (unique) + from_principle = principle_number (unique), else the id
--         <coll>__pr-<n>; a standalone ruling: principles.id = from_doc, else
--         its frontmatter id (unique);
--       instrument: changing_instrument = laws.instrument_id (unique) → the
--         law, else laws.slug, else decrees_circulars.id.
--       Zero or several matches is a status, never a pick.
--   public.library_principle_basis_alerts(p_principle_ids text[])
--       the reader's read: for at most 200 principle ids, the resolved
--       alerts' instrument (kind, key, title) — one row per (principle,
--       instrument). No date, no effect code, no evidence.
--
-- SECURITY: the table — RLS on and forced, no policy, no anon / authenticated
--   privilege (server-only, like the rest of library_graph). The four
--   functions — SECURITY DEFINER, search_path = '', EXECUTE revoked from
--   public / anon / authenticated, granted to service_role only. The precedent
--   route calls the read with the service client, for UNLOCKED principles only
--   (an alert follows the principle's lock).
--
-- RUN ORDER: after 20261130_40 (library_graph schema). Before or after the
--   deploy: the route treats a missing function as «no alerts». The alerts
--   reach readers only after the importer --apply (operator step).
--
-- RUN
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
--     < supabase/migrations/20261220_71_l21_basis_alerts.sql
--   → NOTICE  l21_basis_alerts verify: OK   and a final row with ok = t.
--   Rows changed by the file itself: none (an empty table and functions).
--
-- ROLLBACK
--   drop function if exists public.library_principle_basis_alerts(text[]);
--   drop function if exists public.library_basis_alerts_resolve();
--   drop function if exists public.library_basis_alerts_retire(text);
--   drop function if exists public.library_basis_alerts_load(jsonb, text);
--   drop table if exists library_graph.basis_alerts;
-- =============================================================================

begin;

set local lock_timeout = '5s';

do $$
begin
  if to_regnamespace('library_graph') is null or to_regclass('library_graph.owner_edges') is null then
    raise exception '20261220_71: library_graph.owner_edges missing — apply 20261130_40 first';
  end if;
end $$;

create table if not exists library_graph.basis_alerts (
  edge_id             text primary key check (edge_id ~ '^[0-9a-f]{16}$'),
  from_doc            text not null check (pg_catalog.btrim(from_doc) <> '' and pg_catalog.char_length(from_doc) <= 200),
  from_principle      text check (pg_catalog.char_length(from_principle) <= 50),
  to_doc              text check (pg_catalog.char_length(to_doc) <= 200),
  to_article          text check (pg_catalog.char_length(to_article) <= 50),
  changing_instrument text not null check (pg_catalog.btrim(changing_instrument) <> '' and pg_catalog.char_length(changing_instrument) <= 200),
  effect_code         text check (effect_code ~ '^[a-z_]{3,60}$'),
  confidence          text check (pg_catalog.char_length(confidence) <= 30),
  source_sha256       text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
  loaded_at           timestamptz not null default now(),
  resolve_status      text not null default 'pending' check (resolve_status in (
                        'pending', 'resolved', 'principle_unknown', 'principle_ambiguous',
                        'principle_missing', 'instrument_unknown', 'instrument_ambiguous')),
  principle_id        text,
  instrument_kind     text check (instrument_kind in ('law', 'decree')),
  instrument_key      text,
  resolved_at         timestamptz
);
comment on table library_graph.basis_alerts is
  'Owner delivery 30-Nov §2.2: «تغيّر السند النظامي بعد صدور الحكم» alerts (his edge_id). Server-only. No date is kept: the reader never shows the instrument''s date as an effective date (20261220_71).';
create index if not exists basis_alerts_principle_idx on library_graph.basis_alerts (principle_id) where resolve_status = 'resolved';

alter table library_graph.basis_alerts enable row level security;
alter table library_graph.basis_alerts force row level security;
revoke all on library_graph.basis_alerts from public, anon, authenticated;
grant select, insert, update, delete on library_graph.basis_alerts to service_role;

-- ── the importer's writes ────────────────────────────────────────────────────
create or replace function public.library_basis_alerts_load(p_rows jsonb, p_source_sha256 text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer := 0;
begin
  if p_source_sha256 is null or p_source_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'library_basis_alerts_load: p_source_sha256 must be 64 hex characters';
  end if;
  if p_rows is null or pg_catalog.jsonb_typeof(p_rows) <> 'array' or pg_catalog.jsonb_array_length(p_rows) > 1000 then
    raise exception 'library_basis_alerts_load: p_rows must be an array of at most 1000 rows';
  end if;
  insert into library_graph.basis_alerts as b
         (edge_id, from_doc, from_principle, to_doc, to_article, changing_instrument, effect_code, confidence, source_sha256, loaded_at)
  select x.edge_id, x.from_doc, nullif(x.from_principle, ''), nullif(x.to_doc, ''), nullif(x.to_article, ''),
         x.changing_instrument, nullif(x.effect_code, ''), nullif(x.confidence, ''), p_source_sha256, pg_catalog.now()
    from pg_catalog.jsonb_to_recordset(p_rows) as x(edge_id text, from_doc text, from_principle text, to_doc text, to_article text,
                                                    changing_instrument text, effect_code text, confidence text)
  on conflict (edge_id) do update set
    from_doc            = excluded.from_doc,
    from_principle      = excluded.from_principle,
    to_doc              = excluded.to_doc,
    to_article          = excluded.to_article,
    changing_instrument = excluded.changing_instrument,
    effect_code         = excluded.effect_code,
    confidence          = excluded.confidence,
    source_sha256       = excluded.source_sha256,
    loaded_at           = excluded.loaded_at,
    resolve_status      = case when (b.from_doc, b.from_principle, b.changing_instrument)
                                    is distinct from (excluded.from_doc, excluded.from_principle, excluded.changing_instrument)
                               then 'pending' else b.resolve_status end;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

create or replace function public.library_basis_alerts_retire(p_source_sha256 text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer := 0;
begin
  if p_source_sha256 is null or p_source_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'library_basis_alerts_retire: p_source_sha256 must be 64 hex characters';
  end if;
  if not exists (select 1 from library_graph.basis_alerts where source_sha256 = p_source_sha256) then
    raise exception 'library_basis_alerts_retire: no row of file % — load it first (nothing retired)', p_source_sha256;
  end if;
  delete from library_graph.basis_alerts where source_sha256 <> p_source_sha256;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ── resolve: his stable ids → our principle and instrument ───────────────────
create or replace function public.library_basis_alerts_resolve()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_changed integer := 0;
  v_status  jsonb;
begin
  drop table if exists pg_temp.basis_alert_resolution;
  create temporary table basis_alert_resolution on commit drop as
  select a.edge_id, a.from_doc, a.from_principle, a.changing_instrument,
         null::text as coll_id, null::text as principle_id,
         null::text as instrument_kind, null::text as instrument_key,
         null::text as status
    from library_graph.basis_alerts a;

  -- the principle: a collection by id, else by its frontmatter id (unique) …
  update pg_temp.basis_alert_resolution r set coll_id = c.id
    from library.judicial_collections c where c.id = r.from_doc;
  with by_meta as (
    select c.metadata->>'id' as mid, pg_catalog.min(c.id) as id, pg_catalog.count(*) as n
      from library.judicial_collections c where c.metadata ? 'id' group by 1
  )
  update pg_temp.basis_alert_resolution r
     set coll_id = case when m.n = 1 then m.id end,
         status  = case when m.n > 1 then 'principle_ambiguous' end
    from by_meta m
   where r.status is null and r.coll_id is null and m.mid = r.from_doc;
  update pg_temp.basis_alert_resolution set status = 'principle_missing'
   where status is null and coll_id is not null and from_principle is null;
  -- … + the PRINCIPLE_START number (unique), else the id <coll>__pr-<n>
  with by_num as (
    select p.collection_id, pg_catalog.btrim(p.principle_number) as num, pg_catalog.min(p.id) as id, pg_catalog.count(*) as n
      from library.principles p group by 1, 2
  )
  update pg_temp.basis_alert_resolution r
     set principle_id = case when b.n = 1 then b.id end,
         status       = case when b.n > 1 then 'principle_ambiguous' end
    from by_num b
   where r.status is null and r.coll_id is not null and b.collection_id = r.coll_id and b.num = r.from_principle;
  update pg_temp.basis_alert_resolution r set principle_id = p.id
    from library.principles p
   where r.status is null and r.coll_id is not null and r.principle_id is null
     and p.collection_id = r.coll_id and p.id = r.coll_id || '__pr-' || r.from_principle;
  -- a standalone ruling: the principle row itself, by id, else by its frontmatter id (unique)
  update pg_temp.basis_alert_resolution r set principle_id = p.id
    from library.principles p
   where r.status is null and r.coll_id is null and p.id = r.from_doc;
  with by_meta as (
    select p.metadata->>'id' as mid, pg_catalog.min(p.id) as id, pg_catalog.count(*) as n
      from library.principles p where p.metadata ? 'id' group by 1
  )
  update pg_temp.basis_alert_resolution r
     set principle_id = case when m.n = 1 then m.id end,
         status       = case when m.n > 1 then 'principle_ambiguous' end
    from by_meta m
   where r.status is null and r.coll_id is null and r.principle_id is null and m.mid = r.from_doc;
  update pg_temp.basis_alert_resolution set status = 'principle_unknown'
   where status is null and principle_id is null;

  -- the changing instrument: a law by its file id (unique), else by slug, else a decree
  with by_iid as (
    select l.instrument_id as iid, pg_catalog.min(l.slug) as slug, pg_catalog.count(*) as n
      from library.laws l where l.instrument_id is not null group by 1
  )
  update pg_temp.basis_alert_resolution r
     set instrument_kind = case when b.n = 1 then 'law' end,
         instrument_key  = case when b.n = 1 then b.slug end,
         status          = case when b.n > 1 then 'instrument_ambiguous' end
    from by_iid b
   where r.status is null and b.iid = r.changing_instrument;
  update pg_temp.basis_alert_resolution r set instrument_kind = 'law', instrument_key = l.slug
    from library.laws l
   where r.status is null and r.instrument_key is null and l.slug = r.changing_instrument;
  update pg_temp.basis_alert_resolution r set instrument_kind = 'decree', instrument_key = d.id::text
    from library.decrees_circulars d
   where r.status is null and r.instrument_key is null and d.id::text = r.changing_instrument;
  update pg_temp.basis_alert_resolution set status = coalesce(status, case when instrument_key is null then 'instrument_unknown' else 'resolved' end);

  update library_graph.basis_alerts a
     set resolve_status  = r.status,
         principle_id    = case when r.status = 'resolved' then r.principle_id end,
         instrument_kind = case when r.status = 'resolved' then r.instrument_kind end,
         instrument_key  = case when r.status = 'resolved' then r.instrument_key end,
         resolved_at     = pg_catalog.now()
    from pg_temp.basis_alert_resolution r
   where a.edge_id = r.edge_id
     and (a.resolve_status, a.principle_id, a.instrument_kind, a.instrument_key)
         is distinct from (r.status,
                           case when r.status = 'resolved' then r.principle_id end,
                           case when r.status = 'resolved' then r.instrument_kind end,
                           case when r.status = 'resolved' then r.instrument_key end);
  get diagnostics v_changed = row_count;

  select coalesce(pg_catalog.jsonb_object_agg(s.status, s.n), '{}'::jsonb) into v_status
    from (select r.status, pg_catalog.count(*) as n from pg_temp.basis_alert_resolution r group by 1) s;
  return pg_catalog.jsonb_build_object(
    'alerts', (select pg_catalog.count(*) from pg_temp.basis_alert_resolution),
    'by_status', v_status,
    'principles', (select pg_catalog.count(distinct r.principle_id) from pg_temp.basis_alert_resolution r where r.status = 'resolved'),
    'status_changed', v_changed
  );
end;
$$;

-- ── the reader's read ────────────────────────────────────────────────────────
create or replace function public.library_principle_basis_alerts(p_principle_ids text[])
returns table (principle_id text, instrument_kind text, instrument_key text, instrument_title text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_principle_ids is null or pg_catalog.cardinality(p_principle_ids) = 0 then
    return;
  end if;
  if pg_catalog.cardinality(p_principle_ids) > 200 then
    raise exception 'library_principle_basis_alerts: at most 200 principle ids';
  end if;
  return query
  select distinct a.principle_id, a.instrument_kind, a.instrument_key,
         coalesce(l.title, d.title)::text as instrument_title
    from library_graph.basis_alerts a
    left join library.laws l on a.instrument_kind = 'law' and l.slug = a.instrument_key
    left join library.decrees_circulars d on a.instrument_kind = 'decree' and d.id::text = a.instrument_key
   where a.resolve_status = 'resolved'
     and a.principle_id = any (p_principle_ids)
     and coalesce(l.title, d.title) is not null
   order by 1, 4;
end;
$$;

revoke all on function public.library_basis_alerts_load(jsonb, text) from public, anon, authenticated;
revoke all on function public.library_basis_alerts_retire(text) from public, anon, authenticated;
revoke all on function public.library_basis_alerts_resolve() from public, anon, authenticated;
revoke all on function public.library_principle_basis_alerts(text[]) from public, anon, authenticated;
grant execute on function public.library_basis_alerts_load(jsonb, text) to service_role;
grant execute on function public.library_basis_alerts_retire(text) to service_role;
grant execute on function public.library_basis_alerts_resolve() to service_role;
grant execute on function public.library_principle_basis_alerts(text[]) to service_role;

do $verify$
declare
  f text;
  r text;
begin
  foreach f in array array['public.library_basis_alerts_load(jsonb, text)', 'public.library_basis_alerts_retire(text)',
                           'public.library_basis_alerts_resolve()', 'public.library_principle_basis_alerts(text[])'] loop
    if to_regprocedure(f) is null then
      raise exception 'l21_basis_alerts verify: % missing', f;
    end if;
    if not (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p where p.oid = to_regprocedure(f)) then
      raise exception 'l21_basis_alerts verify: % is not security definer with an empty search_path', f;
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if has_function_privilege(r, f, 'EXECUTE') then
        raise exception 'l21_basis_alerts verify: % can EXECUTE %', r, f;
      end if;
    end loop;
    if not has_function_privilege('service_role', f, 'EXECUTE') then
      raise exception 'l21_basis_alerts verify: service_role cannot EXECUTE %', f;
    end if;
  end loop;
  if not (select c.relrowsecurity and c.relforcerowsecurity from pg_catalog.pg_class c where c.oid = 'library_graph.basis_alerts'::regclass) then
    raise exception 'l21_basis_alerts verify: RLS is not enabled and forced on library_graph.basis_alerts';
  end if;
  foreach r in array array['anon', 'authenticated'] loop
    if has_table_privilege(r, 'library_graph.basis_alerts', 'SELECT') or has_table_privilege(r, 'library_graph.basis_alerts', 'INSERT') then
      raise exception 'l21_basis_alerts verify: % holds a privilege on library_graph.basis_alerts', r;
    end if;
  end loop;
  raise notice 'l21_basis_alerts verify: OK — basis_alerts server-only, four service_role functions';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261220_71 basis-changed alerts («تغيّر السند النظامي بعد صدور الحكم»): table + load / retire / resolve + the reader''s read' as migration,
       to_regclass('library_graph.basis_alerts') is not null
       and to_regprocedure('public.library_principle_basis_alerts(text[])') is not null
       and not has_function_privilege('anon', 'public.library_principle_basis_alerts(text[])', 'EXECUTE')
       as ok;
