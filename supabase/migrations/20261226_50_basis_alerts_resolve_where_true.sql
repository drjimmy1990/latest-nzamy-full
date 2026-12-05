-- =============================================================================
-- Migration: 20261226_50_basis_alerts_resolve_where_true.sql   (verify id: basis_alerts_resolve_where)
-- =============================================================================
-- PURPOSE
--
--   public.library_basis_alerts_resolve() (20261220_71) could not run through
--   the API. Its last step on its temp table,
--     update pg_temp.basis_alert_resolution set status = coalesce(...);
--   has no WHERE, and PostgREST's role loads pg_safeupdate (authenticator:
--   session_preload_libraries = supautils, safeupdate), which refuses that:
--   «UPDATE requires a WHERE clause». So scripts/library-basis-alerts.mjs
--   failed at its resolve step, and on 2026-12-05 the 561 loaded alerts were
--   resolved by hand in psql (psql does not load safeupdate).
--
-- WHAT IT DOES
--
--   Re-creates the function from its only definition (20261220_71, the live
--   body byte for byte, checked 2026-12-05) with one change: that UPDATE gets
--   `where true`. Same result, same signature, same SECURITY DEFINER and
--   empty search_path; CREATE OR REPLACE keeps the owner and the grants
--   (service_role only). The run time stays far under the 8s API cap (1.5s on
--   prod, 561 alerts, 2026-12-05), so no statement_timeout is added.
--
-- RUN (as the function's owner, like 20261220_71)
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 --     < supabase/migrations/20261226_50_basis_alerts_resolve_where_true.sql
--   → NOTICE  basis_alerts_resolve_where verify: OK   and a final row with ok = t.
--   Rows changed by the file itself: none. No deploy needed.
--
-- ROLLBACK
--   Re-run the function block of 20261220_71_l21_basis_alerts.sql.
-- =============================================================================

begin;

set local lock_timeout = '5s';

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
  update pg_temp.basis_alert_resolution set status = coalesce(status, case when instrument_key is null then 'instrument_unknown' else 'resolved' end)
   where true;  -- pg_safeupdate (PostgREST) refuses an UPDATE with no WHERE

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

do $verify$
declare
  f   constant regprocedure := 'public.library_basis_alerts_resolve()'::regprocedure;
  src text;
  cfg text[];
  sec boolean;
begin
  select p.prosrc, p.proconfig, p.prosecdef into src, cfg, sec from pg_catalog.pg_proc p where p.oid = f;
  if src is null or src !~ 'else ''resolved'' end\)\s+where true;' then
    raise exception 'basis_alerts_resolve_where verify: the final UPDATE has no WHERE';
  end if;
  if not sec or cfg is distinct from array['search_path=""'] then
    raise exception 'basis_alerts_resolve_where verify: security definer % / config %', sec, cfg::text;
  end if;
  if has_function_privilege('anon', f, 'EXECUTE') or has_function_privilege('authenticated', f, 'EXECUTE')
     or not has_function_privilege('service_role', f, 'EXECUTE') then
    raise exception 'basis_alerts_resolve_where verify: EXECUTE grants changed';
  end if;
  raise notice 'basis_alerts_resolve_where verify: OK';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261226_50 library_basis_alerts_resolve: final UPDATE has WHERE true (pg_safeupdate)' as step,
       pg_catalog.strpos((select p.prosrc from pg_catalog.pg_proc p
                           where p.oid = 'public.library_basis_alerts_resolve()'::regprocedure),
                         'where true;') > 0 as ok;
