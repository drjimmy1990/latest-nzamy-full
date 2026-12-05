-- =============================================================================
-- Migration: 20261226_40_graph_sync_statement_timeouts.sql   (verify id: graph_sync_timeouts)
-- =============================================================================
-- PURPOSE
--
--   The graph watchdog (scripts/graph-watchdog.mjs, pm2 nzamy-graph-watchdog)
--   calls the graph_rag_* functions below through PostgREST as service_role.
--   PostgREST logs in as `authenticator`, whose statement_timeout is 8s, and
--   service_role sets none of its own, so every one of these calls was cut at
--   8s. The pass-end steps outgrew that:
--     graph_rag_relink_vault          22.6s  (live, 2026-12-05, during a pass)
--     graph_rag_resolve_owner_edges   27.5s
--     graph_rag_prune_stale            2.5s  (nothing to prune; much more when
--                                            a library reload deletes rows)
--     graph_rag_status                 2.9s  (past 8s while a pass runs)
--   Since 2026-11-18 every pass but one (run 255, 27 Nov) failed with
--   "canceling statement due to statement timeout", mostly in relink_vault or
--   prune_stale. A failed pass leaves library_graph.sync_state.dirty = true,
--   and graph_rag_retrieve answers `ready: false` while it is: every AI run
--   since 28 Nov used the keyword search (library_graph.call_log graph_miss =
--   'not_ready'). The daemon also re-streamed the whole library about every
--   hour, re-touching ~370k nodes and ~227k edges each time.
--
-- WHAT IT DOES
--
--   Each watchdog RPC gets its own statement_timeout. PostgREST v12+ "hoists"
--   a function's statement_timeout (db-hoisted-tx-settings; the live rest
--   container is postgrest v14.17 and does not override that list): it applies
--   it with set_config(..., true) before the call, in the same transaction, so
--   the call runs under the function's limit instead of the 8s cap. The 8s cap
--   stays for every other caller: no role setting changes.
--
--   Limits stay under Kong's 60s upstream read timeout for /rest/v1 (the
--   rest-v1 service in kong.yml sets none, so Kong's default applies): the
--   database cancels first and the watchdog records a clean 57014, instead
--   of Kong answering 504 while the statement keeps running.
--     55s  the pass-end steps: prune_stale, relink_vault, resolve_owner_edges
--     30s  the per-batch and bookkeeping calls
--
--   These are service_role-only functions (no grant changes here), so no site
--   visitor can use the longer limits.
--
--   Note: a function-level SET never bounds a plain psql or Studio call: the
--   statement timer is armed when the CALLING statement starts. Only
--   PostgREST's hoisting makes these limits apply.
--
-- RUN
--
--   Any time; no deploy and no watchdog restart (the daemon picks the new
--   limits up on its next call after the schema reload below).
--   Rollback, per function: alter function public.<fn>(<args>) reset statement_timeout;
-- =============================================================================

begin;

set local lock_timeout = '5s';

alter function public.graph_rag_status() set statement_timeout = '30s';
alter function public.graph_rag_sync_control(text, jsonb) set statement_timeout = '30s';
alter function public.graph_rag_upsert_nodes(jsonb, timestamptz) set statement_timeout = '30s';
alter function public.graph_rag_upsert_edges(jsonb, timestamptz) set statement_timeout = '30s';
alter function public.graph_rag_prune_stale(timestamptz) set statement_timeout = '55s';
alter function public.graph_rag_relink_vault(text) set statement_timeout = '55s';
alter function public.graph_rag_missing_embeddings(text, text, integer) set statement_timeout = '30s';
alter function public.graph_rag_store_embeddings(text, jsonb) set statement_timeout = '30s';
alter function public.graph_rag_resolve_owner_edges() set statement_timeout = '55s';

do $verify$
declare
  want  constant text[][] := array[
    array['public.graph_rag_status()',                                 'statement_timeout=30s'],
    array['public.graph_rag_sync_control(text, jsonb)',                'statement_timeout=30s'],
    array['public.graph_rag_upsert_nodes(jsonb, timestamptz)',         'statement_timeout=30s'],
    array['public.graph_rag_upsert_edges(jsonb, timestamptz)',         'statement_timeout=30s'],
    array['public.graph_rag_prune_stale(timestamptz)',                 'statement_timeout=55s'],
    array['public.graph_rag_relink_vault(text)',                       'statement_timeout=55s'],
    array['public.graph_rag_missing_embeddings(text, text, integer)',  'statement_timeout=30s'],
    array['public.graph_rag_store_embeddings(text, jsonb)',            'statement_timeout=30s'],
    array['public.graph_rag_resolve_owner_edges()',                    'statement_timeout=55s']
  ];
  cfg text[];
  i   integer;
begin
  for i in 1 .. pg_catalog.array_length(want, 1) loop
    select p.proconfig into cfg from pg_catalog.pg_proc p where p.oid = want[i][1]::regprocedure;
    if cfg is null or not (want[i][2] = any (cfg)) then
      raise exception 'graph_sync_timeouts verify: % proconfig % lacks %', want[i][1], coalesce(cfg::text, 'NULL'), want[i][2];
    end if;
    if not ('search_path=""' = any (cfg)) then
      raise exception 'graph_sync_timeouts verify: % lost its empty search_path (%)', want[i][1], cfg::text;
    end if;
    if has_function_privilege('anon', want[i][1], 'EXECUTE')
       or has_function_privilege('authenticated', want[i][1], 'EXECUTE') then
      raise exception 'graph_sync_timeouts verify: % is executable by a client role', want[i][1];
    end if;
  end loop;
  raise notice 'graph_sync_timeouts verify: OK';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261226_40 graph watchdog RPCs: statement_timeout 30s / 55s (hoisted by PostgREST)' as step,
       (select pg_catalog.count(*) from pg_catalog.pg_proc p
         where p.pronamespace = 'public'::regnamespace
           and p.proname in ('graph_rag_status', 'graph_rag_sync_control', 'graph_rag_upsert_nodes',
                             'graph_rag_upsert_edges', 'graph_rag_prune_stale', 'graph_rag_relink_vault',
                             'graph_rag_missing_embeddings', 'graph_rag_store_embeddings',
                             'graph_rag_resolve_owner_edges')
           and exists (select 1 from pg_catalog.unnest(p.proconfig) c where c like 'statement\_timeout=%')) = 9
       as ok;
