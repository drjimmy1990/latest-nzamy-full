-- r33a_seat_renewal.test.sql — the assertions of r33a_seat_renewal.sh (20270122_11).
-- Every check RAISES on failure. Synthetic users only.
\set ON_ERROR_STOP on
\o /dev/null

create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000a' || lpad(n::text, 4, '0'))::uuid $$;
create or replace function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception '% FAIL: % instead of %', label, coalesce(got, 'null'), want; end if;
  raise notice '% PASS', label;
end $$;

-- 1 company owner; 2, 3, 4 lawyers of the company; 5 another company's owner; 6 a firm's owner
insert into auth.users (id, email) select pg_temp.u(n), 'a' || n || '@r33-seats.test' from generate_series(1, 6) n on conflict do nothing;
insert into public.profiles (id, user_type, display_name)
  select pg_temp.u(n), (array['corporate','lawyer','lawyer','lawyer','corporate','firm'])[n], 'a' || n from generate_series(1, 6) n
  on conflict (id) do update set user_type = excluded.user_type, display_name = excluded.display_name;
insert into public.business_profiles (owner_user_id, company_name_ar) values (pg_temp.u(1), 'شركة التجديد'), (pg_temp.u(5), 'شركة أخرى');
insert into public.firm_profiles (owner_user_id, name_ar) values (pg_temp.u(6), 'مكتب التجديد');
insert into public.business_members (business_id, user_id, role, status, accepted_at)
  select b.id, pg_temp.u(n), 'legal_staff', 'active', now() from public.business_profiles b, generate_series(2, 4) n where b.owner_user_id = pg_temp.u(1);

create temp table ids (k text primary key, v uuid);
insert into ids select 'biz', id from public.business_profiles where owner_user_id = pg_temp.u(1);
insert into ids select 'other', id from public.business_profiles where owner_user_id = pg_temp.u(5);
insert into ids select 'firm', id from public.firm_profiles where owner_user_id = pg_temp.u(6);
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select v from ids where k = p $$;
create or replace function pg_temp.ord(owner_n int, ent text, seats jsonb, st text, extra jsonb default '{}') returns uuid language sql as $$
  insert into public.payment_orders (user_id, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status, metadata, paid_at)
  values (pg_temp.u(owner_n), 'seats', 'library-seats', 'yearly', 100000, 15000, 115000, 'exclusive', st,
          extra || jsonb_build_object('library_seats', jsonb_build_object('entity_kind', 'business', 'entity_id', pg_temp.id(ent)) || seats),
          case when st = 'paid' then now() end)
  returning id $$;
create or replace function pg_temp.renewal(seat text, pos int, sar int) returns jsonb language sql as $$
  select jsonb_build_object('count', 1, 'first_position', pos, 'last_position', pos, 'renews_seat_id', pg_temp.id(seat),
                            'lines', jsonb_build_array(jsonb_build_object('position', pos, 'sar', sar))) $$;
create or replace function pg_temp.state(seat text) returns text language sql as $$
  select (r ->> 'state') || coalesce(' ' || (r ->> 'price_sar'), '') from public.library_seat_renewal_of(pg_temp.id(seat)) r $$;
create or replace function pg_temp.fulfil(o text) returns text language sql as $$
  select public.library_seat_fulfil(pg_temp.id(o), 1, 'lib-annual', now(), now() + interval '12 months', 100) $$;
create or replace function pg_temp.ends(seat text, days int) returns void language sql as $$
  update public.library_seats set ends_at = now() + make_interval(days => days), starts_at = now() + make_interval(days => days) - interval '12 months' where id = pg_temp.id(seat) $$;
create or replace function pg_temp.pay(o text) returns void language sql as $$
  update public.payment_orders set status = 'paid', paid_at = now() where id = pg_temp.id(o) $$;

-- three seats bought a year ago: 6,990 / 4,990 / 4,990
insert into ids select 'o0', pg_temp.ord(1, 'biz', '{"count": 3, "first_position": 1, "last_position": 3, "lines": [{"position": 1, "sar": 6990}, {"position": 2, "sar": 4990}, {"position": 3, "sar": 4990}]}', 'paid');
select pg_temp.expect('A0 three seats', public.library_seat_fulfil(pg_temp.id('o0'), 3, 'lib-annual', now(), now() + interval '12 months', 100), 'created');
insert into ids select 's' || position, id from public.library_seats where order_id = pg_temp.id('o0');
select pg_temp.expect('A1 holder of seat 1', (public.library_seat_assign(pg_temp.u(1), pg_temp.id('s1'), pg_temp.u(2)) ->> 'ok'), 'true');
select pg_temp.expect('A2 holder of seat 2', (public.library_seat_assign(pg_temp.u(1), pg_temp.id('s2'), pg_temp.u(3)) ->> 'ok'), 'true');
select pg_temp.expect('A3 holder of seat 3', (public.library_seat_assign(pg_temp.u(1), pg_temp.id('s3'), pg_temp.u(4)) ->> 'ok'), 'true');

-- ── the window and the price ──
select pg_temp.ends('s1', 61); select pg_temp.expect('B1 61 days before the last day', pg_temp.state('s1'), 'too_early');
select pg_temp.ends('s1', 60); select pg_temp.expect('B2 60 days before: due, at the price it was bought at', pg_temp.state('s1'), 'due 6990');
select pg_temp.ends('s1', -30); select pg_temp.expect('B3 30 days after: due', pg_temp.state('s1'), 'due 6990');
select pg_temp.ends('s1', -31); select pg_temp.expect('B4 31 days after: a new seat', pg_temp.state('s1'), 'too_late');
select pg_temp.ends('s1', 20); select pg_temp.ends('s2', -5); select pg_temp.ends('s3', 200);
select pg_temp.expect('B5 the list of the entity', (select string_agg(x ->> 'state', ' ') from jsonb_array_elements(public.library_seat_renewals('business', pg_temp.id('biz'))) x), 'due due too_early');
select pg_temp.expect('B6 nothing for another entity', public.library_seat_renewals('business', pg_temp.id('other'))::text, '[]');

-- ── checkout ──
insert into ids select 'r1', pg_temp.ord(1, 'biz', pg_temp.renewal('s1', 1, 6990), 'created');
insert into ids select 'r1b', pg_temp.ord(1, 'biz', pg_temp.renewal('s1', 1, 6990), 'created');
select pg_temp.expect('C1 not due yet', public.library_seat_reserve(pg_temp.ord(1, 'biz', pg_temp.renewal('s3', 3, 4990), 'created')), 'not_renewable');
select pg_temp.expect('C2 another entity''s seat', public.library_seat_reserve(pg_temp.ord(5, 'other', pg_temp.renewal('s1', 1, 6990), 'created')), 'not_renewable');
select pg_temp.expect('C3 a stranger for the entity', public.library_seat_reserve(pg_temp.ord(5, 'biz', pg_temp.renewal('s1', 1, 6990), 'created')), 'not_owner');
select pg_temp.expect('C4 another place', public.library_seat_reserve(pg_temp.ord(1, 'biz', pg_temp.renewal('s1', 2, 4990), 'created')), 'not_renewable');
select pg_temp.expect('C5 two seats in one renewal', public.library_seat_reserve(pg_temp.ord(1, 'biz', pg_temp.renewal('s1', 1, 6990) || '{"count": 2}', 'created')), 'not_renewable');
select pg_temp.expect('C6 a test-mode order for a seat paid for real', public.library_seat_reserve(pg_temp.ord(1, 'biz', pg_temp.renewal('s1', 1, 6990), 'created', '{"gateway_mode": "test"}')), 'not_renewable');
select pg_temp.expect('C7 due: reserved', public.library_seat_reserve(pg_temp.id('r1')), 'reserved');
select pg_temp.expect('C8 a second one waits for the first', public.library_seat_reserve(pg_temp.id('r1b')), 'pending');

-- ── fulfilment ──
select pg_temp.expect('D1 unpaid gives nothing', pg_temp.fulfil('r1'), 'not_paid');
select pg_temp.pay('r1');
select pg_temp.expect('D2 paid: the next year is made', pg_temp.fulfil('r1'), 'created');
insert into ids select 'n1', id from public.library_seats where order_id = pg_temp.id('r1');
select pg_temp.expect('D3 from the day the seat ends, twelve months, same place, same holder, its own points', (
  select (n.starts_at = s.ends_at)::text || ' ' || (n.ends_at = s.ends_at + interval '12 months')::text || ' ' || n.position || ' ' || n.source
         || ' ' || (n.holder_user_id = pg_temp.u(2))::text || ' ' || (n.renews_seat_id = s.id)::text || ' ' || (l.expires_at = n.ends_at)::text
    from public.library_seats n join public.library_seats s on s.id = pg_temp.id('s1') left join public.points_lots l on l.id = n.points_lot_id
   where n.id = pg_temp.id('n1')), 'true true 1 extra true true true');
select pg_temp.expect('D4 a repeated webhook changes nothing', pg_temp.fulfil('r1'), 'already');
select pg_temp.expect('D5 the seat is renewed, and cannot be renewed again', pg_temp.state('s1'), 'renewed');
select pg_temp.expect('D6 checkout refuses it', public.library_seat_reserve(pg_temp.id('r1b')), 'not_renewable');
select pg_temp.pay('r1b');
select pg_temp.expect('D7 a second payment makes no second seat', pg_temp.fulfil('r1b'), 'renewed');
select pg_temp.expect('D8 one renewal', (select count(*)::text from public.library_seats where renews_seat_id = pg_temp.id('s1')), '1');
select pg_temp.expect('D9 the running seat still opens the library to its holder', (select string_agg(x::text, ',') from public.library_seat_active_for(pg_temp.u(2)) x), 'true');
update public.payment_orders set status = 'refunded' where id = pg_temp.id('r1b');

-- ── after the end ──
insert into ids select 'r2', pg_temp.ord(1, 'biz', pg_temp.renewal('s2', 2, 4990), 'created');
select pg_temp.expect('E1 five days after the end: reserved', public.library_seat_reserve(pg_temp.id('r2')), 'reserved');
select pg_temp.pay('r2');
select pg_temp.expect('E2 made', pg_temp.fulfil('r2'), 'created');
select pg_temp.expect('E3 it starts now, not five days ago, for twelve months, same holder', (
  select (starts_at = now() or starts_at > now() - interval '1 minute')::text || ' ' || (ends_at = starts_at + interval '12 months')::text || ' ' || (holder_user_id = pg_temp.u(3))::text
    from public.library_seats where order_id = pg_temp.id('r2')), 'true true true');

-- ── a refunded renewal frees its place; a renewal is renewed at the same price ──
update public.library_seats set closed_at = now(), closed_reason = 'refund' where id = pg_temp.id('n1');
update public.payment_orders set status = 'refunded' where id = pg_temp.id('r1');
select pg_temp.expect('F1 due again', pg_temp.state('s1'), 'due 6990');
insert into ids select 'n2', id from public.library_seats where order_id = pg_temp.id('r2');
select pg_temp.ends('n2', 10);
select pg_temp.expect('F2 the renewal''s own renewal keeps the price', pg_temp.state('n2'), 'due 4990');

-- ── a holder who left; no price; a bundle's seat; an ordinary order ──
select pg_temp.ends('s3', 30);
delete from public.business_members where user_id = pg_temp.u(4);
insert into ids select 'r3', pg_temp.ord(1, 'biz', pg_temp.renewal('s3', 3, 4990), 'created');
select pg_temp.expect('G1 reserved', public.library_seat_reserve(pg_temp.id('r3')), 'reserved');
select pg_temp.pay('r3');
select pg_temp.expect('G2 made', pg_temp.fulfil('r3'), 'created');
select pg_temp.expect('G3 unassigned: its holder left the company', (select coalesce(holder_user_id::text, 'none') from public.library_seats where order_id = pg_temp.id('r3')), 'none');
update public.payment_orders set metadata = metadata #- '{library_seats,lines}' where id = pg_temp.id('o0');
select pg_temp.expect('G4 an order that does not say the price: never a guess', pg_temp.state('s1'), 'no_price');
insert into public.payment_orders (id, user_id, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status, paid_at)
  values (pg_temp.u(90), pg_temp.u(6), 'plan', 'firm-bundle-5', 'yearly', 100000, 15000, 115000, 'exclusive', 'paid', now());
select pg_temp.expect('G5 a bundle''s seat', public.library_seat_fulfil(pg_temp.u(90), 1, 'lib-annual', now(), now() + interval '30 days', 0), 'created');
insert into ids select 'bs', id from public.library_seats where order_id = pg_temp.u(90);
select pg_temp.expect('G6 … renews with the bundle', pg_temp.state('bs'), 'bundle');
select pg_temp.expect('G7 an ordinary order still takes the next place', (
  with h as (select public.library_seats_held('business', pg_temp.id('biz')) as n),
       o as (select pg_temp.ord(1, 'biz', jsonb_build_object('count', 1, 'first_position', h.n + 1), 'created') as id from h)
  select (select id from o) is not null)::text, 'true');
select pg_temp.expect('G8 … and is reserved', public.library_seat_reserve((select id from public.payment_orders where status = 'created' and not (metadata -> 'library_seats' ? 'renews_seat_id') and user_id = pg_temp.u(1) order by created_at desc limit 1)), 'reserved');
