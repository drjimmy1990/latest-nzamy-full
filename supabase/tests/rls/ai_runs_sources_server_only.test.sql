-- ai_runs_sources_server_only.test.sql — proves 20270110_10 (release 7's G-R1,
-- the REST bypass): after it, a signed-in session cannot read ai_runs.output,
-- ai_runs.citations or any column of progress_events, not even in a filter
-- (PostgREST's `?citations=cs.…`), and gets 42501; the owner still reads his
-- run's other columns; the service role (every server route) reads all three.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). The migration
-- runs TWICE (it must be re-runnable). From the repo root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations; B=$(mktemp -d)/verify_sources_block.sql
--   sed -n '/^-- >>> verify:ai_runs_sources_server_only/,/^-- <<< verify:ai_runs_sources_server_only/p' $M/_verify.sql > "$B"
--   bash $R/run.sh \
--     $M/20260603_phase1_003_subscriptions_billing.sql \
--     $M/20260627_platform_settings.sql \
--     $M/20261019_10_library_access_grants.sql \
--     $M/20261022_10_payments_core.sql \
--     $R/prelude_points_lots_fixture.sql \
--     $M/20261022_20_points_lots.sql \
--     $M/20261027_10_ai_runs.sql \
--     $M/20261103_31_progress_events.sql \
--     $M/20270110_10_ai_runs_sources_server_only.sql \
--     $M/20270110_10_ai_runs_sources_server_only.sql \
--     "$B" \
--     $R/ai_runs_sources_server_only.test.sql
--
-- NEGATIVE CONTROL (must FAIL): the same chain without the two 20270110_10
-- files → "T1 FAIL: a session still reads ai_runs.output".
--
-- Actors: I …d001 (individual), L …d002 (lawyer). Every assertion RAISES on failure.

-- ── fixtures as postgres ────────────────────────────────────────────────────
insert into auth.users values
  ('00000000-0000-0000-0000-00000000d001'),
  ('00000000-0000-0000-0000-00000000d002');
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-00000000d001', 'individual', 'I'),
  ('00000000-0000-0000-0000-00000000d002', 'lawyer', 'L');
insert into public.ai_runs (id, user_id, tool, class, status, price_points, idempotency_key, deadline_at, output, citations, progress_step) values
  ('00000000-0000-0000-0000-0000000e0001', '00000000-0000-0000-0000-00000000d001', 'quick-answer', 'fast', 'succeeded', 0, 'key-i-run-1',
   now() + interval '10 minutes',
   '{"answer":"يحق لك الفسخ [S1].","consulted_sources":[{"kind":"principle","id":"p-4"}]}',
   '[{"sid":"S1","kind":"article","id":"rent__art-12","title":"نظام الإيجار — المادة ١٢"}]', 'done'),
  ('00000000-0000-0000-0000-0000000e0002', '00000000-0000-0000-0000-00000000d002', 'quick-answer', 'fast', 'succeeded', 0, 'key-l-run-1',
   now() + interval '10 minutes',
   '{"answer":"المادة ١٢ [S1]."}',
   '[{"sid":"S1","kind":"article","id":"rent__art-12","title":"نظام الإيجار — المادة ١٢"}]', 'done');
insert into public.progress_events (run_id, user_id, kind, label) values
  ('00000000-0000-0000-0000-0000000e0001', '00000000-0000-0000-0000-00000000d001', 'law', 'نظام الإيجار — المادة ١٢'),
  ('00000000-0000-0000-0000-0000000e0002', '00000000-0000-0000-0000-00000000d002', 'law', 'نظام الإيجار — المادة ١٢');

-- app_user stands in for authenticated: strip what stubs.sql's default
-- privileges gave it, so it reads only through the authenticated grants
revoke all on public.ai_runs from app_user;
revoke all on public.progress_events from app_user;

-- T1 a session (individual or lawyer) gets 42501 on every read of the three, filters included
set role app_user;
do $$
declare stmt text; who text;
begin
  foreach who in array array['00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d002'] loop
    perform set_config('test.uid', who, true);
    foreach stmt in array array[
      $q$select output from public.ai_runs$q$,
      $q$select citations from public.ai_runs$q$,
      $q$select id from public.ai_runs where citations @> '[{"kind":"article","id":"rent__art-12"}]'$q$,
      $q$select id from public.ai_runs where output @> '{"consulted_sources":[{"kind":"principle","id":"p-4"}]}'$q$,
      $q$select label from public.progress_events$q$,
      $q$select id, kind from public.progress_events$q$,
      $q$select count(*) from public.progress_events$q$
    ] loop
      begin
        execute stmt;
        if stmt like '%output%' then
          raise exception 'T1 FAIL: a session still reads ai_runs.output (%)', stmt;
        end if;
        raise exception 'T1 FAIL: a session still runs: %', stmt;
      exception when insufficient_privilege then
        null; -- 42501, as it must
      end;
    end loop;
  end loop;
end $$;

-- T2 the owner still reads his run's other columns, and only his own rows
do $$
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-00000000d001', true);
  if (select count(*) from (select id, tool, status, progress_step, charged_points, created_at from public.ai_runs) s) <> 1 then
    raise exception 'T2 FAIL: the individual does not read exactly his own run''s other columns';
  end if;
  if (select status from public.ai_runs where id = '00000000-0000-0000-0000-0000000e0001') is distinct from 'succeeded' then
    raise exception 'T2 FAIL: the individual cannot read his run''s status';
  end if;
  if exists (select 1 from public.ai_runs where id = '00000000-0000-0000-0000-0000000e0002') then
    raise exception 'T2 FAIL: the individual sees the lawyer''s run';
  end if;
end $$;
reset role;

-- T3 the service role (every server route) still reads all three
set role service_role;
do $$
begin
  if (select count(*) from public.ai_runs where citations @> '[{"kind":"article","id":"rent__art-12"}]' and output ? 'answer') <> 2 then
    raise exception 'T3 FAIL: service_role cannot read output / citations';
  end if;
  if (select count(*) from public.progress_events where label like 'نظام الإيجار%') <> 2 then
    raise exception 'T3 FAIL: service_role cannot read progress_events';
  end if;
end $$;
reset role;

-- T4 the privilege facts the _verify block reads
do $$
begin
  if has_column_privilege('authenticated', 'public.ai_runs', 'output', 'SELECT')
     or has_column_privilege('authenticated', 'public.ai_runs', 'citations', 'SELECT')
     or has_any_column_privilege('authenticated', 'public.progress_events', 'SELECT') then
    raise exception 'T4 FAIL: authenticated still holds a read 20270110_10 takes';
  end if;
  if not has_column_privilege('authenticated', 'public.ai_runs', 'status', 'SELECT')
     or not has_column_privilege('authenticated', 'public.ai_runs', 'progress_step', 'SELECT') then
    raise exception 'T4 FAIL: authenticated lost a column 20270110_10 keeps';
  end if;
end $$;

do $$ begin raise notice 'ai_runs_sources_server_only.test.sql: T1–T4 PASS'; end $$;
