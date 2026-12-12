-- brief_check_live.test.sql — proves 20270108_10 (owner package v3, «مراجع المذكرات
-- AI وفق قرار المالك»: the memo review is the AI review only, brief-check live):
--   T1  ai_tools.brief-check.mode is "live"; its daily_limit 3 and its other key kept;
--   T2  every other tool's entry is as the admin left it, and no row was added;
--   T3  both _verify checks (verify:brief_check_live) are true.
-- The migration runs TWICE (idempotent: the second run says «already live»).
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). From the repo
-- root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations; D=$(mktemp -d)
--   sed -n '/^-- >>> verify:brief_check_live/,/^-- <<< verify:brief_check_live/p' $M/_verify.sql | tr -d '\r' > $D/v.sql
--   N=$M/20270108_10_brief_check_live.sql
--   bash $R/run.sh $M/20260627_platform_settings.sql $R/brief_check_live.fixture.sql $R/prelude_prod_search_path.sql $N $N $D/v.sql $R/brief_check_live.test.sql
--
-- NEGATIVE CONTROLS:
--   (1) the chain without the two $N → T1 FAIL (brief-check still off);
--   (2) points_enforcement false in the fixture → $N stops with ERROR «points_enforcement
--       is not on …», nothing written;
--   (3) no ai_tools row / no brief-check entry / an entry or ai_tools that is not a JSON
--       object / already live → NOTICE, the row byte-for-byte as before (no INSERT ever).

-- T1
do $$
declare e jsonb := (select value -> 'brief-check' from public.platform_settings where key = 'ai_tools');
begin
  if e is null or e ->> 'mode' is distinct from 'live' then
    raise exception 'T1 FAIL: brief-check is not live: %', coalesce(e::text, 'no entry');
  end if;
  if e <> '{"mode": "live", "daily_limit": 3, "note": "kept"}'::jsonb then
    raise exception 'T1 FAIL: the brief-check entry lost or gained a key: %', e::text;
  end if;
end $$;

-- T2
do $$
declare v jsonb := (select value from public.platform_settings where key = 'ai_tools');
begin
  if v - 'brief-check' <> '{"quick-answer": {"mode": "live"}, "assistant": {"mode": "staff", "daily_limit": 12}}'::jsonb then
    raise exception 'T2 FAIL: another tool''s entry changed: %', (v - 'brief-check')::text;
  end if;
  if (select count(*) from public.platform_settings where key = 'ai_tools') <> 1 then
    raise exception 'T2 FAIL: ai_tools rows: %', (select count(*) from public.platform_settings where key = 'ai_tools');
  end if;
end $$;

-- T3
do $$
begin
  if not coalesce((select ps.value -> 'brief-check' ->> 'mode' = 'live' from public.platform_settings ps where ps.key = 'ai_tools'), false) then
    raise exception 'T3 FAIL: verify check 1 (live) is false';
  end if;
  if not (coalesce((select ps.value -> 'brief-check' ->> 'mode' from public.platform_settings ps where ps.key = 'ai_tools'), 'off') is distinct from 'live'
          or coalesce((select ps.value = 'true'::jsonb from public.platform_settings ps where ps.key = 'points_enforcement'), false)) then
    raise exception 'T3 FAIL: verify check 2 (never live while charging is off) is false';
  end if;
  raise notice 'brief_check_live: ALL PASS';
end $$;
