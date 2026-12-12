-- =============================================================================
-- Migration: 20270110_10_ai_runs_sources_server_only.sql
-- =============================================================================
-- PURPOSE (release 7's deferred G-R1, the REST bypass)
--   Owner v3 (09 item 3): an individual gets a practical answer that shows no
--   text of an article or a principle, and he must not GET the sources either,
--   from any reply he can reach. Release 7 strips them on every server route
--   (src/lib/ai/answerPresentation.ts). But the rows keep them for the
--   background check, and a signed-in session could still read three things
--   straight from PostgREST with its own token:
--
--     * ai_runs.citations — the cited articles and principles (ids, titles,
--       links);
--     * ai_runs.output    — the answer with its [S…] markers, and the source
--       lists consulted_sources / citation_check / cited;
--     * progress_events   — the waiting screen's labels, which name the
--       articles and principles a run found (kinds law / principle).
--
--   A column grant cannot follow the account type, so these are taken from
--   EVERY session (lawyers too). Nothing a screen shows changes: since this
--   release's code, every server read of them uses the service client, inside
--   the verified user's own rows (`.eq("user_id", …)`), and passes the result
--   through presentRunFor / progressBodyFor as before:
--     GET /api/v1/ai/runs, /ai/runs/<id>, /ai/runs/<id>/events,
--     /ai/source-preview (its two lookups filter on citations / output).
--   «سجلّي», the history routes, the progress-by-key route, the external API
--   and the admin pages already read with the service client.
--
-- WHAT IT DOES (idempotent — safe to run any number of times)
--   revoke select (output, citations) on public.ai_runs from authenticated, anon
--   revoke select on public.progress_events from authenticated, anon
--     (a table-level revoke also drops the column grants of 20261103_31)
--   Every other granted column of ai_runs stays readable by its owner (status,
--   progress_step, charged points, …: the activity pages read them). Policies,
--   the service role's grants and the rows are not touched.
--
-- DEPLOY ORDER — AFTER the deploy.
--   The code before this release reads these columns with the session: if this
--   runs first, the AI history list, every job poll and the waiting screen fail
--   (503 or empty) for every user until the new code is live. The new code works
--   with or without this file.
--
-- NOTE — re-running 20261027_10 or 20261103_31 would grant these columns back
--   to authenticated. Re-run this file after either; _verify.sql
--   (verify:ai_runs_sources_server_only) raises while they are readable.
--
-- ROLLBACK (re-opens the bypass; only with the old code)
--   grant select (output, citations) on public.ai_runs to authenticated;
--   grant select (id, run_id, kind, label, created_at) on public.progress_events to authenticated;
--
-- Docker: supabase/tests/rls/ai_runs_sources_server_only.test.sql (chain in its header).
-- =============================================================================

begin;

do $$
begin
  if to_regclass('public.ai_runs') is null then
    raise exception '20270110_10: public.ai_runs is missing — run 20261027_10 first';
  end if;
  if to_regclass('public.progress_events') is null then
    raise exception '20270110_10: public.progress_events is missing — run 20261103_31 first';
  end if;
end $$;

revoke select (output, citations) on public.ai_runs from authenticated;
revoke select (output, citations) on public.ai_runs from anon;
revoke select (output, citations) on public.ai_runs from public;

revoke select on public.progress_events from authenticated;
revoke select on public.progress_events from anon;
revoke select on public.progress_events from public;

comment on table public.progress_events is
  'A run''s live progress: titles and article numbers only, never a text (R7). Service role reads and writes (20270110_10: no session read), 7-day prune (20261103_31).';

-- The check: nothing commits while a session can still read them, and the
-- server can.
do $$
declare c text;
begin
  foreach c in array array['output', 'citations'] loop
    if exists (select 1 from pg_roles where rolname = 'authenticated')
       and has_column_privilege('authenticated', 'public.ai_runs', c, 'SELECT') then
      raise exception '20270110_10: authenticated can still read ai_runs.%', c;
    end if;
    if exists (select 1 from pg_roles where rolname = 'anon')
       and has_column_privilege('anon', 'public.ai_runs', c, 'SELECT') then
      raise exception '20270110_10: anon can still read ai_runs.%', c;
    end if;
  end loop;
  if exists (select 1 from pg_roles where rolname = 'authenticated')
     and has_any_column_privilege('authenticated', 'public.progress_events', 'SELECT') then
    raise exception '20270110_10: authenticated can still read public.progress_events';
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon')
     and has_any_column_privilege('anon', 'public.progress_events', 'SELECT') then
    raise exception '20270110_10: anon can still read public.progress_events';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    if not has_column_privilege('service_role', 'public.ai_runs', 'citations', 'SELECT')
       or not has_column_privilege('service_role', 'public.ai_runs', 'output', 'SELECT')
       or not has_table_privilege('service_role', 'public.progress_events', 'SELECT') then
      raise exception '20270110_10: service_role lost a read it needs — every AI history and progress read fails';
    end if;
  end if;
  -- the owner still reads the run's other columns (activity pages, status)
  if exists (select 1 from pg_roles where rolname = 'authenticated')
     and not has_column_privilege('authenticated', 'public.ai_runs', 'status', 'SELECT') then
    raise exception '20270110_10: authenticated lost ai_runs.status — re-run 20261027_10, then this file';
  end if;
  raise notice '20270110_10 OK — ai_runs.output / citations and progress_events are server-only; the owner still reads the run''s other columns';
end $$;

notify pgrst, 'reload schema';

commit;
