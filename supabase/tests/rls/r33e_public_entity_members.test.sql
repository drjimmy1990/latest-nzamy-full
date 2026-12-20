-- r33e_public_entity_members.test.sql — proves 20270122_52 (B 5.7, owner v10,
-- 19 Dec 2026): a government body and an association invite, the invited person
-- alone accepts, either side ends it, and the government plan's number of users
-- holds in the database.
--
-- CHAIN: every file of supabase/migrations in name order (20270122_52 twice),
-- then r30c_people.fixture.sql, then this file. Throw-away postgres:15.
-- NEGATIVE CONTROL (must FAIL): the same without 20270122_52 →
--   «FAIL no plan: no one to invite: got done, want P0001».
\set ON_ERROR_STOP 1
begin;
set local session_replication_role = replica;
insert into auth.users (id) values ('00000000-0000-4000-9400-000000000001'), ('00000000-0000-4000-9400-000000000002') on conflict do nothing;
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-4000-9400-000000000001', 'government', 'gov'), ('00000000-0000-4000-9400-000000000002', 'ngo', 'ngo') on conflict do nothing;
insert into public.government_profiles (id, owner_user_id, entity_name_ar, entity_type) values ('00000000-0000-4000-9500-000000000001', '00000000-0000-4000-9400-000000000001', 'g', 'ministry');
insert into public.ngo_profiles (id, owner_user_id, org_name_ar, org_type) values ('00000000-0000-4000-9500-000000000002', '00000000-0000-4000-9400-000000000002', 'n', 'association');
set local session_replication_role = origin;

create or replace function t.same(p_label text, p_got anyelement, p_want anyelement) returns void language plpgsql as $$ begin perform t.eq(p_label, p_got::text, p_want::text); end $$;
create or replace function t.g() returns uuid language sql immutable as $$ select '00000000-0000-4000-9500-000000000001'::uuid $$;
create or replace function t.n() returns uuid language sql immutable as $$ select '00000000-0000-4000-9500-000000000002'::uuid $$;
create or replace function t.own(k text) returns uuid language sql immutable as $$ select case k when 'g' then '00000000-0000-4000-9400-000000000001' else '00000000-0000-4000-9400-000000000002' end::uuid $$;
-- a statement as that signed-in person: 'done', 'no row', or the sqlstate
create or replace function t.as(p_uid uuid, p_sql text) returns text language plpgsql as $$
declare n int;
begin
  perform set_config('request.jwt.claim.sub', p_uid::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
  execute p_sql; get diagnostics n = row_count;
  reset role; perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claims', '', true);
  return case when n = 0 then 'no row' else 'done' end;
exception when others then
  reset role; perform set_config('request.jwt.claim.sub', '', true); perform set_config('request.jwt.claims', '', true);
  return sqlstate;
end $$;
create or replace function t.st(k text, p text) returns text language sql as $$
  select coalesce(case k when 'g' then (select status || case when accepted_at is null then '' else ' accepted' end from public.government_members where user_id = t.u(p) and gov_id = t.g())
                         else (select status || case when accepted_at is null then '' else ' accepted' end from public.ngo_members where user_id = t.u(p) and ngo_id = t.n()) end, 'none') $$;
create or replace function t.inv(k text, p text) returns text language sql as $$
  select t.as(t.own(k), format(case k when 'g' then 'insert into public.government_members (gov_id, user_id, role, status) values (%L, %L, ''counsel'', ''active'')'
                                              else 'insert into public.ngo_members (ngo_id, user_id, role, status) values (%L, %L, ''legal_advisor'', ''active'')' end,
                               case k when 'g' then t.g() else t.n() end, t.u(p))) $$;
create or replace function t.set(k text, by uuid, p text, s text) returns text language sql as $$
  select t.as(by, format('update public.%I set status = %L where user_id = %L', case k when 'g' then 'government_members' else 'ngo_members' end, s, t.u(p))) $$;
create or replace function t.plan(p_plan text, p_tier text, p_status text default 'active', p_end timestamptz default now() + interval '1 year') returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  delete from public.subscriptions where user_id = t.own('g');
  if p_tier is not null then
    insert into public.subscriptions (user_id, plan_id, tier, billing_cycle, status, current_period_end) values (t.own('g'), p_plan, p_tier, 'custom', p_status, p_end);
  end if;
  set local session_replication_role = origin;
end $$;

-- 1) the number of users in the plan -------------------------------------------------
do $$
begin
  perform t.same('no plan: no one to invite', t.inv('g', 'C'), 'P0001');
  perform t.same('nothing was written', t.st('g', 'C'), 'none');
  perform t.same('no plan: the page says 1 of 1', public.public_entity_member_status('government', t.g()), '{"cap": 1, "used": 1}'::jsonb);
  perform t.plan('government-pro', 'pro');
  perform t.same('the department licence: 10 users', public.government_users_cap(t.g()), 10);
  perform t.plan('gov-enterprise', 'enterprise');
  perform t.same('the enterprise licence: 100 users', public.government_users_cap(t.g()), 100);
  perform t.plan('lawyer-max', 'max');
  perform t.same('another plan counts by its tier', public.government_users_cap(t.g()), 100);
  perform t.plan('gov-enterprise', 'enterprise', 'cancelled');
  perform t.same('a cancelled plan does not count', public.government_users_cap(t.g()), 1);
  perform t.plan('gov-enterprise', 'enterprise', 'active', now() - interval '1 day');
  perform t.same('an ended plan does not count', public.government_users_cap(t.g()), 1);
  perform t.same('a free row is the evaluation', public.government_plan_users('x', 'free'), 1);
  perform t.same('a body that is not there', public.government_users_cap(gen_random_uuid()), 0);
end $$;

-- 2) a government body with the department licence --------------------------------------
do $$
declare r text; i int; ids text[] := array['C', 'L', 'M', 'T', 'S', 'SL', 'PA', 'PM', 'X'];
begin
  perform t.plan('government-pro', 'pro');
  perform t.same('the owner invites', t.inv('g', 'C'), 'done');
  perform t.same('an insert is an invitation, whatever was sent', t.st('g', 'C'), 'invited');
  perform t.same('the owner cannot accept for him', t.set('g', t.own('g'), 'C', 'active'), '42501');
  perform t.same('a stranger cannot invite', t.as(t.u('X'), format('insert into public.government_members (gov_id, user_id, role) values (%L, %L, ''clerk'')', t.g(), t.u('X'))), '42501');
  perform t.same('an invitation does not let him leave', t.as(t.u('C'), format('select public.leave_public_entity(''government'', %L)', t.g())), 'P0002');
  perform t.same('he accepts', t.set('g', t.u('C'), 'C', 'active'), 'done');
  perform t.same('and is a member', t.st('g', 'C'), 'active accepted');
  perform t.same('a member invites nobody', t.as(t.u('C'), format('insert into public.government_members (gov_id, user_id, role) values (%L, %L, ''clerk'')', t.g(), t.u('L'))), '42501');
  foreach r in array ids[2:9] loop perform t.same('invites ' || r, t.inv('g', r), 'done'); end loop;
  perform t.same('10 of 10 users', public.public_entity_member_status('government', t.g()), '{"cap": 10, "used": 10}'::jsonb);
  perform t.same('the eleventh is refused', t.inv('g', 'OA'), 'P0001');
  perform t.same('accepting is never refused', t.set('g', t.u('L'), 'L', 'active'), 'done');
  perform t.same('he declines', t.set('g', t.u('M'), 'M', 'removed'), 'done');
  perform t.same('his place is free again', t.inv('g', 'OA'), 'done');
  perform t.same('inviting the one who declined again: full', t.set('g', t.own('g'), 'M', 'invited'), 'P0001');
  perform t.same('the owner suspends', t.set('g', t.own('g'), 'L', 'suspended'), 'done');
  perform t.plan(null, null);
  perform t.same('the plan ends: the members stay, and come back from a suspension', t.set('g', t.own('g'), 'L', 'active'), 'done');
  perform t.same('the plan ended: nobody new', t.inv('g', 'HR'), 'P0001');
  perform t.same('the member leaves by himself', t.as(t.u('C'), format('select public.leave_public_entity(''government'', %L)', t.g())), 'done');
  perform t.same('and is out', t.st('g', 'C'), 'removed accepted');
  perform t.same('he cannot come back alone', t.set('g', t.u('C'), 'C', 'active') in ('no row', '42501'), true);
  perform t.same('the owner does not leave his own body', t.as(t.own('g'), format('select public.leave_public_entity(''government'', %L)', t.g())), '42501');
  perform t.same('the owner suspends again', t.set('g', t.own('g'), 'L', 'suspended'), 'done');
  perform t.same('a suspended member leaves too', t.as(t.u('L'), format('select public.leave_public_entity(''government'', %L)', t.g())), 'done');
  perform t.same('and is out', t.st('g', 'L'), 'removed accepted');
  perform t.same('once', t.as(t.u('L'), format('select public.leave_public_entity(''government'', %L)', t.g())), 'P0002');
  perform t.same('the owner removes a member', t.set('g', t.own('g'), 'OA', 'removed'), 'done');
end $$;

-- 3) the library seats it paid for -------------------------------------------------------
do $$
declare o uuid := gen_random_uuid();
begin
  set local session_replication_role = replica;
  delete from public.government_members where gov_id = t.g();
  insert into public.payment_orders (id, user_id, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status, live) values (o, t.own('g'), 'plan', 'x', 'yearly', 100, 15, 115, 'exclusive', 'paid', true);
  insert into public.library_seats (entity_kind, entity_id, owner_user_id, order_id, slot, position, source, plan_ref, starts_at, ends_at)
    select 'government', t.g(), t.own('g'), o, n, n, 'extra', 'lib-annual', now(), now() + interval '1 year' from generate_series(1, 2) n;
  set local session_replication_role = origin;
  perform t.same('two seats paid for: two people to invite', public.government_users_cap(t.g()), 3);
  set local session_replication_role = replica;
  insert into public.library_seats (entity_kind, entity_id, owner_user_id, order_id, slot, position, source, plan_ref, starts_at, ends_at)
    select 'government', t.g(), t.own('g'), o, n, n, 'extra', 'lib-annual', now() + interval '1 year', now() + interval '2 years' from generate_series(3, 4) n;
  set local session_replication_role = origin;
  perform t.same('the same two renewed early: still two people', public.government_users_cap(t.g()), 3);
  perform t.same('the first', t.inv('g', 'C'), 'done');
  perform t.same('the second', t.inv('g', 'L'), 'done');
  perform t.same('not a third', t.inv('g', 'X'), 'P0001');
end $$;

-- 4) an association: no number of users in its plans ----------------------------------------
do $$
declare r text;
begin
  foreach r in array array['C', 'L', 'M', 'T', 'S', 'SL', 'PA', 'PM', 'X', 'OA', 'HR', 'FM'] loop perform t.same('the association invites ' || r, t.inv('n', r), 'done'); end loop;
  perform t.same('no limit', public.public_entity_member_status('ngo', t.n()), '{"cap": null, "used": 13}'::jsonb);
  perform t.same('an invitation', t.st('n', 'C'), 'invited');
  perform t.same('the owner cannot accept for him', t.set('n', t.own('n'), 'C', 'active'), '42501');
  perform t.same('he accepts', t.set('n', t.u('C'), 'C', 'active'), 'done');
  perform t.same('he leaves', t.as(t.u('C'), format('select public.leave_public_entity(''ngo'', %L)', t.n())), 'done');
  perform t.same('and is out', t.st('n', 'C'), 'removed accepted');
  perform t.same('a new invitation clears the old yes', t.set('n', t.own('n'), 'C', 'invited') || ' ' || t.st('n', 'C'), 'done invited');
  perform t.same('the owner does not leave', t.as(t.own('n'), format('select public.leave_public_entity(''ngo'', %L)', t.n())), '42501');
  perform t.same('an unknown kind', t.as(t.u('C'), format('select public.leave_public_entity(''firm'', %L)', t.n())), '22023');
end $$;

-- 5) the writes of the app's own routes, to the column (publicEntityMembersServer.ts) ---------------
do $$
declare k text; tab text; fk text; e uuid; r text; s text; ins text;
begin
  foreach k in array array['g', 'n'] loop
    tab := case k when 'g' then 'government_members' else 'ngo_members' end;
    fk := case k when 'g' then 'gov_id' else 'ngo_id' end;
    e := case k when 'g' then t.g() else t.n() end;
    r := case k when 'g' then 'counsel' else 'legal_advisor' end;
    set local session_replication_role = replica;
    execute format('delete from public.%I where %I = %L', tab, fk, e);
    set local session_replication_role = origin;
    ins := format($q$insert into public.%I (%I, user_id, role, status, accepted_at, metadata) values (%L, %L, %L, 'invited', null, '{"invited_by": "phone"}') returning id, user_id, role, status, metadata, accepted_at, created_at, updated_at$q$, tab, fk, e, t.u('C'), r);
    perform t.same(k || ' the route invites', t.as(t.own(k), ins), 'done');
    perform t.same(k || ' twice: the row is there', t.as(t.own(k), ins), '23505');
    perform t.same(k || ' the person accepts', t.as(t.u('C'), format($q$update public.%I set status = 'active', accepted_at = now() where user_id = %L and status = 'invited'$q$, tab, t.u('C'))), 'done');
    perform t.same(k || ' another role', t.as(t.own(k), format($q$update public.%I set role = 'admin' where user_id = %L$q$, tab, t.u('C'))), 'done');
    foreach s in array array['suspended', 'removed'] loop
      perform t.same(k || ' ' || s, t.set(k, t.own(k), 'C', s), 'done');
      perform t.same(k || ' invited again from ' || s, t.as(t.own(k), format($q$update public.%I set role = %L, status = 'invited', accepted_at = null, metadata = '{"invited_by": "email"}' where user_id = %L and status in ('removed', 'suspended')$q$, tab, r, t.u('C'))), 'done');
      perform t.same(k || ' waits for his answer', t.st(k, 'C'), 'invited');
      perform t.same(k || ' he accepts again', t.set(k, t.u('C'), 'C', 'active'), 'done');
    end loop;
    perform t.same(k || ' the owner reads him', t.as(t.own(k), format('select 1 from public.%I where user_id = %L', tab, t.u('C'))), 'done');
    perform t.same(k || ' a stranger does not', t.as(t.u('X'), format('select 1 from public.%I where user_id = %L', tab, t.u('C'))), 'no row');
  end loop;
end $$;

-- 6) his library seat stops with the membership --------------------------------------------------------
do $$
declare o uuid := gen_random_uuid();
begin
  set local session_replication_role = replica;
  insert into public.payment_orders (id, user_id, kind, item_id, billing, net_halalas, vat_halalas, total_halalas, vat_mode, status, live) values (o, t.own('g'), 'plan', 'x', 'yearly', 100, 15, 115, 'exclusive', 'paid', true);
  delete from public.library_seats where entity_id = t.g();
  delete from public.government_members where gov_id = t.g();
  insert into public.government_members (gov_id, user_id, role, status, accepted_at) values (t.g(), t.u('X'), 'counsel', 'active', now());
  insert into public.library_seats (entity_kind, entity_id, owner_user_id, order_id, slot, position, source, plan_ref, starts_at, ends_at, holder_user_id, holder_since)
    values ('government', t.g(), t.own('g'), o, 1, 1, 'extra', 'lib-annual', now() - interval '1 day', now() + interval '1 year', t.u('X'), now());
  set local session_replication_role = origin;
  perform t.same('a member with a seat reads the library', public.library_seat_active_for(t.u('X')), true);
  perform t.same('he leaves', t.as(t.u('X'), format('select public.leave_public_entity(''government'', %L)', t.g())), 'done');
  perform t.same('and the seat stops', public.library_seat_active_for(t.u('X')), false);
end $$;

-- 7) who may call what ---------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['public.government_plan_users(text,text)', 'public.government_users_cap(uuid)', 'public.public_entity_member_status(text,uuid)', 'public.government_seat_cap_guard()'] loop
    perform t.same('a session does not call ' || f, has_function_privilege('authenticated', f, 'execute') or has_function_privilege('anon', f, 'execute'), false);
  end loop;
  perform t.same('a session may leave', has_function_privilege('authenticated', 'public.leave_public_entity(text,uuid)', 'execute'), true);
  perform t.same('a visitor may not', has_function_privilege('anon', 'public.leave_public_entity(text,uuid)', 'execute'), false);
end $$;
rollback;
