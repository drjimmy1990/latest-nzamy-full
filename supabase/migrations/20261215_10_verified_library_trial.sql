-- =============================================================================
-- Migration: 20261215_10_verified_library_trial.sql   (verify id: l20_library_trial)
-- =============================================================================
-- PURPOSE (owner package 28 Nov 2026 — LAWYER30 spec v3.4, README, file 01
-- §2 and L20-02, decision ٢٤٥; batch l20 «campaign»)
--
--   1. lib-m1 — the monthly library pass (1,199 SAR before VAT, 30 days,
--      billed once). library_access_grants.plan_ref accepts 'lib-m1' (a paid
--      lib-m1 order is granted through library_grant_access like lib-q1), and
--      the source 'campaign_trial' (the LAWYER30 free month). The stored
--      platform_settings.library_plan_points gains "lib-m1": 25 when it does
--      not name lib-m1 yet (an admin's other values are kept).
--
--   2. L20-02 / ٢٤٥: platform_settings.library_min_points_to_browse =
--      {"points": 0}. Reading the library no longer depends on any points
--      balance (the app ignores the setting since this batch too; the value
--      0 also switches off the l19 admin-grant top-up,
--      library_grant_points_topup → 'gate_off'). The library assistant still
--      stops below its 5-point price (unchanged).
--
--   3. The LAWYER30 campaign (spec §4, rewritten to this schema):
--        public.verified_library_trial_campaign   one row per campaign; the
--          coupon code lives HERE, never in code (couponCodeLiterals.test.ts).
--          Seeded CLOSED: slug 'library_30d_launch_v3', code 'LAWYER30',
--          lib-m1, 30 days, fallback_ai_points 25, is_active = false and
--          ends_at = starts_at. The package names no closing date for the
--          countdown, so the operator opens it with ONE statement and the
--          owner's date (the report gives it). Never re-opened by a re-run.
--        public.library_trial_coupon_redemptions  one row per (user,
--          campaign) — UNIQUE, so a lawyer redeems a campaign once.
--        public.library_engagement_events         the PQL event log (spec
--          §4.3). Written by the server only.
--        public.library_trial_followups           one row per (redemption,
--          step) of the day 0 / 8 / 23 / 28 follow-ups (the cron's idempotency;
--          day 5 waits for the PQL weights).
--      All four: RLS on, no policy, no anon / authenticated grant — the
--      server reads and writes them with the service role.
--
--   4. public.redeem_verified_lawyer_trial_coupon(p_user_id, p_coupon,
--      p_utm_source, p_utm_campaign, p_ctwa_clid) → jsonb. SECURITY DEFINER,
--      search_path '', service role only (it takes a user id). Under a
--      per-user advisory lock and the campaign row's lock:
--        campaign_closed_or_invalid_coupon  (spec §4's name; the coupons
--                                builder's code box reads it) with reason
--                                'invalid' (no campaign has this code) or
--                                'closed' (inactive, not started, past ends_at);
--        not_advocate_lawyer     not a `lawyer` account, or a lawyer whose
--                                practice_kind is not 'advocate' (Article 18
--                                of the Law of Practice) — answers user_type
--                                and practice_kind so the page links
--                                /pricing?tab=<role>;
--        license_verification_required   a practising lawyer whose licence is
--                                not verified (answers verification_status);
--        already_redeemed        this campaign was redeemed by this user;
--        campaign_full           max_redemptions reached;
--        library_active          a library grant of any kind runs now (a
--                                paying or founder subscriber, a running
--                                trial): the free month is for lawyers
--                                without a library;
--        ok                      the library pass through
--                                public.library_grant_access(user, 'lib-m1',
--                                'campaign_trial', trial_days, …) and, ONLY
--                                when fewer than 5 of the account's welcome
--                                questions are left (spec option 1: the new
--                                lawyer keeps his 10 welcome questions, no
--                                double grant), fallback_ai_points (25) as one
--                                library_agent 'grant' lot expiring with the
--                                pass (credit_wallet_points). Nothing is paid,
--                                no card, no auto-renewal.
--      The welcome questions left = the setting free_questions_by_account_type
--      for the lawyer (no row → 10, the same default as
--      ai_free_question_status) minus his free runs that did not fail (the
--      same count). The e-mail / library-open conditions of
--      ai_free_question_status are left out on purpose: they are about using
--      a question now, not about how many the account was given.
--
-- HOW TO RUN:
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261215_10_verified_library_trial.sql
--   Expect: NOTICE  20261215_10: library_plan_points … / library_min_points_to_browse …
--           NOTICE  l20_library_trial verify: OK …  and a row with `t`.
--   Rows changed: platform_settings — at most 2 rows (library_plan_points
--   gains lib-m1 if missing; library_min_points_to_browse set to 0); one new
--   campaign row (closed) the first time; 0 on a re-run.
--
-- RUN ORDER: BEFORE THE DEPLOY. The new code sells lib-m1: without the
-- plan_ref change a paid lib-m1 order would be charged and then fail to
-- grant. The old code never writes lib-m1 or campaign_trial and ignores the
-- new tables. Safe to run any number of times.
--
-- OPEN THE CAMPAIGN (operator, after the owner gives the closing moment):
--   update public.verified_library_trial_campaign
--      set is_active = true, starts_at = now(),
--          ends_at = '<YYYY-MM-DD> 23:59:59+03'
--    where slug = 'library_30d_launch_v3';
--
-- ROLLBACK:
--   drop function if exists public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text);
--   drop table if exists public.library_trial_followups, public.library_engagement_events,
--     public.library_trial_coupon_redemptions, public.verified_library_trial_campaign;
--   (the plan_ref / source CHECKs and the two settings may stay: they only
--   widen what is allowed / switch the read gate off.)
--   notify pgrst, 'reload schema';
-- =============================================================================

begin;
set local lock_timeout = '10s';

do $pre$
begin
  if to_regclass('public.library_access_grants') is null
     or to_regprocedure('public.library_grant_access(uuid, text, text, integer, uuid, uuid, text, text)') is null then
    raise exception '20261215_10: run 20261019_10_library_access_grants.sql and 20261030_65_library_grant_admin.sql first';
  end if;
  if to_regclass('public.points_lots') is null
     or to_regprocedure('public.credit_wallet_points(uuid, integer, text, timestamp with time zone, uuid, text, text)') is null then
    raise exception '20261215_10: run 20261022_20_points_lots.sql and 20261127_40_points_wallets.sql first';
  end if;
  if to_regclass('public.platform_settings') is null or to_regclass('public.profiles') is null
     or to_regclass('public.lawyer_profiles') is null then
    raise exception '20261215_10: public.platform_settings / public.profiles / public.lawyer_profiles are missing';
  end if;
end
$pre$;

-- ── 1. lib-m1 and campaign_trial on library_access_grants ────────────────────
do $chk$
declare
  def text;
begin
  select pg_catalog.pg_get_constraintdef(c.oid) into def from pg_catalog.pg_constraint c
   where c.conrelid = 'public.library_access_grants'::regclass and c.conname = 'library_access_grants_plan_ref_check';
  if def is null or pg_catalog.strpos(def, '''lib-m1''') = 0 then
    alter table public.library_access_grants drop constraint if exists library_access_grants_plan_ref_check;
    alter table public.library_access_grants add constraint library_access_grants_plan_ref_check
      check (plan_ref in ('lib-m1','lib-q1','lib-q2','lib-annual','lib-invite','lib-trial','lib-founder','lib-admin'));
    raise notice '20261215_10: library_access_grants.plan_ref now accepts lib-m1';
  end if;

  select pg_catalog.pg_get_constraintdef(c.oid) into def from pg_catalog.pg_constraint c
   where c.conrelid = 'public.library_access_grants'::regclass and c.conname = 'library_access_grants_source_check';
  if def is null or pg_catalog.strpos(def, '''campaign_trial''') = 0 then
    alter table public.library_access_grants drop constraint if exists library_access_grants_source_check;
    alter table public.library_access_grants add constraint library_access_grants_source_check
      check (source in ('request','invite_code','colleague_invite','founder_campaign','admin','purchase','campaign_trial'));
    raise notice '20261215_10: library_access_grants.source now accepts campaign_trial';
  end if;
end
$chk$;

-- ── 2. the two settings ──────────────────────────────────────────────────────
do $set$
declare
  n int;
begin
  update public.platform_settings
     set value = value || '{"lib-m1": 25}'::jsonb
   where key = 'library_plan_points'
     and jsonb_typeof(value) = 'object'
     and not (value ? 'lib-m1');
  get diagnostics n = row_count;
  raise notice '20261215_10: library_plan_points gained lib-m1 = 25 on % row(s) (0 = already named, or no row: the code default is 25)', n;

  insert into public.platform_settings (key, value, description)
  values ('library_min_points_to_browse', '{"points": 0}'::jsonb,
          'L20-02 / owner ٢٤٥ (20261215_10): 0 — reading the library needs no points balance. The app no longer reads this setting; kept at 0 so the l19 admin-grant top-up (library_grant_points_topup) stays off.')
  on conflict (key) do update
     set value = excluded.value, description = excluded.description
   where public.platform_settings.value is distinct from excluded.value;
  get diagnostics n = row_count;
  raise notice '20261215_10: library_min_points_to_browse set to 0 on % row(s) (0 = already 0)', n;
end
$set$;

-- ── 3. the campaign tables ───────────────────────────────────────────────────
create table if not exists public.verified_library_trial_campaign (
  id                 uuid primary key default gen_random_uuid(),
  slug               text not null unique
                     constraint verified_library_trial_campaign_slug_check check (slug ~ '^[a-z0-9][a-z0-9_-]{2,63}$'),
  coupon_code        text not null unique
                     constraint verified_library_trial_campaign_code_check check (coupon_code ~ '^[A-Z0-9_-]{2,32}$'),
  plan_ref           text not null default 'lib-m1'
                     constraint verified_library_trial_campaign_plan_check check (plan_ref = 'lib-m1'),
  trial_days         integer not null default 30
                     constraint verified_library_trial_campaign_days_check check (trial_days between 1 and 90),
  fallback_ai_points integer not null default 25
                     constraint verified_library_trial_campaign_points_check check (fallback_ai_points between 0 and 1000),
  starts_at          timestamptz not null default now(),
  ends_at            timestamptz not null,
  max_redemptions    integer null
                     constraint verified_library_trial_campaign_max_check check (max_redemptions is null or max_redemptions > 0),
  is_active          boolean not null default false,
  created_at         timestamptz not null default now(),
  constraint verified_library_trial_campaign_window_check check (ends_at >= starts_at)
);

comment on table public.verified_library_trial_campaign is
  'LAWYER30 (20261215_10, spec v3.4 §4): one row per free-month library campaign for verified practising lawyers — its code (upper-case, never in app code), plan (lib-m1), length, fallback points for a lawyer whose welcome questions are used, window (the countdown reads ends_at) and cap. Server only.';

insert into public.verified_library_trial_campaign (slug, coupon_code, plan_ref, trial_days, fallback_ai_points, starts_at, ends_at, is_active)
select 'library_30d_launch_v3', 'LAWYER30', 'lib-m1', 30, 25, t, t, false
  from (select now() as t) s
on conflict (slug) do nothing;

create table if not exists public.library_trial_coupon_redemptions (
  id                    uuid primary key default gen_random_uuid(),
  campaign_id           uuid not null references public.verified_library_trial_campaign(id) on delete restrict,
  user_id               uuid not null references auth.users(id) on delete cascade,
  coupon_code           text not null,
  grant_id              uuid null references public.library_access_grants(id) on delete set null,
  points_lot_id         uuid null references public.points_lots(id) on delete set null,
  fallback_points       integer not null default 0 constraint library_trial_coupon_redemptions_points_check check (fallback_points >= 0),
  free_questions_left   integer not null default 0,
  granted_starts_at     timestamptz not null,
  granted_ends_at       timestamptz not null,
  utm_source            text null constraint library_trial_coupon_redemptions_utm_source_check check (utm_source is null or length(utm_source) <= 100),
  utm_campaign          text null constraint library_trial_coupon_redemptions_utm_campaign_check check (utm_campaign is null or length(utm_campaign) <= 100),
  ctwa_clid             text null constraint library_trial_coupon_redemptions_ctwa_check check (ctwa_clid is null or length(ctwa_clid) <= 200),
  followups_stopped_at  timestamptz null,
  redeemed_at           timestamptz not null default now(),
  constraint library_trial_coupon_redemptions_once unique (user_id, campaign_id)
);

create index if not exists library_trial_coupon_redemptions_ends_idx
  on public.library_trial_coupon_redemptions (granted_ends_at);

comment on table public.library_trial_coupon_redemptions is
  'LAWYER30 (20261215_10): one row per (user, campaign) redemption — the library pass it opened, the fallback points lot (if any), the attribution (utm / ctwa), and followups_stopped_at («إيقاف العروض»: the cron sends nothing more). Written only by redeem_verified_lawyer_trial_coupon. Server only.';

create table if not exists public.library_engagement_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  event_type  text not null constraint library_engagement_events_type_check check (event_type in (
                'active_days', 'ai_question', 'xref_click', 'law_read', 'save_note_fav', 'locked_tool_click')),
  entity_ref  text null constraint library_engagement_events_ref_check check (entity_ref is null or length(entity_ref) <= 200),
  event_date  date not null default (timezone('Asia/Riyadh', now()))::date,
  created_at  timestamptz not null default now()
);

create index if not exists idx_lee_user_date on public.library_engagement_events (user_id, event_date);

comment on table public.library_engagement_events is
  'LAWYER30 PQL event log (20261215_10, spec v3.4 §4.3). The score weights are not defined by the owner yet, so nothing computes a score from it. Server only.';

create table if not exists public.library_trial_followups (
  redemption_id  uuid not null references public.library_trial_coupon_redemptions(id) on delete cascade,
  step           text not null constraint library_trial_followups_step_check check (step in ('day0', 'day5', 'day8', 'day23', 'day28')),
  user_id        uuid not null references auth.users(id) on delete cascade,
  sent_at        timestamptz not null default now(),
  primary key (redemption_id, step)
);

comment on table public.library_trial_followups is
  'LAWYER30 follow-ups (20261215_10, spec v3.4 §5): one row per (redemption, step) the cron has sent, so a re-run sends nothing twice. Server only.';

do $rls$
declare
  t text;
begin
  foreach t in array array['public.verified_library_trial_campaign', 'public.library_trial_coupon_redemptions',
                           'public.library_engagement_events', 'public.library_trial_followups'] loop
    execute format('alter table %s enable row level security', t);
    execute format('revoke all on %s from anon, authenticated, public', t);
    execute format('grant all on %s to service_role', t);
  end loop;
end
$rls$;

-- ── 4. the redemption ────────────────────────────────────────────────────────
create or replace function public.redeem_verified_lawyer_trial_coupon(
  p_user_id      uuid,
  p_coupon       text,
  p_utm_source   text default null,
  p_utm_campaign text default null,
  p_ctwa_clid    text default null
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_code    text := upper(btrim(coalesce(p_coupon, '')));
  v_camp    public.verified_library_trial_campaign%rowtype;
  v_type    text;
  v_kind    text;
  v_status  text;
  v_lp      boolean;
  v_count   int;
  v_set     jsonb;
  v_allow   int;
  v_used    int := 0;
  v_left    int;
  v_grant   jsonb;
  v_grant_id uuid;
  v_start   timestamptz;
  v_end     timestamptz;
  v_points  int := 0;
  v_lot     uuid;
  v_id      uuid := gen_random_uuid();
begin
  if p_user_id is null then
    raise exception 'redeem_verified_lawyer_trial_coupon: p_user_id is required' using errcode = '22023';
  end if;
  if v_code !~ '^[A-Z0-9_-]{2,32}$' then
    return jsonb_build_object('ok', false, 'error', 'campaign_closed_or_invalid_coupon', 'reason', 'invalid');
  end if;

  -- one redemption at a time per user (two tabs), then the campaign row
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('library_trial:' || p_user_id::text, 0));

  select c.* into v_camp
    from public.verified_library_trial_campaign c
   where c.coupon_code = v_code
     for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'campaign_closed_or_invalid_coupon', 'reason', 'invalid');
  end if;
  if not v_camp.is_active or now() < v_camp.starts_at or now() >= v_camp.ends_at then
    return jsonb_build_object('ok', false, 'error', 'campaign_closed_or_invalid_coupon', 'reason', 'closed', 'ends_at', v_camp.ends_at);
  end if;

  -- Article 18: a practising (advocate) lawyer only — never a consultant,
  -- an individual, a firm, a company, a government body or an NGO
  select pr.user_type into v_type from public.profiles pr where pr.id = p_user_id;
  select true, lp.practice_kind, lp.verification_status into v_lp, v_kind, v_status
    from public.lawyer_profiles lp where lp.user_id = p_user_id;
  if v_type is distinct from 'lawyer' or coalesce(v_kind, 'advocate') <> 'advocate' then
    return jsonb_build_object('ok', false, 'error', 'not_advocate_lawyer',
                              'user_type', v_type, 'practice_kind', v_kind);
  end if;
  if v_lp is null or v_status is distinct from 'verified' then
    return jsonb_build_object('ok', false, 'error', 'license_verification_required',
                              'verification_status', coalesce(v_status, 'none'));
  end if;

  if exists (select 1 from public.library_trial_coupon_redemptions r
              where r.user_id = p_user_id and r.campaign_id = v_camp.id) then
    return jsonb_build_object('ok', false, 'error', 'already_redeemed');
  end if;
  if v_camp.max_redemptions is not null then
    select count(*) into v_count from public.library_trial_coupon_redemptions r where r.campaign_id = v_camp.id;
    if v_count >= v_camp.max_redemptions then
      return jsonb_build_object('ok', false, 'error', 'campaign_full');
    end if;
  end if;
  if exists (select 1 from public.library_access_grants g
              where g.user_id = p_user_id and g.ends_at > now() and g.revoked_at is null) then
    return jsonb_build_object('ok', false, 'error', 'library_active');
  end if;

  -- the pass: library_grant_access (per-user grant lock, stacking rule)
  v_grant := public.library_grant_access(p_user_id, v_camp.plan_ref, 'campaign_trial', v_camp.trial_days,
                                         null, null, 'library trial ' || v_camp.slug, null);
  v_grant_id := (v_grant ->> 'id')::uuid;
  v_start    := (v_grant ->> 'starts_at')::timestamptz;
  v_end      := (v_grant ->> 'ends_at')::timestamptz;

  -- the welcome questions left (spec option 1: no double grant)
  select ps.value into v_set from public.platform_settings ps where ps.key = 'free_questions_by_account_type';
  v_allow := case
    when v_set is null then 10
    when jsonb_typeof(v_set -> 'lawyer') = 'number' then greatest(0, floor((v_set ->> 'lawyer')::numeric))::int
    else 0 end;
  if to_regclass('public.ai_free_question_uses') is not null and to_regclass('public.ai_runs') is not null then
    select count(*)::int into v_used
      from public.ai_free_question_uses u
      join public.ai_runs r on r.id = u.run_id
     where u.user_id = p_user_id and r.status <> 'failed';
  end if;
  v_left := greatest(0, v_allow - v_used);

  if v_left < 5 and v_camp.fallback_ai_points > 0 then
    v_points := v_camp.fallback_ai_points;
    v_lot := public.credit_wallet_points(p_user_id, v_points, 'grant', v_end, null,
                                         'library_trial:' || v_id::text, 'library_agent');
  end if;

  insert into public.library_trial_coupon_redemptions (
    id, campaign_id, user_id, coupon_code, grant_id, points_lot_id, fallback_points, free_questions_left,
    granted_starts_at, granted_ends_at, utm_source, utm_campaign, ctwa_clid)
  values (
    v_id, v_camp.id, p_user_id, v_camp.coupon_code, v_grant_id, v_lot, v_points, v_left,
    v_start, v_end, left(nullif(btrim(p_utm_source), ''), 100), left(nullif(btrim(p_utm_campaign), ''), 100),
    left(nullif(btrim(p_ctwa_clid), ''), 200));

  return jsonb_build_object(
    'ok', true,
    'redemption_id', v_id,
    'grant_id', v_grant_id,
    'campaign', v_camp.slug,
    'coupon_code', v_camp.coupon_code,
    'plan_ref', v_camp.plan_ref,
    'trial_days', v_camp.trial_days,
    'starts_at', v_start,
    'ends_at', v_end,
    'free_questions_left', v_left,
    'fallback_points', v_points,
    'auto_renew', false);
end;
$$;

comment on function public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text) is
  'LAWYER30 (20261215_10, spec v3.4 §4): the free library month for a verified practising lawyer — campaign window and cap, Article 18 (lawyer + practice_kind advocate), verified licence, once per (user, campaign), no running library grant; then library_grant_access(lib-m1, campaign_trial, trial_days) and, only when fewer than 5 welcome questions are left, fallback_ai_points as a library_agent lot ending with the pass. Answers {ok, error | redemption_id, grant_id, starts_at, ends_at, fallback_points, …}. Service role only.';

revoke all on function public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text) to service_role;

-- ── verify ───────────────────────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  fn constant text := 'public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)';
  t text;
  def text;
begin
  select pg_catalog.pg_get_constraintdef(c.oid) into def from pg_catalog.pg_constraint c
   where c.conrelid = 'public.library_access_grants'::regclass and c.conname = 'library_access_grants_plan_ref_check';
  if coalesce(pg_catalog.strpos(def, '''lib-m1'''), 0) = 0 or coalesce(pg_catalog.strpos(def, '''lib-founder'''), 0) = 0 then
    missing := missing || ' plan_ref CHECK lacks lib-m1 (or lost an older ref);';
  end if;
  select pg_catalog.pg_get_constraintdef(c.oid) into def from pg_catalog.pg_constraint c
   where c.conrelid = 'public.library_access_grants'::regclass and c.conname = 'library_access_grants_source_check';
  if coalesce(pg_catalog.strpos(def, '''campaign_trial'''), 0) = 0 or coalesce(pg_catalog.strpos(def, '''purchase'''), 0) = 0 then
    missing := missing || ' source CHECK lacks campaign_trial (or lost purchase);';
  end if;
  if not coalesce((select (ps.value -> 'points') = '0'::jsonb from public.platform_settings ps
                    where ps.key = 'library_min_points_to_browse'), false) then
    missing := missing || ' library_min_points_to_browse is not {"points": 0};';
  end if;
  foreach t in array array['public.verified_library_trial_campaign', 'public.library_trial_coupon_redemptions',
                           'public.library_engagement_events', 'public.library_trial_followups'] loop
    if to_regclass(t) is null then
      missing := missing || format(' %s is missing;', t);
    elsif not coalesce((select relrowsecurity from pg_catalog.pg_class where oid = to_regclass(t)), false) then
      missing := missing || format(' %s has RLS off;', t);
    elsif has_table_privilege('anon', t, 'SELECT') or has_table_privilege('authenticated', t, 'SELECT')
       or has_table_privilege('authenticated', t, 'INSERT') then
      missing := missing || format(' %s is open to anon / authenticated;', t);
    end if;
  end loop;
  if not exists (select 1 from public.verified_library_trial_campaign where slug = 'library_30d_launch_v3') then
    missing := missing || ' the library_30d_launch_v3 campaign row is missing;';
  end if;
  if to_regprocedure(fn) is null then
    missing := missing || format(' %s is missing;', fn);
  else
    if not coalesce((select prosecdef and proconfig @> array['search_path=""'] from pg_catalog.pg_proc
                      where oid = to_regprocedure(fn)), false) then
      missing := missing || ' redeem_verified_lawyer_trial_coupon is not SECURITY DEFINER with search_path = '''';';
    end if;
    if has_function_privilege('anon', fn, 'EXECUTE') or has_function_privilege('authenticated', fn, 'EXECUTE') then
      missing := missing || ' redeem_verified_lawyer_trial_coupon is callable by anon / authenticated;';
    end if;
    def := pg_catalog.pg_get_functiondef(to_regprocedure(fn));
    if pg_catalog.strpos(def, 'library_grant_access') = 0 or pg_catalog.strpos(def, 'for update') = 0
       or pg_catalog.strpos(def, '''advocate''') = 0 or pg_catalog.strpos(def, 'v_left < 5') = 0 then
      missing := missing || ' redeem_verified_lawyer_trial_coupon lost its grant call, row lock, advocate rule or the 5-question fallback rule;';
    end if;
  end if;
  if missing <> '' then
    raise exception 'l20_library_trial verify:%', missing;
  end if;
  raise notice 'l20_library_trial verify: OK — lib-m1 + campaign_trial allowed, read gate 0, 4 server-only campaign tables, redeem_verified_lawyer_trial_coupon (definer, service role only)';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261215_10 LAWYER30 library trial + lib-m1 + read gate 0 (L20-02)' as migration,
       to_regprocedure('public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)') is not null
       and to_regclass('public.library_trial_coupon_redemptions') is not null
       and not has_function_privilege('anon', 'public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)', 'EXECUTE')
       as ok, true;
