-- =============================================================================
-- Migration: 20261229_10_l28_laws_offer_stages.sql   (verify id: l28_laws_offer)
-- =============================================================================
-- PURPOSE (owner package of 6 Dec 2026, section ٥ + his 3-stage HTML spec;
-- batch l28, Track O): /laws-offer in three stages on the Riyadh clock.
--
--   free     until start + 10 days        0 SAR  (LAWYER30, as today)
--   paid150  [start + 10 d, start + 40 d) 150 SAR net, paid online once
--   paid300  from start + 40 d            300 SAR net, no countdown
--   legacy   the key is empty: everything exactly as before l28
--
-- What the lawyer gets is the same in every stage: 30 days of the library
-- (lib-m1), ONE free-memo credit under the 20261220_20 rule (none for a
-- founder seat, never twice), the 25 fallback library-assistant points only
-- when fewer than 5 welcome questions are left, no auto-renewal. Once per
-- lawyer across all stages.
--
--   1. public.laws_offer_stage_at(p_start, p_at) → text — the SQL twin of
--      src/lib/campaigns/lawsOfferStage.ts: null start → 'legacy'; before
--      start + 240 h → 'free' (also before the start: the offer is free
--      today); before start + 960 h → 'paid150'; else 'paid300'. Hours, not
--      days: `interval '10 days'` would follow the session time zone.
--      public.laws_offer_stage1_start() reads the key (an ISO instant with a
--      zone, else null); public.laws_offer_stage(p_at default now()) is the
--      two together.
--
--   2. public.laws_offer_claims — one row per lawyer, ever (user_id PRIMARY
--      KEY): the stage he claimed in, the LAWYER30 redemption or the paid
--      order. RLS: a user reads his own row; nobody writes but the SECURITY
--      DEFINER functions below. Backfilled from every LAWYER30 redemption.
--
--   3. public.redeem_verified_lawyer_trial_coupon — re-created from its
--      latest body (20261220_20) with three additions under the same per-user
--      lock: in paid150 / paid300 the coupon is closed whatever the row says
--      (fix round 1, review I3: the STAGE is the single source of truth — a
--      stray re-run of 20261220_11 / 20261224_10 or a hand edit can no longer
--      reopen the free month beside the paid one; never refused in free or
--      legacy); a lawyer who already has a claim is refused
--      'already_redeemed'; a redemption writes his claim. Nothing else changes.
--
--   4. public.laws_offer_paid_check(p_user) → jsonb — checkout's gates for
--      the paid item `laws-offer`, in the free path's order: Article 18
--      (lawyer + practice_kind advocate), verified licence, no claim, then
--      (fix round 1, review I2a) no PENDING laws-offer order — one that is
--      paid without a claim yet, or created / initiated and younger than 65
--      minutes (checkoutRules.ts SUPERSEDE_WINDOW_MS: an intent lives one
--      hour; the coupon_reserve hold of 20261126_60 uses the same 65) →
--      'order_pending' with its order_status and the stage — then no running
--      library grant. Checkout supersedes the buyer's own cancellable open
--      order BEFORE asking (checkoutCore step 2L), so the refusal is left only
--      for an order Moyasar would not cancel (paid, or a payment in flight).
--
--   5. public.laws_offer_paid_grant(p_order) → jsonb — the grant of a PAID
--      `laws-offer` order, atomic, under the free path's per-user lock:
--      the library (library_grant_access lib-m1 'purchase' 30 days, the
--      order's id), the fallback points rule, the memo credit rule and the
--      claim. A claim for THIS order → 'already' (a re-run is a no-op); any
--      other claim → 'claimed', nothing granted (the app sends the order to
--      the existing refund review). Not paid / not this item → ok false.
--
--   6. public.laws_offer_set_stage1_start(p_start, p_force default false)
--      → jsonb — the admin switch (service_role / supabase_admin only).
--      Fix round 1 (review M1): a NEW start whose free stage is already over
--      (p_start + 240 h <= now(), e.g. a typed 2026-11-10 for 12-10) is
--      refused unless p_force => true; a start more than 60 days ahead is
--      always refused; re-asserting the STORED start is never refused (the
--      repair after a stray re-run). In ONE transaction it
--      stores the key AND moves the LAWYER30 row (library_30d_launch_v3) to
--      [least(its starts_at, p_start), p_start + 240 h), so the four readers
--      of that row (the countdown route, checkout, the viewer route, the
--      redeem function) follow the free stage; is_active is left as it is.
--      Re-backfills the claims. A second identical call changes nothing.
--      Lawyers who already redeemed keep their grants (their rows are not
--      touched; library_access_grants are separate).
--
-- The key is NOT created here: no row = 'legacy'. No CHECK is widened:
-- payment_orders.kind 'library', library_access_grants plan 'lib-m1' and
-- source 'purchase', membership_credits source 'lawyer30_offer_v4' all exist.
--
-- HOW TO RUN (BEFORE the deploy; the old code keeps working — the key is
-- empty, so the stage is legacy, and the redeem function only adds a claim):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261229_10_l28_laws_offer_stages.sql
--   Expect: NOTICE  20261229_10: claims backfilled from LAWYER30 redemptions: N
--           NOTICE  l28_laws_offer verify: OK …   and a row with `t`.
--   Rows changed: laws_offer_claims + N (one per lawyer who redeemed); 0 on a re-run.
--
-- THEN (AFTER the deploy, before 2026-12-10 00:00 Riyadh) — the admin switch:
--   select public.laws_offer_set_stage1_start('2026-12-10 00:00:00+03');
--
-- RE-RUN HAZARD: never re-run 20261220_11 or 20261224_10 after the switch —
--   each would put the LAWYER30 end back to 31 Dec / 31 Jan (the redeem
--   function and the app follow the stage in paid150 / paid300 regardless,
--   but _verify turns f). If it happens, run the switch again (same date): it
--   moves the row back. NEVER re-run 20261220_20: it re-creates the redeem
--   function WITHOUT the claim insert and the paid-stage guard (_verify l28 f).
--
-- PRIVILEGES: the five functions are revoked from public / anon /
--   authenticated and granted to service_role (+ supabase_admin). `postgres`
--   is an admin role on this server, so its default EXECUTE is accepted
--   (review M5).
--
-- Docker proof: supabase/tests/rls/l28_laws_offer.test.sql (chain in its header).
--
-- ROLLBACK (only on the owner's word):
--   delete from public.platform_settings where key = 'laws_offer_stage1_starts_at';
--   update public.verified_library_trial_campaign set ends_at = '2027-01-31 23:59:59+03' where slug = 'library_30d_launch_v3';
--   re-run 20261220_20 section 5 (the redeem function without the claim lines);
--   drop function if exists public.laws_offer_set_stage1_start(timestamptz, boolean), public.laws_offer_paid_grant(uuid),
--     public.laws_offer_paid_check(uuid), public.laws_offer_stage(timestamptz), public.laws_offer_stage1_start(),
--     public.laws_offer_stage_at(timestamptz, timestamptz);
--   drop table if exists public.laws_offer_claims;
--   notify pgrst, 'reload schema';
-- =============================================================================

begin;
set local lock_timeout = '10s';

do $pre$
begin
  if to_regclass('public.platform_settings') is null or to_regclass('public.profiles') is null
     or to_regclass('public.lawyer_profiles') is null or to_regclass('public.payment_orders') is null then
    raise exception '20261229_10: public.platform_settings / profiles / lawyer_profiles / payment_orders are missing';
  end if;
  if to_regclass('public.verified_library_trial_campaign') is null or to_regclass('public.library_trial_coupon_redemptions') is null
     or to_regprocedure('public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)') is null then
    raise exception '20261229_10: run 20261215_10_verified_library_trial.sql first';
  end if;
  if to_regclass('public.membership_credits') is null or to_regclass('public.founder_seats') is null
     or not exists (select 1 from pg_catalog.pg_attribute a where a.attrelid = 'public.membership_credits'::regclass
                     and a.attname = 'source' and not a.attisdropped) then
    raise exception '20261229_10: run 20261220_20_lawyer30_free_memo.sql first';
  end if;
  if to_regprocedure('public.library_grant_access(uuid, text, text, integer, uuid, uuid, text, text)') is null
     or to_regprocedure('public.credit_wallet_points(uuid, integer, text, timestamp with time zone, uuid, text, text)') is null then
    raise exception '20261229_10: library_grant_access / credit_wallet_points are missing';
  end if;
end
$pre$;

-- ── 1. the stage (SQL twin of lawsOfferStage.ts) ─────────────────────────────
create or replace function public.laws_offer_stage_at(p_start timestamptz, p_at timestamptz)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_start is null or p_at is null then 'legacy'
    when p_at < p_start + 240 * interval '1 hour' then 'free'
    when p_at < p_start + 960 * interval '1 hour' then 'paid150'
    else 'paid300'
  end
$$;

comment on function public.laws_offer_stage_at(timestamptz, timestamptz) is
  'l28 (20261229_10): the /laws-offer stage at p_at for the stage-1 start p_start — legacy (no start) | free (before start + 240 h, also before the start) | paid150 (before start + 960 h) | paid300. Twin of src/lib/campaigns/lawsOfferStage.ts.';

create or replace function public.laws_offer_stage1_start()
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
  t text;
begin
  select ps.value into v from public.platform_settings ps where ps.key = 'laws_offer_stage1_starts_at';
  if v is null or pg_catalog.jsonb_typeof(v) <> 'string' then
    return null;
  end if;
  t := pg_catalog.btrim(v #>> '{}');
  -- an ISO instant WITH a zone only (the setter writes UTC «…Z»); anything else is legacy
  if t !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$' then
    return null;
  end if;
  return t::timestamptz;
exception when others then
  return null;
end
$$;

comment on function public.laws_offer_stage1_start() is
  'l28 (20261229_10): platform_settings.laws_offer_stage1_starts_at as a timestamptz, or null (absent / not an ISO instant with a zone → legacy).';

create or replace function public.laws_offer_stage(p_at timestamptz default now())
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select public.laws_offer_stage_at(public.laws_offer_stage1_start(), p_at)
$$;

comment on function public.laws_offer_stage(timestamptz) is
  'l28 (20261229_10): the /laws-offer stage at p_at from the stored start (laws_offer_stage_at(laws_offer_stage1_start(), p_at)).';

-- ── 2. the claims ────────────────────────────────────────────────────────────
create table if not exists public.laws_offer_claims (
  user_id        uuid primary key references auth.users(id) on delete cascade,
  stage          text not null
                 constraint laws_offer_claims_stage_check check (stage in ('legacy', 'free', 'paid150', 'paid300')),
  redemption_id  uuid null references public.library_trial_coupon_redemptions(id) on delete set null,
  order_id       uuid null references public.payment_orders(id) on delete set null,
  created_at     timestamptz not null default now()
);

create unique index if not exists laws_offer_claims_order_key
  on public.laws_offer_claims (order_id) where order_id is not null;

comment on table public.laws_offer_claims is
  'l28 (20261229_10): the /laws-offer welcome offer, ONCE per lawyer across all stages — the stage he claimed in and the LAWYER30 redemption (free) or the paid order (150 / 300). Written only by redeem_verified_lawyer_trial_coupon, laws_offer_paid_grant and the backfill; a user reads his own row.';

alter table public.laws_offer_claims enable row level security;
revoke all on public.laws_offer_claims from public, anon, authenticated;
grant select on public.laws_offer_claims to authenticated;
grant all on public.laws_offer_claims to service_role;
drop policy if exists laws_offer_claims_own_read on public.laws_offer_claims;
create policy laws_offer_claims_own_read on public.laws_offer_claims
  for select to authenticated using (user_id = (select auth.uid()));

-- ── 3. backfill: every lawyer who redeemed LAWYER30 has claimed ──────────────
do $bf$
declare
  n int;
begin
  insert into public.laws_offer_claims (user_id, stage, redemption_id, created_at)
  select distinct on (r.user_id) r.user_id, public.laws_offer_stage(r.redeemed_at), r.id, r.redeemed_at
    from public.library_trial_coupon_redemptions r
   order by r.user_id, r.redeemed_at
  on conflict (user_id) do nothing;
  get diagnostics n = row_count;
  raise notice '20261229_10: claims backfilled from LAWYER30 redemptions: % (0 on a re-run)', n;
end
$bf$;

-- ── 4. the free redemption writes the claim ──────────────────────────────────
-- Re-created from 20261220_20 (its latest body). l28 adds ONLY the three blocks
-- marked «l28». The window line stays byte-identical: 20261224_10's verify greps it.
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
  -- l28 (20261229_10, fix round 1, review I3): the stage is the single source of truth — in the
  -- paid stages the free coupon is closed whatever the row says (never in free or legacy)
  if public.laws_offer_stage(now()) in ('paid150', 'paid300') then
    return jsonb_build_object('ok', false, 'error', 'campaign_closed_or_invalid_coupon', 'reason', 'closed',
                              'ends_at', public.laws_offer_stage1_start() + 240 * interval '1 hour');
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
  -- l28 (20261229_10): once per lawyer across ALL stages (a paid claim included)
  if exists (select 1 from public.laws_offer_claims lc where lc.user_id = p_user_id) then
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

  -- l28 (20261229_10): his one claim on the welcome offer, in today's stage
  insert into public.laws_offer_claims (user_id, stage, redemption_id)
  values (p_user_id, public.laws_offer_stage(now()), v_id)
  on conflict (user_id) do nothing;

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
  'LAWYER30 (20261215_10, spec v3.4 §4; v4 free memo 20261220_20; l28 claims 20261229_10): the free library month for a verified practising lawyer — campaign window and cap, Article 18 (lawyer + practice_kind advocate), verified licence, once per (user, campaign) and once per lawyer across the /laws-offer stages (laws_offer_claims), no running library grant; then library_grant_access(lib-m1, campaign_trial, trial_days), only when fewer than 5 welcome questions are left fallback_ai_points as a library_agent lot, his laws_offer_claims row, and (v4) ONE membership_credits drafting_work credit (total 1, 30 days, source lawyer30_offer_v4) unless he holds a founder seat or had one before. Service role only.';

revoke all on function public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text) to service_role;

-- ── 5. the paid item's gates (checkout) ──────────────────────────────────────
create or replace function public.laws_offer_paid_check(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_type   text;
  v_kind   text;
  v_status text;
  v_lp     boolean;
  v_order  text;
begin
  if p_user is null then
    raise exception 'laws_offer_paid_check: p_user is required' using errcode = '22023';
  end if;
  -- the free path's order (redeem_verified_lawyer_trial_coupon): Article 18 → licence → once → running library
  select pr.user_type into v_type from public.profiles pr where pr.id = p_user;
  select true, lp.practice_kind, lp.verification_status into v_lp, v_kind, v_status
    from public.lawyer_profiles lp where lp.user_id = p_user;
  if v_type is distinct from 'lawyer' or coalesce(v_kind, 'advocate') <> 'advocate' then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'not_advocate_lawyer', 'user_type', v_type, 'practice_kind', v_kind);
  end if;
  if v_lp is null or v_status is distinct from 'verified' then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'license_verification_required',
                                         'verification_status', coalesce(v_status, 'none'));
  end if;
  if exists (select 1 from public.laws_offer_claims lc where lc.user_id = p_user)
     or exists (select 1 from public.library_trial_coupon_redemptions r where r.user_id = p_user) then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'already_claimed');
  end if;
  -- fix round 1 (review I2a): a pending order — paid, its grant not run yet (he has no claim, so
  -- no paid order of his is granted), or open and its intent still payable (created / initiated,
  -- younger than 65 minutes: checkoutRules.ts SUPERSEDE_WINDOW_MS, the intent lifetime + 5 min).
  -- Refunded / failed / cancelled / voided orders and older open ones never block.
  select po.status into v_order
    from public.payment_orders po
   where po.user_id = p_user and po.item_id = 'laws-offer'
     and (po.status = 'paid'
          or (po.status in ('created', 'initiated') and po.created_at > now() - interval '65 minutes'))
   order by (po.status = 'paid') desc, po.created_at desc
   limit 1;
  if v_order is not null then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'order_pending', 'order_status', v_order,
                                         'stage', public.laws_offer_stage(now()));
  end if;
  if exists (select 1 from public.library_access_grants g
              where g.user_id = p_user and g.ends_at > now() and g.revoked_at is null) then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'library_active');
  end if;
  return pg_catalog.jsonb_build_object('ok', true, 'stage', public.laws_offer_stage(now()));
end
$$;

comment on function public.laws_offer_paid_check(uuid) is
  'l28 (20261229_10): may this user buy the paid welcome offer (laws-offer)? The free path''s gates in its order — Article 18 (lawyer + advocate), verified licence, no claim / no LAWYER30 redemption, no pending laws-offer order (paid without a claim, or created / initiated < 65 min: order_pending + order_status + stage), no running library grant. Answers {ok, error, stage}. Service role only.';

-- ── 6. the paid grant ────────────────────────────────────────────────────────
create or replace function public.laws_offer_paid_grant(p_order uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  o          public.payment_orders%rowtype;
  v_claim    public.laws_offer_claims%rowtype;
  v_stage    text;
  v_grant    jsonb;
  v_grant_id uuid;
  v_start    timestamptz;
  v_end      timestamptz;
  v_set      jsonb;
  v_allow    int;
  v_used     int := 0;
  v_left     int;
  v_fallback int;
  v_points   int := 0;
  v_credit   uuid;
  v_memo_reason text;
begin
  if p_order is null then
    raise exception 'laws_offer_paid_grant: p_order is required' using errcode = '22023';
  end if;
  select po.* into o from public.payment_orders po where po.id = p_order for update;
  if not found then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'order_not_found');
  end if;
  if o.item_id is distinct from 'laws-offer' or o.kind is distinct from 'library' then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'not_laws_offer');
  end if;
  if o.status is distinct from 'paid' then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'not_paid', 'status', o.status);
  end if;
  if o.user_id is null then
    return pg_catalog.jsonb_build_object('ok', false, 'error', 'no_user');
  end if;

  -- the free path's per-user lock: a redemption and a paid grant never race
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('library_trial:' || o.user_id::text, 0));

  select lc.* into v_claim from public.laws_offer_claims lc where lc.user_id = o.user_id;
  if found then
    if v_claim.order_id = p_order then
      -- a re-run (the webhook, the callback and the sweep): already granted
      return pg_catalog.jsonb_build_object('ok', true, 'result', 'already', 'stage', v_claim.stage);
    end if;
    -- claimed before (the free month, or another paid order): nothing granted → refund review
    return pg_catalog.jsonb_build_object('ok', true, 'result', 'claimed', 'stage', v_claim.stage);
  end if;
  if exists (select 1 from public.library_trial_coupon_redemptions r where r.user_id = o.user_id) then
    return pg_catalog.jsonb_build_object('ok', true, 'result', 'claimed', 'stage', 'legacy');
  end if;

  -- the stage he paid in: the one checkout froze in the order, else the stage at the order's creation
  v_stage := o.metadata -> 'laws_offer' ->> 'stage';
  if v_stage is null or v_stage not in ('paid150', 'paid300') then
    v_stage := public.laws_offer_stage(o.created_at);
  end if;

  -- the library: 30 days of lib-m1, keyed on the order (library_access_grants.order_id UNIQUE)
  select g.id, g.starts_at, g.ends_at into v_grant_id, v_start, v_end
    from public.library_access_grants g where g.order_id = p_order;
  if v_grant_id is null then
    v_grant := public.library_grant_access(o.user_id, 'lib-m1', 'purchase', 30, null, p_order, null, null);
    v_grant_id := (v_grant ->> 'id')::uuid;
    v_start    := (v_grant ->> 'starts_at')::timestamptz;
    v_end      := (v_grant ->> 'ends_at')::timestamptz;
  end if;

  -- the free path's fallback points: only when fewer than 5 welcome questions are left
  select ps.value into v_set from public.platform_settings ps where ps.key = 'free_questions_by_account_type';
  v_allow := case
    when v_set is null then 10
    when pg_catalog.jsonb_typeof(v_set -> 'lawyer') = 'number' then greatest(0, floor((v_set ->> 'lawyer')::numeric))::int
    else 0 end;
  if to_regclass('public.ai_free_question_uses') is not null and to_regclass('public.ai_runs') is not null then
    select count(*)::int into v_used
      from public.ai_free_question_uses u
      join public.ai_runs r on r.id = u.run_id
     where u.user_id = o.user_id and r.status <> 'failed';
  end if;
  v_left := greatest(0, v_allow - v_used);
  select c.fallback_ai_points into v_fallback
    from public.verified_library_trial_campaign c where c.slug = 'library_30d_launch_v3';
  v_fallback := coalesce(v_fallback, 25);
  if v_left < 5 and v_fallback > 0 and v_end > now() then
    v_points := v_fallback;
    perform public.credit_wallet_points(o.user_id, v_points, 'grant', v_end, null,
                                        'laws_offer:' || p_order::text, 'library_agent');
  end if;

  -- the memo credit: the 20261220_20 rule (no founder seat, never twice)
  if exists (select 1 from public.founder_seats fs
              where fs.user_id = o.user_id and fs.status in ('reserved', 'pending_verification', 'active')) then
    v_memo_reason := 'founder';
  elsif exists (select 1 from public.membership_credits mc
                 where mc.user_id = o.user_id and mc.source = 'lawyer30_offer_v4') then
    v_memo_reason := 'already';
  else
    insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at, source)
    values (null, o.user_id, 'drafting_work', 1, 1, now() + interval '30 days', 'lawyer30_offer_v4')
    on conflict (user_id) where source = 'lawyer30_offer_v4' do nothing
    returning id into v_credit;
    if v_credit is null then
      v_memo_reason := 'already';
    end if;
  end if;

  insert into public.laws_offer_claims (user_id, stage, order_id) values (o.user_id, v_stage, p_order);

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'result', 'granted',
    'stage', v_stage,
    'grant_id', v_grant_id,
    'starts_at', v_start,
    'ends_at', v_end,
    'fallback_points', v_points,
    'free_memo', v_credit is not null,
    'free_memo_reason', v_memo_reason);
end
$$;

comment on function public.laws_offer_paid_grant(uuid) is
  'l28 (20261229_10): grants a PAID laws-offer order, atomically under the free path''s per-user lock — lib-m1 for 30 days (source purchase, the order''s id), the fallback points rule, the free-memo credit rule and the laws_offer_claims row. result granted | already (this order''s claim: a no-op) | claimed (claimed before: nothing granted, refund review); ok false for an unknown / unpaid / other order. Service role only.';

-- ── 7. the admin switch ──────────────────────────────────────────────────────
-- fix round 1 (review M1): the signature gained p_force — the one-argument form is dropped first,
-- so the admin's one-argument call never meets two overloads («function is not unique»)
drop function if exists public.laws_offer_set_stage1_start(timestamptz);
create or replace function public.laws_offer_set_stage1_start(p_start timestamptz, p_force boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_value  jsonb;
  v_end    timestamptz;
  n_key    int;
  n_row    int;
  n_claims int;
  c        record;
begin
  if p_start is null then
    raise exception 'laws_offer_set_stage1_start: the start is required' using errcode = '22023';
  end if;
  if p_start < '2026-01-01 00:00:00+03'::timestamptz or p_start > '2030-01-01 00:00:00+03'::timestamptz then
    raise exception 'laws_offer_set_stage1_start: % is outside 2026–2029 — check the date', p_start using errcode = '22023';
  end if;
  -- fix round 1 (review M1): a typo must not end the free month for everyone
  if p_start > now() + interval '60 days' then
    raise exception 'laws_offer_set_stage1_start: % is more than 60 days ahead — check the date', p_start using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('laws_offer_stage1', 0));
  if p_start + 240 * interval '1 hour' <= now() and not coalesce(p_force, false)
     and public.laws_offer_stage1_start() is distinct from p_start then
    raise exception 'laws_offer_set_stage1_start: the free stage of % is already over (it ended %) — check the date, or pass p_force => true on purpose',
      p_start, p_start + 240 * interval '1 hour' using errcode = '22023';
  end if;
  v_value := pg_catalog.to_jsonb(pg_catalog.to_char(p_start at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'));
  v_end := p_start + 240 * interval '1 hour';

  insert into public.platform_settings (key, value, description)
  values ('laws_offer_stage1_starts_at', v_value,
          'l28 (20261229_10): the /laws-offer stage-1 start (ISO, UTC). Empty = legacy. Written ONLY by laws_offer_set_stage1_start, which also moves the LAWYER30 row: free until start + 10 days, 150 until start + 40 days, then 300.')
  on conflict (key) do update
     set value = excluded.value, description = excluded.description
   where public.platform_settings.value is distinct from excluded.value;
  get diagnostics n_key = row_count;

  -- the free stage = the LAWYER30 row's window; today's open claims are never closed (least start)
  update public.verified_library_trial_campaign vc
     set starts_at = least(vc.starts_at, p_start), ends_at = v_end
   where vc.slug = 'library_30d_launch_v3'
     and (vc.starts_at is distinct from least(vc.starts_at, p_start) or vc.ends_at is distinct from v_end);
  get diagnostics n_row = row_count;

  insert into public.laws_offer_claims (user_id, stage, redemption_id, created_at)
  select distinct on (r.user_id) r.user_id, public.laws_offer_stage(r.redeemed_at), r.id, r.redeemed_at
    from public.library_trial_coupon_redemptions r
   order by r.user_id, r.redeemed_at
  on conflict (user_id) do nothing;
  get diagnostics n_claims = row_count;

  select vc.is_active, vc.starts_at, vc.ends_at into c
    from public.verified_library_trial_campaign vc where vc.slug = 'library_30d_launch_v3';
  raise notice 'laws_offer_set_stage1_start: start % — key changed: %, LAWYER30 rows changed: % (now active=% % → %), claims backfilled: %, stage now: %',
    p_start, n_key, n_row, c.is_active, c.starts_at, c.ends_at, n_claims, public.laws_offer_stage(now());

  return pg_catalog.jsonb_build_object(
    'ok', true,
    'start', p_start,
    'free_ends_at', v_end,
    'paid150_ends_at', p_start + 960 * interval '1 hour',
    'key_changed', n_key > 0,
    'campaign_rows_changed', n_row,
    'campaign', case when c.starts_at is null then null
                     else pg_catalog.jsonb_build_object('is_active', c.is_active, 'starts_at', c.starts_at, 'ends_at', c.ends_at) end,
    'claims_backfilled', n_claims,
    'stage_now', public.laws_offer_stage(now()));
end
$$;

comment on function public.laws_offer_set_stage1_start(timestamptz, boolean) is
  'l28 (20261229_10): the admin switch of the /laws-offer stages — stores platform_settings.laws_offer_stage1_starts_at AND moves the LAWYER30 row (library_30d_launch_v3) to [least(its start, p_start), p_start + 240 h) in one transaction (is_active untouched), then backfills laws_offer_claims. A second identical call changes nothing. Refuses a NEW start whose free stage is over unless p_force, and any start more than 60 days ahead. service_role / supabase_admin only.';

-- ── 8. privileges ────────────────────────────────────────────────────────────
do $priv$
declare
  f text;
begin
  foreach f in array array[
    'public.laws_offer_stage1_start()',
    'public.laws_offer_stage(timestamp with time zone)',
    'public.laws_offer_paid_check(uuid)',
    'public.laws_offer_paid_grant(uuid)',
    'public.laws_offer_set_stage1_start(timestamp with time zone, boolean)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
    if exists (select 1 from pg_catalog.pg_roles where rolname = 'supabase_admin') then
      execute format('grant execute on function %s to supabase_admin', f);
    end if;
  end loop;
  -- the pure twin reads nothing: anyone may call it
  execute 'grant execute on function public.laws_offer_stage_at(timestamp with time zone, timestamp with time zone) to service_role';
end
$priv$;

-- ── 9. self-check ────────────────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  s timestamptz := '2026-12-10 00:00:00+03';
  t record;
begin
  set local search_path = '';
  -- the twin's boundaries (the owner's start): free until 20 Dec 00:00, 150 until 19 Jan 00:00, then 300
  for t in select * from (values
      (null::timestamptz, '2026-12-07 12:00:00+03'::timestamptz, 'legacy'),
      (s, '2026-12-07 12:00:00+03', 'free'),
      (s, '2026-12-10 00:00:00+03', 'free'),
      (s, '2026-12-19 23:59:59.999999+03', 'free'),
      (s, '2026-12-20 00:00:00+03', 'paid150'),
      (s, '2027-01-18 23:59:59.999999+03', 'paid150'),
      (s, '2027-01-19 00:00:00+03', 'paid300'),
      (s, '2031-01-01 00:00:00+03', 'paid300')) v(st, at, want) loop
    if public.laws_offer_stage_at(t.st, t.at) is distinct from t.want then
      missing := missing || format(' stage_at(%s, %s) = %s, want %s;', t.st, t.at, public.laws_offer_stage_at(t.st, t.at), t.want);
    end if;
  end loop;
  if to_regclass('public.laws_offer_claims') is null
     or not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = 'public.laws_offer_claims'::regclass) then
    missing := missing || ' laws_offer_claims missing or RLS off;';
  end if;
  if pg_catalog.has_table_privilege('authenticated', 'public.laws_offer_claims', 'INSERT')
     or pg_catalog.has_table_privilege('authenticated', 'public.laws_offer_claims', 'UPDATE')
     or pg_catalog.has_table_privilege('anon', 'public.laws_offer_claims', 'SELECT') then
    missing := missing || ' laws_offer_claims is writable by a session or readable by anon;';
  end if;
  if pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)'::pg_catalog.regprocedure),
       'insert into public.laws_offer_claims') = 0 then
    missing := missing || ' the redeem function does not write the claim;';
  end if;
  if pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.redeem_verified_lawyer_trial_coupon(uuid, text, text, text, text)'::pg_catalog.regprocedure),
       'public.laws_offer_stage(now()) in (''paid150'', ''paid300'')') = 0 then
    missing := missing || ' the redeem function is not closed in the paid stages;';
  end if;
  if to_regprocedure('public.laws_offer_set_stage1_start(timestamp with time zone)') is not null then
    missing := missing || ' the one-argument setter is still there (an ambiguous overload);';
  end if;
  if pg_catalog.has_function_privilege('authenticated', 'public.laws_offer_set_stage1_start(timestamp with time zone, boolean)', 'EXECUTE')
     or pg_catalog.has_function_privilege('anon', 'public.laws_offer_paid_grant(uuid)', 'EXECUTE')
     or pg_catalog.has_function_privilege('authenticated', 'public.laws_offer_paid_grant(uuid)', 'EXECUTE')
     or pg_catalog.has_function_privilege('authenticated', 'public.laws_offer_paid_check(uuid)', 'EXECUTE') then
    missing := missing || ' a laws_offer function is callable by a session;';
  end if;
  if exists (select 1 from public.library_trial_coupon_redemptions r
              where not exists (select 1 from public.laws_offer_claims lc where lc.user_id = r.user_id)) then
    missing := missing || ' a LAWYER30 redemption has no claim;';
  end if;
  if missing <> '' then
    raise exception 'l28_laws_offer verify:%', missing;
  end if;
  raise notice 'l28_laws_offer verify: OK — stage twin (free until +240 h, 150 until +960 h, then 300), laws_offer_claims (own read only, every LAWYER30 redemption claimed), redeem writes the claim and is closed in paid150 / paid300, paid check / grant / setter (timestamptz, p_force) service role only; stage now: %',
    public.laws_offer_stage(now());
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261229_10 l28 /laws-offer in 3 stages (stage twin, claims, paid grant, admin switch)' as migration,
       to_regclass('public.laws_offer_claims') is not null
       and to_regprocedure('public.laws_offer_set_stage1_start(timestamp with time zone, boolean)') is not null
       and to_regprocedure('public.laws_offer_paid_grant(uuid)') is not null as ok;
