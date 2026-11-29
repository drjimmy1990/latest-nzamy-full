-- =============================================================================
-- Migration: 20261215_50_ind_ai_fair_use_5_questions.sql   (verify id: l20_ind_ai_fair_use_5)
-- =============================================================================
-- PURPOSE (batch l20, builder «ai», item L20-04; owner decision of 28 Nov 2026
-- «من رأيي 5 أسئلة شهرياً و2 عقد مبسّط» instead of 30 questions)
--
--   The individual's smart plan `ind-ai` (249 SAR a year) now includes, every
--   CALENDAR MONTH by Riyadh time, with no carry-over:
--     * 5 questions — «المجيب القانوني السريع» (registry tool quick-answer);
--     * 2 works     — «صائغ العقود المبسّط» (simple-contract), unchanged.
--   Past them, the normal price in points (the 100 / 250 top-ups).
--
--   1. public.ai_plan_allowance_status(uuid) is re-created from its LATEST
--      body (20261209_70 — the only file that defines it; no middle edits):
--      the only change is the default when the setting is missing or
--      malformed, 30 → 5. The Riyadh month, the failed-run exclusion and the
--      0..1000 clamp are kept word for word (the l19 _verify block greps them).
--   2. platform_settings 'ind_ai_fair_use':
--        * holds the l19 default 30 questions → set to 5 (works untouched);
--        * missing → inserted as 5 / 2;
--        * holds any other number (someone chose it) → left as it is, and a
--          NOTICE says so.
--      Rows changed are printed. Safe to re-run: a second run finds 5 and
--      changes nothing.
--   3. The comments of the table and the three other l19 functions are
--      refreshed (they said 30). Their bodies hold no number: not re-created.
--
--   A subscriber who already used more than 5 questions this month is charged
--   points from his next question (the new limit applies at once).
--
-- WHO CAN DO WHAT — unchanged: SECURITY DEFINER, search_path '', EXECUTE for
--   service_role only (re-granted below after the re-create).
--
-- HOW TO RUN (file on the server at its repo path):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261215_50_ind_ai_fair_use_5_questions.sql
--   Expect: NOTICE  l20_ind_ai_fair_use_5: setting rows changed = 1  (0 on a re-run)
--           NOTICE  l20_ind_ai_fair_use_5 verify: OK …   and a row with `t`.
--
-- RUN ORDER: after 20261209_70. AFTER THE DEPLOY of the l20 code (the pricing
--   card and the screens say 5). Run first, a subscriber would be refused his
--   6th free question while the live card still says 30; deployed first, the
--   server stays at 30 for the few minutes until this runs — nobody harmed.
--
-- ROLLBACK (one transaction):
--   update public.platform_settings set value = jsonb_set(value, '{questions_per_month}', '30'::jsonb)
--    where key = 'ind_ai_fair_use' and value -> 'questions_per_month' = '5'::jsonb;
--   then re-run 20261209_70 (it re-creates the status function with the 30 default).
-- =============================================================================

begin;
set local lock_timeout = '5s';

-- ── 0. preconditions ─────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.platform_settings') is null
     or to_regclass('public.ai_plan_allowance_uses') is null
     or to_regprocedure('public.ind_ai_plan_active(uuid)') is null
     or to_regprocedure('public.ai_plan_allowance_status(uuid)') is null then
    raise exception '20261215_50: run 20261209_70_ind_ai_fair_use.sql first';
  end if;
end $$;

-- ── 1. the status: default 5 questions ───────────────────────────────────────
create or replace function public.ai_plan_allowance_status(p_user uuid)
returns table (plan_active boolean, questions_limit int, questions_used int, works_limit int, works_used int, month_start date)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_set    jsonb;
  v_q      int := 5;
  v_w      int := 2;
  v_month  timestamp := date_trunc('month', pg_catalog.now() at time zone 'Asia/Riyadh');
begin
  if p_user is null then
    raise exception 'ai_plan_allowance_status: p_user is required' using errcode = '22023';
  end if;
  select ps.value into v_set from public.platform_settings ps where ps.key = 'ind_ai_fair_use';
  -- A missing or malformed number keeps the owner's default (never 0).
  -- l19 review N6: clamped to 0..1000 BEFORE the int cast, so a typo such as
  -- 1e12 neither overflows (every subscriber's status call failing → the
  -- run route's «degraded» free path) nor makes the allowance unlimited.
  if jsonb_typeof(v_set -> 'questions_per_month') = 'number' then
    v_q := least(1000, greatest(0, floor((v_set ->> 'questions_per_month')::numeric)))::int;
  end if;
  if jsonb_typeof(v_set -> 'works_per_month') = 'number' then
    v_w := least(1000, greatest(0, floor((v_set ->> 'works_per_month')::numeric)))::int;
  end if;
  return query
    select public.ind_ai_plan_active(p_user),
           v_q,
           (select count(*)::int from public.ai_plan_allowance_uses u
              join public.ai_runs r on r.id = u.run_id
             where u.user_id = p_user and u.kind = 'question' and r.status <> 'failed'
               and date_trunc('month', r.created_at at time zone 'Asia/Riyadh') = v_month),
           v_w,
           (select count(*)::int from public.ai_plan_allowance_uses u
              join public.ai_runs r on r.id = u.run_id
             where u.user_id = p_user and u.kind = 'work' and r.status <> 'failed'
               and date_trunc('month', r.created_at at time zone 'Asia/Riyadh') = v_month),
           v_month::date;
end;
$$;

comment on function public.ai_plan_allowance_status(uuid) is
  'L20-04 (20261215_50, was ق٢٦-٦ 20261209_70): the ind-ai fair use of p_user this Riyadh calendar month — plan_active (ind_ai_plan_active), the limits from platform_settings.ind_ai_fair_use (default 5 questions / 2 works), the uses whose run did not fail and was created this month, and the month''s first day. Service role only.';

revoke all on function public.ai_plan_allowance_status(uuid) from public, anon, authenticated;
grant execute on function public.ai_plan_allowance_status(uuid) to service_role;

-- ── 2. the setting: 30 → 5 (only the l19 default), insert when missing ──────
do $$
declare
  v_changed int := 0;
  v_now     jsonb;
begin
  update public.platform_settings
     set value = jsonb_set(value, '{questions_per_month}', '5'::jsonb),
         description = 'الاستخدام العادل للباقة الذكية للأفراد (ind-ai): عدد الأسئلة (المجيب القانوني السريع) وعدد الأعمال (صائغ العقود المبسّط) المشمولة كل شهر ميلادي بتوقيت الرياض، بلا ترحيل — قرار المالك 28 نوفمبر 2026: 5 أسئلة وعقدان (20261215_50)'
   where key = 'ind_ai_fair_use'
     and jsonb_typeof(value) = 'object'
     and value -> 'questions_per_month' = '30'::jsonb;
  get diagnostics v_changed = row_count;

  if not exists (select 1 from public.platform_settings where key = 'ind_ai_fair_use') then
    insert into public.platform_settings (key, value, description) values
      ('ind_ai_fair_use', '{"questions_per_month": 5, "works_per_month": 2}'::jsonb,
       'الاستخدام العادل للباقة الذكية للأفراد (ind-ai): عدد الأسئلة (المجيب القانوني السريع) وعدد الأعمال (صائغ العقود المبسّط) المشمولة كل شهر ميلادي بتوقيت الرياض، بلا ترحيل — قرار المالك 28 نوفمبر 2026: 5 أسئلة وعقدان (20261215_50)')
    on conflict (key) do nothing;
    v_changed := v_changed + 1;
  end if;

  raise notice 'l20_ind_ai_fair_use_5: setting rows changed = %', v_changed;
  select value into v_now from public.platform_settings where key = 'ind_ai_fair_use';
  if v_now -> 'questions_per_month' is distinct from '5'::jsonb then
    raise notice 'l20_ind_ai_fair_use_5: ind_ai_fair_use holds % (not the l19 default 30) — left as set; change it by hand if the owner''s 5 must apply', v_now;
  end if;
end $$;

-- ── 3. the other comments (bodies unchanged) ─────────────────────────────────
comment on table public.ai_plan_allowance_uses is
  'L20-04 (20261215_50, was ق٢٦-٦ 20261209_70): one row per AI run started from the ind-ai fair-use allowance (5 questions + 2 works a Riyadh calendar month, platform_settings.ind_ai_fair_use). Counted by the run''s ai_runs.created_at month; a failed run does not count. Written only by ai_start_plan_allowance_run. Server only.';

comment on function public.ai_start_plan_allowance_run(uuid, text, text, text, int, int, text, timestamptz, boolean, jsonb, text[], int, uuid, jsonb) is
  'L20-04 (20261215_50, was ق٢٦-٦ 20261209_70): an AI run from the ind-ai fair-use allowance (5 questions on quick-answer + 2 works on simple-contract a Riyadh calendar month, platform_settings.ind_ai_fair_use). Under a per-kind lock and ai_start_run''s lock: duplicate key → ai_start_run''s duplicate; points_enforcement off or exempt → a plain run, nothing counted; no active ind-ai plan or a tool not counted → P0001 plan_allowance_not_eligible; the month''s allowance used → P0001 plan_allowance_used; else ai_start_run at price 0 and one ai_plan_allowance_uses row. Service role only.';

-- ── 4. verify ────────────────────────────────────────────────────────────────
do $verify$
declare
  v_def text := pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)'));
begin
  if not coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                     from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.ai_plan_allowance_status(uuid)')), false) then
    raise exception 'l20_ind_ai_fair_use_5 verify: ai_plan_allowance_status is not SECURITY DEFINER with an empty search_path';
  end if;
  if has_function_privilege('anon', 'public.ai_plan_allowance_status(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.ai_plan_allowance_status(uuid)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.ai_plan_allowance_status(uuid)', 'EXECUTE') then
    raise exception 'l20_ind_ai_fair_use_5 verify: ai_plan_allowance_status must be service_role only';
  end if;
  if position('v_q      int := 5;' in v_def) = 0
     or position('Asia/Riyadh' in v_def) = 0
     or position('r.status <> ''failed''' in v_def) = 0
     or position('least(1000, greatest(0,' in v_def) = 0 then
    raise exception 'l20_ind_ai_fair_use_5 verify: ai_plan_allowance_status lost its default 5, the Riyadh month, the failed-run rule or the clamp';
  end if;
  if not exists (select 1 from public.platform_settings where key = 'ind_ai_fair_use') then
    raise exception 'l20_ind_ai_fair_use_5 verify: the ind_ai_fair_use setting is missing';
  end if;
  raise notice 'l20_ind_ai_fair_use_5 verify: OK (ind-ai fair use: default 5 questions + 2 works a Riyadh month; setting %)',
    (select value::text from public.platform_settings where key = 'ind_ai_fair_use');
end
$verify$;

notify pgrst, 'reload schema';

commit;

select 'l20 ind-ai fair use 5 questions (20261215_50): ai_plan_allowance_status default 5 + ind_ai_fair_use 30 → 5' as migration, true as ok;
