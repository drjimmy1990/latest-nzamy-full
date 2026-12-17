-- =============================================================================
-- Migration: 20270117_10_smart_plan_yearly_quota.sql   (verify id: r29_smart_plan_yearly)
-- =============================================================================
-- PURPOSE (release 29, track B; owner package v9, 16 Dec 2026: OWN16-09,
-- decision 12 and file 08 §٤ — they replace L20-04's 5 questions + 2 contracts
-- a calendar month, and Q88a's «no bonus» default)
--
--   1. The individual's smart plan `ind-ai` (365 SAR a year) includes, per
--      SUBSCRIPTION YEAR, with no carry-over:
--        * 60 questions — «المجيب القانوني السريع» (registry tool quick-answer);
--        * 5 works      — «صائغ العقود المبسّط» (simple-contract).
--      Past them, the normal price in points.
--
--      public.ai_plan_allowance_window(user) (new) answers the one window the
--      uses are counted in, from the user's active, unexpired ind-ai row (the
--      same rows as ind_ai_plan_active):
--        * the row = the latest one that has started; when every active row
--          starts in the future (an EARLY RENEWAL: grant_plan_subscription
--          cancels the running row and starts the new one at its end), that
--          row. Two active rows therefore give one window, never two;
--        * anchor = current_period_start, else started_at, else created_at,
--          read as a Riyadh clock;
--        * window = [anchor + n years, anchor + (n+1) years) holding now(). So a
--          one-year period is its own window; a longer or open-ended one gives
--          the allowance once per subscription year; a future anchor gives
--          n = -1, the year still running (its uses keep counting).
--        * no active row → no row.
--      public.ai_plan_allowance_status(user) is re-created from its LATEST body
--      (20261215_50): same name, same columns (the old code reads it unchanged),
--      the default 5 / 2 → 60 / 5, the month → that window, and it reads
--      questions_per_year / works_per_year. `month_start` keeps its name and now
--      holds the window's first day (null without a plan). The failed-run rule
--      and the 0..1000 clamp are kept word for word.
--      public.ai_start_plan_allowance_run is NOT re-created: it takes its counts
--      from ai_plan_allowance_status under its own locks, so the lock, the
--      run-id key and the give-back rule are untouched. Its comment is refreshed.
--   2. platform_settings 'ind_ai_fair_use': questions_per_year 60 and
--      works_per_year 5 are added when missing (a later value is kept) and the
--      two month keys, which nothing reads any more, are removed.
--   3. platform_settings 'topup_bonus_pct' (decision 12, file 08): 100 → 0 %,
--      250 → 20 %, 500 → 40 %, 1,000 and above → 50 % (the owner's 60 / 70 / 80 %
--      wait for a measured cost). Written only when the row is missing or every
--      value in it is still 0; an admin's number is never overwritten.
--   4. platform_settings 'annual_topup_discount_pct' (new; decision 12 /
--      OWN16-20/25): {"ind-ai": {"topup-100": 5, "topup-250": 15}} — the percent
--      off a pack's price (before VAT) for a subscriber paying yearly, by the plan
--      he holds. Insert only. No lawyer or firm plan is in it: the owner gave no
--      percentages for them.
--
-- WHO CAN DO WHAT — both functions: SECURITY DEFINER, search_path '', EXECUTE for
--   service_role only. No table, policy or other function is changed.
--
-- HOW TO RUN (file on the server at its repo path):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20270117_10_smart_plan_yearly_quota.sql
--   Expect: NOTICE  r29_smart_plan_yearly verify: OK …  and a row with `t`.
--
-- RUN ORDER: after 20261215_50 and 20261202_10. BEFORE THE DEPLOY.
--   Run first, the old code keeps working: it reads the same function and
--   columns, gives the larger allowance while its card still says 5 a month, and
--   already credits whatever topup_bonus_pct holds (its checkout shows it). It
--   ignores annual_topup_discount_pct. Deployed first, the new card would say 60 a
--   year while the server stopped at 5 a month.
--   Idempotent: safe to run again. Do NOT re-run 20261209_70 or 20261215_50 after
--   it: they would put the calendar month back.
--
-- ROLLBACK (one transaction; then re-run 20261215_50, which re-creates the
-- month-based ai_plan_allowance_status with its 5 / 2 default):
--   update public.platform_settings
--      set value = (value - 'questions_per_year' - 'works_per_year') || '{"questions_per_month": 5, "works_per_month": 2}'::jsonb
--    where key = 'ind_ai_fair_use';
--   update public.platform_settings
--      set value = '{"topup-100": 0, "topup-250": 0, "topup-500": 0, "topup-1000": 0, "topup-2500": 0, "topup-5000": 0, "topup-10000": 0}'::jsonb
--    where key = 'topup_bonus_pct';
--   delete from public.platform_settings where key = 'annual_topup_discount_pct';
--   and, after 20261215_50 has run:
--   drop function if exists public.ai_plan_allowance_window(uuid);
--   (Orders already paid keep what they froze: their points and discount do not change.)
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
    raise exception '20270117_10: run 20261209_70_ind_ai_fair_use.sql and 20261215_50 first';
  end if;
end $$;

-- ── 1. the subscription year ─────────────────────────────────────────────────
create or replace function public.ai_plan_allowance_window(p_user uuid)
returns table (window_from timestamptz, window_to timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  with picked as (
    select coalesce(s.current_period_start, s.started_at, s.created_at) as starts
      from public.subscriptions s
     where s.user_id = p_user
       and s.status = 'active'
       and s.plan_id = 'ind-ai'
       and (s.current_period_end is null or s.current_period_end > pg_catalog.now())
     order by (coalesce(s.current_period_start, s.started_at, s.created_at) <= pg_catalog.now()) desc nulls last,
              case when coalesce(s.current_period_start, s.started_at, s.created_at) <= pg_catalog.now()
                   then coalesce(s.current_period_start, s.started_at, s.created_at) end desc nulls last,
              coalesce(s.current_period_start, s.started_at, s.created_at) asc,
              s.id
     limit 1
  ), clock as (
    -- no date at all on the row (the columns are NOT NULL today): this calendar
    -- year, never an empty window that would count nothing.
    select coalesce(p.starts at time zone 'Asia/Riyadh',
                    pg_catalog.date_trunc('year', pg_catalog.now() at time zone 'Asia/Riyadh')) as anchor,
           pg_catalog.now() at time zone 'Asia/Riyadh' as today
      from picked p
  ), years as (
    select c.anchor, c.today,
           (extract(year from c.today) - extract(year from c.anchor))::int as n
      from clock c
  ), floored as (
    select y.anchor,
           case when y.anchor + pg_catalog.make_interval(years => y.n) > y.today then y.n - 1 else y.n end as n
      from years y
  )
  select (f.anchor + pg_catalog.make_interval(years => f.n)) at time zone 'Asia/Riyadh',
         (f.anchor + pg_catalog.make_interval(years => f.n + 1)) at time zone 'Asia/Riyadh'
    from floored f;
$$;

comment on function public.ai_plan_allowance_window(uuid) is
  'r29 (20270117_10, owner v9 OWN16-09): the subscription year p_user''s ind-ai fair use is counted in — [anchor + n years, anchor + (n+1) years) holding now(), by a Riyadh clock, anchored on the active unexpired ind-ai row''s current_period_start (the latest started row; an early renewal that has not started yet counts the year still running). No active row → no row. Service role only.';

revoke all on function public.ai_plan_allowance_window(uuid) from public, anon, authenticated;
grant execute on function public.ai_plan_allowance_window(uuid) to service_role;

-- ── 2. the status: 60 / 5 in that window ─────────────────────────────────────
create or replace function public.ai_plan_allowance_status(p_user uuid)
returns table (plan_active boolean, questions_limit int, questions_used int, works_limit int, works_used int, month_start date)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_set    jsonb;
  v_q      int := 60;
  v_w      int := 5;
  v_from   timestamptz;
  v_to     timestamptz;
begin
  if p_user is null then
    raise exception 'ai_plan_allowance_status: p_user is required' using errcode = '22023';
  end if;
  select ps.value into v_set from public.platform_settings ps where ps.key = 'ind_ai_fair_use';
  -- A missing or malformed number keeps the owner's default (never 0).
  -- l19 review N6: clamped to 0..1000 BEFORE the int cast, so a typo such as
  -- 1e12 neither overflows (every subscriber's status call failing → every run
  -- refused) nor makes the allowance unlimited.
  if jsonb_typeof(v_set -> 'questions_per_year') = 'number' then
    v_q := least(1000, greatest(0, floor((v_set ->> 'questions_per_year')::numeric)))::int;
  end if;
  if jsonb_typeof(v_set -> 'works_per_year') = 'number' then
    v_w := least(1000, greatest(0, floor((v_set ->> 'works_per_year')::numeric)))::int;
  end if;
  select w.window_from, w.window_to into v_from, v_to from public.ai_plan_allowance_window(p_user) w;
  return query
    select public.ind_ai_plan_active(p_user),
           v_q,
           (select count(*)::int from public.ai_plan_allowance_uses u
              join public.ai_runs r on r.id = u.run_id
             where u.user_id = p_user and u.kind = 'question' and r.status <> 'failed'
               and r.created_at >= v_from and r.created_at < v_to),
           v_w,
           (select count(*)::int from public.ai_plan_allowance_uses u
              join public.ai_runs r on r.id = u.run_id
             where u.user_id = p_user and u.kind = 'work' and r.status <> 'failed'
               and r.created_at >= v_from and r.created_at < v_to),
           (v_from at time zone 'Asia/Riyadh')::date;
end;
$$;

comment on function public.ai_plan_allowance_status(uuid) is
  'r29 (20270117_10, owner v9 OWN16-09; was L20-04 20261215_50): the ind-ai fair use of p_user in his subscription year (ai_plan_allowance_window) — plan_active (ind_ai_plan_active), the limits from platform_settings.ind_ai_fair_use (default 60 questions / 5 works), the uses whose run did not fail and was created in the window, and the window''s first day by Riyadh (column month_start keeps its old name; null without a plan). Service role only.';

revoke all on function public.ai_plan_allowance_status(uuid) from public, anon, authenticated;
grant execute on function public.ai_plan_allowance_status(uuid) to service_role;

-- ── 3. the settings ──────────────────────────────────────────────────────────
do $$
declare
  v_old jsonb;
  v_new jsonb;
  c_fair_desc constant text := 'الاستخدام العادل للباقة الذكية للأفراد (ind-ai): عدد الأسئلة (المجيب القانوني السريع) وعدد العقود (صائغ العقود المبسّط) المشمولة في كل سنة اشتراك، بلا ترحيل — قرار المالك 16 ديسمبر 2026: 60 سؤالاً و5 عقود (20270117_10)';
  c_bonus constant jsonb := '{"topup-100": 0, "topup-250": 20, "topup-500": 40, "topup-1000": 50, "topup-2500": 50, "topup-5000": 50, "topup-10000": 50}';
  c_bonus_desc constant text := 'نسبة النقاط الإضافية لكل حزمة شحن (عدد صحيح 0–100، وصفر = بلا مكافأة) — قرار المالك 16 ديسمبر 2026: 250 = 20٪، 500 = 40٪، 1000 فأكثر = 50٪ (20270117_10)';
begin
  -- 3a. the fair use: the year's keys (a value already there wins), no month keys
  select value into v_old from public.platform_settings where key = 'ind_ai_fair_use';
  if v_old is null then
    insert into public.platform_settings (key, value, description)
      values ('ind_ai_fair_use', '{"questions_per_year": 60, "works_per_year": 5}', c_fair_desc);
  elsif jsonb_typeof(v_old) = 'object' then
    v_new := '{"questions_per_year": 60, "works_per_year": 5}'::jsonb || (v_old - 'questions_per_month' - 'works_per_month');
    if v_new is distinct from v_old then
      update public.platform_settings set value = v_new, description = c_fair_desc where key = 'ind_ai_fair_use';
    end if;
    if (v_old ? 'questions_per_month' and v_old -> 'questions_per_month' is distinct from '5'::jsonb)
       or (v_old ? 'works_per_month' and v_old -> 'works_per_month' is distinct from '2'::jsonb) then
      raise notice 'r29_smart_plan_yearly: ind_ai_fair_use held monthly numbers set by hand (%); they are retired, the year now gives %', v_old, v_new;
    end if;
  else
    raise notice 'r29_smart_plan_yearly: ind_ai_fair_use is not an object (%): left as it is, the function reads 60 / 5', v_old;
  end if;

  -- 3b. the top-up bonus: only a missing row or an all-zero map
  select value into v_old from public.platform_settings where key = 'topup_bonus_pct';
  if v_old is null then
    insert into public.platform_settings (key, value, description) values ('topup_bonus_pct', c_bonus, c_bonus_desc);
  elsif v_old = c_bonus then
    null;
  elsif jsonb_typeof(v_old) = 'object'
        and not exists (select 1 from jsonb_each(case when jsonb_typeof(v_old) = 'object' then v_old else '{}'::jsonb end) e
                         where e.value is distinct from '0'::jsonb) then
    update public.platform_settings set value = c_bonus, description = c_bonus_desc where key = 'topup_bonus_pct';
  else
    raise notice 'r29_smart_plan_yearly: topup_bonus_pct holds % (not the all-zero default): left as set; the owner''s table is %', v_old, c_bonus;
  end if;

  -- 3c. the yearly subscriber's discount on a pack
  insert into public.platform_settings (key, value, description) values
    ('annual_topup_discount_pct', '{"ind-ai": {"topup-100": 5, "topup-250": 15}}',
     'خصم المشترك السنوي على سعر حزمة الشحن قبل الضريبة، بالباقة ثم الحزمة (عدد صحيح 0–100، وما لا يُذكر = بلا خصم) — قرار المالك 16 ديسمبر 2026: مشترك الباقة الذكية 5٪ على 100 و15٪ على 250 (20270117_10)')
  on conflict (key) do nothing;
end $$;

-- ── 4. the other comments (bodies unchanged) ─────────────────────────────────
comment on table public.ai_plan_allowance_uses is
  'r29 (20270117_10, owner v9; was L20-04 20261215_50): one row per AI run started from the ind-ai fair-use allowance (60 questions + 5 works a subscription year, platform_settings.ind_ai_fair_use). Counted by the run''s ai_runs.created_at inside ai_plan_allowance_window; a failed run does not count. Written only by ai_start_plan_allowance_run. Server only.';

comment on function public.ai_start_plan_allowance_run(uuid, text, text, text, int, int, text, timestamptz, boolean, jsonb, text[], int, uuid, jsonb) is
  'r29 (20270117_10, owner v9; body of 20261209_70): an AI run from the ind-ai fair-use allowance (60 questions on quick-answer + 5 works on simple-contract a subscription year, platform_settings.ind_ai_fair_use; counted by ai_plan_allowance_status). Under a per-kind lock and ai_start_run''s lock: duplicate key → ai_start_run''s duplicate; points_enforcement off or exempt → a plain run, nothing counted; no active ind-ai plan or a tool not counted → P0001 plan_allowance_not_eligible; the year''s allowance used → P0001 plan_allowance_used; else ai_start_run at price 0 and one ai_plan_allowance_uses row. Service role only.';

-- ── 5. verify ────────────────────────────────────────────────────────────────
do $verify$
declare
  fn    text;
  v_def text := pg_catalog.pg_get_functiondef(to_regprocedure('public.ai_plan_allowance_status(uuid)'));
begin
  foreach fn in array array['public.ai_plan_allowance_window(uuid)', 'public.ai_plan_allowance_status(uuid)'] loop
    if not coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                       from pg_catalog.pg_proc p where p.oid = to_regprocedure(fn)), false) then
      raise exception 'r29_smart_plan_yearly verify: % is not SECURITY DEFINER with an empty search_path', fn;
    end if;
    if has_function_privilege('anon', fn, 'EXECUTE')
       or has_function_privilege('authenticated', fn, 'EXECUTE')
       or not has_function_privilege('service_role', fn, 'EXECUTE') then
      raise exception 'r29_smart_plan_yearly verify: % must be service_role only', fn;
    end if;
  end loop;
  if position('v_q      int := 60;' in v_def) = 0
     or position('public.ai_plan_allowance_window(p_user)' in v_def) = 0
     or position('r.status <> ''failed''' in v_def) = 0
     or position('least(1000, greatest(0,' in v_def) = 0 then
    raise exception 'r29_smart_plan_yearly verify: ai_plan_allowance_status lost its default 60, the subscription year, the failed-run rule or the clamp';
  end if;
  if (select count(*) from public.platform_settings where key in ('ind_ai_fair_use', 'topup_bonus_pct', 'annual_topup_discount_pct')) <> 3 then
    raise exception 'r29_smart_plan_yearly verify: a setting is missing';
  end if;
  raise notice 'r29_smart_plan_yearly verify: OK (fair use %; bonus %; yearly discount %)',
    (select value::text from public.platform_settings where key = 'ind_ai_fair_use'),
    (select value::text from public.platform_settings where key = 'topup_bonus_pct'),
    (select value::text from public.platform_settings where key = 'annual_topup_discount_pct');
end
$verify$;

notify pgrst, 'reload schema';

commit;

select 'r29 smart plan: 60 questions + 5 contracts a subscription year, the top-up bonus table, the yearly subscriber''s discount (20270117_10)' as migration, true as ok;
