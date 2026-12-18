-- r30_entity_full_answers.test.sql — proves 20270119_55 (release 30, OWN16-23): the
-- full AI level of an entity is the team's mark; the entity's own word, its own
-- session and a person it lists without consent never raise it.
--
-- Run on a database that carries the migration chain up to 20270119_55.
-- NEGATIVE CONTROL (must FAIL): the same without 20270119_55.
-- Every assertion RAISES on failure. Synthetic users only.
\set ON_ERROR_STOP on

create or replace function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-0000000ef00' || n)::uuid $$;
create or replace function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception '% FAIL: % instead of %', label, coalesce(got, 'null'), want; end if;
  raise notice '% PASS', label;
end $$;
insert into auth.users (id, email) select pg_temp.u(n), 'ed' || n || '@r30-level.test' from generate_series(1, 9) n;
insert into public.profiles (id, user_type, display_name)
  select pg_temp.u(n), (array['admin','admin','corporate','government','ngo','individual','individual','corporate','admin'])[n], 'ed' || n from generate_series(1, 9) n
  on conflict (id) do update set user_type = excluded.user_type;
delete from public.platform_staff where user_id in (select pg_temp.u(n) from generate_series(1, 9) n);
insert into public.platform_staff (user_id, staff_role) values (pg_temp.u(1), 'super_admin'), (pg_temp.u(2), 'operations'), (pg_temp.u(9), 'marketing');
delete from public.business_profiles where owner_user_id in (pg_temp.u(3), pg_temp.u(8));
insert into public.business_profiles (owner_user_id, company_name_ar, has_legal_dept) values (pg_temp.u(3), 'شركة', true), (pg_temp.u(8), 'شركة أخرى', true);
insert into public.government_profiles (owner_user_id, entity_name_ar, entity_type) values (pg_temp.u(4), 'جهة', 'ministry');
insert into public.ngo_profiles (owner_user_id, org_name_ar, org_type) values (pg_temp.u(5), 'جمعية', 'charity');
insert into public.business_members (business_id, user_id, role, status, accepted_at)
  select id, pg_temp.u(6), 'legal_manager', 'active', now() from public.business_profiles where owner_user_id = pg_temp.u(3);
insert into public.business_members (business_id, user_id, role, status)
  select id, pg_temp.u(7), 'legal_manager', 'invited' from public.business_profiles where owner_user_id = pg_temp.u(3);

create or replace function pg_temp.full_of(n int) returns text language sql as $$ select public.entity_full_answers_of(pg_temp.u(n))::text $$;
create or replace function pg_temp.go(actor int, owner int, on_ boolean, reason text default 'اطلعنا على قرار تشكيل الإدارة القانونية') returns text language sql as $$
  select public.entity_full_answers_set(pg_temp.u(actor), pg_temp.u(owner), on_, reason) $$;

select pg_temp.expect('A1 a company that only says it has a legal department stays practical', pg_temp.full_of(3), 'false');

-- the entity itself: no direct write, by grant and by guard
create or replace function pg_temp.session_write(n int, sql text) returns text language plpgsql as $$
declare c int;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
  perform set_config('test.uid', pg_temp.u(n)::text, true);
  set local role authenticated;
  begin execute sql; get diagnostics c = row_count; exception when insufficient_privilege then c := -1; end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('test.uid', '', true);
  return c::text;
end $$;
select pg_temp.expect('A2 the company cannot write the mark', pg_temp.session_write(3, 'update public.business_profiles set full_answers_verified_at = now()'), '-1');
select pg_temp.expect('A2 nor the government body', pg_temp.session_write(4, 'update public.government_profiles set full_answers_verified_at = now()'), '-1');
select pg_temp.expect('A2 nor the association', pg_temp.session_write(5, 'update public.ngo_profiles set full_answers_verified_at = now()'), '-1');
select pg_temp.expect('A2 nor call the switch', pg_temp.session_write(3, 'select public.entity_full_answers_set(''00000000-0000-0000-0000-0000000ef001'', ''00000000-0000-0000-0000-0000000ef003'', true, ''سبب طويل بما يكفي'')'), '-1');
-- the guard alone, were the column ever granted
begin;
grant update (full_answers_verified_at) on public.business_profiles to authenticated;
select pg_temp.expect('A3 the update runs', pg_temp.session_write(3, 'update public.business_profiles set full_answers_verified_at = now()'), '1');
select pg_temp.expect('A3 and the guard keeps the old value', (select count(full_answers_verified_at)::text from public.business_profiles where owner_user_id = pg_temp.u(3)), '0');
rollback;

-- the switch
select pg_temp.expect('B1 a short reason', pg_temp.go(1, 3, true, 'قصير'), 'invalid');
select pg_temp.expect('B2 the company account is not the administration', pg_temp.go(3, 8, true), 'not_authorized');
select pg_temp.expect('B2 marketing is not either', pg_temp.go(9, 3, true), 'not_authorized');
select pg_temp.expect('B3 an individual has no entity', pg_temp.go(1, 6, true), 'no_entity');
select pg_temp.expect('B4 a member of the team verifies it', pg_temp.go(2, 3, true), 'ok');
select pg_temp.expect('B4 again changes nothing', pg_temp.go(2, 3, true), 'unchanged');
select pg_temp.expect('B5 one audit row with who and why', (select count(*) || '/' || min(actor_id::text) || '/' || min(metadata ->> 'reason') from public.admin_audit_events
   where action = 'entity_full_answers_verified' and target_id = pg_temp.u(3)::text), '1/' || pg_temp.u(2) || '/اطلعنا على قرار تشكيل الإدارة القانونية');
select pg_temp.expect('B6 government', pg_temp.go(2, 4, true), 'ok');
select pg_temp.expect('B6 association', pg_temp.go(2, 5, true), 'ok');
select pg_temp.expect('B7 the state the admin card shows', (select (s ->> 'verified_at' is not null)::text || '/' || (s ->> 'claims_legal_department') from public.entity_full_answers_state(pg_temp.u(3)) s), 'true/true');
select pg_temp.expect('B7 nothing for an individual', public.entity_full_answers_state(pg_temp.u(6))::text, null);

-- who gets it
select pg_temp.expect('C1 the owner', pg_temp.full_of(3), 'true');
select pg_temp.expect('C1 a member who accepted', pg_temp.full_of(6), 'true');
select pg_temp.expect('C2 a person only invited does not', pg_temp.full_of(7), 'false');
select pg_temp.expect('C3 government and association owners', pg_temp.full_of(4) || pg_temp.full_of(5), 'truetrue');
select pg_temp.expect('C4 another company does not', pg_temp.full_of(8), 'false');
update public.business_members set status = 'suspended' where user_id = pg_temp.u(6);
select pg_temp.expect('C5 a suspended member loses it', pg_temp.full_of(6), 'false');
update public.business_members set status = 'active' where user_id = pg_temp.u(6);
begin;
update public.profiles set user_type = 'individual' where id = pg_temp.u(3);
select pg_temp.expect('C6 an account that is no company any more', pg_temp.full_of(3) || pg_temp.full_of(6), 'falsefalse');
rollback;

-- the evidence is withdrawn
select pg_temp.expect('D1 the company edits another field', pg_temp.session_write(3, 'update public.business_profiles set company_name_ar = ''شركة معدلة'''), '1');
select pg_temp.expect('D1 and keeps the level', pg_temp.full_of(3), 'true');
select pg_temp.expect('D2 it says it has no legal department', pg_temp.session_write(3, 'update public.business_profiles set has_legal_dept = false'), '1');
select pg_temp.expect('D2 the mark falls', pg_temp.full_of(3) || pg_temp.full_of(6), 'falsefalse');
select pg_temp.expect('D2 with an audit row', (select count(*) || '/' || min(metadata ->> 'cause') from public.admin_audit_events where action = 'entity_full_answers_withdrawn'), '1/legal_department_withdrawn');
select pg_temp.expect('D3 saying it again does not bring it back', pg_temp.session_write(3, 'update public.business_profiles set has_legal_dept = true'), '1');
select pg_temp.expect('D3 still practical', pg_temp.full_of(3), 'false');
update public.government_profiles set verification_status = 'suspended' where owner_user_id = pg_temp.u(4);
select pg_temp.expect('D4 a suspended verification', pg_temp.full_of(4), 'false');
select pg_temp.expect('D4 cannot be marked until it is settled', pg_temp.go(1, 4, true), 'rejected_entity');
select pg_temp.expect('D5 the team takes it back', pg_temp.go(1, 5, false), 'ok');
select pg_temp.expect('D5 and it is gone', pg_temp.full_of(5), 'false');
select 'ALL PASS r30 entity full answers';
