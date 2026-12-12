-- =============================================================================
-- Migration: 20270108_10_brief_check_live.sql   (verify id: brief_check_live)
-- =============================================================================
-- PURPOSE (owner package v3, 12 Dec 2026 — «مراجع المذكرات AI وفق قرار المالك»)
--
--   platform_settings.ai_tools → "brief-check".mode = "live": the memo review
--   on /ai/draft?tab=review (the brief-check AI run, 200 points) opens for the
--   lawyers and firms the tool's own rules let in. From this release on the
--   team order it replaces is refused by POST /api/v1/service-requests (410),
--   so until this runs the tab shows «مراجعة المذكرة بالذكاء الاصطناعي غير
--   متاحة لحسابك الآن.» to everyone but an admin. Only the mode changes:
--   jsonb_set on the one path keeps the tool's daily_limit, every other key of
--   its entry, and every other tool's entry.
--
-- GUARD (nothing is ever inserted):
--   * no ai_tools row, ai_tools not a JSON object, no "brief-check" entry, or
--     that entry not a JSON object → NOTICE, nothing written (set it by hand,
--     below; the code default for the tool is "off").
--   * mode already "live" → NOTICE, rows changed 0.
--   * otherwise REFUSES (ERROR, nothing written) unless points_enforcement is
--     JSON true — live with charging off makes every review free (the l21
--     rule for quick-answer, 20261220_12).
-- Prints the brief-check entry before and after and the rows changed.
--
-- THE SAME BY HAND (instead of this file): /dashboard/admin/ai-usage → the
-- tool «brief-check» → «مفعّلة» (live) → حفظ.
--
-- HOW TO RUN (server):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20270108_10_brief_check_live.sql 2>&1 | grep -E 'NOTICE|WARNING|ERROR'
--   Expect: NOTICE  20270108_10: brief-check before = {"mode": "off"…}
--           NOTICE  20270108_10: brief-check after = {"mode": "live"…} — rows changed: 1
--           NOTICE  brief_check_live verify: OK — brief-check live, points_enforcement on
--   A NOTICE «nothing written» says why; a second run says «already live».
--
-- RUN ORDER: BEFORE the deploy of this release, or together with it — never long after:
-- the release refuses the team order, so between the deploy and this file no
-- account but an admin can get a memo review. It needs nothing from the new code:
-- on the old tab, live only shows the AI report beside the team order (as before).
--
-- ROLLBACK: update public.platform_settings
--             set value = pg_catalog.jsonb_set(value, '{brief-check,mode}', '"off"'), updated_at = pg_catalog.now()
--           where key = 'ai_tools';
-- =============================================================================

begin;
set local lock_timeout = '10s';

do $$
declare
  v_value  jsonb;
  v_before jsonb;
  v_after  jsonb;
  v_rows   int := 0;
begin
  if pg_catalog.to_regclass('public.platform_settings') is null then
    raise exception '20270108_10: public.platform_settings is missing';
  end if;

  select ps.value into v_value from public.platform_settings ps where ps.key = 'ai_tools' for update;
  if not found then
    raise notice '20270108_10: no ai_tools row — nothing written; set brief-check to live in /dashboard/admin/ai-usage';
    return;
  end if;
  if pg_catalog.jsonb_typeof(v_value) is distinct from 'object' then
    raise notice '20270108_10: ai_tools is not a JSON object (%) — nothing written; fix it in /dashboard/admin/ai-usage', pg_catalog.jsonb_typeof(v_value);
    return;
  end if;

  v_before := v_value -> 'brief-check';
  raise notice '20270108_10: brief-check before = %', coalesce(v_before::text, 'no entry');
  if v_before is null then
    raise notice '20270108_10: ai_tools has no brief-check entry — nothing written; set it to live in /dashboard/admin/ai-usage';
    return;
  end if;
  if pg_catalog.jsonb_typeof(v_before) is distinct from 'object' then
    raise notice '20270108_10: ai_tools.brief-check is not a JSON object (%) — nothing written; set it in /dashboard/admin/ai-usage', pg_catalog.jsonb_typeof(v_before);
    return;
  end if;
  if (v_before ->> 'mode') is not distinct from 'live' then
    raise notice '20270108_10: brief-check is already live — rows changed: 0';
    return;
  end if;

  if not coalesce((select ps.value = 'true'::jsonb from public.platform_settings ps where ps.key = 'points_enforcement'), false) then
    raise exception '20270108_10: points_enforcement is not on — opening the memo review with charging off gives it away free; turn charging on first (20261220_10)';
  end if;

  update public.platform_settings
     set value = pg_catalog.jsonb_set(value, '{brief-check,mode}', '"live"'::jsonb),
         updated_at = pg_catalog.now()
   where key = 'ai_tools'
     and pg_catalog.jsonb_typeof(value -> 'brief-check') = 'object'
     and (value -> 'brief-check' ->> 'mode') is distinct from 'live';
  get diagnostics v_rows = row_count;

  select ps.value -> 'brief-check' into v_after from public.platform_settings ps where ps.key = 'ai_tools';
  raise notice '20270108_10: brief-check after = % — rows changed: %', coalesce(v_after::text, 'no entry'), v_rows;
end
$$;

commit;

do $$
begin
  if not coalesce((select ps.value -> 'brief-check' ->> 'mode' = 'live' from public.platform_settings ps where ps.key = 'ai_tools'), false) then
    raise warning 'brief_check_live verify: ai_tools.brief-check.mode is not live — the memo review is unavailable to every account but an admin (see the NOTICE above; /dashboard/admin/ai-usage)';
  elsif not coalesce((select ps.value = 'true'::jsonb from public.platform_settings ps where ps.key = 'points_enforcement'), false) then
    raise warning 'brief_check_live verify: brief-check is live but points_enforcement is off — every review is free';
  else
    raise notice 'brief_check_live verify: OK — brief-check live, points_enforcement on';
  end if;
end
$$;

select '20270108_10 brief-check live (owner package v3, memo review)' as migration,
       coalesce((select ps.value -> 'brief-check' ->> 'mode' = 'live' from public.platform_settings ps where ps.key = 'ai_tools'), false) as ok;
