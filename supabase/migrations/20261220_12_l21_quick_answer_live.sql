-- =============================================================================
-- Migration: 20261220_12_l21_quick_answer_live.sql   (verify id: l21_quick_answer_live)
-- =============================================================================
-- PURPOSE (owner package v4.5, 1 Dec 2026 — P-01 «تفعيل المجيب السريع للأفراد»,
-- decision ٢٥١; batch l21 «points»)
--
--   platform_settings.ai_tools → "quick-answer".mode = "live", so «المجيب
--   القانوني السريع» (/ai/quick-answer, 5 points — P-12) opens for every
--   registered account; until now individuals saw «قريباً» (l20 run sheet,
--   admin step 1). Only the mode changes: an admin's daily_limit for the tool
--   and every other tool's entry are kept (jsonb merge, not overwrite).
--
-- GUARD:
--   * REFUSES (ERROR, nothing written) unless points_enforcement is already
--     JSON true — opening the tool with charging off would give every
--     individual unlimited free answers (the l20 money review's warning).
--     So: 20261220_10 first.
--   * mode already "live" → nothing, rows changed 0.
--   * no ai_tools row → inserted as {"quick-answer": {"mode": "live"}} (every
--     other tool keeps its code default).
-- Prints the quick-answer entry before and after and the rows changed.
--
-- THE SAME BY HAND (instead of this file): /dashboard/admin/ai-usage → the
-- tool «quick-answer» → «مفعّلة» (live) → حفظ.
--
-- HOW TO RUN (server):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261220_12_l21_quick_answer_live.sql 2>&1 | grep -E 'NOTICE|ERROR'
--   Expect: NOTICE  20261220_12: quick-answer before = {"mode": "staff"} (or: no entry)
--           NOTICE  20261220_12: quick-answer after = {"mode": "live"…} — rows changed: 1
--           NOTICE  l21_quick_answer_live verify: OK …
--
-- RUN ORDER: AFTER the deploy AND after 20261220_10.
--
-- ROLLBACK: update public.platform_settings
--             set value = jsonb_set(value, '{quick-answer,mode}', '"staff"'), updated_at = now()
--           where key = 'ai_tools';
-- =============================================================================

begin;
set local lock_timeout = '10s';

do $$
declare
  v_before jsonb;
  v_after  jsonb;
  v_rows   int := 0;
  v_n      int;
begin
  if to_regclass('public.platform_settings') is null then
    raise exception '20261220_12: public.platform_settings is missing';
  end if;
  if not coalesce((select ps.value = 'true'::jsonb from public.platform_settings ps where ps.key = 'points_enforcement'), false) then
    raise exception '20261220_12: points_enforcement is not on — run 20261220_10_l21_points_enforcement_on.sql first (opening the quick answer with charging off gives it away free)';
  end if;

  select ps.value -> 'quick-answer' into v_before from public.platform_settings ps where ps.key = 'ai_tools';
  raise notice '20261220_12: quick-answer before = %', coalesce(v_before::text, 'no entry');

  update public.platform_settings
     set value = value || jsonb_build_object('quick-answer',
                   (case when jsonb_typeof(value -> 'quick-answer') = 'object' then value -> 'quick-answer' else '{}'::jsonb end)
                   || '{"mode": "live"}'::jsonb),
         updated_at = now()
   where key = 'ai_tools'
     and jsonb_typeof(value) = 'object'
     and (value -> 'quick-answer' ->> 'mode') is distinct from 'live';
  get diagnostics v_n = row_count;
  v_rows := v_rows + v_n;

  if exists (select 1 from public.platform_settings ps where ps.key = 'ai_tools' and jsonb_typeof(ps.value) <> 'object') then
    raise exception '20261220_12: platform_settings.ai_tools is not a JSON object — fix it in /dashboard/admin/ai-usage first';
  end if;

  insert into public.platform_settings (key, value, description) values
    ('ai_tools', '{"quick-answer": {"mode": "live"}}'::jsonb,
     'أوضاع أدوات الذكاء الاصطناعي وحدودها اليومية: {"<الأداة>": {"mode": "off"|"staff"|"live", "daily_limit": عدد}}')
  on conflict (key) do nothing;
  get diagnostics v_n = row_count;
  v_rows := v_rows + v_n;

  select ps.value -> 'quick-answer' into v_after from public.platform_settings ps where ps.key = 'ai_tools';
  raise notice '20261220_12: quick-answer after = % — rows changed: %', coalesce(v_after::text, 'no entry'), v_rows;
end
$$;

commit;

do $$
begin
  if not coalesce((select ps.value -> 'quick-answer' ->> 'mode' = 'live' from public.platform_settings ps where ps.key = 'ai_tools'), false) then
    raise exception 'l21_quick_answer_live verify: ai_tools.quick-answer.mode is not live';
  end if;
  if not coalesce((select ps.value = 'true'::jsonb from public.platform_settings ps where ps.key = 'points_enforcement'), false) then
    raise exception 'l21_quick_answer_live verify: quick-answer is live but points_enforcement is off — it is free for everyone';
  end if;
  raise notice 'l21_quick_answer_live verify: OK — quick-answer live, points_enforcement on';
end
$$;

select '20261220_12 l21 quick-answer live (owner P-01 / ٢٥١)' as migration,
       coalesce((select ps.value -> 'quick-answer' ->> 'mode' = 'live' from public.platform_settings ps where ps.key = 'ai_tools'), false) as ok;
