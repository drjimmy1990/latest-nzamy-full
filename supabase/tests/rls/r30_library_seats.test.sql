-- r30_library_seats.test.sql — proves 20270119_60 (release 30, track B: named
-- library seats). Run on a database that carries the migration chain up to and
-- including 20270119_60. Every assertion RAISES on failure. Synthetic users only.
-- NEGATIVE CONTROL (must FAIL): the same chain without 20270119_60.
\set ON_ERROR_STOP on
\o /dev/null

create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000b' || lpad(n::text, 4, '0'))::uuid $$;
create or replace function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception '% FAIL: % instead of %', label, coalesce(got, 'null'), want; end if;
  raise notice '% PASS', label;
end $$;
create or replace function pg_temp.access(n int) returns text language sql as $$
  select a.allowed::text || '/' || coalesce(a.via, '-') from public.library_access_for(pg_temp.u(n)) a $$;
create or replace function pg_temp.seat_order(owner_n int, kind text, item text, meta jsonb, st text) returns uuid language sql as $$
  insert into public.payment_orders (user_id, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status, metadata, paid_at)
  values (pg_temp.u(owner_n), kind, item, 'yearly', 100000, 15000, 115000, 'exclusive', st, meta, case when st = 'paid' then now() end)
  returning id $$;

-- users: 1 firm owner, 2 lawyer partner, 3 lawyer invited, 4 personal firm staff, 5 company owner,
-- 6 personal legal manager, 7 lawyer in the company, 8 government owner, 9 personal counsel,
-- 10 lawyer with no seat, 11 lawyer managing partner of the firm, 12 admin, 13 personal company employee
insert into auth.users (id, email) select pg_temp.u(n), 'b' || n || '@r30-seats.test' from generate_series(1, 13) n on conflict do nothing;
insert into public.profiles (id, user_type, display_name)
  select pg_temp.u(n), (array['firm','lawyer','lawyer','individual','corporate','individual','lawyer','government','individual','lawyer','lawyer','admin','individual'])[n], 'b' || n
    from generate_series(1, 13) n
  on conflict (id) do update set user_type = excluded.user_type, display_name = excluded.display_name;
insert into public.platform_staff (user_id, staff_role) values (pg_temp.u(12), 'super_admin') on conflict do nothing;

insert into public.firm_profiles (owner_user_id, name_ar) values (pg_temp.u(1), 'مكتب اختبار المقاعد');
insert into public.firm_members (firm_id, user_id, role, status, accepted_at)
  select f.id, x.uid, x.role, x.st, case when x.st = 'active' then now() end
    from public.firm_profiles f,
         (values (pg_temp.u(2), 'partner', 'active'), (pg_temp.u(3), 'lawyer', 'invited'),
                 (pg_temp.u(4), 'office_admin', 'active'), (pg_temp.u(11), 'managing_partner', 'active')) as x(uid, role, st)
   where f.owner_user_id = pg_temp.u(1)
  on conflict (firm_id, user_id) do update set role = excluded.role, status = excluded.status, accepted_at = excluded.accepted_at;
insert into public.business_profiles (owner_user_id, company_name_ar, has_legal_dept) values (pg_temp.u(5), 'شركة اختبار المقاعد', true);
insert into public.business_members (business_id, user_id, role, status, accepted_at)
  select b.id, x.uid, x.role, 'active', now()
    from public.business_profiles b,
         (values (pg_temp.u(6), 'legal_manager'), (pg_temp.u(7), 'legal_staff'), (pg_temp.u(13), 'employee')) as x(uid, role)
   where b.owner_user_id = pg_temp.u(5);
insert into public.government_profiles (owner_user_id, entity_name_ar, entity_type) values (pg_temp.u(8), 'جهة اختبار المقاعد', 'ministry');
insert into public.government_members (gov_id, user_id, role, status, accepted_at)
  select g.id, pg_temp.u(9), 'counsel', 'active', now() from public.government_profiles g where g.owner_user_id = pg_temp.u(8);

-- the switch as shipped: only lawyers open by type (consultant and firm open too in the app)
insert into public.platform_settings (key, value) values ('library_access_by_account_type', '{"lawyer": true}'::jsonb)
  on conflict (key) do update set value = excluded.value;

create temp table ids (k text primary key, v uuid);
insert into ids select 'firm', id from public.firm_profiles where owner_user_id = pg_temp.u(1);
insert into ids select 'biz', id from public.business_profiles where owner_user_id = pg_temp.u(5);
insert into ids select 'gov', id from public.government_profiles where owner_user_id = pg_temp.u(8);

-- ── before any seat ──
select pg_temp.expect('A1 a lawyer with no seat keeps the type answer', pg_temp.access(10), 'true/type');
select pg_temp.expect('A2 a personal account without a seat stays closed', pg_temp.access(6), 'false/type');
select pg_temp.expect('A3 the company account stays closed', pg_temp.access(5), 'false/type');
select pg_temp.expect('A4 admin unchanged', pg_temp.access(12), 'true/admin');

-- ── extra seats for the company: reserve, fulfil ──
insert into ids select 'o1', pg_temp.seat_order(5, 'seats', 'library-seats',
  jsonb_build_object('library_seats', jsonb_build_object('entity_kind', 'business', 'entity_id', (select v from ids where k = 'biz'), 'count', 2, 'first_position', 1)), 'created');
insert into ids select 'o2', pg_temp.seat_order(5, 'seats', 'library-seats',
  jsonb_build_object('library_seats', jsonb_build_object('entity_kind', 'business', 'entity_id', (select v from ids where k = 'biz'), 'count', 1, 'first_position', 1)), 'created');
select pg_temp.expect('B1 first reservation', public.library_seat_reserve((select v from ids where k = 'o1')), 'reserved');
select pg_temp.expect('B2 a second order of the same entity waits while the first may be paid', public.library_seat_reserve((select v from ids where k = 'o2')), 'pending');
select pg_temp.expect('B3 a stranger cannot reserve for the entity',
  public.library_seat_reserve(pg_temp.seat_order(10, 'seats', 'library-seats',
    jsonb_build_object('library_seats', jsonb_build_object('entity_kind', 'business', 'entity_id', (select v from ids where k = 'biz'), 'count', 1, 'first_position', 1)), 'created')), 'not_owner');
select pg_temp.expect('B4 not paid, no seats', public.library_seat_fulfil((select v from ids where k = 'o1'), null, 'lib-annual', now() - interval '1 minute', now() + interval '12 months', 300), 'not_paid');
update public.payment_orders set status = 'paid', paid_at = now() where id = (select v from ids where k = 'o1');
select pg_temp.expect('B5 fulfil', public.library_seat_fulfil((select v from ids where k = 'o1'), null, 'lib-annual', now() - interval '1 minute', now() + interval '12 months', 300), 'created');
select pg_temp.expect('B6 fulfil again does nothing', public.library_seat_fulfil((select v from ids where k = 'o1'), null, 'lib-annual', now() - interval '1 minute', now() + interval '12 months', 300), 'already');
select pg_temp.expect('B7 two positions held', public.library_seats_held('business', (select v from ids where k = 'biz'))::text, '2');
select pg_temp.expect('B8 an unassigned seat opens nothing (company account)', pg_temp.access(5), 'false/type');
select pg_temp.expect('B9 an unassigned seat opens nothing (member)', pg_temp.access(6), 'false/type');
insert into ids select 's1', id from public.library_seats where order_id = (select v from ids where k = 'o1') and slot = 1;
insert into ids select 's2', id from public.library_seats where order_id = (select v from ids where k = 'o1') and slot = 2;

-- positions under the lock
update public.payment_orders set status = 'cancelled' where id = (select v from ids where k = 'o2');
select pg_temp.expect('B10 a price read before the last purchase is refused',
  public.library_seat_reserve(pg_temp.seat_order(5, 'seats', 'library-seats',
    jsonb_build_object('library_seats', jsonb_build_object('entity_kind', 'business', 'entity_id', (select v from ids where k = 'biz'), 'count', 1, 'first_position', 1)), 'created')), 'changed');
update public.payment_orders set status = 'cancelled' where user_id = pg_temp.u(5) and status = 'created';
select pg_temp.expect('B11 more than 15 positions is refused',
  public.library_seat_reserve(pg_temp.seat_order(5, 'seats', 'library-seats',
    jsonb_build_object('library_seats', jsonb_build_object('entity_kind', 'business', 'entity_id', (select v from ids where k = 'biz'), 'count', 14, 'first_position', 3)), 'created')), 'above_limit');
update public.payment_orders set status = 'cancelled' where user_id = pg_temp.u(5) and status = 'created';

-- ── holders ──
select pg_temp.expect('C1 a personal legal manager before the team verified the legal department',
  public.library_seat_assign(pg_temp.u(5), (select v from ids where k = 's1'), pg_temp.u(6)) ->> 'error', 'not_eligible');
update public.business_profiles set full_answers_verified_at = now() where owner_user_id = pg_temp.u(5);
select pg_temp.expect('C2 a personal employee outside the legal department',
  public.library_seat_assign(pg_temp.u(5), (select v from ids where k = 's1'), pg_temp.u(13)) ->> 'error', 'not_eligible');
select pg_temp.expect('C3 the company account itself cannot hold a seat',
  public.library_seat_assign(pg_temp.u(5), (select v from ids where k = 's1'), pg_temp.u(5)) ->> 'error', 'not_eligible');
select pg_temp.expect('C4 a member cannot assign', public.library_seat_assign(pg_temp.u(6), (select v from ids where k = 's1'), pg_temp.u(6)) ->> 'error', 'not_manager');
select pg_temp.expect('C5 the owner assigns the legal manager', public.library_seat_assign(pg_temp.u(5), (select v from ids where k = 's1'), pg_temp.u(6)) ->> 'ok', 'true');
select pg_temp.expect('C6 the holder is in, by the seat', pg_temp.access(6), 'true/seat');
select pg_temp.expect('C7 the company account is still closed', pg_temp.access(5), 'false/type');
select pg_temp.expect('C8 the seat points go to the holder, for the library assistant, ending with the seat',
  (select count(*)::text from public.points_lots l join public.library_seats s on s.points_lot_id = l.id
    where s.id = (select v from ids where k = 's1') and l.user_id = pg_temp.u(6) and l.points_total = 300 and l.wallet_scope = 'library_agent' and l.order_id is null), '1');
select pg_temp.expect('C9 one seat per person per entity',
  public.library_seat_assign(pg_temp.u(5), (select v from ids where k = 's2'), pg_temp.u(6)) ->> 'error', 'already_holds');
select pg_temp.expect('C10 a lawyer member of the company', public.library_seat_assign(pg_temp.u(5), (select v from ids where k = 's2'), pg_temp.u(7)) ->> 'ok', 'true');
select pg_temp.expect('C11 withdraw', public.library_seat_withdraw(pg_temp.u(5), (select v from ids where k = 's2')) ->> 'ok', 'true');
-- 7 is a lawyer: the type opens him anyway; the seat row is what changed
select pg_temp.expect('C12 the withdrawn seat holds nobody', (select coalesce(holder_user_id::text, 'none') from public.library_seats where id = (select v from ids where k = 's2')), 'none');
select pg_temp.expect('C13 his unused seat points went back to the seat',
  (select points_carry::text || '/' || coalesce(points_lot_id::text, 'none') from public.library_seats where id = (select v from ids where k = 's2')), '300/none');

-- replacements: two per seat per period while the earlier holder is still an eligible member
select pg_temp.expect('D1 replacement 1', public.library_seat_assign(pg_temp.u(5), (select v from ids where k = 's1'), pg_temp.u(7)) ->> 'replacements_left', '1');
select pg_temp.expect('D2 the replaced holder is out at once', pg_temp.access(6), 'false/type');
select pg_temp.expect('D3 replacement 2', public.library_seat_assign(pg_temp.u(5), (select v from ids where k = 's1'), pg_temp.u(6)) ->> 'replacements_left', '0');
select pg_temp.expect('D4 a third replacement is refused', public.library_seat_assign(pg_temp.u(5), (select v from ids where k = 's1'), pg_temp.u(7)) ->> 'error', 'limit');
create or replace function pg_temp.seat_points(n int) returns text language sql as $$
  select coalesce(sum(points_left), 0)::text from public.points_lots where user_id = pg_temp.u(n) and source = 'grant' and wallet_scope = 'library_agent' $$;
select pg_temp.expect('D5 replacements move the seat''s points, never add any (6 holds seat 1''s 300, seat 2 keeps its 300)',
  pg_temp.seat_points(6) || '/' || pg_temp.seat_points(7) || '/' || (select points_carry::text from public.library_seats where id = (select v from ids where k = 's2')), '300/0/300');
-- the holder leaves the entity: out at once, and the next holder does not use a replacement
update public.business_members set status = 'removed' where user_id = pg_temp.u(6);
select pg_temp.expect('D6 a removed member is out at once', pg_temp.access(6), 'false/type');
select pg_temp.expect('D7 a holder who left does not count against the limit',
  public.library_seat_assign(pg_temp.u(5), (select v from ids where k = 's1'), pg_temp.u(7)) ->> 'ok', 'true');
select pg_temp.expect('D7b the points he left go to the new holder', pg_temp.seat_points(6) || '/' || pg_temp.seat_points(7), '0/300');

-- an exception in force still wins over the seat
insert into public.library_access_user_overrides (user_id, allowed) values (pg_temp.u(7), false)
  on conflict (user_id) do update set allowed = false, expires_at = null, ends_with_subscription = false;
select pg_temp.expect('D8 an exception that closes still closes', pg_temp.access(7), 'false/override');
delete from public.library_access_user_overrides where user_id = pg_temp.u(7);

-- ── government: a personal counsel, once the legal department is verified ──
insert into ids select 'o3', pg_temp.seat_order(8, 'seats', 'library-seats',
  jsonb_build_object('library_seats', jsonb_build_object('entity_kind', 'government', 'entity_id', (select v from ids where k = 'gov'), 'count', 1, 'first_position', 1)), 'created');
select pg_temp.expect('E1 reserve (government)', public.library_seat_reserve((select v from ids where k = 'o3')), 'reserved');
update public.payment_orders set status = 'paid', paid_at = now() where id = (select v from ids where k = 'o3');
select pg_temp.expect('E2 fulfil (government)', public.library_seat_fulfil((select v from ids where k = 'o3'), null, 'lib-annual', now() - interval '1 minute', now() + interval '12 months', 300), 'created');
insert into ids select 's3', id from public.library_seats where order_id = (select v from ids where k = 'o3');
select pg_temp.expect('E3 not before the verification', public.library_seat_assign(pg_temp.u(8), (select v from ids where k = 's3'), pg_temp.u(9)) ->> 'error', 'not_eligible');
update public.government_profiles set full_answers_verified_at = now() where owner_user_id = pg_temp.u(8);
select pg_temp.expect('E4 the counsel', public.library_seat_assign(pg_temp.u(8), (select v from ids where k = 's3'), pg_temp.u(9)) ->> 'ok', 'true');
select pg_temp.expect('E5 the counsel is in', pg_temp.access(9), 'true/seat');
-- the end of the period closes it at once
update public.library_seats set starts_at = now() - interval '2 days', ends_at = now() - interval '1 second' where id = (select v from ids where k = 's3');
select pg_temp.expect('E6 the period ended', pg_temp.access(9), 'false/type');
select pg_temp.expect('E7 an ended seat no longer counts as a position', public.library_seats_held('government', (select v from ids where k = 'gov'))::text, '0');
-- the entity owner changes type: nobody is in by its seats
update public.library_seats set ends_at = now() + interval '1 day' where id = (select v from ids where k = 's3');
select pg_temp.expect('E8 back in', pg_temp.access(9), 'true/seat');
update public.profiles set user_type = 'individual' where id = pg_temp.u(8);
select pg_temp.expect('E9 an entity whose account is no longer the entity type opens nothing', pg_temp.access(9), 'false/type');
update public.profiles set user_type = 'government' where id = pg_temp.u(8);

-- ── firm bundle: the seat count comes from the bundle, only lawyers hold it ──
insert into ids select 'o4', pg_temp.seat_order(1, 'plan', 'firm-bundle-5',
  jsonb_build_object('library_seats', jsonb_build_object('entity_kind', 'firm', 'entity_id', (select v from ids where k = 'firm'), 'count', 1)), 'created');
insert into ids select 'o5', pg_temp.seat_order(1, 'seats', 'library-seats',
  jsonb_build_object('library_seats', jsonb_build_object('entity_kind', 'firm', 'entity_id', (select v from ids where k = 'firm'), 'count', 1, 'first_position', 2)), 'created');
select pg_temp.expect('F0a the bundle order takes its positions', public.library_seat_reserve((select v from ids where k = 'o4')), 'reserved');
select pg_temp.expect('F0b extra seats wait while the bundle may be paid', public.library_seat_reserve((select v from ids where k = 'o5')), 'pending');
update public.payment_orders set status = 'paid', paid_at = now() where id = (select v from ids where k = 'o4');
select pg_temp.expect('F0c and while it is paid but its seats are not made yet', public.library_seat_reserve((select v from ids where k = 'o5')), 'pending');
select pg_temp.expect('F1 a bundle seat count above 2 is refused', public.library_seat_fulfil((select v from ids where k = 'o4'), 3, 'lib-q1', now() - interval '1 minute', now() + interval '3 months', 50), 'invalid');
select pg_temp.expect('F2 fulfil the bundle', public.library_seat_fulfil((select v from ids where k = 'o4'), 1, 'lib-q1', now() - interval '1 minute', now() + interval '3 months', 50), 'created');
insert into ids select 's4', id from public.library_seats where order_id = (select v from ids where k = 'o4');
select pg_temp.expect('F2b after the bundle, the extra seat is position 2', public.library_seat_reserve((select v from ids where k = 'o5')), 'reserved');
update public.payment_orders set status = 'cancelled' where id = (select v from ids where k = 'o5');
select pg_temp.expect('F3 the bundle seat is position 1 and source bundle',
  (select position::text || '/' || source from public.library_seats where id = (select v from ids where k = 's4')), '1/bundle');
select pg_temp.expect('F4 a personal account in a firm', public.library_seat_assign(pg_temp.u(1), (select v from ids where k = 's4'), pg_temp.u(4)) ->> 'error', 'not_eligible');
select pg_temp.expect('F5 an invited, not accepted, lawyer', public.library_seat_assign(pg_temp.u(1), (select v from ids where k = 's4'), pg_temp.u(3)) ->> 'error', 'not_eligible');
select pg_temp.expect('F6 the firm account itself', public.library_seat_assign(pg_temp.u(1), (select v from ids where k = 's4'), pg_temp.u(1)) ->> 'error', 'not_eligible');
select pg_temp.expect('F7 a partner cannot manage seats', public.library_seat_assign(pg_temp.u(2), (select v from ids where k = 's4'), pg_temp.u(2)) ->> 'error', 'not_manager');
select pg_temp.expect('F8 the managing partner assigns a lawyer', public.library_seat_assign(pg_temp.u(11), (select v from ids where k = 's4'), pg_temp.u(2)) ->> 'ok', 'true');
select pg_temp.expect('F9 the firm account is not opened by its seat', (select public.library_seat_active_for(pg_temp.u(1)))::text, 'false');
select pg_temp.expect('F10 the holder has an active seat', (select public.library_seat_active_for(pg_temp.u(2)))::text, 'true');
select pg_temp.expect('F11 the overview lists the seat and its holder',
  (select (x -> 'seats' -> 0 ->> 'holder_user_id') || '/' || (x ->> 'held') from public.library_seats_overview('firm', (select v from ids where k = 'firm')) x),
  pg_temp.u(2)::text || '/1');

-- ── refund: the seats close at once and their points go back ──
update public.payment_orders
   set metadata = metadata || jsonb_build_object('refund_job', jsonb_build_object('token', 'tok', 'method', 'refund', 'state', 'processing', 'actor_id', pg_temp.u(12)))
 where id = (select v from ids where k = 'o4');
select pg_temp.expect('G1 the refund finishes', (public.finish_payment_refund((select v from ids where k = 'o4'), 'tok', 'refund') ->> 'done'), 'true');
select pg_temp.expect('G2 the bundle seat is closed', (select closed_reason from public.library_seats where id = (select v from ids where k = 's4')), 'refund');
select pg_temp.expect('G3 the holder''s seat access is gone', (select public.library_seat_active_for(pg_temp.u(2)))::text, 'false');
select pg_temp.expect('G4 the seat points were revoked',
  (select (l.points_left = 0)::text from public.points_lots l join public.library_seats s on s.points_lot_id = l.id
    where s.id = (select v from ids where k = 's4')), 'true');
select pg_temp.expect('G5 a closed seat cannot be assigned', public.library_seat_assign(pg_temp.u(1), (select v from ids where k = 's4'), pg_temp.u(11)) ->> 'error', 'closed');

-- ── no session reaches any of it ──
do $$
begin
  if has_function_privilege('authenticated', 'public.library_seat_assign(uuid,uuid,uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.library_seat_active_for(uuid)', 'EXECUTE')
     or has_table_privilege('authenticated', 'public.library_seats', 'SELECT') then
    raise exception 'H1 FAIL: a session reaches the seats';
  end if;
  raise notice 'H1 no session reaches the seats PASS';
end $$;

\o
select 'r30_library_seats: ALL PASS' as result;
