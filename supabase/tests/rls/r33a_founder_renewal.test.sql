-- r33a_founder_renewal.test.sql — the assertions of r33a_founder_renewal.sh (20270122_10).
-- Every check RAISES on failure.
\set ON_ERROR_STOP 1

create or replace function public.r33_is(p_label text, p_got text, p_want text) returns void language plpgsql as $$
begin if p_got is distinct from p_want then raise exception '% FAIL: got %, expected %', p_label, p_got, p_want; end if; end $$;
create or replace function public.r33_user(p_type text) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id) values (v);
  insert into public.profiles (id, user_type, display_name) values (v, p_type, 'r33');
  return v;
end $$;
-- a founder (given by the super admin) whose paid year ends in p_days days
create or replace function public.r33_founder(p_type text, p_campaign text, p_days int) returns uuid language plpgsql as $$
declare u uuid := public.r33_user(p_type); r jsonb; v_end timestamptz := now() + make_interval(days => p_days);
begin
  r := public.founder_manual_grant('00000000-0000-0000-0000-00000000f001', u, p_campaign, 'r33 test founder grant');
  if r ->> 'state' <> 'granted' then raise exception 'setup: manual grant answered %', r; end if;
  update public.founder_seats set ends_at = v_end where id = (r ->> 'seat_id')::uuid;
  update public.subscriptions set current_period_start = v_end - interval '12 months', current_period_end = v_end
   where id = (r ->> 'subscription_id')::uuid;
  return u;
end $$;
create or replace function public.r33_day(p int) returns date language sql as $$ select (now() at time zone 'Asia/Riyadh')::date + p $$;
create or replace function public.r33_renew(p_user uuid, p_amount int, p_ref text, p_date date, p_actor uuid default '00000000-0000-0000-0000-00000000f001', p_confirm boolean default false) returns text language sql as $$
  select public.founder_bank_renewal(p_actor, p_user, p_amount, p_ref, p_date, 'r33', p_confirm) ->> 'state' $$;

-- the two plans the campaigns sell carry a yearly price (the chain may not have ind-ai)
insert into public.subscription_plans (id, tier, audience, name_ar, name_en, price_monthly, price_yearly, sort_order, active, features, limits)
values ('ind-ai', 'ai', 'individual', 'الباقة الذكية', 'Smart', 29, 365, 1, true, '[]', '{}')
on conflict (id) do update set price_yearly = 365;
insert into public.subscription_plans (id, tier, audience, name_ar, name_en, price_monthly, price_yearly, sort_order, active, features, limits)
values ('r33-pro', 'pro', 'individual', 'باقة أخرى', 'Other', 99, 990, 2, true, '[]', '{}');
update public.platform_settings set value = value || '{"capacity": 400}'::jsonb where key in ('founder_client_campaign', 'founder_business_campaign');

do $$
declare
  u uuid := public.r33_founder('corporate', 'business-founder-2026', 20);
  seat uuid; ends0 timestamptz; ends1 timestamptz; o uuid; n int; price int := 24988 * 115;
begin
  select id, ends_at into seat, ends0 from public.founder_seats where user_id = u and status = 'active';
  -- R1 only the super admin
  perform public.r33_is('R1 a non-staff actor', public.r33_renew(u, price, 'TR-0001', public.r33_day(0), u), 'not_authorized');
  -- R2 not a founder
  perform public.r33_is('R2 not a founder', public.r33_renew(public.r33_user('corporate'), price, 'TR-0002', public.r33_day(0)), 'not_founder');
  -- R3 a date in the future
  perform public.r33_is('R3 future date', public.r33_renew(u, price, 'TR-0003', public.r33_day(1)), 'future_date');
  -- R4 below the plan's yearly price with VAT
  perform public.r33_is('R4 below the price', public.r33_renew(u, price - 1, 'TR-0004', public.r33_day(0)), 'below_price');
  -- R5 recorded: next year from the end, paid order, seat moved, audit row
  perform public.r33_is('R5 recorded', public.r33_renew(u, price, ' tr-0005 ', public.r33_day(0)), 'recorded');
  select ends_at into ends1 from public.founder_seats where id = seat;
  perform public.r33_is('R5 seat end moved a year', (ends1 = ends0 + interval '12 months')::text, 'true');
  select id into o from public.payment_orders where source = 'bank_transfer' and user_id = u;
  perform public.r33_is('R5 order', (select status || ' ' || kind || ' ' || item_id || ' ' || total_halalas || ' ' || (net_halalas + vat_halalas) || ' ' || live || ' ' || (fulfilled_at is not null) || ' ' || (metadata ->> 'bank_reference') || ' ' || (metadata ->> 'bank_reference_typed') || ' ' || (metadata ->> 'amount_confirmed') from public.payment_orders where id = o),
    'paid plan biz-sm-pro ' || price || ' ' || price || ' true true TR0005 tr-0005 false');
  perform public.r33_is('R5 receipt number', (select (receipt_number ~ '^NZ-[0-9]{4}-[0-9]{6,}$')::text from public.payment_orders where id = o), 'true');
  perform public.r33_is('R5 plan row', (select tier || ' ' || billing_cycle || ' ' || status || ' ' || (current_period_start = ends0) from public.subscriptions where metadata ->> 'order_id' = o::text), 'pro yearly active true');
  perform public.r33_is('R5 audit', (select count(*)::text from public.admin_audit_events where action = 'founder_bank_renewal_recorded' and target_id = u::text), '1');
  -- R6 the same call again changes nothing (reference normalised the same way)
  perform public.r33_is('R6 repeat', public.r33_renew(u, price, 'TR-0005', public.r33_day(0)), 'already');
  select count(*) into n from public.payment_orders where source = 'bank_transfer' and user_id = u;
  perform public.r33_is('R6 one order', n::text, '1');
  perform public.r33_is('R6 end unchanged', ((select ends_at from public.founder_seats where id = seat) = ends1)::text, 'true');
  -- R7 a used reference with anything else is refused
  perform public.r33_is('R7 used reference', public.r33_renew(u, price + 100, 'TR-0005', public.r33_day(0)), 'reference_used');
  perform public.r33_is('R7 used by another founder', public.r33_renew(public.r33_founder('corporate', 'business-founder-2026', 10), price, 'TR-0005', public.r33_day(0)), 'reference_used');
  -- R8 now the end is a year away: more than 60 days early
  perform public.r33_is('R8 too early', public.r33_renew(u, price, 'TR-0008', public.r33_day(0)), 'too_early');
  raise notice 'R1-R8 PASS: company founder renewal recorded once, refused otherwise';
end $$;

do $$
declare u uuid; v uuid; w uuid;
begin
  -- R9 61 days before the end is too early, 60 is accepted (client founder: ind-ai 365)
  u := public.r33_founder('individual', 'client-founder-2026', 61);
  perform public.r33_is('R9 61 days early', public.r33_renew(u, 365 * 115, 'TR-0009', public.r33_day(0)), 'too_early');
  v := public.r33_founder('individual', 'client-founder-2026', 60);
  perform public.r33_is('R9 60 days early', public.r33_renew(v, 365 * 115, 'TR-0009B', public.r33_day(0)), 'recorded');
  -- R10 inside the grace after the end: recorded, the year starts today
  v := public.r33_founder('individual', 'client-founder-2026', -3);
  perform public.r33_is('R10 in the grace', public.r33_renew(v, 365 * 115, 'TR-0010', public.r33_day(0)), 'recorded');
  perform public.r33_is('R10 still active', (select status from public.founder_seats where user_id = v), 'active');
  -- R11 past the grace: the status ended, nothing written
  w := public.r33_founder('individual', 'client-founder-2026', -10);
  perform public.r33_is('R11 past the grace', public.r33_renew(w, 365 * 115, 'TR-0011', public.r33_day(-9)), 'lapsed');
  perform public.r33_is('R11 no order', (select count(*)::text from public.payment_orders where user_id = w and source = 'bank_transfer'), '0');
  -- R12 a lawyer founder (the lawyer campaign) is not a client / company founder
  perform public.r33_is('R12 lawyer', public.r33_renew(public.r33_user('lawyer'), 365 * 115, 'TR-0012', public.r33_day(0)), 'not_founder');
  -- R13 a short reference
  perform public.r33_is('R13 bad reference', public.r33_renew(u, 365 * 115, 'ab', public.r33_day(0)), 'invalid');
  raise notice 'R9-R13 PASS: window, grace and inputs';
end $$;

-- Fix round (MONEY-review I3a, Minor 1, Minor 7)
do $$
declare
  u uuid; v uuid; w uuid; full_price int := 365 * 115; r jsonb; ref text;
begin
  -- R15 an amount that is not exactly the price asks first, writes nothing, and says the price
  u := public.r33_founder('individual', 'client-founder-2026', 20);
  r := public.founder_bank_renewal('00000000-0000-0000-0000-00000000f001', u, 419750, 'OV-0001', public.r33_day(0), null);
  perform public.r33_is('R15 ten times the price', (r ->> 'state') || ' ' || (r ->> 'expected_halalas'), 'confirm_amount 41975');
  perform public.r33_is('R15 one halala over', public.r33_renew(u, full_price + 1, 'OV-0001', public.r33_day(0)), 'confirm_amount');
  perform public.r33_is('R15 nothing written', (select count(*)::text from public.payment_orders where user_id = u), '0');
  -- R16 the confirmation never opens a lower price
  perform public.r33_is('R16 below stays refused', public.r33_renew(u, full_price - 1, 'OV-0001', public.r33_day(0), p_confirm => true), 'below_price');
  -- R17 confirmed: recorded, and both the order and the audit row say so, with the price
  perform public.r33_is('R17 confirmed', public.r33_renew(u, 45000, 'OV-0001', public.r33_day(0), p_confirm => true), 'recorded');
  perform public.r33_is('R17 order', (select (metadata ->> 'amount_confirmed') || ' ' || (metadata ->> 'expected_halalas') || ' ' || total_halalas from public.payment_orders where user_id = u), 'true 41975 45000');
  perform public.r33_is('R17 audit', (select (metadata ->> 'amount_confirmed') || ' ' || (metadata ->> 'expected_halalas') || ' ' || (metadata ->> 'amount_halalas') from public.admin_audit_events where action = 'founder_bank_renewal_recorded' and target_id = u::text), 'true 41975 45000');
  perform public.r33_is('R17 the same call, not confirmed, changes nothing', public.r33_renew(u, 45000, 'OV-0001', public.r33_day(0)), 'already');
  -- R18 the exact price needs no confirmation, and a needless one is not recorded as one
  v := public.r33_founder('individual', 'client-founder-2026', 20);
  perform public.r33_is('R18 exact', public.r33_renew(v, full_price, 'FT-12345678', public.r33_day(0), p_confirm => true), 'recorded');
  perform public.r33_is('R18 not a confirmed difference', (select metadata ->> 'amount_confirmed' from public.payment_orders where user_id = v), 'false');
  -- R19 one reference however it is typed: digits, case, spaces, hyphens, slashes
  w := public.r33_founder('individual', 'client-founder-2026', 20);
  foreach ref in array array['FT١٢٣٤٥٦٧٨', 'ft ۱۲۳۴ ۵۶۷۸', 'FT/1234/5678', E'F\T–1234‑5678', E'FT 1234‏5678'] loop
    perform public.r33_is('R19 used reference typed ' || ref, public.r33_renew(w, full_price, ref, public.r33_day(0)), 'reference_used');
  end loop;
  perform public.r33_is('R19 only marks is no reference', public.r33_renew(w, full_price, '-- // --', public.r33_day(0)), 'invalid');
  raise notice 'R15-R19 PASS: a different amount is confirmed first; one reference in any writing';
end $$;

do $$
declare
  u uuid; own uuid; pro uuid; full_price int := 365 * 115; days int;
begin
  -- R20 another running plan is never cancelled, whichever day it ends
  foreach days in array array[10, 20, 300] loop
    u := public.r33_founder('individual', 'client-founder-2026', 20);
    select id into own from public.subscriptions where user_id = u;
    insert into public.subscriptions (user_id, plan_id, tier, billing_cycle, status, started_at, current_period_start, current_period_end, metadata)
      values (u, 'r33-pro', 'pro', 'monthly', 'active', now(), now() - interval '20 days', now() + make_interval(days => days), '{}') returning id into pro;
    perform public.r33_is('R20 another plan ending in ' || days || ' days', public.r33_renew(u, full_price, 'OP-' || 1000 + days, public.r33_day(0)), 'other_plan');
    perform public.r33_is('R20 both still running', (select string_agg(status, ' ') from public.subscriptions where id in (own, pro)), 'active active');
    perform public.r33_is('R20 nothing written', (select count(*)::text from public.payment_orders where user_id = u), '0');
  end loop;
  -- R21 the same plan given by staff, or taken by the month, is not the founder's own row either
  u := public.r33_founder('individual', 'client-founder-2026', 20);
  insert into public.subscriptions (user_id, plan_id, tier, billing_cycle, status, started_at, current_period_start, current_period_end, metadata)
    values (u, 'ind-ai', 'ai', 'yearly', 'active', now(), now(), now() + interval '15 days', '{"method": "admin"}');
  perform public.r33_is('R21 a staff-given row', public.r33_renew(u, full_price, 'OP-2001', public.r33_day(0)), 'other_plan');
  -- R22 a plan that already ended does not stop it; nor do the founder's own rows: the sold year and a paid renewal
  u := public.r33_founder('individual', 'client-founder-2026', 20);
  insert into public.subscriptions (user_id, plan_id, tier, billing_cycle, status, started_at, current_period_start, current_period_end, metadata)
    values (u, 'r33-pro', 'pro', 'monthly', 'active', now(), now() - interval '40 days', now() - interval '10 days', '{}');
  perform public.r33_is('R22 an ended plan', public.r33_renew(u, full_price, 'OP-3001', public.r33_day(0)), 'recorded');
  -- a year on: the row now running is the bank renewal itself
  update public.subscriptions set current_period_start = now() - interval '345 days', current_period_end = now() + interval '20 days' where user_id = u and status = 'active';
  update public.subscriptions set current_period_start = now() - interval '710 days', current_period_end = now() - interval '345 days' where user_id = u and metadata ? 'founder_seat_id';
  perform public.r33_is('R22 the next year after a bank renewal', public.r33_renew(u, full_price, 'OP-3002', public.r33_day(0)), 'recorded');
  -- R23 a founder who PAID for his seat by card, and one whose last year was renewed by card: both are their own rows
  foreach days in array array[1, 2] loop
    u := public.r33_founder('individual', 'client-founder-2026', 20);
    insert into public.payment_orders (user_id, merchant, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status, live, source, paid_at, fulfilled_at)
      values (u, 'platform', 'plan', case days when 1 then 'client-founder-2026' else 'ind-ai' end, 'yearly', 36500, 5475, 41975, 'exclusive', 'paid', true, 'checkout', now(), now())
      returning id into own;
    if days = 1 then
      update public.founder_seats set order_id = own where user_id = u;
      update public.subscriptions set metadata = jsonb_build_object('order_id', own::text, 'method', 'moyasar') where user_id = u;
    else
      update public.subscriptions set status = 'expired', current_period_start = now() - interval '710 days', current_period_end = now() - interval '345 days' where user_id = u;
      insert into public.subscriptions (user_id, plan_id, tier, billing_cycle, status, started_at, current_period_start, current_period_end, metadata)
        values (u, 'ind-ai', 'ai', 'yearly', 'active', now(), now() - interval '345 days', now() + interval '20 days', jsonb_build_object('order_id', own::text, 'method', 'moyasar'));
    end if;
    perform public.r33_is('R23 paid by card ' || days, public.r33_renew(u, full_price, 'OP-400' || days, public.r33_day(0)), 'recorded');
    perform public.r33_is('R23 one running row, a year past the paid one ' || days, (select count(*) || ' ' || bool_and(current_period_end > now() + interval '380 days')::text from public.subscriptions where user_id = u and status = 'active'), '1 true');
  end loop;
  raise notice 'R20-R23 PASS: another running plan is never cancelled; the founder''s own rows are replaced';
end $$;

-- R14 the anon / authenticated roles cannot call it
do $$ begin
  perform public.r33_is('R14 anon', has_function_privilege('anon', 'public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean)', 'EXECUTE')::text, 'false');
  perform public.r33_is('R14 authenticated', has_function_privilege('authenticated', 'public.founder_bank_renewal(uuid, uuid, integer, text, date, text, boolean)', 'EXECUTE')::text, 'false');
  raise notice 'R14 PASS: service role only';
end $$;
