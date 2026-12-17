-- founder_plans_r30.test.sql — the assertions of founder_plans_r30.sh (20270119_10).
-- Every check RAISES on failure. The acceptance tests of the owner's file 10 §5 that
-- live in the database are marked A1–A6.
\set ON_ERROR_STOP 1

create or replace function public.r30_user(p_type text, p_demo boolean default false) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id) values (v);
  insert into public.profiles (id, user_type, display_name) values (v, p_type, 'r30');
  if p_demo then update public.profiles set is_demo = true where id = v; end if;
  return v;
end $$;
create or replace function public.r30_order(p_user uuid, p_item text, p_status text default 'initiated', p_kind text default 'plan') returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into public.payment_orders (id, user_id, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status, paid_at)
  values (v, p_user, p_kind, p_item, case when p_kind = 'plan' then 'yearly' else 'once' end, 29600, 4440, 34040, 'exclusive', p_status,
          case when p_status = 'paid' then now() end);
  return v;
end $$;
create or replace function public.r30_pay(p_order uuid) returns void language sql as $$
  update public.payment_orders set status = 'paid', paid_at = now() where id = p_order; $$;
create or replace function public.r30_is(p_label text, p_got text, p_want text) returns void language plpgsql as $$
begin if p_got is distinct from p_want then raise exception '% FAIL: got %, expected %', p_label, p_got, p_want; end if; end $$;
-- a paid plan year granted the way the code grants it
create or replace function public.r30_grant(p_order uuid, p_plan text, p_tier text, p_start timestamptz, p_end timestamptz) returns uuid language plpgsql as $$
declare u uuid; r jsonb;
begin
  select user_id into u from public.payment_orders where id = p_order;
  r := public.grant_plan_subscription(p_order, u, p_plan, p_tier, 'yearly', p_start, p_end, null, now(),
    coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'tier', s.tier, 'current_period_end', s.current_period_end)) from public.subscriptions s
               where s.user_id = u and s.status = 'active' and (s.current_period_end is null or s.current_period_end > now())), '[]'::jsonb));
  update public.payment_orders set fulfilled_at = now() where id = p_order;
  return (r ->> 'subscription_id')::uuid;
end $$;
create or replace function public.r30_seat(p_order uuid) returns text language sql as $$
  select status from public.founder_seats where order_id = p_order $$;
create or replace function public.r30_plan(p_campaign text) returns text language sql as $$
  select state || ' ' || active || '/' || reserved || '/' || seats_left from public.founder_plan_seats() where campaign_id = p_campaign $$;
create or replace function public.r30_set(p_key text, p_patch jsonb) returns void language sql as $$
  update public.platform_settings set value = value || p_patch where key = p_key $$;
create or replace function public.r30_day(p int) returns text language sql as $$
  select to_char((now() at time zone 'Asia/Riyadh')::date + p, 'YYYY-MM-DD') $$;

-- review M2: the company sale is set up paused (the owner opens it); the tests open it as the admin would
do $$ begin
  perform public.r30_is('M2 the company sale starts paused',
    (select value ->> 'sale_paused' from public.platform_settings where key = 'founder_business_campaign'), 'true');
  perform public.r30_is('M2 its public state', (select state from public.founder_plan_seats() where campaign_id = 'business-founder-2026'), 'paused');
  perform public.r30_is('M2 the client sale is not', (select value ->> 'sale_paused' from public.platform_settings where key = 'founder_client_campaign'), 'false');
end $$;
select public.r30_set('founder_business_campaign', '{"sale_paused": false}');
select public.r30_set(k, jsonb_build_object('starts_on', public.r30_day(-3), 'ends_on', public.r30_day(3)))
  from unnest(array['founder_client_campaign', 'founder_business_campaign', 'founder_campaign']) k;

-- T1 (A4) the lawyer's numbers are what they were before the file ran
do $$ begin
  if exists ((select capacity, active, reserved, seats_left, sale_paused, pending, overflow, test_seats from public.r30_before)
             except (select capacity, active, reserved, seats_left, sale_paused, pending, overflow, test_seats from public.founder_seat_summary())) then
    raise exception 'T1 FAIL: the lawyer seats moved';
  end if;
  perform public.r30_is('T1 capacity', (select capacity::text from public.founder_seat_summary()), '1096');
  perform public.r30_is('T1 client', public.r30_plan('client-founder-2026'), 'open 0/0/496');
  perform public.r30_is('T1 company', public.r30_plan('business-founder-2026'), 'open 0/0/9');
  raise notice 'T1 PASS: lawyer 1,096 unchanged; client 496; company 9';
end $$;

-- T2 (A1, A4) a client: hold, paid, active; a replayed webhook changes nothing
do $$
declare u uuid := public.r30_user('individual'); o uuid := public.r30_order(u, 'client-founder-2026'); s1 timestamptz;
begin
  perform public.r30_is('T2 unpaid', public.founder_activate(o), 'not_paid');
  perform public.r30_is('T2 reserve', public.founder_reserve_seat(u, o), 'reserved');
  perform public.r30_is('T2 held', public.r30_plan('client-founder-2026'), 'open 0/1/495');
  perform public.r30_is('T2 unpaid again', public.founder_activate(o), 'not_paid');
  perform public.r30_pay(o);
  perform public.r30_is('T2 activate', public.founder_activate(o), 'activated');
  perform public.r30_is('T2 metadata', (select metadata ->> 'founder' from public.payment_orders where id = o), 'activated');
  select ends_at into s1 from public.founder_seats where order_id = o;
  if s1 is distinct from now() + interval '12 months' then raise exception 'T2 FAIL: ends %', s1; end if;
  perform public.r30_is('T2 replay', public.founder_activate(o), 'already');
  perform public.r30_is('T2 replay', public.founder_activate(o), 'already');
  perform public.r30_is('T2 one seat', public.r30_plan('client-founder-2026'), 'open 1/0/495');
  -- a second order of the same member never takes a second seat
  o := public.r30_order(u, 'client-founder-2026');
  perform public.r30_is('T2 second reserve', public.founder_reserve_seat(u, o), 'already_member');
  perform public.r30_pay(o);
  perform public.r30_is('T2 second paid', public.founder_activate(o), 'already');
  perform public.r30_is('T2 second metadata', (select metadata ->> 'founder' from public.payment_orders where id = o), 'already_member');
  perform public.r30_is('T2 still one seat', public.r30_plan('client-founder-2026'), 'open 1/0/495');
  perform public.r30_is('T2 lawyers', (select active || '/' || seats_left from public.founder_seat_summary()), '0/1096');
  -- nothing of the lawyer's plan is given
  if exists (select 1 from public.membership_credits c where c.user_id = u) or exists (select 1 from public.library_access_grants g where g.user_id = u) then
    raise exception 'T2 FAIL: the client got the lawyer''s credits or library';
  end if;
  raise notice 'T2 PASS: hold, paid, active, replay, one seat per account';
end $$;

-- T3 the wrong account type, the wrong order
do $$
declare u uuid; o uuid;
begin
  foreach u in array array[public.r30_user('lawyer'), public.r30_user('corporate'), public.r30_user('firm'), public.r30_user('admin')] loop
    o := public.r30_order(u, 'client-founder-2026');
    perform public.r30_is('T3 client buyer', public.founder_reserve_seat(u, o), 'not_eligible');
  end loop;
  foreach u in array array[public.r30_user('individual'), public.r30_user('lawyer'), public.r30_user('micro'), public.r30_user('ngo')] loop
    o := public.r30_order(u, 'business-founder-2026');
    perform public.r30_is('T3 company buyer', public.founder_reserve_seat(u, o), 'not_eligible');
    perform public.r30_pay(o);
    perform public.r30_is('T3 company paid', public.founder_activate(o), 'not_eligible');
    if public.r30_seat(o) is not null then raise exception 'T3 FAIL: a seat for the wrong account'; end if;
  end loop;
  begin
    perform public.founder_reserve_seat(u, public.r30_order(public.r30_user('corporate'), 'business-founder-2026'));
    raise exception 'T3 FAIL: another user''s order took a seat';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.founder_reserve_seat(u, public.r30_order(u, 'ind-ai'));
    raise exception 'T3 FAIL: an ordinary plan order took a seat';
  exception when invalid_parameter_value then null; end;
  raise notice 'T3 PASS: account type, order owner, ordinary plan orders';
end $$;

-- T3b a demo account: refused with real money, uncounted in test mode
do $$
declare u uuid := public.r30_user('individual', true); o uuid := gen_random_uuid();
begin
  insert into public.payment_orders (id, user_id, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status, metadata)
  values (o, u, 'plan', 'client-founder-2026', 'yearly', 29600, 4440, 34040, 'exclusive', 'initiated', '{"gateway_mode": "test"}');
  perform public.r30_is('T3b test mode', public.founder_reserve_seat(u, o), 'reserved');
  perform public.r30_is('T3b not counted', public.r30_plan('client-founder-2026'), 'open 1/0/495');
  perform public.r30_is('T3b shown apart', (select test_seats::text from public.founder_plan_seats() where campaign_id = 'client-founder-2026'), '1');
  raise notice 'T3b PASS: a test seat never counts';
end $$;

-- T4 (A4) nine companies, the tenth refused; a freed seat opens the sale again
do $$
declare u uuid[]; o uuid[]; i int;
begin
  for i in 1..10 loop u[i] := public.r30_user('corporate'); o[i] := public.r30_order(u[i], 'business-founder-2026'); end loop;
  for i in 1..9 loop perform public.r30_is('T4 company ' || i, public.founder_reserve_seat(u[i], o[i]), 'reserved'); end loop;
  perform public.r30_is('T4 full', public.r30_plan('business-founder-2026'), 'full 0/9/0');
  perform public.r30_is('T4 the 10th', public.founder_reserve_seat(u[10], o[10]), 'full');
  if public.r30_seat(o[10]) is not null then raise exception 'T4 FAIL: the 10th company got a seat row'; end if;
  -- the 10th pays anyway (a payment page left open): no seat, flagged for the refund
  perform public.r30_pay(o[10]);
  perform public.r30_is('T4 the 10th paid', public.founder_activate(o[10]), 'full');
  perform public.r30_is('T4 flagged', (select metadata ->> 'founder' from public.payment_orders where id = o[10]), 'full');
  -- a holder retries on a new order: the same seat moves, no extra one.
  -- Review H1: the pay form's renewal a minute before the hold ends gets 15 fresh minutes on it
  update public.founder_seats set reserved_until = now() + interval '1 minute' where order_id = o[1];
  o[1] := public.r30_order(u[1], 'business-founder-2026');
  perform public.r30_is('T4 retry', public.founder_reserve_seat(u[1], o[1]), 'reserved');
  perform public.r30_is('T4 the hold renewed',
    (select (reserved_until >= now() + interval '15 minutes')::text from public.founder_seats where order_id = o[1]), 'true');
  perform public.r30_is('T4 still full', public.r30_plan('business-founder-2026'), 'full 0/9/0');
  -- nine pay: nine members, still nine
  for i in 1..9 loop
    perform public.r30_pay(o[i]);
    perform public.r30_is('T4 pay ' || i, public.founder_activate(o[i]), 'activated');
  end loop;
  perform public.r30_is('T4 nine active', public.r30_plan('business-founder-2026'), 'full 9/0/0');
  perform public.r30_is('T4 the 10th replayed', public.founder_activate(o[10]), 'full');
  -- a full refund frees the seat (the lawyer's function); a late replay never brings it back
  perform public.r30_is('T4 revoke', public.founder_revoke(o[9], 'payment refunded'), 'revoked');
  perform public.r30_is('T4 freed', public.r30_plan('business-founder-2026'), 'open 8/0/1');
  perform public.r30_is('T4 replay after refund', public.founder_activate(o[9]), 'already');
  perform public.r30_is('T4 stays revoked', public.r30_seat(o[9]), 'revoked');
  perform public.r30_is('T4 client untouched', public.r30_plan('client-founder-2026'), 'open 1/0/495');
  raise notice 'T4 PASS: 9 companies, the 10th refused before and after paying, refund frees the seat';
end $$;

-- T5 a hold that ended: free unless its order is paid; a late payer needs a free seat
do $$
declare u uuid; o uuid; v uuid; p uuid;
begin
  u := public.r30_user('corporate'); o := public.r30_order(u, 'business-founder-2026');
  perform public.r30_is('T5 last seat', public.founder_reserve_seat(u, o), 'reserved');
  update public.founder_seats set reserved_until = now() - interval '1 minute' where order_id = o;
  perform public.r30_is('T5 ended hold is free', public.r30_plan('business-founder-2026'), 'open 8/0/1');
  -- paid but not granted yet: still taken, and the sweep keeps it
  perform public.r30_pay(o);
  perform public.r30_is('T5 paid hold is taken', public.r30_plan('business-founder-2026'), 'full 8/1/0');
  perform public.founder_release_expired();
  perform public.r30_is('T5 sweep kept it', public.r30_seat(o), 'reserved');
  v := public.r30_user('corporate'); p := public.r30_order(v, 'business-founder-2026');
  perform public.r30_is('T5 nobody passes it', public.founder_reserve_seat(v, p), 'full');
  perform public.r30_is('T5 late payer', public.founder_activate(o), 'activated');
  perform public.r30_is('T5 nine again', public.r30_plan('business-founder-2026'), 'full 9/0/0');
  raise notice 'T5 PASS: ended holds, paid holds, the late payer';
end $$;

-- T6 (A6) the window, the pause and a broken setting, each for its own campaign
do $$
declare u uuid := public.r30_user('individual'); o uuid := public.r30_order(u, 'client-founder-2026'); keep jsonb; v jsonb;
begin
  select value into keep from public.platform_settings where key = 'founder_client_campaign';
  perform public.r30_set('founder_client_campaign', jsonb_build_object('starts_on', public.r30_day(1)));
  perform public.r30_is('T6 pre', split_part(public.r30_plan('client-founder-2026'), ' ', 1) || ' ' || public.founder_reserve_seat(u, o), 'pre closed');
  perform public.r30_set('founder_client_campaign', jsonb_build_object('starts_on', public.r30_day(-3), 'ends_on', public.r30_day(-1)));
  perform public.r30_is('T6 ended', split_part(public.r30_plan('client-founder-2026'), ' ', 1) || ' ' || public.founder_reserve_seat(u, o), 'ended closed');
  perform public.r30_set('founder_client_campaign', jsonb_build_object('ends_on', public.r30_day(0)));
  perform public.r30_is('T6 the last day sells', split_part(public.r30_plan('client-founder-2026'), ' ', 1), 'open');
  perform public.r30_set('founder_client_campaign', '{"sale_paused": true}');
  perform public.r30_is('T6 paused', split_part(public.r30_plan('client-founder-2026'), ' ', 1) || ' ' || public.founder_reserve_seat(u, o), 'paused paused');
  perform public.r30_is('T6 the company sale is its own', split_part(public.r30_plan('business-founder-2026'), ' ', 1), 'full');
  if (select sale_paused from public.founder_seat_summary()) then raise exception 'T6 FAIL: the lawyer sale paused'; end if;
  foreach v in array array['{}'::jsonb, '"x"'::jsonb, keep - 'capacity', keep || '{"capacity": "many"}', keep || '{"ends_on": "2027-02-31"}', keep - 'sale_paused'] loop
    update public.platform_settings set value = v where key = 'founder_client_campaign';
    perform public.r30_is('T6 broken ' || v::text, split_part(public.r30_plan('client-founder-2026'), ' ', 1) || ' ' || public.founder_reserve_seat(u, o), 'closed closed');
  end loop;
  delete from public.platform_settings where key = 'founder_client_campaign';
  perform public.r30_is('T6 missing', public.r30_plan('client-founder-2026'), 'closed 1/0/0');
  raise exception 'r30_rollback';
exception when others then
  if sqlerrm <> 'r30_rollback' then raise; end if;
  raise notice 'T6 PASS: before, after, last day, paused, broken and missing settings';
end $$;

-- T7 (A6) the status follows the yearly plan
create table public.r30_t7 (k text primary key, u uuid, o uuid, sub uuid);
do $$
declare k text; v_u uuid; v_o uuid;
begin
  foreach k in array array['plain', 'early', 'grace', 'late', 'refunded', 'frozen', 'waiting', 'monthly', 'upgrade', 'gift', 'open'] loop
    v_u := public.r30_user('individual');
    v_o := public.r30_order(v_u, 'client-founder-2026');
    perform public.founder_reserve_seat(v_u, v_o);
    perform public.r30_pay(v_o);
    perform public.founder_activate(v_o);
    insert into public.r30_t7 values (k, v_u, v_o, public.r30_grant(v_o, 'ind-ai', 'ai', now(), now() + interval '12 months'));
  end loop;
end $$;
-- moves the paid year so that it ends p_days days ago (negative = in p_days days)
create or replace function public.r30_end_at(p_key text, p_days int) returns void language plpgsql as $$
declare e timestamptz := now() - make_interval(days => p_days);
begin
  update public.subscriptions s set started_at = e - interval '12 months', current_period_start = e - interval '12 months', current_period_end = e
    from public.r30_t7 t where t.k = p_key and s.id = t.sub;
  update public.founder_seats s set ends_at = e, activated_at = e - interval '12 months' from public.r30_t7 t where t.k = p_key and s.order_id = t.o;
end $$;
-- the whole days from now to p_days days from now plus a year (a leap year counts)
create or replace function public.r30_year_from(p_days int) returns text language sql as $$
  select round(extract(epoch from (now() + make_interval(days => p_days) + interval '12 months') - now()) / 86400)::int::text $$;
create or replace function public.r30_state(p_key text) returns text language sql as $$
  select s.status || ' ' || coalesce(round(extract(epoch from s.ends_at - now()) / 86400)::int::text, '-')
    from public.founder_seats s join public.r30_t7 t on t.o = s.order_id where t.k = p_key $$;
do $$
declare u uuid; n uuid; r jsonb;
begin
  r := public.founder_sync_continuity();
  perform public.r30_is('T7 nothing lapses on day one', r ->> 'lapsed', '[]');
  perform public.r30_is('T7 nothing moves on day one', r ->> 'moved', '0');

  -- renewed a month early: the end moves a year on, the replaced row still counts
  perform public.r30_end_at('early', -30);
  select t.u into u from public.r30_t7 t where t.k = 'early';
  n := public.r30_order(u, 'ind-ai', 'paid');
  perform public.r30_grant(n, 'ind-ai', 'ai', now() + interval '30 days', now() + interval '30 days' + interval '12 months');
  -- renewed 6 days after the end: inside the grace
  perform public.r30_end_at('grace', 6);
  select t.u into u from public.r30_t7 t where t.k = 'grace';
  n := public.r30_order(u, 'ind-ai', 'paid'); perform public.r30_grant(n, 'ind-ai', 'ai', now(), now() + interval '12 months');
  -- renewed 8 days after the end: too late
  perform public.r30_end_at('late', 8);
  select t.u into u from public.r30_t7 t where t.k = 'late';
  n := public.r30_order(u, 'ind-ai', 'paid'); perform public.r30_grant(n, 'ind-ai', 'ai', now(), now() + interval '12 months');
  -- a monthly plan bought right at the end is not the yearly plan
  perform public.r30_end_at('monthly', 8);
  select t.u into u from public.r30_t7 t where t.k = 'monthly';
  insert into public.subscriptions (user_id, plan_id, tier, billing_cycle, status, current_period_start, current_period_end, metadata)
  values (u, 'ind-ai', 'ai', 'monthly', 'active', now() - interval '8 days', now() + interval '22 days', '{}');
  -- a higher yearly plan bought mid-year keeps it
  select t.u into u from public.r30_t7 t where t.k = 'upgrade';
  n := public.r30_order(u, 'ind-litigation', 'paid');
  perform public.r30_grant(n, 'ind-ai', 'pro', now() + interval '100 days', now() + interval '100 days' + interval '12 months');
  -- suspended, and the year ran out meanwhile
  perform public.r30_end_at('frozen', 20);
  insert into public.account_suspension_freezes (user_id, reason) select t.u, 'admin' from public.r30_t7 t where t.k = 'frozen';
  -- a paid renewal that has not landed yet
  perform public.r30_end_at('waiting', 9);
  perform public.r30_order(t.u, 'ind-ai', 'paid') from public.r30_t7 t where t.k = 'waiting';
  perform public.r30_end_at('plain', 6);
  -- review M1: a year nobody paid for is not a renewal — a staff gift right at the end,
  perform public.r30_end_at('gift', 8);
  insert into public.subscriptions (user_id, plan_id, tier, billing_cycle, status, current_period_start, current_period_end, metadata)
  select t.u, 'ind-ai', 'ai', 'yearly', 'active', now() - interval '8 days', now() - interval '8 days' + interval '12 months', '{}'
    from public.r30_t7 t where t.k = 'gift';
  -- nor an open-ended one, nor one whose order was never paid
  perform public.r30_end_at('open', 8);
  insert into public.subscriptions (user_id, plan_id, tier, billing_cycle, status, current_period_start, current_period_end, metadata)
  select t.u, 'ind-ai', 'pro', 'custom', 'active', now() - interval '8 days', null, '{}' from public.r30_t7 t where t.k = 'open';
  insert into public.subscriptions (user_id, plan_id, tier, billing_cycle, status, current_period_start, current_period_end, metadata)
  select t.u, 'ind-ai', 'ai', 'yearly', 'active', now() - interval '8 days', now() + interval '1 year',
         jsonb_build_object('order_id', public.r30_order(t.u, 'ind-ai', 'initiated')) from public.r30_t7 t where t.k = 'open';

  r := public.founder_sync_continuity();
  perform public.r30_is('T7 early', public.r30_state('early'), 'active ' || public.r30_year_from(30));
  perform public.r30_is('T7 in the grace', public.r30_state('grace'), 'active ' || public.r30_year_from(0));
  perform public.r30_is('T7 late', split_part(public.r30_state('late'), ' ', 1), 'lapsed');
  perform public.r30_is('T7 monthly', split_part(public.r30_state('monthly'), ' ', 1), 'lapsed');
  perform public.r30_is('T7 upgrade', public.r30_state('upgrade'), 'active ' || public.r30_year_from(100));
  perform public.r30_is('T7 frozen', public.r30_state('frozen'), 'active -20');
  perform public.r30_is('T7 waiting', public.r30_state('waiting'), 'active -9');
  perform public.r30_is('T7 not renewed, day 6', public.r30_state('plain'), 'active -6');
  perform public.r30_is('T7 a gift year', split_part(public.r30_state('gift'), ' ', 1), 'lapsed');
  perform public.r30_is('T7 an open or unpaid year', split_part(public.r30_state('open'), ' ', 1), 'lapsed');
  perform public.r30_is('T7 four lapsed', jsonb_array_length(r -> 'lapsed')::text, '4');
  raise notice 'T7a PASS: early, in the grace, late, monthly, upgrade, frozen, waiting, unpaid years';
end $$;
do $$
declare u uuid; n uuid; r jsonb; job jsonb; adm uuid := '00000000-0000-0000-0000-00000000f001';
begin
  -- day 7: the grace ended. The seat stays taken, the plan history is kept
  perform public.r30_end_at('plain', 7);
  select t.u into u from public.r30_t7 t where t.k = 'plain';
  r := public.founder_sync_continuity(u);
  perform public.r30_is('T7 the grace ended', split_part(public.r30_state('plain'), ' ', 1), 'lapsed');
  perform public.r30_is('T7 the cron is told whose', r #>> '{lapsed,0,user_id}', u::text);
  perform public.r30_is('T7 the seats stay taken', (select lapsed::text from public.founder_plan_seats() where campaign_id = 'client-founder-2026'), '5');
  if (select count(*) from public.subscriptions s join public.r30_t7 t on t.sub = s.id where t.k = 'plain') <> 1 then raise exception 'T7 FAIL: history lost'; end if;
  -- buying the plan again does not bring the status back, nor does a replayed webhook
  n := public.r30_order(u, 'ind-ai', 'paid');
  perform public.r30_grant(n, 'ind-ai', 'ai', now(), now() + interval '12 months');
  r := public.founder_sync_continuity(u);
  perform public.r30_is('T7 never by itself', split_part(public.r30_state('plain'), ' ', 1), 'lapsed');
  perform public.r30_is('T7 told once', r ->> 'lapsed', '[]');
  perform public.r30_is('T7 nor by a replay', public.founder_activate((select t.o from public.r30_t7 t where t.k = 'plain')), 'already');

  -- a renewal refunded in full: the end goes back to the year he still has
  perform public.r30_end_at('refunded', -30);
  select t.u into u from public.r30_t7 t where t.k = 'refunded';
  n := public.r30_order(u, 'ind-ai', 'paid');
  perform public.r30_grant(n, 'ind-ai', 'ai', now() + interval '30 days', now() + interval '30 days' + interval '12 months');
  perform public.founder_sync_continuity(u);
  perform public.r30_is('T7 before the refund', public.r30_state('refunded'), 'active ' || public.r30_year_from(30));
  job := public.claim_payment_refund(n, adm, 'refund');
  perform public.finish_payment_refund(n, job ->> 'token', 'refund');
  perform public.founder_sync_continuity(u);
  perform public.r30_is('T7 after the refund', public.r30_state('refunded'), 'active 30');
  raise notice 'T7b PASS: ended for good on day 7, seat still taken, refunded renewal';
end $$;

-- T8 a full refund of the founder order itself: seat, plan, and what it replaced
do $$
declare u uuid := public.r30_user('individual'); a uuid := public.r30_order(u, 'ind-ai', 'paid'); o uuid; job jsonb; old uuid; n0 int; adm uuid := '00000000-0000-0000-0000-00000000f001';
begin
  old := public.r30_grant(a, 'ind-ai', 'ai', now() - interval '20 days', now() + interval '10 days');
  o := public.r30_order(u, 'client-founder-2026');
  perform public.founder_reserve_seat(u, o); perform public.r30_pay(o); perform public.founder_activate(o);
  select active into n0 from public.founder_plan_seats() where campaign_id = 'client-founder-2026';
  perform public.r30_grant(o, 'ind-ai', 'ai', now() + interval '10 days', now() + interval '10 days' + interval '12 months');
  perform public.founder_sync_continuity(u);
  if (select ends_at from public.founder_seats where order_id = o) <> now() + interval '10 days' + interval '12 months' then
    raise exception 'T8 FAIL: the status does not last as long as the stacked year';
  end if;
  job := public.claim_payment_refund(o, adm, 'refund');
  perform public.founder_revoke(o, 'refund');
  perform public.finish_payment_refund(o, job ->> 'token', 'refund');
  perform public.r30_is('T8 seat', public.r30_seat(o), 'revoked');
  perform public.r30_is('T8 one seat freed', (select active::text from public.founder_plan_seats() where campaign_id = 'client-founder-2026'), (n0 - 1)::text);
  perform public.r30_is('T8 the old plan is back', (select status from public.subscriptions where id = old), 'active');
  perform public.r30_is('T8 the founder year ended', (select status from public.subscriptions where metadata ->> 'order_id' = o::text), 'cancelled');
  raise notice 'T8 PASS: a full refund';
end $$;

-- T9 (A1) the emergency exception
do $$
declare sup uuid := public.r30_user('admin'); ops uuid := public.r30_user('admin'); cli uuid := public.r30_user('individual'); r jsonb; v_seat uuid; n0 int;
        note text := 'تحويل بنكي مؤكد قبل إغلاق الحملة'; old uuid; co uuid; paid uuid;
begin
  insert into public.platform_staff (user_id, staff_role) values (sup, 'super_admin'), (ops, 'operations');
  perform public.r30_is('T9 operations', public.founder_manual_grant(ops, cli, 'client-founder-2026', note) ->> 'state', 'not_authorized');
  perform public.r30_is('T9 an ordinary user', public.founder_manual_grant(cli, cli, 'client-founder-2026', note) ->> 'state', 'not_authorized');
  perform public.r30_is('T9 nobody', public.founder_manual_grant(null, cli, 'client-founder-2026', note) ->> 'state', 'invalid');
  perform public.r30_is('T9 no note', public.founder_manual_grant(sup, cli, 'client-founder-2026', '   ') ->> 'state', 'invalid');
  perform public.r30_is('T9 null note', public.founder_manual_grant(sup, cli, 'client-founder-2026', null) ->> 'state', 'invalid');
  perform public.r30_is('T9 the lawyer plan', public.founder_manual_grant(sup, cli, 'founder-2026', note) ->> 'state', 'invalid');
  perform public.r30_is('T9 wrong type', public.founder_manual_grant(sup, cli, 'business-founder-2026', note) ->> 'state', 'not_eligible');
  if exists (select 1 from public.admin_audit_events where action like 'founder_manual%') or exists (select 1 from public.founder_seats where user_id = cli) then
    raise exception 'T9 FAIL: a refused exception left a trace of a grant';
  end if;
  co := public.r30_user('corporate');
  perform public.r30_is('T9 no company seat left', public.founder_manual_grant(sup, co, 'business-founder-2026', note) ->> 'state', 'full');

  -- he has a running month: the year follows it, and it comes back on revoke
  insert into public.subscriptions (user_id, plan_id, tier, billing_cycle, status, current_period_end, metadata)
  values (cli, 'ind-ai', 'ai', 'monthly', 'active', now() + interval '12 days', '{}') returning id into old;
  select seats_left into n0 from public.founder_plan_seats() where campaign_id = 'client-founder-2026';
  perform public.r30_set('founder_client_campaign', '{"sale_paused": true}');
  r := public.founder_manual_grant(sup, cli, 'client-founder-2026', note);
  perform public.r30_set('founder_client_campaign', '{"sale_paused": false}');
  perform public.r30_is('T9 granted', r ->> 'state', 'granted');
  v_seat := (r ->> 'seat_id')::uuid;
  perform public.r30_is('T9 takes one seat', (select (n0 - seats_left) || ' ' || manual from public.founder_plan_seats() where campaign_id = 'client-founder-2026'), '1 1');
  if not exists (select 1 from public.subscriptions s where s.user_id = cli and s.plan_id = 'ind-ai' and s.status = 'active' and s.billing_cycle = 'yearly'
                   and s.current_period_start = now() + interval '12 days' and s.current_period_end = now() + interval '12 days' + interval '12 months' and not s.auto_renew) then
    raise exception 'T9 FAIL: the year is not the smart plan after his running month';
  end if;
  if not exists (select 1 from public.admin_audit_events e where e.action = 'founder_manual_granted' and e.actor_id = sup and e.target_id = cli::text and e.metadata ->> 'reason' = note) then
    raise exception 'T9 FAIL: no audit row';
  end if;
  perform public.r30_is('T9 twice', public.founder_manual_grant(sup, cli, 'client-founder-2026', note) ->> 'state', 'already_member');
  perform public.founder_sync_continuity(cli);
  perform public.r30_is('T9 sync keeps it', (select (ends_at = now() + interval '12 days' + interval '12 months')::text from public.founder_seats where id = v_seat), 'true');

  perform public.r30_is('T9 revoke by operations', public.founder_manual_revoke(ops, v_seat, note) ->> 'state', 'not_authorized');
  select id into paid from public.founder_seats where order_id is not null and status = 'active' limit 1;
  perform public.r30_is('T9 a paid seat leaves by refund only', public.founder_manual_revoke(sup, paid, note) ->> 'state', 'not_found');
  perform public.r30_is('T9 revoke', public.founder_manual_revoke(sup, v_seat, note) ->> 'state', 'revoked');
  perform public.r30_is('T9 his month is back', (select status from public.subscriptions where id = old), 'active');
  perform public.r30_is('T9 the seat is free', (select seats_left::text from public.founder_plan_seats() where campaign_id = 'client-founder-2026'), n0::text);

  insert into public.subscriptions (user_id, plan_id, tier, billing_cycle, status, current_period_end, metadata)
  values (co, 'biz-sm-pro', 'corp', 'yearly', 'active', now() + interval '200 days', '{}');
  perform public.r30_set('founder_business_campaign', '{"capacity": 12}');
  perform public.r30_is('T9 never over a higher plan', public.founder_manual_grant(sup, co, 'business-founder-2026', note) ->> 'state', 'higher_plan');
  perform public.r30_set('founder_business_campaign', '{"capacity": 9}');
  raise notice 'T9 PASS: super admin only, a reason, an audit row, a seat, revoke';
end $$;

-- T10 session roles reach none of it
do $$
declare who text; fn text;
begin
  foreach who in array array['anon', 'authenticated'] loop
    foreach fn in array array['public.founder_reserve_seat(gen_random_uuid(), gen_random_uuid())', 'public.founder_activate(gen_random_uuid())',
      'public.founder_plan_reserve(gen_random_uuid(), gen_random_uuid())', 'public.founder_plan_activate(gen_random_uuid())', 'public.founder_plan_seats()',
      'public.founder_sync_continuity(null)', 'public.founder_manual_grant(gen_random_uuid(), gen_random_uuid(), ''client-founder-2026'', ''0123456789'')',
      'public.founder_manual_revoke(gen_random_uuid(), gen_random_uuid(), ''0123456789'')', 'public.founder_plan_config(''client-founder-2026'')',
      'public.founder_plan_taken(''client-founder-2026'', null)', 'public.founder_grace_days()', '* from public.founder_plan_reminders'] loop
      begin
        execute format('set local role %I', who);
        execute 'select ' || fn;
        raise exception 'T10 FAIL: % ran %', who, fn;
      exception when insufficient_privilege then null; end;
      reset role;
    end loop;
  end loop;
  raise notice 'T10 PASS: anon and authenticated are refused everywhere';
end $$;

-- T11 the lawyer plan works as before, and the readers count the lawyers only
do $$
declare u uuid := public.r30_user('lawyer'); o uuid := public.r30_order(u, 'lawyer-founder-2026', 'initiated', 'membership'); co uuid;
begin
  insert into public.lawyer_profiles (user_id, verification_status, practice_kind) values (u, 'verified', 'advocate');
  perform public.r30_is('T11 no lawyer founder yet', public.library_counter_real('founder')::text, '0');
  perform public.r30_is('T11 no storage line for clients', (select count(*)::text from public.founder_storage_usage()), '0');
  select user_id into co from public.founder_seats where campaign_id = 'business-founder-2026' and status = 'active' limit 1;
  if public.office_plan_entitled(co) then raise exception 'T11 FAIL: a company founder opened the lawyers'' office tools'; end if;
  perform public.r30_is('T11 reserve', public.founder_reserve_seat(u, o), 'reserved');
  perform public.r30_pay(o);
  perform public.r30_is('T11 activate', public.founder_activate(o), 'activated');
  perform public.r30_is('T11 summary', (select active || '/' || seats_left from public.founder_seat_summary()), '1/1095');
  perform public.r30_is('T11 counter', public.library_counter_real('founder')::text, '1');
  perform public.r30_is('T11 storage', (select count(*)::text from public.founder_storage_usage()), '1');
  if not public.office_plan_entitled(u) then raise exception 'T11 FAIL: a lawyer founder lost his office tools'; end if;
  if not exists (select 1 from public.library_access_grants g where g.order_id = o) or not exists (select 1 from public.membership_credits c where c.user_id = u) then
    raise exception 'T11 FAIL: the lawyer founder lost his library or credits';
  end if;
  raise notice 'T11 PASS: the lawyer plan, the public counter, the office tools, the storage alert';
end $$;

-- T12 one reminder per seat, year end and step
do $$
declare s record; n int;
begin
  select id, user_id, ends_at into s from public.founder_seats where campaign_id = 'client-founder-2026' and status = 'active' limit 1;
  insert into public.founder_plan_reminders (seat_id, cycle_end, days_before, user_id) values (s.id, s.ends_at::date, 30, s.user_id) on conflict do nothing;
  insert into public.founder_plan_reminders (seat_id, cycle_end, days_before, user_id) values (s.id, s.ends_at::date, 30, s.user_id) on conflict do nothing;
  get diagnostics n = row_count;
  perform public.r30_is('T12', n::text, '0');
  begin
    insert into public.founder_plan_reminders (seat_id, cycle_end, days_before, user_id) values (s.id, s.ends_at::date, 14, s.user_id);
    raise exception 'T12 FAIL: a 14-day step was accepted';
  exception when check_violation then null; end;
  raise notice 'T12 PASS: reminders once';
end $$;

-- ── the concurrency part (founder_plans_r30.sh drives it with pgbench) ───────
create table public.r30_burst (n serial primary key, u uuid, o uuid);
create sequence public.r30_burst_seq;
create table public.r30_burst_answers (answer text);
create or replace function public.r30_burst_setup(p_sessions int, p_capacity int, p_mode text) returns void language plpgsql as $$
begin
  delete from public.founder_seats where campaign_id = 'business-founder-2026';
  truncate public.r30_burst restart identity;
  truncate public.r30_burst_answers;
  alter sequence public.r30_burst_seq restart;
  perform public.r30_set('founder_business_campaign', jsonb_build_object('capacity', p_capacity));
  insert into public.r30_burst (u) select public.r30_user('corporate') from generate_series(1, p_sessions);
  update public.r30_burst b set o = public.r30_order(b.u, 'business-founder-2026', case p_mode when 'activate' then 'paid' else 'initiated' end);
end $$;
create or replace function public.r30_burst_attempt(p_mode text) returns void language plpgsql as $$
declare b record; a text; i int := nextval('public.r30_burst_seq');
begin
  select * into b from public.r30_burst where n = i;
  a := case p_mode when 'activate' then public.founder_activate(b.o) else public.founder_reserve_seat(b.u, b.o) end;
  perform pg_sleep(0.02); -- keep the transaction open a little, so the sessions really overlap
  insert into public.r30_burst_answers values (a);
end $$;
create or replace function public.r30_burst_result() returns text language sql as $$
  select (select string_agg(answer || ' ' || c, ', ' order by answer = 'full', answer)
            from (select answer, count(*) c from public.r30_burst_answers group by answer) x)
      || ', seats held ' || (select count(*) from public.founder_seats
                              where campaign_id = 'business-founder-2026' and status in ('reserved', 'active')) $$;
