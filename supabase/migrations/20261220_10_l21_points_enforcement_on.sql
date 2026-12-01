-- =============================================================================
-- Migration: 20261220_10_l21_points_enforcement_on.sql   (verify id: l21_points_enforcement)
-- =============================================================================
-- PURPOSE (owner package v4.5, 1 Dec 2026 — P-01 / TC-01; batch l21 «points»)
--
--   platform_settings.points_enforcement := JSON true. From this moment every
--   AI run of a non-admin account debits its price (ai_start_run, 20261027_10
--   / 20261108_41: `value = 'true'::jsonb`, so it MUST be the JSON boolean,
--   never the string "true"), and a balance below the price is refused with
--   402 insufficient_points → «اشحن رصيدك». It was seeded false by
--   20261022_20 and never switched on (the owner's 30-Nov report).
--
--   Side effects that follow the switch (all built earlier; listed so the
--   operator expects them):
--     * the account's free questions start being COUNTED (ai_start_free_question
--       starts a plain uncounted run while enforcement is off);
--     * the floating window («مساعد نظامي») offers its free questions only
--       while enforcement is on (free-question route floatingRunsNow);
--     * founder credits / the founder's library points / the ind-ai month pay
--       first, as before; only an admin (profiles.user_type = 'admin') is exempt.
--
-- GUARD: changes the row only when it is not already JSON true; inserts it if
-- it is missing. Prints the value before and after and the rows changed.
--
-- HOW TO RUN (server):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261220_10_l21_points_enforcement_on.sql 2>&1 | grep -E 'NOTICE|ERROR'
--   Expect: NOTICE  20261220_10: points_enforcement before = false (or: no row)
--           NOTICE  20261220_10: points_enforcement after = true — rows changed: 1
--           NOTICE  l21_points_enforcement verify: OK — points_enforcement is JSON true
--   A re-run: «before = true … rows changed: 0».
--
-- RUN ORDER: AFTER THE DEPLOY of batch l21. The new code prices quick-answer
-- at 5 (P-12; the old code charges 10) and gives the case board and the
-- assistant their «اشحن رصيدك». Then 20261220_12 (quick-answer live).
--
-- ROLLBACK (stops all charging at once; nothing already debited is returned):
--   update public.platform_settings set value = 'false'::jsonb, updated_at = now() where key = 'points_enforcement';
-- =============================================================================

begin;
set local lock_timeout = '10s';

do $pre$
begin
  if to_regclass('public.platform_settings') is null then
    raise exception '20261220_10: public.platform_settings is missing (20260627_platform_settings.sql)';
  end if;
  if to_regprocedure('public.ai_start_run(uuid, text, text, text, integer, integer, text, timestamp with time zone, boolean, jsonb, text[], integer, uuid, jsonb)') is null then
    raise exception '20261220_10: public.ai_start_run is missing (20261027_10 / 20261108_41) — nothing would read the switch';
  end if;
end
$pre$;

do $$
declare
  v_before jsonb;
  v_after  jsonb;
  v_rows   int := 0;
  v_n      int;
begin
  select ps.value into v_before from public.platform_settings ps where ps.key = 'points_enforcement';
  raise notice '20261220_10: points_enforcement before = %', coalesce(v_before::text, 'no row');

  update public.platform_settings
     set value = 'true'::jsonb,
         description = 'خصم النقاط عند استخدام أدوات الذكاء الاصطناعي: true يفعّل الخصم ورفض الطلب عند نفاد الرصيد، وfalse يوقفه (20261022_20؛ فُعِّل بقرار المالك P-01 في 20261220_10)',
         updated_at = now()
   where key = 'points_enforcement'
     and value is distinct from 'true'::jsonb;
  get diagnostics v_n = row_count;
  v_rows := v_rows + v_n;

  insert into public.platform_settings (key, value, description) values
    ('points_enforcement', 'true'::jsonb,
     'خصم النقاط عند استخدام أدوات الذكاء الاصطناعي: true يفعّل الخصم ورفض الطلب عند نفاد الرصيد، وfalse يوقفه (20261022_20؛ فُعِّل بقرار المالك P-01 في 20261220_10)')
  on conflict (key) do nothing;
  get diagnostics v_n = row_count;
  v_rows := v_rows + v_n;

  select ps.value into v_after from public.platform_settings ps where ps.key = 'points_enforcement';
  raise notice '20261220_10: points_enforcement after = % — rows changed: %', coalesce(v_after::text, 'no row'), v_rows;
end
$$;

commit;

-- ── verify ────────────────────────────────────────────────────────────────────
do $$
begin
  if not coalesce((select ps.value = 'true'::jsonb from public.platform_settings ps where ps.key = 'points_enforcement'), false) then
    raise exception 'l21_points_enforcement verify: points_enforcement is not the JSON boolean true: %',
      coalesce((select ps.value::text from public.platform_settings ps where ps.key = 'points_enforcement'), 'no row');
  end if;
  raise notice 'l21_points_enforcement verify: OK — points_enforcement is JSON true (ai_start_run debits non-admin runs)';
end
$$;

select '20261220_10 l21 points_enforcement on (owner P-01)' as migration,
       coalesce((select ps.value = 'true'::jsonb from public.platform_settings ps where ps.key = 'points_enforcement'), false) as ok;
