-- r30_library_seats.test.sql — proves 20270119_60 (release 30, track B: named
-- library seats). Run on a database that carries the migration chain up to and
-- including 20270119_60. Every assertion RAISES on failure. Synthetic users only.
-- NEGATIVE CONTROLS (must FAIL): the same chain without 20270119_60; the chain
-- with the 20270119_60 of before the review (section I and the changed C/D/F
-- lines prove the review's fixes).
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
-- 10 lawyer with no seat, 11 lawyer managing partner of the firm, 12 admin, 13 personal company employee,
-- 14 lawyer in the company; 15-21 lawyers of the firm (15, 16 deleted later, 17 a test account,
-- 18 awaiting deletion, 19-21 the replacement rule)
insert into auth.users (id, email) select pg_temp.u(n), 'b' || n || '@r30-seats.test' from generate_series(1, 21) n on conflict do nothing;
insert into public.profiles (id, user_type, display_name)
  select pg_temp.u(n), (array['firm','lawyer','lawyer','individual','corporate','individual','lawyer','government','individual','lawyer','lawyer','admin','individual',
                              'lawyer','lawyer','lawyer','lawyer','lawyer','lawyer','lawyer','lawyer'])[n], 'b' || n
    from generate_series(1, 21) n
  on conflict (id) do update set user_type = excluded.user_type, display_name = excluded.display_name;
insert into public.platform_staff (user_id, staff_role) values (pg_temp.u(12), 'super_admin') on conflict do nothing;

insert into public.firm_profiles (owner_user_id, name_ar) values (pg_temp.u(1), 'مكتب اختبار المقاعد');
insert into public.firm_members (firm_id, user_id, role, status, accepted_at)
  select f.id, x.uid, x.role, x.st, case when x.st = 'active' then now() end
    from public.firm_profiles f,
         (values (pg_temp.u(2), 'partner', 'active'), (pg_temp.u(3), 'lawyer', 'invited'),
                 (pg_temp.u(4), 'office_admin', 'active'), (pg_temp.u(11), 'managing_partner', 'active'),
                 (pg_temp.u(15), 'lawyer', 'active'), (pg_temp.u(16), 'lawyer', 'active'), (pg_temp.u(17), 'lawyer', 'active'),
                 (pg_temp.u(18), 'lawyer', 'active'), (pg_temp.u(19), 'lawyer', 'active'), (pg_temp.u(20), 'lawyer', 'active'),
                 (pg_temp.u(21), 'lawyer', 'active')) as x(uid, role, st)
   where f.owner_user_id = pg_temp.u(1)
  on conflict (firm_id, user_id) do update set role = excluded.role, status = excluded.status, accepted_at = excluded.accepted_at;
insert into public.business_profiles (owner_user_id, company_name_ar, has_legal_dept) values (pg_temp.u(5), 'شركة اختبار المقاعد', true);
insert into public.business_members (business_id, user_id, role, status, accepted_at)
  select b.id, x.uid, x.role, 'active', now()
    from public.business_profiles b,
         (values (pg_temp.u(6), 'legal_manager'), (pg_temp.u(7), 'legal_staff'), (pg_temp.u(13), 'employee'), (pg_temp.u(14), 'legal_staff')) as x(uid, role)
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
-- the holder leaves the entity: out at once, and someone new does not use a replacement
update public.business_members set status = 'removed' where user_id = pg_temp.u(6);
select pg_temp.expect('D6 a removed member is out at once', pg_temp.access(6), 'false/type');
select pg_temp.expect('D7 a holder who left does not count against the limit when someone new takes the seat',
  public.library_seat_assign(pg_temp.u(5), (select v from ids where k = 's1'), pg_temp.u(14)) ->> 'ok', 'true');
select pg_temp.expect('D7b the points he left go to the new holder', pg_temp.seat_points(6) || '/' || pg_temp.seat_points(14), '0/300');
-- after review (M1): a person who held the seat in its period comes back only as a counted change
update public.business_members set status = 'removed' where user_id = pg_temp.u(14);
select pg_temp.expect('D7c an earlier holder is not named again for free',
  public.library_seat_assign(pg_temp.u(5), (select v from ids where k = 's1'), pg_temp.u(7)) ->> 'error', 'limit');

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
-- after review (M4, coordinator's ruling): the firm's own account may hold its firm's seat
select pg_temp.expect('F6 the firm account itself may hold the seat', public.library_seat_assign(pg_temp.u(1), (select v from ids where k = 's4'), pg_temp.u(1)) ->> 'ok', 'true');
select pg_temp.expect('F6b and reads by it', (select public.library_seat_active_for(pg_temp.u(1)))::text, 'true');
select pg_temp.expect('F6d the library gate opens to the firm account by its seat (the switch here opens lawyers only)', pg_temp.access(1), 'true/seat');
select pg_temp.expect('F6c withdraw', public.library_seat_withdraw(pg_temp.u(1), (select v from ids where k = 's4')) ->> 'ok', 'true');
select pg_temp.expect('F7 a partner cannot manage seats', public.library_seat_assign(pg_temp.u(2), (select v from ids where k = 's4'), pg_temp.u(2)) ->> 'error', 'not_manager');
select pg_temp.expect('F8 the managing partner assigns a lawyer: a change of holder, counted',
  public.library_seat_assign(pg_temp.u(11), (select v from ids where k = 's4'), pg_temp.u(2)) ->> 'counted', 'true');
select pg_temp.expect('F9 the firm account no longer reads by the seat', (select public.library_seat_active_for(pg_temp.u(1)))::text, 'false');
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

-- ══ after review (18 Dec 2026) ══════════════════════════════════════════════
create or replace function pg_temp.firm_order(kind text, item text, n int, first_pos int) returns uuid language sql as $$
  select pg_temp.seat_order(1, kind, item,
    jsonb_build_object('library_seats', jsonb_build_object('entity_kind', 'firm', 'entity_id', (select v from ids where k = 'firm'), 'count', n)
                       || case when first_pos is null then '{}'::jsonb else jsonb_build_object('first_position', first_pos) end), 'created') $$;
create or replace function pg_temp.pay(k text) returns void language sql as $$
  update public.payment_orders set status = 'paid', paid_at = now() where id = (select v from ids where ids.k = pay.k) $$;
create or replace function pg_temp.sid(k text) returns uuid language sql as $$ select v from ids where ids.k = sid.k $$;

-- High: a deleted holder never blocks a reassignment or a refund
insert into ids select 'o6', pg_temp.firm_order('plan', 'firm-bundle-15', 2, null);
select pg_temp.expect('I1 reserve a two-seat bundle', public.library_seat_reserve(pg_temp.sid('o6')), 'reserved');
select pg_temp.pay('o6');
select pg_temp.expect('I2 fulfil it', public.library_seat_fulfil(pg_temp.sid('o6'), 2, 'lib-q1', now() - interval '1 minute', now() + interval '3 months', 50), 'created');
insert into ids select 's6a', id from public.library_seats where order_id = pg_temp.sid('o6') and slot = 1;
insert into ids select 's6b', id from public.library_seats where order_id = pg_temp.sid('o6') and slot = 2;
select pg_temp.expect('I3 two holders, each with the seat''s points',
  (public.library_seat_assign(pg_temp.u(1), pg_temp.sid('s6a'), pg_temp.u(15)) ->> 'ok') || '/'
  || (public.library_seat_assign(pg_temp.u(1), pg_temp.sid('s6b'), pg_temp.u(16)) ->> 'ok') || '/' || pg_temp.seat_points(15) || '/' || pg_temp.seat_points(16),
  'true/true/50/50');
delete from auth.users where id in (pg_temp.u(15), pg_temp.u(16));
select pg_temp.expect('I4 the deleted holders'' seats keep no pointer to their gone points',
  (select count(*)::text from public.library_seats where order_id = pg_temp.sid('o6') and holder_user_id is null and points_lot_id is null), '2');
select pg_temp.expect('I5 the seat is given again, not counted (its holder is gone)',
  public.library_seat_assign(pg_temp.u(1), pg_temp.sid('s6a'), pg_temp.u(2)) ->> 'counted', 'false');
insert into public.account_deletion_requests (user_id, status) values (pg_temp.u(18), 'requested');
select pg_temp.expect('I6 an account awaiting deletion is never named',
  public.library_seat_assign(pg_temp.u(1), pg_temp.sid('s6b'), pg_temp.u(18)) ->> 'error', 'not_eligible');
update public.payment_orders
   set metadata = metadata || jsonb_build_object('refund_job', jsonb_build_object('token', 'tok6', 'method', 'refund', 'state', 'processing', 'actor_id', pg_temp.u(12)))
 where id = pg_temp.sid('o6');
select pg_temp.expect('I7 the refund finishes after a holder was deleted',
  public.finish_payment_refund(pg_temp.sid('o6'), 'tok6', 'refund') ->> 'done', 'true');
select pg_temp.expect('I8 both seats closed, the order refunded',
  (select count(*)::text from public.library_seats where order_id = pg_temp.sid('o6') and closed_reason = 'refund') || '/'
  || (select status from public.payment_orders where id = pg_temp.sid('o6')), '2/refunded');

-- M1: every change of holder in the period counts, suspended or not
insert into ids select 'o7', pg_temp.firm_order('plan', 'firm-bundle-5', 1, null);
select pg_temp.expect('I9 reserve', public.library_seat_reserve(pg_temp.sid('o7')), 'reserved');
select pg_temp.pay('o7');
select pg_temp.expect('I10 fulfil', public.library_seat_fulfil(pg_temp.sid('o7'), 1, 'lib-q1', now() - interval '1 minute', now() + interval '3 months', 50), 'created');
insert into ids select 's7', id from public.library_seats where order_id = pg_temp.sid('o7');
select pg_temp.expect('I11 the first holder is not a change', public.library_seat_assign(pg_temp.u(1), pg_temp.sid('s7'), pg_temp.u(19)) ->> 'counted', 'false');
update public.firm_members set status = 'suspended' where user_id = pg_temp.u(19);
select pg_temp.expect('I12 suspending the holder does not make the change free',
  public.library_seat_assign(pg_temp.u(1), pg_temp.sid('s7'), pg_temp.u(20)) ->> 'replacements_left', '1');
update public.firm_members set status = 'active' where user_id = pg_temp.u(19);
select pg_temp.expect('I13 naming him again after re-activation counts too',
  public.library_seat_assign(pg_temp.u(1), pg_temp.sid('s7'), pg_temp.u(19)) ->> 'replacements_left', '0');
update public.firm_members set status = 'suspended' where user_id = pg_temp.u(19);
select pg_temp.expect('I14 a third change is refused', public.library_seat_assign(pg_temp.u(1), pg_temp.sid('s7'), pg_temp.u(20)) ->> 'error', 'limit');
update public.firm_members set status = 'removed' where user_id = pg_temp.u(19);
select pg_temp.expect('I15 a removed holder does not free the seat for someone who held it before',
  public.library_seat_assign(pg_temp.u(1), pg_temp.sid('s7'), pg_temp.u(20)) ->> 'error', 'limit');
select pg_temp.expect('I16 a removed holder frees it for someone new, not counted',
  public.library_seat_assign(pg_temp.u(1), pg_temp.sid('s7'), pg_temp.u(21)) ->> 'counted', 'false');

-- M4: the firm account is offered as a holder on the seat screen
select pg_temp.expect('I17 the overview offers the firm account',
  (select m ->> 'eligible' from public.library_seats_overview('firm', pg_temp.sid('firm')) x, jsonb_array_elements(x -> 'members') m
    where m ->> 'user_id' = pg_temp.u(1)::text), 'true');

-- M3: a seat paid in gateway TEST mode stays with test accounts
insert into public.test_accounts (user_id) values (pg_temp.u(17)) on conflict do nothing;
insert into ids select 'o9', pg_temp.firm_order('plan', 'firm-bundle-5', 1, null);
update public.payment_orders set metadata = metadata || '{"gateway_mode": "test"}'::jsonb where id = pg_temp.sid('o9');
select pg_temp.expect('I18 reserve (test mode)', public.library_seat_reserve(pg_temp.sid('o9')), 'reserved');
update public.payment_orders set status = 'paid', paid_at = now(), live = false where id = pg_temp.sid('o9');
select pg_temp.expect('I19 fulfil (test mode)', public.library_seat_fulfil(pg_temp.sid('o9'), 1, 'lib-q1', now() - interval '1 minute', now() + interval '3 months', 50), 'created');
insert into ids select 's9', id from public.library_seats where order_id = pg_temp.sid('o9');
select pg_temp.expect('I20 a test-mode seat is never given to a real account',
  public.library_seat_assign(pg_temp.u(1), pg_temp.sid('s9'), pg_temp.u(2)) ->> 'error', 'not_eligible');
select pg_temp.expect('I21 a test account may hold it', public.library_seat_assign(pg_temp.u(1), pg_temp.sid('s9'), pg_temp.u(17)) ->> 'ok', 'true');
update public.library_seats set holder_user_id = pg_temp.u(2) where id = pg_temp.sid('s9');
select pg_temp.expect('I22 a test-mode seat never opens the library to a real account',
  (select public.library_seat_active_for(pg_temp.u(2)))::text || '/' || cardinality(public.library_seat_plan_refs(pg_temp.u(2)))::text, 'false/0');
update public.library_seats set holder_user_id = pg_temp.u(17) where id = pg_temp.sid('s9');
select pg_temp.expect('I23 test-mode seats are not positions (only the running live bundle seat is)',
  public.library_seats_held('firm', pg_temp.sid('firm'))::text, '1');

-- Lows: a seat that has not started is not a position; a renewal carries its holder
insert into ids select 'o10', pg_temp.firm_order('plan', 'firm-bundle-5', 1, null);
select pg_temp.expect('I24 reserve the renewal', public.library_seat_reserve(pg_temp.sid('o10')), 'reserved');
select pg_temp.pay('o10');
select pg_temp.expect('I25 fulfil the renewal after the running period',
  public.library_seat_fulfil(pg_temp.sid('o10'), 1, 'lib-q1', (select ends_at from public.library_seats where id = pg_temp.sid('s7')),
                             (select ends_at + interval '3 months' from public.library_seats where id = pg_temp.sid('s7')), 50), 'created');
insert into ids select 's10', id from public.library_seats where order_id = pg_temp.sid('o10');
select pg_temp.expect('I26 the upcoming seat is not a position yet', public.library_seats_held('firm', pg_temp.sid('firm'))::text, '1');
select pg_temp.expect('I27 the renewal carries the current holder forward, with its points',
  (select holder_user_id::text from public.library_seats where id = pg_temp.sid('s10')) || '/'
  || (select count(*)::text from public.points_lots l join public.library_seats s on s.points_lot_id = l.id
       where s.id = pg_temp.sid('s10') and l.user_id = pg_temp.u(21) and l.points_total = 50),
  pg_temp.u(21)::text || '/1');
select pg_temp.expect('I27b the renewal takes the place of the seat it renews', (select position::text from public.library_seats where id = pg_temp.sid('s10')), '1');
select pg_temp.expect('I28 he still reads by the running seat', (select public.library_seat_active_for(pg_temp.u(21)))::text, 'true');
insert into ids select 'o11', pg_temp.firm_order('seats', 'library-seats', 1, 2);
select pg_temp.expect('I29 extra seat reserve', public.library_seat_reserve(pg_temp.sid('o11')), 'reserved');
select pg_temp.pay('o11');
select pg_temp.expect('I30 extra seat fulfil', public.library_seat_fulfil(pg_temp.sid('o11'), null, 'lib-annual', now() - interval '1 minute', now() + interval '12 months', 300), 'created');
insert into ids select 's11', id from public.library_seats where order_id = pg_temp.sid('o11');
select pg_temp.expect('I31 a person holds one seat of the entity at a time',
  public.library_seat_assign(pg_temp.u(1), pg_temp.sid('s11'), pg_temp.u(21)) ->> 'error', 'already_holds');
select pg_temp.expect('I32 the manager may name the current holder on the next period himself',
  (public.library_seat_withdraw(pg_temp.u(1), pg_temp.sid('s10')) ->> 'ok') || '/' || (public.library_seat_assign(pg_temp.u(1), pg_temp.sid('s10'), pg_temp.u(21)) ->> 'ok'),
  'true/true');

-- ── no session reaches any of it ──
do $$
begin
  if has_function_privilege('authenticated', 'public.library_seat_assign(uuid,uuid,uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.library_seat_active_for(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.library_seat_holder_gone(text,uuid,uuid)', 'EXECUTE')
     or has_table_privilege('authenticated', 'public.library_seats', 'SELECT') then
    raise exception 'H1 FAIL: a session reaches the seats';
  end if;
  raise notice 'H1 no session reaches the seats PASS';
end $$;

\o
select 'r30_library_seats: ALL PASS' as result;
