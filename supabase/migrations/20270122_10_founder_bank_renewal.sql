-- =============================================================================
-- Migration: 20270122_10_founder_bank_renewal.sql   (verify id: r33_founder_bank_renewal)
-- =============================================================================
-- PURPOSE (release 33, track A; owner v10, 19 Dec 2026, R30 Q2: «يُحتسب التجديد
-- الذي يسجله فريق الإدارة بعد التحصيل البنكي الفعلي وتستمر به صفة المؤسس»):
-- the team records a client / company founder's yearly renewal paid by bank
-- transfer, and the founder status continues.
--
--   A. payment_orders.source accepts 'bank_transfer' (every value allowed before
--      stays allowed), and a bank reference is used once: a unique index on
--      metadata.bank_reference of those orders.
--   B. founder_bank_renewal(actor, user, amount_halalas, reference, transfer_date,
--      note, confirm_amount) — one transaction, under the founder seats lock and the
--      user's plan lock:
--        * the actor is a super admin (re-checked here; the route asks the same);
--        * the same reference again: the same user, amount and date → 'already'
--          (nothing changes), anything else → 'reference_used'. Compared with Latin
--          digits, upper case, and no spaces, hyphens or slashes; kept as typed too;
--        * the account holds an ACTIVE client / company founder seat (a lapsed
--          one → 'lapsed': the status never comes back by itself);
--        * the transfer day (Riyadh) is from 60 days before the paid year ends
--          to founder_grace_days() after it, and not in the future;
--        * the amount, VAT included, is at least the yearly price of the plan the
--          campaign sells (subscription_plans.price_yearly, before VAT, + 15 %);
--        * any other amount above it → 'confirm_amount' with expected_halalas, until the
--          call says confirm_amount; the order and the audit row then say so;
--        * no plan but the founder's own rows is running, whatever day it ends; not a
--          test account; not frozen.
--      It writes a PAID payment order (kind 'plan', the campaign's plan, source
--      'bank_transfer', live, fulfilled at once, paid on the transfer day, with its
--      receipt number: the customer's tax invoice, as for any paid order) and the
--      next yearly plan row from the end of the paid year, exactly as a paid
--      renewal does (grant_plan_subscription: the running rows are cancelled and
--      listed in replaced_ids), then calls founder_sync_continuity, checks that
--      the seat's end moved, and writes the audit event.
--      Answers {state}: recorded | already | invalid | future_date | not_authorized
--      | reference_used | not_founder | lapsed | frozen | test_account | too_early
--      | too_late | below_price | no_price | other_plan | confirm_amount.
--
-- WHO CAN DO WHAT — SECURITY DEFINER, search_path '', EXECUTE for service_role only.
--
-- HOW TO RUN (file on the server at its repo path):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20270122_10_founder_bank_renewal.sql
--   Then: supabase/migrations/_verify_parts/20270122_10_founder_bank_renewal.sql — every line t.
--
-- RUN ORDER: after 20270119_10. Either order with the deploy: without this file the
--   new admin form answers «غير متاح بعد» and writes nothing.
--   Idempotent: safe to run again.
--
-- ROLLBACK (before any renewal was recorded; after one, keep the function — a paid
--   order is never deleted):
--   begin;
--     drop function if exists public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean);
--     drop index if exists public.payment_orders_bank_reference_key;
--     -- only while no row has source 'bank_transfer':
--     alter table public.payment_orders drop constraint payment_orders_source_check,
--       add constraint payment_orders_source_check check (source in ('checkout','renewal','payment_link','admin'));
--   commit;
-- =============================================================================

begin;
set local lock_timeout = '5s';

-- ── 0. preconditions ─────────────────────────────────────────────────────────
do $pre$
begin
  if to_regprocedure('public.founder_sync_continuity(uuid)') is null
     or to_regprocedure('public.founder_plan_config(text)') is null
     or to_regprocedure('public.founder_grace_days()') is null then
    raise exception '20270122_10: run 20270119_10_client_business_founder_plans.sql first';
  end if;
  if to_regprocedure('public.next_receipt_number()') is null then
    raise exception '20270122_10: next_receipt_number is missing — run 20261022_10 first';
  end if;
  if to_regprocedure('public.is_test_account(uuid)') is null then
    raise exception '20270122_10: is_test_account is missing — run 20261127_80 first';
  end if;
  if to_regclass('public.admin_audit_events') is null or to_regclass('public.platform_staff') is null
     or to_regclass('public.account_suspension_freezes') is null then
    raise exception '20270122_10: admin_audit_events, platform_staff and account_suspension_freezes must exist';
  end if;
end
$pre$;

-- ── A. the source and the one-time reference ─────────────────────────────────
do $src$
declare
  v_def text;
  v_bad text;
begin
  select pg_catalog.pg_get_constraintdef(c.oid) into v_def
    from pg_catalog.pg_constraint c
   where c.conrelid = 'public.payment_orders'::regclass and c.conname = 'payment_orders_source_check';
  if v_def is null or pg_catalog.strpos(v_def, '''bank_transfer''') = 0 then
    select pg_catalog.string_agg(distinct o.source, ', ') into v_bad
      from public.payment_orders o
     where o.source not in ('checkout', 'renewal', 'payment_link', 'admin', 'bank_transfer');
    if v_bad is not null then
      raise exception '20270122_10: payment_orders holds sources the new check would refuse: % — nothing changed', v_bad;
    end if;
    alter table public.payment_orders drop constraint if exists payment_orders_source_check;
    alter table public.payment_orders add constraint payment_orders_source_check
      check (source in ('checkout', 'renewal', 'payment_link', 'admin', 'bank_transfer'));
  end if;
end
$src$;

create unique index if not exists payment_orders_bank_reference_key
  on public.payment_orders ((metadata ->> 'bank_reference'))
  where source = 'bank_transfer';
comment on index public.payment_orders_bank_reference_key is
  '20270122_10: a bank transfer reference records one renewal only (founder_bank_renewal).';

-- ── B. the renewal the team records ──────────────────────────────────────────
create or replace function public.founder_bank_renewal(
  p_actor uuid,
  p_user uuid,
  p_amount_halalas integer,
  p_reference text,
  p_transfer_date date,
  p_note text default null,
  p_confirm_amount boolean default false)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_typed   text := pg_catalog.btrim(coalesce(p_reference, ''));
  -- one key for one transfer however it is typed: Arabic-Indic and Persian digits as Latin
  -- ones; no spaces, direction marks, hyphens or dashes, slashes
  v_ref     text := pg_catalog.upper(pg_catalog.regexp_replace(
                      pg_catalog.translate(v_typed, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
                      '[\s\u00A0\u061C\u200B-\u200F\u202A-\u202F\u2066-\u2069\u2010-\u2015\u2212/\\-]', '', 'g'));
  v_note    text := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  v_today   date := (pg_catalog.now() at time zone 'Asia/Riyadh')::date;
  v_prior   record;
  v_seat    record;
  v_cfg     record;
  v_price   numeric;
  v_full    bigint;        -- the yearly price with VAT, in halalas
  v_confirmed boolean;     -- a different amount, recorded because the team confirmed it
  v_end_day date;
  v_start   timestamptz;
  v_end     timestamptz;
  v_net     int;
  v_prev    jsonb;
  v_order   uuid;
  v_sub     uuid;
  v_after   timestamptz;
begin
  if p_actor is null or p_user is null or p_amount_halalas is null or p_amount_halalas <= 0
     or p_transfer_date is null or pg_catalog.length(v_ref) < 4 or pg_catalog.length(v_typed) > 64
     or (v_note is not null and pg_catalog.length(v_note) > 300) then
    return pg_catalog.jsonb_build_object('state', 'invalid');
  end if;
  if p_transfer_date > v_today then
    return pg_catalog.jsonb_build_object('state', 'future_date');
  end if;
  perform 1 from public.platform_staff s join public.profiles p on p.id = s.user_id
    where s.user_id = p_actor and s.staff_role = 'super_admin' and p.user_type = 'admin'
    for share of s, p;
  if not found then
    return pg_catalog.jsonb_build_object('state', 'not_authorized');
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('founder_seats:founder-2026'));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('grant_plan_subscription:' || p_user::text, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('bank_reference:' || v_ref));

  -- the same call again changes nothing; the reference never serves twice
  select o.id, o.user_id, o.total_halalas, o.metadata ->> 'transfer_date' as transfer_date into v_prior
    from public.payment_orders o
   where o.source = 'bank_transfer' and o.metadata ->> 'bank_reference' = v_ref;
  if v_prior.id is not null then
    if v_prior.user_id = p_user and v_prior.total_halalas = p_amount_halalas
       and v_prior.transfer_date = p_transfer_date::text then
      return pg_catalog.jsonb_build_object('state', 'already', 'order_id', v_prior.id);
    end if;
    return pg_catalog.jsonb_build_object('state', 'reference_used');
  end if;

  select s.id, s.campaign_id, s.ends_at into v_seat
    from public.founder_seats s
   where s.user_id = p_user and s.campaign_id in ('client-founder-2026', 'business-founder-2026') and s.status = 'active'
   order by s.ends_at desc nulls last
   limit 1;
  if v_seat.id is null then
    if exists (select 1 from public.founder_seats s
                where s.user_id = p_user and s.campaign_id in ('client-founder-2026', 'business-founder-2026')
                  and s.status = 'lapsed') then
      return pg_catalog.jsonb_build_object('state', 'lapsed');
    end if;
    return pg_catalog.jsonb_build_object('state', 'not_founder');
  end if;
  if exists (select 1 from public.account_suspension_freezes f where f.user_id = p_user and f.lifted_at is null) then
    return pg_catalog.jsonb_build_object('state', 'frozen');
  end if;
  if public.is_test_account(p_user) then
    return pg_catalog.jsonb_build_object('state', 'test_account');
  end if;

  -- the seat's end as the paid years stand now (a renewal already paid moves it)
  perform public.founder_sync_continuity(p_user);
  select s.id, s.campaign_id, s.ends_at, s.status, s.order_id into v_seat from public.founder_seats s where s.id = v_seat.id;
  if v_seat.status <> 'active' then
    return pg_catalog.jsonb_build_object('state', 'lapsed');
  end if;
  if v_seat.ends_at is null then
    return pg_catalog.jsonb_build_object('state', 'invalid');
  end if;
  v_end_day := (v_seat.ends_at at time zone 'Asia/Riyadh')::date;
  if p_transfer_date < v_end_day - 60 then
    return pg_catalog.jsonb_build_object('state', 'too_early', 'ends_at', v_seat.ends_at);
  end if;
  if p_transfer_date > v_end_day + public.founder_grace_days() then
    return pg_catalog.jsonb_build_object('state', 'too_late', 'ends_at', v_seat.ends_at);
  end if;

  select * into v_cfg from public.founder_plan_config(v_seat.campaign_id);
  if v_cfg.plan_id is null then
    return pg_catalog.jsonb_build_object('state', 'invalid');
  end if;
  -- the yearly price stored for the plan the campaign sells, before VAT (R30 Q5:
  -- the plan is renewed at its own price; the 15 % is never on it)
  select p.price_yearly into v_price from public.subscription_plans p where p.id = v_cfg.plan_id;
  if v_price is null or v_price <= 0 then
    return pg_catalog.jsonb_build_object('state', 'no_price');
  end if;
  v_full := pg_catalog.round(v_price * 115)::bigint;
  if p_amount_halalas < v_full then
    return pg_catalog.jsonb_build_object('state', 'below_price', 'min_halalas', v_full);
  end if;

  -- the next year starts where the paid year ends. Only the founder's own rows are replaced:
  -- the year the seat was sold or given with, and a paid yearly renewal of the same plan.
  -- Any other plan still running, whatever day it ends, is another purchase and stays
  -- (fix round, MONEY-review Minor 1); so does a row running past the new start.
  v_start := greatest(v_seat.ends_at, pg_catalog.now());
  v_end := v_start + interval '12 months';
  if exists (select 1 from public.subscriptions s
              where s.user_id = p_user and s.status = 'active'
                and (s.current_period_end is null or s.current_period_end > v_start
                     or (s.current_period_end > pg_catalog.now()
                         and not (coalesce(s.metadata ->> 'founder_seat_id' = v_seat.id::text, false)
                                  or coalesce(s.metadata ->> 'order_id' = v_seat.order_id::text, false)
                                  or (s.plan_id = v_cfg.plan_id and s.billing_cycle = 'yearly'
                                      and exists (select 1 from public.payment_orders o
                                                   where o.id::text = s.metadata ->> 'order_id' and o.user_id = p_user
                                                     and o.status = 'paid')))))) then
    return pg_catalog.jsonb_build_object('state', 'other_plan');
  end if;

  -- the last question: an amount that is not the price is recorded only when the team says
  -- it is what arrived (a typing mistake becomes a tax invoice; MONEY-review I3)
  v_confirmed := p_amount_halalas <> v_full;
  if v_confirmed and not coalesce(p_confirm_amount, false) then
    return pg_catalog.jsonb_build_object('state', 'confirm_amount', 'expected_halalas', v_full);
  end if;

  v_net := pg_catalog.round(p_amount_halalas * 100.0 / 115)::int;
  insert into public.payment_orders (user_id, merchant, kind, item_id, billing, net_halalas, vat_halalas, total_halalas,
                                     vat_mode, status, live, source, receipt_number, paid_at, fulfilled_at, metadata)
  values (p_user, 'platform', 'plan', v_cfg.plan_id, 'yearly', v_net, p_amount_halalas - v_net, p_amount_halalas,
          'inclusive', 'paid', true, 'bank_transfer', public.next_receipt_number(),
          (p_transfer_date::timestamp + time '12:00') at time zone 'Asia/Riyadh', pg_catalog.now(),
          pg_catalog.jsonb_build_object('bank_reference', v_ref, 'bank_reference_typed', v_typed,
                                        'transfer_date', p_transfer_date::text,
                                        'expected_halalas', v_full, 'amount_confirmed', v_confirmed,
                                        'recorded_by', p_actor::text, 'founder_renewal', v_seat.campaign_id,
                                        'founder_seat_id', v_seat.id::text, 'note', v_note))
  returning id into v_order;

  select coalesce(pg_catalog.jsonb_agg(s.id::text order by s.id), '[]'::jsonb) into v_prev
    from public.subscriptions s where s.user_id = p_user and s.status = 'active';
  update public.subscriptions s set status = 'cancelled', cancelled_at = pg_catalog.now(), updated_at = pg_catalog.now()
   where s.user_id = p_user and s.status = 'active';
  insert into public.subscriptions (user_id, plan_id, tier, billing_cycle, status, started_at, current_period_start,
                                    current_period_end, auto_renew, metadata)
  values (p_user, v_cfg.plan_id, v_cfg.tier, 'yearly', 'active', pg_catalog.now(), v_start, v_end, false,
          pg_catalog.jsonb_build_object('order_id', v_order::text, 'method', 'bank_transfer', 'replaced_ids', v_prev))
  returning id into v_sub;

  perform public.founder_sync_continuity(p_user);
  select s.ends_at into v_after from public.founder_seats s where s.id = v_seat.id and s.status = 'active';
  if v_after is distinct from v_end then
    raise exception 'founder_bank_renewal: the founder seat did not follow the renewed year (% instead of %)', v_after, v_end;
  end if;

  insert into public.admin_audit_events (actor_id, actor_type, action, target_type, target_id, before_state, after_state, metadata)
  values (p_actor, 'admin', 'founder_bank_renewal_recorded', 'profile', p_user::text,
          pg_catalog.jsonb_build_object('seat_id', v_seat.id, 'ends_at', v_seat.ends_at),
          pg_catalog.jsonb_build_object('order_id', v_order, 'subscription_id', v_sub, 'ends_at', v_end),
          pg_catalog.jsonb_build_object('campaign_id', v_seat.campaign_id, 'amount_halalas', p_amount_halalas,
                                        'expected_halalas', v_full, 'amount_confirmed', v_confirmed,
                                        'bank_reference', v_ref, 'bank_reference_typed', v_typed,
                                        'transfer_date', p_transfer_date::text, 'note', v_note));
  return pg_catalog.jsonb_build_object('state', 'recorded', 'order_id', v_order, 'subscription_id', v_sub,
                                       'starts_at', v_start, 'ends_at', v_end, 'tier', v_cfg.tier);
end $$;
comment on function public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean) is
  'Owner v10 R30 Q2 (20270122_10): the super admin records a client / company founder''s yearly renewal paid by bank transfer — a paid order (source bank_transfer, one per reference) and the next yearly plan row from the end of the paid year, so founder_sync_continuity keeps the status; audited. Refuses: not a founder, a lapsed status, a transfer more than 60 days before the end or after the grace, an amount below the plan''s yearly price with VAT, a used reference, another running plan. An amount above the price asks to be confirmed and is marked so. The same call again answers already. Service role only.';

revoke all on function public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean) from public, anon, authenticated;
grant execute on function public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean) to service_role;

-- ── verify (raises → the whole file rolls back) ──────────────────────────────
do $verify$
declare
  fn  constant text := 'public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean)';
  who text;
begin
  if not (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p where p.oid = fn::regprocedure) then
    raise exception '20270122_10 verify: % is not SECURITY DEFINER with an empty search_path', fn;
  end if;
  foreach who in array array['public', 'anon', 'authenticated'] loop
    if has_function_privilege(who, fn, 'EXECUTE') then raise exception '20270122_10 verify: % can EXECUTE %', who, fn; end if;
  end loop;
  if not has_function_privilege('service_role', fn, 'EXECUTE') then
    raise exception '20270122_10 verify: service_role cannot EXECUTE %', fn;
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint c
                  where c.conrelid = 'public.payment_orders'::regclass and c.conname = 'payment_orders_source_check'
                    and pg_catalog.pg_get_constraintdef(c.oid) like '%bank_transfer%'
                    and pg_catalog.pg_get_constraintdef(c.oid) like '%payment_link%') then
    raise exception '20270122_10 verify: payment_orders_source_check does not allow bank_transfer with the old values';
  end if;
  if to_regclass('public.payment_orders_bank_reference_key') is null then
    raise exception '20270122_10 verify: the one-time bank reference index is missing';
  end if;
  raise notice 'r33_founder_bank_renewal verify: OK';
end
$verify$;

commit;

notify pgrst, 'reload schema';
