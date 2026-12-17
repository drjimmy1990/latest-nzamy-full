-- =============================================================================
-- Migration: 20270117_60_refresh_replacements_where.sql   (verify id: refresh_replacements_where)
-- =============================================================================
-- PURPOSE: public.graph_rag_refresh_replacements() (20261118_10) never
-- succeeded on production. The watchdog calls it through PostgREST, whose
-- login role (authenticator) preloads safeupdate, and safeupdate refuses
--   delete from library_graph.replacement_pairs;
-- with "DELETE requires a WHERE clause". Read-only check 2026-12-17: the table
-- is empty and graph-watchdog-error.log holds 28,566 copies of that line. So a
-- repealed article's REPLACED_BY link was never recomputed when its law's
-- successor changed.
--
-- The body is production's (= 20261118_10) with "where true" on that one
-- statement. The first successful call after this file sees every replaced law
-- as changed and clears the similarity state of its repealed articles once;
-- the watchdog rebuilds them in its ordinary pages.
--
-- CREATE OR REPLACE keeps the owner, the grants (service_role only), the
-- search_path and the statement timeout. Idempotent. Independent of the deploy.
-- A later re-run of 20261118_10 puts the old body back:
-- _verify.sql turns f, run this file again.
-- =============================================================================

set lock_timeout = '5s';

begin;

create or replace function public.graph_rag_refresh_replacements()
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
set statement_timeout = '60s'
as $$
declare
  v_changed text[];
  v_reset   integer := 0;
begin
  -- Only on a settled graph: during a pass the edges are half-written. The
  -- row lock holds a pass that starts now (start_run updates this row) until
  -- this call commits, so the edges cannot change under the diff.
  perform 1 from library_graph.sync_state s
   where s.id = 1 and s.dirty = false and s.last_synced_at is not null
     for update;
  if not found then
    return pg_catalog.jsonb_build_object('changed_laws', 0, 'reset', 0, 'skipped', 'graph_not_ready');
  end if;

  -- The replaced laws whose successors changed: a pair added OR removed.
  with cur as (
    select distinct tn.law_slug as target_law, sn.law_slug as succ_law
      from library_graph.edges e
      join library_graph.nodes tn on tn.node_key = e.target_key
      join library_graph.nodes sn on sn.node_key = e.source_key
     where e.edge_type = 'SUPERSEDES_LAW'
       and tn.law_slug is not null
       and sn.law_slug is not null
       and tn.law_slug <> sn.law_slug
  ),
  diff as (
    (select c.target_law, c.succ_law from cur c
     except
     select p.target_law, p.succ_law from library_graph.replacement_pairs p)
    union
    (select p.target_law, p.succ_law from library_graph.replacement_pairs p
     except
     select c.target_law, c.succ_law from cur c)
  )
  select pg_catalog.array_agg(distinct d.target_law order by d.target_law) into v_changed
    from diff d;

  if v_changed is null then
    return pg_catalog.jsonb_build_object('changed_laws', 0, 'reset', 0);
  end if;

  -- Their repealed articles lose their state: the next similarity pages
  -- recompute their REPLACED_BY (graph_rag_build_similarity deletes a node's
  -- old auto_similarity edges itself before writing new ones).
  delete from library_graph.similarity_state s
   using library_graph.nodes n
   where n.node_key = s.node_key
     and n.node_type = 'article'
     and n.law_slug = any(v_changed)
     and s.was_active = false;
  get diagnostics v_reset = row_count;

  -- In the same call: the pairs now match the graph.
  -- "where true": on the REST path safeupdate refuses a DELETE without a WHERE.
  delete from library_graph.replacement_pairs where true;
  insert into library_graph.replacement_pairs (target_law, succ_law)
  select distinct tn.law_slug, sn.law_slug
    from library_graph.edges e
    join library_graph.nodes tn on tn.node_key = e.target_key
    join library_graph.nodes sn on sn.node_key = e.source_key
   where e.edge_type = 'SUPERSEDES_LAW'
     and tn.law_slug is not null
     and sn.law_slug is not null
     and tn.law_slug <> sn.law_slug
  on conflict do nothing;

  return pg_catalog.jsonb_build_object('changed_laws', pg_catalog.cardinality(v_changed), 'reset', v_reset);
end;
$$;

commit;
