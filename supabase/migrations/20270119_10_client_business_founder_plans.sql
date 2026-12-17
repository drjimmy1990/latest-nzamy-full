-- =============================================================================
-- Migration: 20270119_10_client_business_founder_plans.sql   (verify id: r30_founder_plans)
-- =============================================================================
-- PURPOSE (release 30, track A; owner package v9, 16 Dec 2026, file 10 §2, §3,
-- §5; decision 10 and file 08): the CLIENT founder plan (496 seats) and the
-- COMPANY founder plan (9 seats), beside the lawyer's 1,096, which does not
-- change in count, price, window or rules.
--
--   A. Seats, window and pause PER CAMPAIGN, in the same table and functions:
--        platform_settings 'founder_client_campaign'   → campaign client-founder-2026
--        platform_settings 'founder_business_campaign' → campaign business-founder-2026
--        each {"starts_on","ends_on","capacity","sale_paused"}, Riyadh days, both
--        included; inserted only when missing. A missing or malformed row is a
--        CLOSED sale, never a default.
--   B. founder_seats gains status 'lapsed' (the yearly plan was not renewed: the
--        status ended, the seat stays taken) and lapsed_at.
--   C. founder_reserve_seat / founder_activate are re-created from their LATEST
--        bodies (20261127_10 §3, 20261215_11) WORD FOR WORD, plus one early branch:
--        an order of kind 'plan' whose item is one of the two founder plans goes to
--        founder_plan_reserve / founder_plan_activate, under the SAME advisory lock.
--        Reserve answers: reserved | demo_account | already_member | not_eligible |
--        closed | paused | full. Activate: activated | already | not_paid |
--        not_eligible | full. Unlike the lawyer plan (decision 2 of 20261127_10), a
--        payment that arrives after its 15-minute hold ended AND after the last seat
--        went is 'full': file 10 §5 acceptance 4 says the count is never passed. The
--        code then grants nothing and sends the order to the refund review.
--        founder_revoke, founder_release_order and founder_release_expired already
--        work by order, for any campaign: unchanged.
--   D. founder_plan_seats(): per campaign the state (closed | pre | open | paused |
--        full | ended) on the database clock, and the counts. Checkout, the landing
--        pages and the admin screen read it. founder_seat_summary() (lawyer) unchanged.
--   E. founder_sync_continuity(user | null): a seat's ends_at follows the yearly plan
--        it was sold with — a renewal that starts by the end + founder_grace_days() (7)
--        moves it, a refunded renewal moves it back — and a seat past its end and the
--        grace becomes 'lapsed'. Never back to active by itself. A frozen account and
--        one with a paid order still waiting for its grant are left alone.
--   F. founder_plan_reminders: one notice per
--        seat and step (30 / 7 / 1 days, 0 = it ended), however often the daily job runs.
--   G. founder_manual_grant / founder_manual_revoke: the emergency exception — a super
--        admin only, a written reason of 10–300 characters, an audit event in the same
--        transaction, and a seat of the campaign is taken.
--   H. subscription_plans 'biz-sm-pro' (tier pro, corporate, 24,988 a year): the plan a
--        company founder's order activates. Insert only.
--   I. Three functions that read founder_seats of ANY campaign now read the lawyer's
--        only, patched in place from whatever body runs today: library_counter_real (the
--        public founder counter), office_plan_entitled (the lawyers' office tools),
--        founder_storage_usage (the lawyers' storage alert). Skipped when absent.
--
-- WHO CAN DO WHAT — every function: SECURITY DEFINER, search_path '', EXECUTE for
--   service_role only. founder_plan_reminders: RLS on, no policy, service_role only.
--
-- HOW TO RUN (file on the server at its repo path):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20270119_10_client_business_founder_plans.sql
--   Expect: NOTICE  r30_founder_plans verify: OK …  and a row with `t`.
--
-- RUN ORDER: after 20261215_11, 20261204_20, 20261220_40 and 20270117_10. Either order
--   with the deploy: without this file the new code answers «باب الاشتراك مغلق حاليًا»
--   for both plans and writes no order; with it, the old code sells neither.
--   THE SALE OPENS when both this file and the code are in: to prepare without selling,
--   pause both campaigns from the admin founder screen.
--   Idempotent: safe to run again. Do NOT re-run 20261127_10, 20261215_11, 20261220_40,
--   20261206_70 or 20261202_80 after it (re-run THIS file if one of them was).
--
-- ROLLBACK (before any sale; after one, pause the two campaigns instead — a paid seat
--   is never deleted):
--   begin;
--     delete from public.platform_settings where key in ('founder_client_campaign', 'founder_business_campaign');
--     drop function if exists public.founder_plan_reserve(uuid, uuid), public.founder_plan_activate(uuid),
--       public.founder_plan_seats(), public.founder_plan_taken(text, uuid[]), public.founder_plan_config(text),
--       public.founder_sync_continuity(uuid),
--       public.founder_manual_grant(uuid, uuid, text, text), public.founder_manual_revoke(uuid, uuid, text),
--       public.founder_grace_days();
--     drop table if exists public.founder_plan_reminders;
--     -- no subscription may point at the plan:  delete from public.subscription_plans where id = 'biz-sm-pro';
--     -- then re-run 20261127_10 §3 and 20261215_11 (the two founder functions without the branch)
--   commit;
-- =============================================================================

begin;
set local lock_timeout = '5s';

-- ── 0. preconditions ─────────────────────────────────────────────────────────
do $pre$
begin
  if to_regclass('public.founder_seats') is null or to_regclass('public.payment_orders') is null
     or to_regclass('public.subscriptions') is null or to_regclass('public.subscription_plans') is null
     or to_regclass('public.platform_settings') is null or to_regclass('public.admin_audit_events') is null
     or to_regclass('public.platform_staff') is null or to_regclass('public.account_suspension_freezes') is null then
    raise exception '20270119_10: founder_seats, payment_orders, subscriptions, subscription_plans, platform_settings, admin_audit_events, platform_staff and account_suspension_freezes must all exist';
  end if;
  if to_regprocedure('public.founder_activate(uuid)') is null
     or pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.founder_activate(uuid)'::regprocedure), 'pending_verification') = 0
     or pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.founder_activate(uuid)'::regprocedure), 'independent_output') > 0 then
    raise exception '20270119_10: run 20261215_11_founder_activate_no_independent_output.sql first';
  end if;
  if to_regprocedure('public.founder_seat_counted(uuid, uuid)') is null
     or to_regprocedure('public.merge_payment_order_metadata(uuid, jsonb)') is null
     or to_regprocedure('public.is_demo_user(uuid)') is null then
    raise exception '20270119_10: run 20261127_10, 20261022_30 and 20261125_50 first';
  end if;
end
$pre$;

-- ── A. the two campaigns' settings (an admin's later value is kept) ──────────
insert into public.platform_settings (key, value, description) values
  ('founder_client_campaign',
   '{"starts_on": "2026-12-17", "ends_on": "2027-01-25", "capacity": 496, "sale_paused": false}'::jsonb,
   'حملة «باقة العميل المؤسس»: أول يوم وآخر يوم للبيع بتوقيت الرياض (اليومان داخلان)، وعدد المقاعد، وإيقاف البيع مؤقتاً. غياب الإعداد أو خلله = البيع مغلق (20270119_10)'),
  -- review M2: the company sale is set up PAUSED — the owner has not decided to sell it yet; he opens it from the admin screen
  ('founder_business_campaign',
   '{"starts_on": "2026-12-17", "ends_on": "2027-01-25", "capacity": 9, "sale_paused": true}'::jsonb,
   'حملة «باقة الشركة المؤسسة»: أول يوم وآخر يوم للبيع بتوقيت الرياض (اليومان داخلان)، وعدد المقاعد، وإيقاف البيع مؤقتاً. غياب الإعداد أو خلله = البيع مغلق (20270119_10)')
on conflict (key) do nothing;

-- ── H. the plan a company founder's order activates ──────────────────────────
insert into public.subscription_plans (id, tier, audience, name_ar, name_en, price_monthly, price_yearly, sort_order, active, features, limits)
values ('biz-sm-pro', 'pro', 'corporate', 'باقة الشركات الاحترافية', 'Companies — Professional', 0, 24988, 2, true, '[]'::jsonb, '{}'::jsonb)
on conflict (id) do nothing;

-- ── B. the seat's new state ──────────────────────────────────────────────────
alter table public.founder_seats add column if not exists lapsed_at timestamptz;
alter table public.founder_seats drop constraint if exists founder_seats_status_check;
alter table public.founder_seats add constraint founder_seats_status_check
  check (status in ('reserved', 'pending_verification', 'active', 'released', 'revoked', 'lapsed'));
comment on column public.founder_seats.lapsed_at is
  'When a client / company founder seat lost its status because the yearly plan was not renewed (founder_sync_continuity, 20270119_10). The seat stays taken and does not return by itself.';

-- ── C1. the campaign's own facts ─────────────────────────────────────────────
create or replace function public.founder_grace_days()
returns int
language sql
immutable
security definer
set search_path = ''
as $$ select 7 $$;
comment on function public.founder_grace_days() is
  'Days after the paid year in which a renewal keeps the client / company founder status (owner v9 file 10: «مهلة التجديد»; the platform had no number, 7 chosen in 20270119_10). founderCampaigns.ts FOUNDER_PLAN_GRACE_DAYS is the same number.';

create or replace function public.founder_plan_config(p_campaign text)
returns table (buyer text, plan_id text, tier text, keeps_tiers text[], configured boolean,
               starts_on date, ends_on date, capacity int, sale_paused boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  -- what each campaign sells is fixed here; what an admin may change is the setting
  if p_campaign = 'client-founder-2026' then
    buyer := 'individual'; plan_id := 'ind-ai'; tier := 'ai'; keeps_tiers := array['ai', 'pro', 'max'];
    select s.value into v from public.platform_settings s where s.key = 'founder_client_campaign';
  elsif p_campaign = 'business-founder-2026' then
    buyer := 'corporate'; plan_id := 'biz-sm-pro'; tier := 'pro'; keeps_tiers := array['pro', 'max', 'corp', 'enterprise'];
    select s.value into v from public.platform_settings s where s.key = 'founder_business_campaign';
  else
    return;
  end if;
  configured := false;
  capacity := 0;
  sale_paused := true;
  if pg_catalog.jsonb_typeof(v) = 'object'
     and (v ->> 'starts_on') ~ '^\d{4}-\d{2}-\d{2}$' and (v ->> 'ends_on') ~ '^\d{4}-\d{2}-\d{2}$'
     and pg_catalog.jsonb_typeof(v -> 'capacity') = 'number' and (v ->> 'capacity') ~ '^[0-9]{1,6}$'
     and pg_catalog.jsonb_typeof(v -> 'sale_paused') = 'boolean' then
    begin
      starts_on := (v ->> 'starts_on')::date;
      ends_on := (v ->> 'ends_on')::date;
      capacity := (v ->> 'capacity')::int;
      sale_paused := (v ->> 'sale_paused')::boolean;
      configured := ends_on >= starts_on;
    exception when others then
      starts_on := null; ends_on := null; capacity := 0; sale_paused := true; configured := false;
    end;
  end if;
  return next;
end $$;
comment on function public.founder_plan_config(text) is
  'One founder plan campaign: the account type, the plan and the tier it sells (fixed), and its setting parsed strictly — anything missing or malformed gives configured = false, a closed sale (20270119_10). No row for an unknown campaign. Service role only.';

-- seats taken: active, lapsed, a live hold, and a hold whose order is already paid
-- (its grant is on its way). Test, demo and test-mode seats never count.
create or replace function public.founder_plan_taken(p_campaign text, p_except uuid[])
returns int
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int
    from public.founder_seats s
    left join public.payment_orders o on o.id = s.order_id
   where s.campaign_id = p_campaign
     and not (s.id = any (coalesce(p_except, '{}'::uuid[])))
     and (s.status in ('active', 'pending_verification', 'lapsed')
          or (s.status = 'reserved' and (s.reserved_until > pg_catalog.now() or o.status = 'paid')))
     and public.founder_seat_counted(s.user_id, s.order_id);
$$;
comment on function public.founder_plan_taken(text, uuid[]) is
  'Seats of one founder plan campaign that are taken, leaving out p_except (20270119_10). Call under the founder seats lock before taking one. Service role only.';

-- ── C2. reserve / activate a client or company founder seat ──────────────────
create or replace function public.founder_plan_reserve(p_user uuid, p_order uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_order record;
  v_cfg   record;
  v_cur   record;   -- the user's reserved or active seat of this campaign
  v_own   record;   -- the seat that already carries p_order
  v_day   date := (pg_catalog.now() at time zone 'Asia/Riyadh')::date;
  v_until timestamptz := pg_catalog.now() + interval '15 minutes';
begin
  if p_user is null or p_order is null then
    raise exception 'founder_plan_reserve: p_user and p_order are required' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('founder_seats:founder-2026'));

  select o.id, o.user_id, o.kind, o.item_id, o.status, o.metadata ->> 'gateway_mode' as gateway_mode into v_order
    from public.payment_orders o where o.id = p_order;
  if v_order.id is null or v_order.user_id is distinct from p_user or v_order.kind <> 'plan' then
    raise exception 'founder_plan_reserve: % is not a founder plan order of this user', p_order using errcode = '22023';
  end if;
  select * into v_cfg from public.founder_plan_config(v_order.item_id);
  if v_cfg.buyer is null then
    raise exception 'founder_plan_reserve: % is not a founder plan order of this user', p_order using errcode = '22023';
  end if;

  if public.is_demo_user(p_user) and coalesce(v_order.gateway_mode, '') <> 'test' then
    return 'demo_account';
  end if;

  select s.id, s.status, s.reserved_until, po.status as order_status into v_cur
    from public.founder_seats s
    left join public.payment_orders po on po.id = s.order_id
   where s.campaign_id = v_order.item_id and s.user_id = p_user
     and s.status in ('reserved', 'pending_verification', 'active');
  if v_cur.id is not null
     and (v_cur.status in ('active', 'pending_verification') or v_cur.order_status = 'paid') then
    return 'already_member';
  end if;

  if not exists (select 1 from public.profiles p where p.id = p_user and p.user_type = v_cfg.buyer) then
    return 'not_eligible';
  end if;
  if not v_cfg.configured or v_day < v_cfg.starts_on or v_day > v_cfg.ends_on then
    return 'closed';
  end if;
  if v_cfg.sale_paused then
    return 'paused';
  end if;

  select s.id, s.status into v_own from public.founder_seats s where s.order_id = p_order;
  if v_own.id is not null and v_own.id is distinct from v_cur.id and v_own.status <> 'released' then
    raise exception 'founder_plan_reserve: order % already holds a % seat', p_order, v_own.status using errcode = '22023';
  end if;

  -- a live hold is already counted; anything else needs a free seat
  if not coalesce(v_cur.reserved_until > pg_catalog.now(), false)
     and public.founder_plan_taken(v_order.item_id, array_remove(array[v_cur.id], null)) >= v_cfg.capacity then
    return 'full';
  end if;

  if v_own.id is not null and v_own.id is distinct from v_cur.id then
    if v_cur.id is not null then
      update public.founder_seats set status = 'released' where id = v_cur.id;
    end if;
    update public.founder_seats set status = 'reserved', reserved_until = v_until where id = v_own.id;
  elsif v_cur.id is not null then
    update public.founder_seats set order_id = p_order, reserved_until = v_until where id = v_cur.id;
  else
    insert into public.founder_seats (campaign_id, user_id, order_id, status, reserved_until)
    values (v_order.item_id, p_user, p_order, 'reserved', v_until);
  end if;
  return 'reserved';
end $$;
comment on function public.founder_plan_reserve(uuid, uuid) is
  'A 15-minute hold on a client / company founder seat for an unpaid plan order, atomic under the founder seats lock: reserved | demo_account | already_member | not_eligible | closed | paused | full (20270119_10). Called by founder_reserve_seat. Service role only.';

create or replace function public.founder_plan_activate(p_order uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_order  record;
  v_cfg    record;
  v_own    record;   -- the seat that carries p_order
  v_cur    record;   -- the user's OTHER reserved or active seat of this campaign
  v_ends   timestamptz := pg_catalog.now() + interval '12 months';
begin
  if p_order is null then
    raise exception 'founder_plan_activate: p_order is required' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('founder_seats:founder-2026'));

  select o.id, o.user_id, o.kind, o.item_id, o.status into v_order from public.payment_orders o where o.id = p_order;
  if v_order.id is null or v_order.kind <> 'plan' then
    raise exception 'founder_plan_activate: % is not a founder plan order', p_order using errcode = '22023';
  end if;
  select * into v_cfg from public.founder_plan_config(v_order.item_id);
  if v_cfg.buyer is null then
    raise exception 'founder_plan_activate: % is not a founder plan order', p_order using errcode = '22023';
  end if;
  if v_order.status <> 'paid' then
    return 'not_paid';
  end if;

  select s.id, s.status, s.reserved_until into v_own from public.founder_seats s where s.order_id = p_order;
  if v_own.status in ('active', 'revoked', 'lapsed') then
    return 'already';
  end if;

  select s.id, s.status, s.reserved_until, po.status as order_status into v_cur
    from public.founder_seats s
    left join public.payment_orders po on po.id = s.order_id
   where s.campaign_id = v_order.item_id and s.user_id = v_order.user_id
     and s.status in ('reserved', 'pending_verification', 'active') and s.id is distinct from v_own.id;
  if v_cur.id is not null and (v_cur.status in ('active', 'pending_verification') or v_cur.order_status = 'paid') then
    perform public.merge_payment_order_metadata(p_order, '{"founder": "already_member"}'::jsonb);
    return 'already';
  end if;

  if not exists (select 1 from public.profiles p where p.id = v_order.user_id and p.user_type = v_cfg.buyer) then
    if v_own.status = 'reserved' then
      update public.founder_seats set status = 'released' where id = v_own.id;
    end if;
    perform public.merge_payment_order_metadata(p_order, '{"founder": "not_eligible"}'::jsonb);
    return 'not_eligible';
  end if;

  -- the count is never passed (file 10 §5, acceptance 4): a hold still counted
  -- becomes the seat; a hold that ended needs a free one
  if not (coalesce(v_own.status = 'reserved' and v_own.reserved_until > pg_catalog.now(), false)
          or coalesce(v_cur.reserved_until > pg_catalog.now(), false))
     and public.founder_plan_taken(v_order.item_id, array_remove(array[v_own.id, v_cur.id], null)) >= v_cfg.capacity then
    if v_own.status = 'reserved' then
      update public.founder_seats set status = 'released' where id = v_own.id;
    end if;
    perform public.merge_payment_order_metadata(p_order, '{"founder": "full"}'::jsonb);
    return 'full';
  end if;

  if v_own.id is not null then
    if v_cur.id is not null then
      update public.founder_seats set status = 'released' where id = v_cur.id;
    end if;
    update public.founder_seats set status = 'active', activated_at = pg_catalog.now(), ends_at = v_ends where id = v_own.id;
  elsif v_cur.id is not null then
    update public.founder_seats
       set order_id = p_order, status = 'active', activated_at = pg_catalog.now(), ends_at = v_ends where id = v_cur.id;
  else
    insert into public.founder_seats (campaign_id, user_id, order_id, status, activated_at, ends_at)
    values (v_order.item_id, v_order.user_id, p_order, 'active', pg_catalog.now(), v_ends);
  end if;
  perform public.merge_payment_order_metadata(p_order, '{"founder": "activated"}'::jsonb);
  return 'activated';
end $$;
comment on function public.founder_plan_activate(uuid) is
  'The client / company founder seat of a PAID plan order, under the founder seats lock: activated | already | not_paid | not_eligible | full (20270119_10). A replay changes nothing. Never past the capacity: full / not_eligible / already_member are written to metadata.founder for the refund review. The plan itself is granted by the code after this. Called by founder_activate. Service role only.';

-- ── C3. the two doors, from their latest bodies + one branch each ────────────
create or replace function public.founder_reserve_seat(p_user uuid, p_order uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_campaign constant text := 'founder-2026';
  v_order  record;
  v_cur    record;   -- the user's reserved, pending_verification or active seat
  v_own    record;   -- the seat that already carries p_order
  v_lim    record;
  v_taken  int;
begin
  if p_user is null or p_order is null then
    raise exception 'founder_reserve_seat: p_user and p_order are required' using errcode = '22023';
  end if;

  -- 20270119_10: an order of a client / company founder plan takes a seat of its
  -- own campaign, by its own rules. Everything below is the lawyer's, unchanged.
  if exists (select 1 from public.payment_orders o
              where o.id = p_order and o.kind = 'plan'
                and o.item_id in ('client-founder-2026', 'business-founder-2026')) then
    return public.founder_plan_reserve(p_user, p_order);
  end if;

  perform pg_advisory_xact_lock(hashtext('founder_seats:founder-2026'));

  select o.id, o.user_id, o.kind, o.metadata ->> 'gateway_mode' as gateway_mode into v_order
    from public.payment_orders o where o.id = p_order;
  if v_order.id is null or v_order.user_id is distinct from p_user or v_order.kind <> 'membership' then
    raise exception 'founder_reserve_seat: % is not a membership order of this user', p_order
      using errcode = '22023';
  end if;

  -- 20261125_50 (S3): a demo account never reserves a seat with real money.
  -- 20261127_10 (decision 3): it may in Moyasar TEST mode (the checkout's
  -- metadata.gateway_mode = 'test'); founder_seat_counted keeps that seat out
  -- of every count.
  if public.is_demo_user(p_user) and coalesce(v_order.gateway_mode, '') <> 'test' then
    return 'demo_account';
  end if;

  select s.id, s.status, s.reserved_until, po.status as order_status into v_cur
    from public.founder_seats s
    left join public.payment_orders po on po.id = s.order_id
   where s.campaign_id = c_campaign and s.user_id = p_user
     and s.status in ('reserved', 'pending_verification', 'active');

  -- 20261127_10: a paid seat waiting for the licence check is a membership too
  if v_cur.id is not null
     and (v_cur.status in ('active', 'pending_verification') or v_cur.order_status = 'paid') then
    return 'already_member';
  end if;

  -- 20261127_10 (decision 1): a lawyer whose signup is still pending (held
  -- for review included) may pay; the seat activates when the admin approves
  -- him and is refunded in full when the admin rejects him. A rejected,
  -- suspended or missing lawyer row is still refused.
  if not exists (select 1 from public.lawyer_profiles lp
                  where lp.user_id = p_user and lp.verification_status in ('verified', 'pending')) then
    return 'not_verified';
  end if;

  -- 20261122_10 (owner, 17 Nov): the founder plan is for a licensed advocate
  -- only; a consultant (م١٨) is refused before any payment.
  if exists (select 1 from public.lawyer_profiles lp
              where lp.user_id = p_user and lp.practice_kind is distinct from 'advocate') then
    return 'not_advocate';
  end if;

  if not public.founder_campaign_active(now()) then
    return 'closed';
  end if;

  select * into v_lim from public.founder_campaign_limits();
  if v_lim.sale_paused then
    return 'paused';
  end if;

  select s.id, s.status into v_own from public.founder_seats s where s.order_id = p_order;
  if v_own.id is not null and v_own.id is distinct from v_cur.id and v_own.status <> 'released' then
    raise exception 'founder_reserve_seat: order % already holds a % seat', p_order, v_own.status
      using errcode = '22023';
  end if;

  -- a live reservation is already counted; anything else needs a free seat.
  -- 20261127_10: paid seats waiting for verification count; test / demo /
  -- test-mode seats never do (founder_seat_counted).
  if not coalesce(v_cur.reserved_until > now(), false) then
    select count(*) into v_taken
      from public.founder_seats s
     where s.campaign_id = c_campaign
       and s.id is distinct from v_cur.id
       and (s.status in ('active', 'pending_verification')
            or (s.status = 'reserved' and s.reserved_until > now()))
       and public.founder_seat_counted(s.user_id, s.order_id);
    if v_taken >= v_lim.capacity then
      return 'full';
    end if;
  end if;

  if v_own.id is not null and v_own.id is distinct from v_cur.id then
    -- p_order sits on a seat released earlier (order_id is UNIQUE): bring that
    -- row back; the user's other reservation, if any, is released first
    if v_cur.id is not null then
      update public.founder_seats set status = 'released' where id = v_cur.id;
    end if;
    update public.founder_seats
       set status = 'reserved', reserved_until = now() + interval '15 minutes'
     where id = v_own.id;
  elsif v_cur.id is not null then
    -- a declined card, a retry: the SAME seat moves to the new order
    update public.founder_seats
       set order_id = p_order, reserved_until = now() + interval '15 minutes'
     where id = v_cur.id;
  else
    insert into public.founder_seats (campaign_id, user_id, order_id, status, reserved_until)
    values (c_campaign, p_user, p_order, 'reserved', now() + interval '15 minutes');
  end if;

  return 'reserved';
end $$;

comment on function public.founder_reserve_seat(uuid, uuid) is
  'Reserves a founder seat for 15 minutes under the seats lock (20261101_10; advocate only since 20261122_10; 15 minutes since 20261124_10, owner ٣; demo accounts refused since 20261125_50, S3 — in live mode only since 20261127_10; a pending lawyer may reserve and test / demo / test-mode seats never count since 20261127_10): reserved | already_member | full | closed | paused | not_verified | not_advocate | demo_account. An unpaid reservation of the same user is moved to the new order (a retry). Service role only. 20270119_10: a client / company founder plan order goes to founder_plan_reserve.';

create or replace function public.founder_activate(p_order uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_campaign constant text := 'founder-2026';
  v_order    record;
  v_own      record;   -- the seat that carries p_order
  v_cur      record;   -- the user's OTHER reserved, pending_verification or active seat
  v_lim      record;
  v_taken    int;
  v_target   uuid;
  v_ends     timestamptz := now() + interval '12 months';
  v_verified boolean;
  v_oversold boolean := false;
begin
  if p_order is null then
    raise exception 'founder_activate: p_order is required' using errcode = '22023';
  end if;

  -- 20270119_10: an order of a client / company founder plan takes a seat of its
  -- own campaign, by its own rules. Everything below is the lawyer's, unchanged.
  if exists (select 1 from public.payment_orders o
              where o.id = p_order and o.kind = 'plan'
                and o.item_id in ('client-founder-2026', 'business-founder-2026')) then
    return public.founder_plan_activate(p_order);
  end if;

  perform pg_advisory_xact_lock(hashtext('founder_seats:founder-2026'));

  select o.id, o.user_id, o.kind, o.status into v_order from public.payment_orders o where o.id = p_order;
  if v_order.id is null or v_order.kind <> 'membership' then
    raise exception 'founder_activate: % is not a membership order', p_order using errcode = '22023';
  end if;
  if v_order.status <> 'paid' then
    return 'not_paid';
  end if;

  select s.id, s.status, s.reserved_until into v_own from public.founder_seats s where s.order_id = p_order;
  if v_own.status in ('active', 'revoked') then
    return 'already';
  end if;

  select s.id, s.status, s.reserved_until into v_cur
    from public.founder_seats s
   where s.campaign_id = c_campaign and s.user_id = v_order.user_id
     and s.status in ('reserved', 'pending_verification', 'active') and s.id is distinct from v_own.id;
  if v_cur.status in ('active', 'pending_verification') then
    perform public.merge_payment_order_metadata(p_order, '{"founder": "already_member"}'::jsonb);
    return 'already';
  end if;

  v_verified := exists (select 1 from public.lawyer_profiles lp
                         where lp.user_id = v_order.user_id and lp.verification_status = 'verified');
  -- 20261127_10 (decision 1): only a PENDING lawyer waits; a rejected,
  -- suspended or missing lawyer row is the refund case it always was
  if not v_verified
     and not exists (select 1 from public.lawyer_profiles lp
                      where lp.user_id = v_order.user_id and lp.verification_status = 'pending') then
    perform public.merge_payment_order_metadata(p_order, '{"founder": "not_verified"}'::jsonb);
    return 'not_verified';
  end if;

  -- 20261127_10 (decision 2): a PAID order is never refused for want of a
  -- seat. A seat that is not already counted (the order's own live
  -- reservation or pending seat, or the user's other live reservation that
  -- this call takes over) is taken past capacity when none is free, and the
  -- order is marked founder_oversold for the admin.
  if not (coalesce(v_own.status = 'pending_verification', false)
          or coalesce(v_own.status = 'reserved' and v_own.reserved_until > now(), false)
          or coalesce(v_cur.reserved_until > now(), false)) then
    select * into v_lim from public.founder_campaign_limits();
    select count(*) into v_taken
      from public.founder_seats s
     where s.campaign_id = c_campaign
       and s.id is distinct from v_own.id
       and s.id is distinct from v_cur.id
       and (s.status in ('active', 'pending_verification')
            or (s.status = 'reserved' and s.reserved_until > now()))
       and public.founder_seat_counted(s.user_id, s.order_id);
    v_oversold := v_taken >= v_lim.capacity;
  end if;

  if not v_verified then
    -- paid, licence not checked yet: the seat is held (counted, never
    -- expiring) until the admin approves (→ this function again) or rejects
    -- (→ the full refund, founder_revoke)
    if v_own.id is not null then
      if v_cur.id is not null then
        update public.founder_seats set status = 'released' where id = v_cur.id;
      end if;
      v_target := v_own.id;
      update public.founder_seats
         set status = 'pending_verification', reserved_until = null
       where id = v_target;
    elsif v_cur.id is not null then
      v_target := v_cur.id;
      update public.founder_seats
         set order_id = p_order, status = 'pending_verification', reserved_until = null
       where id = v_target;
    else
      insert into public.founder_seats (campaign_id, user_id, order_id, status)
      values (c_campaign, v_order.user_id, p_order, 'pending_verification')
      returning id into v_target;
    end if;
    perform public.merge_payment_order_metadata(p_order,
      case when v_oversold then '{"founder": "pending_verification", "founder_oversold": true}'::jsonb
           else '{"founder": "pending_verification"}'::jsonb end);
    return 'pending_verification';
  end if;

  if v_own.id is not null then
    if v_cur.id is not null then
      update public.founder_seats set status = 'released' where id = v_cur.id;
    end if;
    v_target := v_own.id;
    update public.founder_seats
       set status = 'active', activated_at = now(), ends_at = v_ends
     where id = v_target;
  elsif v_cur.id is not null then
    v_target := v_cur.id;
    update public.founder_seats
       set order_id = p_order, status = 'active', activated_at = now(), ends_at = v_ends
     where id = v_target;
  else
    insert into public.founder_seats (campaign_id, user_id, order_id, status, activated_at, ends_at)
    values (c_campaign, v_order.user_id, p_order, 'active', now(), v_ends)
    returning id into v_target;
  end if;

  insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at)
  values (v_target, v_order.user_id, 'drafting_work', 6, 6, v_ends),
         -- 20261124_10 (owner ٨ / ١٥ / ١٨): 100 founder points for the library
         -- assistant only = 20 questions at 5 points, ending with the seat
         (v_target, v_order.user_id, 'library_question', 20, 20, v_ends);

  perform public.library_grant_access(v_order.user_id, 'lib-founder', 'purchase', 365, null,
                                      p_order, 'founder membership', null);

  update public.lawyer_profiles set founder_badge = true where user_id = v_order.user_id;

  -- founder_oversold is written only when THIS call took a seat past
  -- capacity; a pending seat activated later keeps the flag it got then
  perform public.merge_payment_order_metadata(p_order,
    case when v_oversold then '{"founder": "activated", "founder_oversold": true}'::jsonb
         else '{"founder": "activated"}'::jsonb end);
  return 'activated';
end $$;

comment on function public.founder_activate(uuid) is
  'Activates the founder membership of a PAID membership order under the seats lock (20261101_10): activated | already | not_paid | not_verified | pending_verification. Never full since 20261127_10 (decision 2): a seat past capacity is still given and metadata.founder_oversold = true. A pending lawyer (20261127_10, decision 1) gets a pending_verification seat (counted, never expiring) until the admin approves him — then this function again activates it. Seat active 12 months, credits drafting_work 6 + library_question 20 (20261124_10: 100 points for the library assistant at 5 a question; no independent_output since 20261215_11, LAWYER30 spec v3.4 §7.2), lib-founder 365 days from the end of any running library grant, badge. not_verified writes metadata.founder. Does not check the window. Service role only. 20270119_10: a client / company founder plan order goes to founder_plan_activate.';

-- ── D. what checkout, the landing pages and the admin read ───────────────────
create or replace function public.founder_plan_seats()
returns table (campaign_id text, state text, capacity int, active int, reserved int, seats_left int,
               test_seats int, lapsed int, manual int, starts_on date, ends_on date)
language sql
stable
security definer
set search_path = ''
as $$
  with c as (
    select w.id, f.*, public.founder_plan_taken(w.id, null) as taken,
           (pg_catalog.now() at time zone 'Asia/Riyadh')::date as today
      from (values ('client-founder-2026'), ('business-founder-2026')) as w(id)
      cross join lateral public.founder_plan_config(w.id) f
  ), s as (
    select s.campaign_id as id, s.status, s.order_id,
           s.status = 'reserved' and (s.reserved_until > pg_catalog.now() or o.status = 'paid') as held,
           public.founder_seat_counted(s.user_id, s.order_id) as counted
      from public.founder_seats s
      left join public.payment_orders o on o.id = s.order_id
     where s.campaign_id in ('client-founder-2026', 'business-founder-2026')
       and s.status in ('reserved', 'active', 'lapsed')
  ), n as (
    select s.id,
           count(*) filter (where s.counted and s.status = 'active')::int as active,
           count(*) filter (where s.counted and s.held)::int as reserved,
           count(*) filter (where not s.counted and (s.status <> 'reserved' or s.held))::int as test_seats,
           count(*) filter (where s.counted and s.status = 'lapsed')::int as lapsed,
           count(*) filter (where s.order_id is null and s.status in ('active', 'lapsed'))::int as manual
      from s group by s.id
  )
  select c.id,
         case when not c.configured then 'closed'
              when c.today < c.starts_on then 'pre'
              when c.today > c.ends_on then 'ended'
              when c.sale_paused then 'paused'
              when c.taken >= c.capacity then 'full'
              else 'open' end,
         c.capacity, coalesce(n.active, 0), coalesce(n.reserved, 0), greatest(c.capacity - c.taken, 0),
         coalesce(n.test_seats, 0), coalesce(n.lapsed, 0), coalesce(n.manual, 0), c.starts_on, c.ends_on
    from c left join n on n.id = c.id;
$$;
comment on function public.founder_plan_seats() is
  'The client and company founder plans, one row each: state (closed | pre | open | paused | full | ended) on the database clock, capacity, active, reserved (live or paid holds), seats_left (never below 0), test_seats (never counted), lapsed, manual (given by the team), and the sale days (20270119_10). The lawyer plan keeps founder_seat_summary(). Service role only.';

-- ── E. the status follows the yearly plan ────────────────────────────────────
create or replace function public.founder_sync_continuity(p_user uuid default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_grace   interval := pg_catalog.make_interval(days => public.founder_grace_days());
  v_seat    record;
  v_cfg     record;
  v_own     record;        -- the plan row the seat was sold (or given) with
  v_cover   timestamptz;   -- the end of the unbroken paid time
  v_next    timestamptz;
  v_checked int := 0;
  v_moved   int := 0;
  v_lapsed  jsonb := '[]'::jsonb;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('founder_seats:founder-2026'));

  for v_seat in
    select s.id, s.user_id, s.campaign_id, s.order_id, s.ends_at
      from public.founder_seats s
     where s.campaign_id in ('client-founder-2026', 'business-founder-2026') and s.status = 'active'
       and (p_user is null or s.user_id = p_user)
       -- a frozen account gets its days back when the freeze is lifted (20261127_60)
       and not exists (select 1 from public.account_suspension_freezes f
                        where f.user_id = s.user_id and f.lifted_at is null)
     order by s.id
  loop
    v_checked := v_checked + 1;
    select * into v_cfg from public.founder_plan_config(v_seat.campaign_id);
    select sub.id, sub.current_period_end into v_own
      from public.subscriptions sub
     where sub.user_id = v_seat.user_id
       and (sub.metadata ->> 'order_id' = v_seat.order_id::text or sub.metadata ->> 'founder_seat_id' = v_seat.id::text)
     limit 1;

    v_cover := v_seat.ends_at;
    if v_own.current_period_end is not null then
      v_cover := v_own.current_period_end;
      loop
        -- the next yearly period of the same plan level or above that starts before
        -- the grace runs out. Only a year somebody PAID for counts (review M1): a
        -- year given by staff or by a code is not a renewal. A replaced row counts
        -- while its order stays paid; a refunded or withdrawn one does not. An
        -- open-ended paid row covers a year on.
        select max(coalesce(sub.current_period_end, pg_catalog.now() + interval '12 months')) into v_next
          from public.subscriptions sub
         where sub.user_id = v_seat.user_id and sub.id <> v_own.id
           and sub.tier = any (v_cfg.keeps_tiers)
           and sub.current_period_start <= v_cover + v_grace
           and coalesce(sub.current_period_end, pg_catalog.now() + interval '12 months') > v_cover
           and (sub.billing_cycle = 'yearly' or sub.current_period_end is null
                or sub.current_period_end - sub.current_period_start >= interval '360 days')
           and sub.status in ('active', 'expired', 'past_due', 'cancelled')
           and exists (select 1 from public.payment_orders o where o.id::text = sub.metadata ->> 'order_id' and o.status = 'paid');
        exit when v_next is null;
        v_cover := v_next;
      end loop;
      if v_cover is distinct from v_seat.ends_at then
        update public.founder_seats set ends_at = v_cover where id = v_seat.id;
        v_moved := v_moved + 1;
      end if;
    end if;

    if pg_catalog.now() >= v_cover + v_grace
       -- a renewal already paid whose grant has not landed keeps the status
       and not exists (select 1 from public.payment_orders o
                        where o.user_id = v_seat.user_id and o.kind = 'plan' and o.status = 'paid'
                          and o.fulfilled_at is null and o.paid_at > pg_catalog.now() - interval '14 days') then
      update public.founder_seats set status = 'lapsed', lapsed_at = pg_catalog.now() where id = v_seat.id;
      v_lapsed := v_lapsed || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object(
        'seat_id', v_seat.id, 'user_id', v_seat.user_id, 'campaign_id', v_seat.campaign_id));
    end if;
  end loop;

  return pg_catalog.jsonb_build_object('checked', v_checked, 'moved', v_moved, 'lapsed', v_lapsed);
end $$;
comment on function public.founder_sync_continuity(uuid) is
  'Moves ends_at of the active client / company founder seats (one user, or all) to the end of their unbroken yearly plan, and ends the status («lapsed») once founder_grace_days() have passed with no renewal (20270119_10). Never brings a lapsed seat back; leaves frozen accounts and paid renewals waiting for their grant alone. {checked, moved, lapsed: [{seat_id, user_id, campaign_id}]}. Called after a plan grant, after a refund and by the daily job. Service role only.';

-- ── F. one notice per seat, yearly end and step ──────────────────────────────
create table if not exists public.founder_plan_reminders (
  seat_id     uuid not null references public.founder_seats(id) on delete cascade,
  cycle_end   date not null,
  days_before int  not null constraint founder_plan_reminders_days_check check (days_before in (30, 7, 1, 0)),
  user_id     uuid not null references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (seat_id, cycle_end, days_before)
);
alter table public.founder_plan_reminders enable row level security;
revoke all on table public.founder_plan_reminders from public, anon, authenticated;
grant select, insert, update, delete on table public.founder_plan_reminders to service_role;
comment on table public.founder_plan_reminders is
  'Which renewal notices (30 / 7 / 1 days before the end, 0 = the status ended) a client / company founder already got, so the daily job never repeats one (20270119_10). RLS on, no policy: service role only.';

-- ── G. the emergency exception: a super admin, a written reason, an audit row ─
create or replace function public.founder_manual_grant(p_actor uuid, p_user uuid, p_campaign text, p_note text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_note  text := pg_catalog.btrim(coalesce(p_note, ''));
  v_cfg   record;
  v_cur   record;
  v_rank  int;
  v_start timestamptz := pg_catalog.now();
  v_end   timestamptz;
  v_prev  jsonb;
  v_seat  uuid;
  v_sub   uuid;
begin
  if p_actor is null or p_user is null or pg_catalog.length(v_note) not between 10 and 300 then
    return pg_catalog.jsonb_build_object('state', 'invalid');
  end if;
  perform 1 from public.platform_staff s join public.profiles p on p.id = s.user_id
    where s.user_id = p_actor and s.staff_role = 'super_admin' and p.user_type = 'admin'
    for share of s, p;
  if not found then
    return pg_catalog.jsonb_build_object('state', 'not_authorized');
  end if;
  select * into v_cfg from public.founder_plan_config(p_campaign);
  if v_cfg.buyer is null or not v_cfg.configured then
    return pg_catalog.jsonb_build_object('state', 'invalid');
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('founder_seats:founder-2026'));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('grant_plan_subscription:' || p_user::text, 0));

  if not exists (select 1 from public.profiles p where p.id = p_user and p.user_type = v_cfg.buyer) then
    return pg_catalog.jsonb_build_object('state', 'not_eligible');
  end if;
  select s.id, s.status, po.status as order_status into v_cur
    from public.founder_seats s left join public.payment_orders po on po.id = s.order_id
   where s.campaign_id = p_campaign and s.user_id = p_user and s.status in ('reserved', 'pending_verification', 'active');
  if v_cur.id is not null and (v_cur.status <> 'reserved' or v_cur.order_status = 'paid') then
    return pg_catalog.jsonb_build_object('state', 'already_member');
  end if;
  if public.founder_plan_taken(p_campaign, array_remove(array[v_cur.id], null)) >= v_cfg.capacity then
    return pg_catalog.jsonb_build_object('state', 'full');
  end if;

  -- the plan, by the paid grant's own window: a higher plan is never replaced, the
  -- same level continues from its end, a lower one is replaced today
  v_rank := case v_cfg.tier when 'ai' then 2 when 'pro' then 3 end;
  if exists (select 1 from public.subscriptions s
              where s.user_id = p_user and s.status = 'active'
                and (s.current_period_end is null or s.current_period_end > pg_catalog.now())
                and (case s.tier when 'enterprise' then 6 when 'corp' then 5 when 'max' then 4 when 'pro' then 3
                                 when 'ai' then 2 when 'shield' then 1 else 0 end > v_rank
                     or (s.tier = v_cfg.tier and s.current_period_end is null))) then
    return pg_catalog.jsonb_build_object('state', 'higher_plan');
  end if;
  select greatest(v_start, max(s.current_period_end) filter (where s.tier = v_cfg.tier)),
         coalesce(pg_catalog.jsonb_agg(s.id::text), '[]'::jsonb)
    into v_start, v_prev
    from public.subscriptions s
   where s.user_id = p_user and s.status = 'active'
     and (s.current_period_end is null or s.current_period_end > pg_catalog.now());
  v_end := v_start + interval '12 months';

  if v_cur.id is not null then
    update public.founder_seats set status = 'released' where id = v_cur.id;
  end if;
  insert into public.founder_seats (campaign_id, user_id, status, activated_at, ends_at)
  values (p_campaign, p_user, 'active', pg_catalog.now(), v_end)
  returning id into v_seat;

  update public.subscriptions s set status = 'cancelled', cancelled_at = pg_catalog.now(), updated_at = pg_catalog.now()
   where s.user_id = p_user and s.status = 'active';
  insert into public.subscriptions (user_id, plan_id, tier, billing_cycle, status, started_at, current_period_start,
                                    current_period_end, auto_renew, metadata)
  values (p_user, v_cfg.plan_id, v_cfg.tier, 'yearly', 'active', pg_catalog.now(), v_start, v_end, false,
          pg_catalog.jsonb_build_object('founder_seat_id', v_seat, 'method', 'admin', 'replaced_ids', v_prev))
  returning id into v_sub;

  insert into public.admin_audit_events (actor_id, actor_type, action, target_type, target_id, before_state, after_state, metadata)
  values (p_actor, 'admin', 'founder_manual_granted', 'profile', p_user::text, null,
          pg_catalog.jsonb_build_object('campaign_id', p_campaign, 'seat_id', v_seat, 'subscription_id', v_sub, 'ends_at', v_end),
          pg_catalog.jsonb_build_object('reason', v_note));
  return pg_catalog.jsonb_build_object('state', 'granted', 'seat_id', v_seat, 'subscription_id', v_sub, 'ends_at', v_end);
end $$;
comment on function public.founder_manual_grant(uuid, uuid, text, text) is
  'The emergency exception of owner v9 file 10 §5 (acceptance 1): a super admin gives one client / company founder year without a payment, with a written reason (10–300 characters), the audit event in the same transaction, and a seat of the campaign taken; works while the sale is closed or paused, never past the capacity. state: granted | invalid | not_authorized | not_eligible | already_member | full | higher_plan (20270119_10). Service role only.';

create or replace function public.founder_manual_revoke(p_actor uuid, p_seat uuid, p_note text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_note text := pg_catalog.btrim(coalesce(p_note, ''));
  v_seat record;
  v_sub  record;
begin
  if p_actor is null or p_seat is null or pg_catalog.length(v_note) not between 10 and 300 then
    return pg_catalog.jsonb_build_object('state', 'invalid');
  end if;
  perform 1 from public.platform_staff s join public.profiles p on p.id = s.user_id
    where s.user_id = p_actor and s.staff_role = 'super_admin' and p.user_type = 'admin'
    for share of s, p;
  if not found then
    return pg_catalog.jsonb_build_object('state', 'not_authorized');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('founder_seats:founder-2026'));
  -- a PAID seat leaves by the refund, never here
  select s.id, s.user_id, s.campaign_id into v_seat from public.founder_seats s
   where s.id = p_seat and s.order_id is null and s.status = 'active'
     and s.campaign_id in ('client-founder-2026', 'business-founder-2026');
  if v_seat.id is null then
    return pg_catalog.jsonb_build_object('state', 'not_found');
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('grant_plan_subscription:' || v_seat.user_id::text, 0));

  update public.founder_seats set status = 'revoked' where id = v_seat.id;
  select s.id, s.started_at, s.metadata into v_sub from public.subscriptions s
   where s.user_id = v_seat.user_id and s.metadata ->> 'founder_seat_id' = v_seat.id::text limit 1;
  if v_sub.id is not null then
    update public.subscriptions set status = 'cancelled', cancelled_at = pg_catalog.now(), updated_at = pg_catalog.now()
     where id = v_sub.id and status = 'active';
    -- what it had replaced comes back, as finish_payment_refund does (20261204_20)
    if found and not exists (select 1 from public.subscriptions s
                              where s.user_id = v_seat.user_id and s.status = 'active'
                                and (s.current_period_end is null or s.current_period_end > pg_catalog.now())) then
      update public.subscriptions s set status = 'active', cancelled_at = null, updated_at = pg_catalog.now()
       where s.user_id = v_seat.user_id and s.status = 'cancelled' and s.cancelled_at = v_sub.started_at
         and s.id::text in (select pg_catalog.jsonb_array_elements_text(coalesce(v_sub.metadata -> 'replaced_ids', '[]'::jsonb)))
         and (s.current_period_end is null or s.current_period_end > pg_catalog.now())
         and not exists (select 1 from public.payment_orders o
                          where o.id::text = s.metadata ->> 'order_id' and o.status in ('refunded', 'voided'));
    end if;
  end if;
  insert into public.admin_audit_events (actor_id, actor_type, action, target_type, target_id, before_state, after_state, metadata)
  values (p_actor, 'admin', 'founder_manual_revoked', 'profile', v_seat.user_id::text,
          pg_catalog.jsonb_build_object('campaign_id', v_seat.campaign_id, 'seat_id', v_seat.id), null,
          pg_catalog.jsonb_build_object('reason', v_note));
  return pg_catalog.jsonb_build_object('state', 'revoked', 'user_id', v_seat.user_id);
end $$;
comment on function public.founder_manual_revoke(uuid, uuid, text) is
  'Takes back a founder year given by founder_manual_grant (never a paid one): the seat is free again, its plan row ends, what it replaced comes back, and the reason is audited. state: revoked | invalid | not_authorized | not_found (20270119_10). Service role only.';

-- ── I. three readers that mean the LAWYER's founder seats only ────────────────
-- Patched in the body that runs today, so nothing else in them changes.
do $patch$
declare
  v_def text;
  v_new text;
begin
  if to_regprocedure('public.library_counter_real(text)') is not null then
    v_def := pg_catalog.pg_get_functiondef('public.library_counter_real(text)'::regprocedure);
    if pg_catalog.strpos(v_def, 'founder-2026') = 0 then
      v_new := pg_catalog.replace(v_def, 'where fs.status = ''active''', 'where fs.campaign_id = ''founder-2026'' and fs.status = ''active''');
      if v_new = v_def then raise exception '20270119_10: library_counter_real changed — its founder seats cannot be narrowed'; end if;
      execute v_new;
    end if;
  else
    raise notice '20270119_10: library_counter_real is not here — skipped';
  end if;

  if to_regprocedure('public.office_plan_entitled(uuid)') is not null then
    v_def := pg_catalog.pg_get_functiondef('public.office_plan_entitled(uuid)'::regprocedure);
    if pg_catalog.strpos(v_def, 'founder-2026') = 0 then
      v_new := pg_catalog.replace(v_def, 'f.status = ''''active''''', 'f.campaign_id = ''''founder-2026'''' and f.status = ''''active''''');
      if v_new = v_def then raise exception '20270119_10: office_plan_entitled changed — its founder seats cannot be narrowed'; end if;
      execute v_new;
    end if;
  else
    raise notice '20270119_10: office_plan_entitled is not here — skipped';
  end if;

  if to_regprocedure('public.founder_storage_usage()') is not null then
    v_def := pg_catalog.pg_get_functiondef('public.founder_storage_usage()'::regprocedure);
    if pg_catalog.strpos(v_def, 'founder-2026') = 0 then
      v_new := pg_catalog.replace(v_def, 'where s.status = ''active''', 'where s.campaign_id = ''founder-2026'' and s.status = ''active''');
      if v_new = v_def then raise exception '20270119_10: founder_storage_usage changed — its founder seats cannot be narrowed'; end if;
      execute v_new;
    end if;
  else
    raise notice '20270119_10: founder_storage_usage is not here — skipped';
  end if;
end
$patch$;

-- ── privileges: service role only ────────────────────────────────────────────
do $gr$
declare
  fn text;
begin
  foreach fn in array array[
    'public.founder_grace_days()', 'public.founder_plan_config(text)', 'public.founder_plan_taken(text, uuid[])',
    'public.founder_plan_reserve(uuid, uuid)', 'public.founder_plan_activate(uuid)',
    'public.founder_reserve_seat(uuid, uuid)', 'public.founder_activate(uuid)', 'public.founder_plan_seats()',
    'public.founder_sync_continuity(uuid)', 'public.founder_manual_grant(uuid, uuid, text, text)',
    'public.founder_manual_revoke(uuid, uuid, text)'] loop
    execute pg_catalog.format('revoke all on function %s from public, anon, authenticated', fn);
    execute pg_catalog.format('grant execute on function %s to service_role', fn);
  end loop;
end
$gr$;

-- ── verify (raises → the whole file rolls back) ──────────────────────────────
do $verify$
declare
  fn  text;
  who text;
  v_r text := pg_catalog.pg_get_functiondef('public.founder_reserve_seat(uuid, uuid)'::regprocedure);
  v_a text := pg_catalog.pg_get_functiondef('public.founder_activate(uuid)'::regprocedure);
begin
  if pg_catalog.strpos(v_r, 'founder_plan_reserve') = 0 or pg_catalog.strpos(v_r, '''verified'', ''pending''') = 0
     or pg_catalog.strpos(v_r, 'not_advocate') = 0 or pg_catalog.strpos(v_r, '15 minutes') = 0
     or pg_catalog.strpos(v_r, 'demo_account') = 0 or pg_catalog.strpos(v_r, 'founder_seat_counted') = 0 then
    raise exception '20270119_10 verify: founder_reserve_seat misses the branch or lost a lawyer rule';
  end if;
  if pg_catalog.strpos(v_a, 'founder_plan_activate') = 0 or pg_catalog.strpos(v_a, 'pending_verification') = 0
     or pg_catalog.strpos(v_a, 'founder_oversold') = 0 or pg_catalog.strpos(v_a, 'library_question') = 0
     or pg_catalog.strpos(v_a, 'independent_output') > 0 then
    raise exception '20270119_10 verify: founder_activate misses the branch or lost a lawyer rule';
  end if;
  foreach fn in array array[
    'public.founder_grace_days()', 'public.founder_plan_config(text)', 'public.founder_plan_taken(text, uuid[])',
    'public.founder_plan_reserve(uuid, uuid)', 'public.founder_plan_activate(uuid)',
    'public.founder_reserve_seat(uuid, uuid)', 'public.founder_activate(uuid)', 'public.founder_plan_seats()',
    'public.founder_sync_continuity(uuid)', 'public.founder_manual_grant(uuid, uuid, text, text)',
    'public.founder_manual_revoke(uuid, uuid, text)'] loop
    if not (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p where p.oid = fn::regprocedure) then
      raise exception '20270119_10 verify: % is not SECURITY DEFINER with an empty search_path', fn;
    end if;
    foreach who in array array['public', 'anon', 'authenticated'] loop
      if has_function_privilege(who, fn, 'EXECUTE') then raise exception '20270119_10 verify: % can EXECUTE %', who, fn; end if;
    end loop;
    if not has_function_privilege('service_role', fn, 'EXECUTE') then
      raise exception '20270119_10 verify: service_role cannot EXECUTE %', fn;
    end if;
  end loop;
  foreach who in array array['anon', 'authenticated'] loop
    if has_table_privilege(who, 'public.founder_plan_reminders', 'SELECT, INSERT, UPDATE, DELETE') then
      raise exception '20270119_10 verify: % reaches founder_plan_reminders', who;
    end if;
  end loop;
  if not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = 'public.founder_plan_reminders'::regclass) then
    raise exception '20270119_10 verify: RLS is off on founder_plan_reminders';
  end if;
  if (select count(*) from public.founder_plan_seats()) <> 2
     or exists (select 1 from public.founder_plan_seats() s where s.state = 'closed' or s.seats_left < 0) then
    raise exception '20270119_10 verify: founder_plan_seats does not give two configured campaigns';
  end if;
  if not exists (select 1 from public.subscription_plans p where p.id = 'biz-sm-pro' and p.tier = 'pro') then
    raise exception '20270119_10 verify: the plan biz-sm-pro (tier pro) is missing';
  end if;
  raise notice 'r30_founder_plans verify: OK — 2 campaigns, lawyer rules kept, service role only';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select 'r30_founder_plans: client and company founder plans (seats, status, reminders, exception)' as step,
       (select count(*) = 2 from public.founder_plan_seats()) as ok;
