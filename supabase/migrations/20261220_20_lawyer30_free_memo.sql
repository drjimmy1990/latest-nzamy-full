-- =============================================================================
-- Migration: 20261220_20_lawyer30_free_memo.sql   (verify id: l21_free_memo)
-- =============================================================================
-- PURPOSE (owner package v4.5, 1 Dec 2026: file 03 §2–§5, file 00 §2 and
-- TC-10..TC-13; batch l21 «memo»)
--
--   LAWYER30 v4 gives every NON-FOUNDER verified advocate who redeems it ONE
--   free legal memo of any kind, on the founder package's own credit table
--   (public.membership_credits, 20261101_10). The team writes it now (the
--   «manual» path); Sayegh v2 writes it later (the «auto» path) behind the
--   switch platform_settings.sayegh_v2_enabled (seeded false here).
--
--   1. public.membership_credits gains a seat-less row kind:
--        seat_id   NULL allowed (a founder row still needs its seat — CHECK
--                  membership_credits_seat_or_source);
--        source    NULL (a founder seat's row) | 'lawyer30_offer_v4';
--        one 'lawyer30_offer_v4' row per user, ever (partial UNIQUE index).
--      The owner's names map onto the table as: expires_at → ends_at,
--      used = 0 → remaining = total = 1. The kind is 'drafting_work'.
--      ai_start_run_with_credit is NOT changed: it inner-joins an ACTIVE
--      founder seat, so it never spends a seat-less row (the auto path is
--      the sayegh builder's stage D, behind sayegh_v2_enabled).
--
--   2. service_requests_status_check (20260616, its only definition) gains
--      'pending_manual_fulfillment'. Fails closed if the live CHECK names a
--      status this file does not know. The open market
--      (marketplace_open_requests / marketplace_request_in_market) and the
--      test-account sandbox (demo_guard_sandbox_row) list only 'pending' and
--      'pending_assignment', so a free memo never reaches the public market.
--
--   3. public.free_memo_uses — the manual path's use of a credit: one row per
--      service request (UNIQUE request_id), at most one open (not restored)
--      row per credit. public.free_memo_nudges — the day-3 popup's «later» /
--      «لا تذكرني» and the day-3 WhatsApp claim, per credit. Both server only
--      (RLS on, no policy, no anon / authenticated grant).
--
--   4. platform_settings.sayegh_v2_enabled = false (inserted when missing,
--      never overwritten).
--
--   5. public.redeem_verified_lawyer_trial_coupon — re-created from its ONLY
--      body (20261215_10), unchanged, plus ONE block on the ok path, under the
--      same per-user advisory lock: when the lawyer holds no founder seat
--      (reserved / pending_verification / active) and has never had a
--      LAWYER30 credit, insert the credit (drafting_work, 1, now() + 30 days,
--      'lawyer30_offer_v4'). The answer gains free_memo (boolean),
--      free_memo_credit_id and free_memo_reason ('founder' | 'already').
--
--   6. public.free_memo_request_create(p_user, p_request_id, p_kind, p_title,
--      p_description, p_requester, p_metadata) → jsonb. SECURITY DEFINER,
--      service role only. Under a per-user advisory lock and the credit row's
--      lock: a replay of the same request id answers the first result; the
--      switch on AND the sayegh stage D credit run present (a body of
--      ai_start_run_with_credit that names 'lawyer30_offer_v4') → auto_mode,
--      the switch alone changes nothing (l21 fixer, review M3); Article 18 (an
--      advocate lawyer) → not_advocate_lawyer; the licence still verified →
--      else licence_not_verified (l21 fixer, review L5); the kind must be one
--      of the owner's SEVEN kinds (claim, reply, supplementary, closing,
--      appeal, cassation, petition — «الأنواع السبعة»; the rejoinder is a
--      founder kind only) → invalid_kind; no open credit → no_credit
--      (reason none | used | expired). Then ONE transaction: the
--      service_requests row (type ai_draft, receiver ai_workspace, status
--      pending_manual_fulfillment, metadata.campaign_code 'LAWYER30',
--      free_memo, memo_kind, estimated_points from ai_draft_prices), the
--      free_memo_uses row and remaining - 1.
--
--   7. A cancelled free-memo request that was never delivered (not completed,
--      no metadata.deliverable.deliveredAt — a revision puts a delivered
--      order back to in_review, it still counts as delivered) gives
--      its credit back ONCE — trigger trg_90_service_requests_free_memo_restore
--      (the same rule as ai_fail_run for a failed credit run).
--
--   7b. (l21 fixer, review H1) trg_01_service_requests_free_memo_lock: only
--      the team (postgres / service_role / supabase_admin) changes a free-memo
--      row's status; no role moves it into a market status or out of
--      cancelled; a session never inserts a free_memo / pending_manual_
--      fulfillment row. So the credit comes back only after the team's cancel,
--      and the row never reaches the public market.
--
--   8. public.admin_free_memo_usage(p_limit) — the admin memo-usage screen's
--      rows: every LAWYER30 / founder drafting credit, every manual and auto
--      use, and single (paid) drafter works. Service role only.
--
--   9. Backfill: a LAWYER30 redemption made before this file (none expected:
--      the campaign is opened after the deploy by 20261220_11) by a
--      non-founder whose 30 days have not passed gets its credit, ending
--      30 days after the redemption. Prints the rows.
--
-- HOW TO RUN:
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261220_20_lawyer30_free_memo.sql
--   Expect: NOTICE  20261220_20: service_requests_status_check … / backfill … row(s)
--           NOTICE  l21_free_memo verify: OK …   and a row with `t`.
--   Rows changed: platform_settings at most 1 (sayegh_v2_enabled inserted);
--   membership_credits 0 expected (the backfill — printed); 0 on a re-run.
--
-- RUN ORDER: BEFORE THE DEPLOY, and before 20261220_11 (the points builder's
-- campaign opening). The new /ai/draft?use=free-memo route calls
-- free_memo_request_create; the old code ignores the new answer keys, the new
-- status, the new tables and the switch. Safe to run any number of times.
--
-- ROLLBACK (only with the owner's yes; a credit already used stays used):
--   drop trigger if exists trg_90_service_requests_free_memo_restore on public.service_requests;
--   drop trigger if exists trg_01_service_requests_free_memo_lock on public.service_requests;
--   drop function if exists public.guard_free_memo_request_status();
--   drop function if exists public.free_memo_restore_on_cancel();
--   drop function if exists public.free_memo_request_create(uuid, text, text, text, text, jsonb, jsonb);
--   drop function if exists public.admin_free_memo_usage(integer);
--   re-run 20261215_10 (the redeem function without the credit block);
--   drop table if exists public.free_memo_nudges, public.free_memo_uses;
--   delete from public.membership_credits where source = 'lawyer30_offer_v4';
--   (seat_id NULL / source / the status value may stay: they only widen.)
--   notify pgrst, 'reload schema';
-- =============================================================================

begin;
set local lock_timeout = '10s';

do $pre$
begin
  if to_regclass('public.membership_credits') is null or to_regclass('public.founder_seats') is null then
    raise exception '20261220_20: run 20261101_10_founder_membership.sql first';
  end if;
  if to_regclass('public.verified_library_trial_campaign') is null
     or to_regprocedure('public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)') is null then
    raise exception '20261220_20: run 20261215_10_verified_library_trial.sql first';
  end if;
  if to_regclass('public.service_requests') is null or to_regclass('public.platform_settings') is null
     or to_regclass('public.lawyer_profiles') is null or to_regclass('public.profiles') is null then
    raise exception '20261220_20: public.service_requests / platform_settings / lawyer_profiles / profiles are missing';
  end if;
end
$pre$;

-- ── 1. membership_credits: the seat-less LAWYER30 row ────────────────────────
alter table public.membership_credits alter column seat_id drop not null;
alter table public.membership_credits add column if not exists source text null;

do $mc$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.membership_credits'::regclass
                    and conname = 'membership_credits_source_check') then
    alter table public.membership_credits add constraint membership_credits_source_check
      check (source is null or source = 'lawyer30_offer_v4');
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.membership_credits'::regclass
                    and conname = 'membership_credits_seat_or_source') then
    alter table public.membership_credits add constraint membership_credits_seat_or_source
      check (seat_id is not null or coalesce(source, '') = 'lawyer30_offer_v4');
  end if;
end
$mc$;

create unique index if not exists membership_credits_lawyer30_once
  on public.membership_credits (user_id) where source = 'lawyer30_offer_v4';

comment on column public.membership_credits.source is
  '20261220_20 (LAWYER30 v4): NULL = a founder seat''s credit (seat_id set); ''lawyer30_offer_v4'' = the one free memo of a LAWYER30 redemption (no seat, drafting_work, total 1, 30 days). One such row per user, ever.';

-- ── 2. the status ────────────────────────────────────────────────────────────
do $st$
declare
  def   text;
  known constant text[] := array['draft', 'pending', 'pending_payment', 'pending_assignment', 'assigned',
                                 'in_review', 'completed', 'cancelled', 'pending_manual_fulfillment'];
  v     text;
begin
  select pg_catalog.pg_get_constraintdef(c.oid) into def from pg_catalog.pg_constraint c
   where c.conrelid = 'public.service_requests'::regclass and c.conname = 'service_requests_status_check';
  if def is not null then
    for v in select m[1] from pg_catalog.regexp_matches(def, '''([^'']*)''', 'g') m loop
      if not (v = any (known)) then
        raise exception '20261220_20: service_requests_status_check names %, which this file does not know — re-base the list first (%).', v, def;
      end if;
    end loop;
  end if;
  if def is null or pg_catalog.strpos(def, '''pending_manual_fulfillment''') = 0 then
    alter table public.service_requests drop constraint if exists service_requests_status_check;
    alter table public.service_requests add constraint service_requests_status_check
      check (status in ('draft', 'pending', 'pending_payment', 'pending_assignment', 'assigned',
                        'in_review', 'completed', 'cancelled', 'pending_manual_fulfillment'));
    raise notice '20261220_20: service_requests_status_check now accepts pending_manual_fulfillment';
  else
    raise notice '20261220_20: service_requests_status_check already accepts pending_manual_fulfillment';
  end if;
end
$st$;

-- ── 3. the two server-only tables ────────────────────────────────────────────
create table if not exists public.free_memo_uses (
  id                uuid primary key default gen_random_uuid(),
  credit_id         uuid not null references public.membership_credits(id) on delete cascade,
  user_id           uuid not null references auth.users(id) on delete cascade,
  request_id        text not null
                    constraint free_memo_uses_request_key unique
                    references public.service_requests(id) on delete cascade,
  kind              text not null
                    constraint free_memo_uses_kind_check
                    check (kind in ('claim', 'reply', 'rejoinder', 'supplementary', 'closing', 'appeal', 'cassation', 'petition')),
  estimated_points  integer not null default 0 constraint free_memo_uses_points_check check (estimated_points >= 0),
  used_at           timestamptz not null default now(),
  restored_at       timestamptz null
);

create unique index if not exists free_memo_uses_one_open_per_credit
  on public.free_memo_uses (credit_id) where restored_at is null;
create index if not exists free_memo_uses_user_idx on public.free_memo_uses (user_id);

comment on table public.free_memo_uses is
  'LAWYER30 v4 (20261220_20): the free memo written by the team — one row per service request (status pending_manual_fulfillment at birth), at most one open row per credit; restored_at is set once when the request is cancelled before delivery (the credit comes back). Written only by free_memo_request_create / the restore trigger. Server only.';

create table if not exists public.free_memo_nudges (
  credit_id           uuid primary key references public.membership_credits(id) on delete cascade,
  user_id             uuid not null references auth.users(id) on delete cascade,
  popup_dismissed_at  timestamptz null,
  popup_never_at      timestamptz null,
  whatsapp_day3_at    timestamptz null,
  updated_at          timestamptz not null default now()
);

comment on table public.free_memo_nudges is
  'LAWYER30 v4 (20261220_20): per free-memo credit — the day-3 popup''s last «لاحقاً» (shown again 48 h later), «لا تذكرني» (never again), and the day-3 WhatsApp claim (sent once). Server only.';

do $rls$
declare
  t text;
begin
  foreach t in array array['public.free_memo_uses', 'public.free_memo_nudges'] loop
    execute format('alter table %s enable row level security', t);
    execute format('revoke all on %s from anon, authenticated, public', t);
    execute format('grant all on %s to service_role', t);
  end loop;
end
$rls$;

-- ── 4. the switch ────────────────────────────────────────────────────────────
do $set$
declare
  n int;
begin
  insert into public.platform_settings (key, value, description)
  values ('sayegh_v2_enabled', 'false'::jsonb,
          'LAWYER30 v4 (20261220_20): false = the free memo is written by the team (service_requests pending_manual_fulfillment); true = new free memos go through Sayegh v2 (ai_start_run_with_credit + membership_credit_uses — the sayegh builder''s stage D must accept the seat-less lawyer30_offer_v4 credit first).')
  on conflict (key) do nothing;
  get diagnostics n = row_count;
  raise notice '20261220_20: sayegh_v2_enabled inserted on % row(s) (0 = already set; never overwritten)', n;
end
$set$;

-- ── 5. the redemption + the credit ───────────────────────────────────────────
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
  -- 20261220_20 (LAWYER30 v4): the free memo credit
  v_credit  uuid;
  v_memo_reason text;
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

  -- 20261220_20 (LAWYER30 v4, owner file 03 §2.1): ONE free memo of any kind
  -- «لكل محامٍ غير مؤسس ولم يسبق له أخذ المنحة» — none for a founder seat
  -- (reserved / pending_verification / active: his 6 works come with it),
  -- none twice (the partial unique index, also on a later campaign).
  if exists (select 1 from public.founder_seats fs
              where fs.user_id = p_user_id and fs.status in ('reserved', 'pending_verification', 'active')) then
    v_memo_reason := 'founder';
  elsif exists (select 1 from public.membership_credits mc
                 where mc.user_id = p_user_id and mc.source = 'lawyer30_offer_v4') then
    v_memo_reason := 'already';
  else
    insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at, source)
    values (null, p_user_id, 'drafting_work', 1, 1, now() + interval '30 days', 'lawyer30_offer_v4')
    on conflict (user_id) where source = 'lawyer30_offer_v4' do nothing
    returning id into v_credit;
    if v_credit is null then
      v_memo_reason := 'already';
    end if;
  end if;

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
    'auto_renew', false,
    'free_memo', v_credit is not null,
    'free_memo_credit_id', v_credit,
    'free_memo_reason', v_memo_reason);
end;
$$;

comment on function public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text) is
  'LAWYER30 (20261215_10, spec v3.4 §4; v4 free memo 20261220_20): the free library month for a verified practising lawyer — campaign window and cap, Article 18 (lawyer + practice_kind advocate), verified licence, once per (user, campaign), no running library grant; then library_grant_access(lib-m1, campaign_trial, trial_days), only when fewer than 5 welcome questions are left fallback_ai_points as a library_agent lot, and (v4) ONE membership_credits drafting_work credit (total 1, 30 days, source lawyer30_offer_v4) unless he holds a founder seat or had one before. Answers {ok, error | redemption_id, grant_id, starts_at, ends_at, fallback_points, free_memo, free_memo_credit_id, free_memo_reason, …}. Service role only.';

revoke all on function public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text) to service_role;

-- ── 6. the manual request ────────────────────────────────────────────────────
create or replace function public.free_memo_request_create(
  p_user        uuid,
  p_request_id  text,
  p_kind        text,
  p_title       text,
  p_description text,
  p_requester   jsonb,
  p_metadata    jsonb
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- the owner's seven kinds (file 03 §2, «الأنواع السبعة»; l21 fixer) — the
  -- rejoinder (التعقيب) stays a founder drafting kind (٤١٠), not a free memo
  v_kinds   constant text[] := array['claim', 'reply', 'supplementary', 'closing', 'appeal', 'cassation', 'petition'];
  v_auto    boolean;
  v_type    text;
  v_pk      text;
  v_vs      text;
  v_use     public.free_memo_uses%rowtype;
  v_credit  public.membership_credits%rowtype;
  v_prices  jsonb;
  v_points  int;
  v_title   text := left(btrim(coalesce(p_title, '')), 300);
begin
  if p_user is null or p_request_id is null or p_request_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'free_memo_request_create: p_user and a uuid p_request_id are required' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('free_memo:' || p_user::text, 0));

  -- a replay of the same request (a lost answer, a double click)
  select u.* into v_use from public.free_memo_uses u where u.request_id = p_request_id;
  if found then
    if v_use.user_id <> p_user then
      return jsonb_build_object('ok', false, 'error', 'request_id_taken');
    end if;
    return jsonb_build_object('ok', true, 'replayed', true, 'request_id', v_use.request_id,
                              'credit_id', v_use.credit_id, 'kind', v_use.kind,
                              'estimated_points', v_use.estimated_points);
  end if;

  -- l21 fixer (review M3): the automatic path only when the switch is on AND
  -- the credit run can spend this seat-less credit (the sayegh stage D body of
  -- ai_start_run_with_credit names 'lawyer30_offer_v4'). Without stage D the
  -- switch changes nothing: the team writes the memo, no points are charged.
  select coalesce((select ps.value = 'true'::jsonb from public.platform_settings ps
                    where ps.key = 'sayegh_v2_enabled'), false)
     and exists (select 1 from pg_catalog.pg_proc p
                   join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'ai_start_run_with_credit'
                    and pg_catalog.strpos(p.prosrc, 'lawyer30_offer_v4') > 0)
    into v_auto;
  if v_auto then
    return jsonb_build_object('ok', false, 'error', 'auto_mode');
  end if;

  select pr.user_type into v_type from public.profiles pr where pr.id = p_user;
  select lp.practice_kind, lp.verification_status into v_pk, v_vs from public.lawyer_profiles lp where lp.user_id = p_user;
  if v_type is distinct from 'lawyer' or coalesce(v_pk, 'advocate') <> 'advocate' then
    return jsonb_build_object('ok', false, 'error', 'not_advocate_lawyer');
  end if;
  -- l21 fixer (review L5): the licence must still be verified when the memo is
  -- asked for (a verification revoked after the redemption stops it)
  if v_vs is distinct from 'verified' then
    return jsonb_build_object('ok', false, 'error', 'licence_not_verified');
  end if;
  if p_kind is null or not (p_kind = any (v_kinds)) then
    return jsonb_build_object('ok', false, 'error', 'invalid_kind');
  end if;
  if v_title = '' then
    return jsonb_build_object('ok', false, 'error', 'invalid_title');
  end if;

  select c.* into v_credit
    from public.membership_credits c
   where c.user_id = p_user and c.source = 'lawyer30_offer_v4' and c.kind = 'drafting_work'
     for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'no_credit', 'reason', 'none');
  end if;
  if v_credit.remaining <= 0 then
    return jsonb_build_object('ok', false, 'error', 'no_credit', 'reason', 'used');
  end if;
  if v_credit.ends_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'no_credit', 'reason', 'expired', 'ends_at', v_credit.ends_at);
  end if;

  -- the CFO's estimate: the drafter's admin prices (20261202_10), else the code defaults
  select ps.value into v_prices from public.platform_settings ps where ps.key = 'ai_draft_prices';
  v_points := case
    when v_prices is not null and jsonb_typeof(v_prices -> p_kind) = 'number'
      then greatest(0, floor((v_prices ->> p_kind)::numeric))::int
    else case p_kind when 'claim' then 200 when 'appeal' then 800
                     when 'cassation' then 1500 when 'petition' then 1500 else 500 end
  end;

  insert into public.service_requests (
    id, requester_user_id, type, title, description, requester, receiver, assigned_to, status,
    payment, source_path, metadata)
  values (
    p_request_id, p_user, 'ai_draft', v_title, left(coalesce(p_description, ''), 2000),
    case when jsonb_typeof(p_requester) = 'object' then p_requester else '{}'::jsonb end,
    'ai_workspace', null, 'pending_manual_fulfillment',
    '{"amount": 0, "status": "not_required"}'::jsonb,
    '/ai/draft?use=free-memo',
    (case when jsonb_typeof(p_metadata) = 'object' then p_metadata else '{}'::jsonb end)
      || jsonb_build_object(
           'service', 'draft',
           'campaign_code', 'LAWYER30',
           'free_memo', true,
           'credit_source', 'lawyer30_offer_v4',
           'credit_id', v_credit.id,
           'memo_kind', p_kind,
           'estimated_points', v_points));

  insert into public.free_memo_uses (credit_id, user_id, request_id, kind, estimated_points)
  values (v_credit.id, p_user, p_request_id, p_kind, v_points);

  update public.membership_credits c
     set remaining = c.remaining - 1
   where c.id = v_credit.id;

  return jsonb_build_object('ok', true, 'replayed', false, 'request_id', p_request_id,
                            'credit_id', v_credit.id, 'kind', p_kind, 'estimated_points', v_points);
end;
$$;

comment on function public.free_memo_request_create(uuid, text, text, text, text, jsonb, jsonb) is
  'LAWYER30 v4 (20261220_20, owner file 03 §2.2): reserves the lawyer''s free memo credit and opens the team request in ONE transaction — service_requests (ai_draft, ai_workspace, pending_manual_fulfillment, metadata.campaign_code LAWYER30 / free_memo / memo_kind / estimated_points), free_memo_uses, remaining - 1. Per-user advisory lock + the credit row lock; a replay of p_request_id answers the first result. Errors: auto_mode (sayegh_v2_enabled + the stage D credit run), not_advocate_lawyer, licence_not_verified, invalid_kind (the owner''s seven kinds), invalid_title, no_credit (none | used | expired), request_id_taken. Service role only.';

revoke all on function public.free_memo_request_create(uuid, text, text, text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.free_memo_request_create(uuid, text, text, text, text, jsonb, jsonb) to service_role;

-- ── 7. a cancelled request gives the credit back once ────────────────────────
create or replace function public.free_memo_restore_on_cancel()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- a memo already delivered never comes back, even when a revision request
  -- (request_service_order_revision) has put the order back to in_review —
  -- the same test as public.service_request_delivered_at (20260917)
  if nullif(btrim(coalesce(old.metadata #>> '{deliverable,deliveredAt}', '')), '') is not null then
    return null;
  end if;
  with restored as (
    update public.free_memo_uses u
       set restored_at = now()
     where u.request_id = new.id and u.restored_at is null
    returning u.credit_id)
  update public.membership_credits c
     set remaining = least(c.total, c.remaining + 1)
    from restored
   where c.id = restored.credit_id;
  return null;
end;
$$;

comment on function public.free_memo_restore_on_cancel() is
  'LAWYER30 v4 (20261220_20): a free-memo request cancelled before delivery (no metadata.deliverable.deliveredAt, not completed) gives its credit back, once (free_memo_uses.restored_at). least() keeps remaining <= total. Trigger function only.';

revoke all on function public.free_memo_restore_on_cancel() from public, anon, authenticated;

drop trigger if exists trg_90_service_requests_free_memo_restore on public.service_requests;
create trigger trg_90_service_requests_free_memo_restore
  after update of status on public.service_requests
  for each row
  when (new.status = 'cancelled' and old.status is distinct from 'cancelled' and old.status is distinct from 'completed')
  execute function public.free_memo_restore_on_cancel();

-- ── 7b. the free-memo request's status belongs to the team (l21 fixer, H1) ──
-- A session (the lawyer's own JWT through PostgREST) could hop his free-memo
-- row's status — pending_assignment → cancelled (credit back) →
-- pending_manual_fulfillment (back in the team queue) — and ask again, without
-- limit; at pending_assignment the row also matched the public market. So:
--   * a role other than postgres / service_role / supabase_admin never changes
--     the status of a free-memo row (metadata.free_memo = true) — the team's
--     routes use the service role; the lawyer's own cancel is refused (the
--     route says so before the database); a session can neither insert a row
--     flagged free_memo nor one at pending_manual_fulfillment (only
--     free_memo_request_create writes them);
--   * no role moves a free-memo row into draft / pending / pending_payment /
--     pending_assignment (never the market), and a cancelled free-memo row
--     never leaves cancelled (its credit came back; the admin route already
--     refuses to reopen a cancelled order).
-- So the credit comes back only after a cancel made by the team (trg_90).
-- SECURITY INVOKER: current_user must be the caller. No table read (a session
-- would see nothing). Named trg_01 to fire right after trg_00 (20261018_04's
-- verify requires the session guard to fire first).
create or replace function public.guard_free_memo_request_status()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_trusted boolean := current_user in ('postgres', 'service_role', 'supabase_admin');
  v_flagged boolean;
begin
  if tg_op = 'INSERT' then
    if not v_trusted
       and (coalesce(new.metadata ->> 'free_memo', '') = 'true' or new.status = 'pending_manual_fulfillment') then
      raise exception using errcode = '42501', message = 'free_memo_status_locked',
        detail = 'service_requests: only free_memo_request_create opens a free memo request';
    end if;
    return new;
  end if;

  v_flagged := coalesce(old.metadata ->> 'free_memo', '') = 'true' or coalesce(new.metadata ->> 'free_memo', '') = 'true';
  if not v_flagged or new.status is not distinct from old.status then
    return new;
  end if;
  if not v_trusted then
    raise exception using errcode = '42501', message = 'free_memo_status_locked',
      detail = 'service_requests: the status of a free memo request is changed by the team only';
  end if;
  if old.status = 'cancelled' then
    raise exception using errcode = '42501', message = 'free_memo_status_locked',
      detail = 'service_requests: a cancelled free memo request stays cancelled';
  end if;
  if new.status in ('draft', 'pending', 'pending_payment', 'pending_assignment') then
    raise exception using errcode = '42501', message = 'free_memo_status_locked',
      detail = 'service_requests: a free memo request never enters the open market statuses';
  end if;
  return new;
end;
$$;

comment on function public.guard_free_memo_request_status() is
  'LAWYER30 v4 (20261220_20, l21 fixer H1): a free-memo service request (metadata.free_memo = true) changes status only under postgres / service_role / supabase_admin, never into draft / pending / pending_payment / pending_assignment, never out of cancelled; a session never inserts a free_memo or pending_manual_fulfillment row. SECURITY INVOKER (current_user is the caller). Trigger function only.';

revoke all on function public.guard_free_memo_request_status() from public, anon, authenticated;

drop trigger if exists trg_01_service_requests_free_memo_lock on public.service_requests;
create trigger trg_01_service_requests_free_memo_lock
  before insert or update on public.service_requests
  for each row execute function public.guard_free_memo_request_status();

-- ── 8. the admin memo-usage rows ─────────────────────────────────────────────
-- row_type: credit (one per LAWYER30 / founder drafting credit — total,
-- remaining, end) | use (one per manual request or auto run paid by such a
-- credit) | single (a paid drafter work: a team draft order that is not a
-- free memo, or a first-turn legal-drafter run charged points).
create or replace function public.admin_free_memo_usage(p_limit integer default 500)
returns table (
  row_type         text,
  user_id          uuid,
  source           text,
  path             text,
  kind             text,
  status           text,
  requested_at     timestamptz,
  delivered_at     timestamptz,
  request_id       text,
  run_id           uuid,
  credit_id        uuid,
  credit_total     integer,
  credit_remaining integer,
  credit_ends_at   timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_lim int := least(greatest(coalesce(p_limit, 500), 1), 2000);
begin
  return query
  select 'credit'::text, c.user_id,
         case when c.source = 'lawyer30_offer_v4' then 'lawyer30' else 'founder' end,
         null::text, null::text, null::text, c.created_at, null::timestamptz, null::text, null::uuid,
         c.id, c.total, c.remaining, c.ends_at
    from public.membership_credits c
   where c.kind = 'drafting_work'
     and (c.source = 'lawyer30_offer_v4'
          or exists (select 1 from public.founder_seats fs where fs.id = c.seat_id and fs.status = 'active'))
   order by c.created_at desc
   limit v_lim;

  return query
  select 'use'::text, u.user_id, 'lawyer30'::text, 'manual'::text, u.kind,
         case when u.restored_at is not null then 'cancelled' else sr.status end,
         u.used_at,
         case when sr.status = 'completed'
              then coalesce(nullif(sr.metadata #>> '{deliverable,deliveredAt}', '')::timestamptz, sr.updated_at) end,
         u.request_id, null::uuid, u.credit_id, null::int, null::int, null::timestamptz
    from public.free_memo_uses u
    join public.service_requests sr on sr.id = u.request_id
   order by u.used_at desc
   limit v_lim;

  if to_regclass('public.membership_credit_uses') is not null and to_regclass('public.ai_runs') is not null then
    return query
    select 'use'::text, c.user_id,
           case when c.source = 'lawyer30_offer_v4' then 'lawyer30' else 'founder' end,
           'auto'::text, r.input ->> 'kind',
           case when mu.restored_at is not null then 'failed' else r.status end,
           mu.used_at, case when r.status = 'succeeded' then r.finished_at end,
           null::text, mu.run_id, c.id, null::int, null::int, null::timestamptz
      from public.membership_credit_uses mu
      join public.membership_credits c on c.id = mu.credit_id and c.kind = 'drafting_work'
      join public.ai_runs r on r.id = mu.run_id
     order by mu.used_at desc
     limit v_lim;

    return query
    select 'single'::text, r.user_id, 'single'::text, 'auto'::text, r.input ->> 'kind', r.status,
           r.created_at, case when r.status = 'succeeded' then r.finished_at end,
           null::text, r.id, null::uuid, null::int, null::int, null::timestamptz
      from public.ai_runs r
     where r.tool = 'legal-drafter' and r.charged and r.charged_points > 0
       and r.input ? 'kind'
       and not exists (select 1 from public.ai_runs b
                        where r.conversation_id is not null and b.conversation_id = r.conversation_id
                          and b.created_at < r.created_at)
     order by r.created_at desc
     limit v_lim;
  end if;

  return query
  select 'single'::text, sr.requester_user_id, 'single'::text, 'manual'::text,
         nullif(sr.metadata #>> '{intake,memoType}', ''), sr.status,
         sr.created_at,
         case when sr.status = 'completed'
              then coalesce(nullif(sr.metadata #>> '{deliverable,deliveredAt}', '')::timestamptz, sr.updated_at) end,
         sr.id, null::uuid, null::uuid, null::int, null::int, null::timestamptz
    from public.service_requests sr
   where sr.receiver = 'ai_workspace'
     and sr.metadata ->> 'service' = 'draft'
     and coalesce(sr.metadata ->> 'free_memo', '') <> 'true'
     and sr.requester_user_id is not null
   order by sr.created_at desc
   limit v_lim;
end;
$$;

comment on function public.admin_free_memo_usage(integer) is
  'LAWYER30 v4 (20261220_20, owner file 03 §5): the admin memo-usage screen''s rows — credit (LAWYER30 / active founder drafting credits), use (manual free_memo_uses + auto membership_credit_uses runs) and single (paid team drafts, first-turn legal-drafter runs charged points). At most p_limit (≤ 2000) per part. The route enriches names, licence, phone and e-mail. Service role only.';

revoke all on function public.admin_free_memo_usage(integer) from public, anon, authenticated;
grant execute on function public.admin_free_memo_usage(integer) to service_role;

-- ── 9. backfill (expected 0: the campaign opens after this file) ─────────────
do $bf$
declare
  r record;
  n int := 0;
begin
  for r in
    select distinct on (t.user_id) t.user_id, t.redeemed_at
      from public.library_trial_coupon_redemptions t
      join public.verified_library_trial_campaign c on c.id = t.campaign_id
     where c.slug = 'library_30d_launch_v3'
       and t.redeemed_at + interval '30 days' > now()
       and not exists (select 1 from public.membership_credits mc
                        where mc.user_id = t.user_id and mc.source = 'lawyer30_offer_v4')
       and not exists (select 1 from public.founder_seats fs
                        where fs.user_id = t.user_id and fs.status in ('reserved', 'pending_verification', 'active'))
     order by t.user_id, t.redeemed_at
  loop
    insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at, source)
    values (null, r.user_id, 'drafting_work', 1, 1, r.redeemed_at + interval '30 days', 'lawyer30_offer_v4')
    on conflict (user_id) where source = 'lawyer30_offer_v4' do nothing;
    if found then
      n := n + 1;
      raise notice '20261220_20 backfill: user % redeemed at % → free memo credit until %', r.user_id, r.redeemed_at, r.redeemed_at + interval '30 days';
    end if;
  end loop;
  raise notice '20261220_20: backfill gave % LAWYER30 redemption(s) their free memo credit (0 expected)', n;
end
$bf$;

-- ── 10. test-batch tags (20261129_90's rule for a new table) ──────────────────
-- free_memo_uses / free_memo_nudges are children of tagged tables
-- (membership_credits, service_requests): untagged, they would stand as
-- «blockers» in a test batch purge of an account that used its free memo.
do $tag$
begin
  if to_regprocedure('public.test_tag_attach(text, text[])') is not null
     and to_regprocedure('public.test_tag_refresh()') is not null then
    perform public.test_tag_attach('free_memo_uses', array['user_id']);
    perform public.test_tag_attach('free_memo_nudges', array['user_id']);
    perform public.test_tag_refresh();
    raise notice '20261220_20: free_memo_uses / free_memo_nudges carry is_test / test_batch (test_tag_attach + test_tag_refresh)';
  else
    raise notice '20261220_20: 20261129_90 not here — the two tables are not test-tagged';
  end if;
end
$tag$;

-- ── verify ───────────────────────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  fn text;
  def text;
  t text;
begin
  if coalesce((select attnotnull from pg_catalog.pg_attribute
                where attrelid = 'public.membership_credits'::regclass and attname = 'seat_id' and not attisdropped), true) then
    missing := missing || ' membership_credits.seat_id is still NOT NULL;';
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'public.membership_credits'::regclass and conname = 'membership_credits_seat_or_source')
     or not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'public.membership_credits'::regclass and conname = 'membership_credits_source_check') then
    missing := missing || ' membership_credits lacks its source / seat-or-source CHECK;';
  end if;
  if to_regclass('public.membership_credits_lawyer30_once') is null then
    missing := missing || ' the once-per-lawyer index membership_credits_lawyer30_once is missing;';
  end if;
  select pg_catalog.pg_get_constraintdef(c.oid) into def from pg_catalog.pg_constraint c
   where c.conrelid = 'public.service_requests'::regclass and c.conname = 'service_requests_status_check';
  if coalesce(pg_catalog.strpos(def, '''pending_manual_fulfillment'''), 0) = 0
     or coalesce(pg_catalog.strpos(def, '''pending_assignment'''), 0) = 0 or coalesce(pg_catalog.strpos(def, '''cancelled'''), 0) = 0 then
    missing := missing || ' service_requests_status_check lacks pending_manual_fulfillment (or lost an older status);';
  end if;
  foreach t in array array['public.free_memo_uses', 'public.free_memo_nudges'] loop
    if to_regclass(t) is null then
      missing := missing || format(' %s is missing;', t);
    elsif not coalesce((select relrowsecurity from pg_catalog.pg_class where oid = to_regclass(t)), false) then
      missing := missing || format(' %s has RLS off;', t);
    elsif has_table_privilege('anon', t, 'SELECT') or has_table_privilege('authenticated', t, 'SELECT')
       or has_table_privilege('authenticated', t, 'INSERT') then
      missing := missing || format(' %s is open to anon / authenticated;', t);
    end if;
  end loop;
  if not exists (select 1 from public.platform_settings where key = 'sayegh_v2_enabled') then
    missing := missing || ' platform_settings.sayegh_v2_enabled is missing;';
  end if;
  foreach fn in array array['public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)',
                            'public.free_memo_request_create(uuid, text, text, text, text, jsonb, jsonb)',
                            'public.admin_free_memo_usage(integer)'] loop
    if to_regprocedure(fn) is null then
      missing := missing || format(' %s is missing;', fn);
    elsif not coalesce((select prosecdef and proconfig @> array['search_path=""'] from pg_catalog.pg_proc
                         where oid = to_regprocedure(fn)), false) then
      missing := missing || format(' %s is not SECURITY DEFINER with search_path = '''';', fn);
    elsif has_function_privilege('anon', fn, 'EXECUTE') or has_function_privilege('authenticated', fn, 'EXECUTE') then
      missing := missing || format(' %s is callable by anon / authenticated;', fn);
    end if;
  end loop;
  def := pg_catalog.pg_get_functiondef(to_regprocedure('public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)'));
  if pg_catalog.strpos(def, 'library_grant_access') = 0 or pg_catalog.strpos(def, 'for update') = 0
     or pg_catalog.strpos(def, '''advocate''') = 0 or pg_catalog.strpos(def, 'v_left < 5') = 0
     or pg_catalog.strpos(def, '''lawyer30_offer_v4''') = 0 or pg_catalog.strpos(def, '''pending_verification''') = 0 then
    missing := missing || ' redeem_verified_lawyer_trial_coupon lost an l20 rule or the v4 free memo credit / founder rule;';
  end if;
  if to_regprocedure('public.free_memo_request_create(uuid, text, text, text, text, jsonb, jsonb)') is not null then
    def := pg_catalog.pg_get_functiondef(to_regprocedure('public.free_memo_request_create(uuid, text, text, text, text, jsonb, jsonb)'));
    if pg_catalog.strpos(def, '''pending_manual_fulfillment''') = 0 or pg_catalog.strpos(def, 'for update') = 0
       or pg_catalog.strpos(def, 'sayegh_v2_enabled') = 0 or pg_catalog.strpos(def, '''LAWYER30''') = 0 then
      missing := missing || ' free_memo_request_create lost its status, row lock, switch or campaign code;';
    end if;
  end if;
  if pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.free_memo_restore_on_cancel()'::regprocedure), 'deliveredAt') = 0 then
    missing := missing || ' free_memo_restore_on_cancel lost its delivered-memo rule;';
  end if;
  if not exists (select 1 from pg_catalog.pg_trigger
                  where tgrelid = 'public.service_requests'::regclass
                    and tgname = 'trg_90_service_requests_free_memo_restore' and not tgisinternal) then
    missing := missing || ' trg_90_service_requests_free_memo_restore is missing;';
  end if;
  if not exists (select 1 from pg_catalog.pg_trigger
                  where tgrelid = 'public.service_requests'::regclass
                    and tgname = 'trg_01_service_requests_free_memo_lock' and not tgisinternal and tgenabled <> 'D')
     or coalesce((select prosecdef from pg_catalog.pg_proc where oid = to_regprocedure('public.guard_free_memo_request_status()')), true) then
    missing := missing || ' trg_01_service_requests_free_memo_lock is missing, disabled or SECURITY DEFINER;';
  end if;
  if to_regprocedure('public.free_memo_request_create(uuid, text, text, text, text, jsonb, jsonb)') is not null then
    def := pg_catalog.pg_get_functiondef(to_regprocedure('public.free_memo_request_create(uuid, text, text, text, text, jsonb, jsonb)'));
    if pg_catalog.strpos(def, '''rejoinder''') > 0 or pg_catalog.strpos(def, 'licence_not_verified') = 0
       or pg_catalog.strpos(def, 'ai_start_run_with_credit') = 0 then
      missing := missing || ' free_memo_request_create lost the seven kinds, the licence re-check or the stage-D capability test;';
    end if;
  end if;
  if missing <> '' then
    raise exception 'l21_free_memo verify:%', missing;
  end if;
  raise notice 'l21_free_memo verify: OK — seat-less LAWYER30 credit (once per lawyer), status pending_manual_fulfillment (team-only status, never the market), free_memo_uses / free_memo_nudges server only, sayegh_v2_enabled set, redeem + free_memo_request_create + admin_free_memo_usage definer and service role only, cancel restores once';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261220_20 LAWYER30 v4 free memo (credit on redemption, manual request, restore on cancel, admin usage)' as migration,
       to_regprocedure('public.free_memo_request_create(uuid, text, text, text, text, jsonb, jsonb)') is not null
       and to_regclass('public.free_memo_uses') is not null
       and not has_function_privilege('anon', 'public.free_memo_request_create(uuid, text, text, text, text, jsonb, jsonb)', 'EXECUTE')
       as ok, true;
