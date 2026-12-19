-- r32d_team_names_and_restore.test.sql — proves 20270121_40 (the members' names) and
-- 20270121_41 (a permanent ban is never opened by restore_phone).
--
-- CHAIN (run.sh; stubs.sql loads first by itself), from the repository root:
--   R=supabase/tests/rls; M=supabase/migrations
--   bash $R/run.sh $R/prelude_prod_search_path.sql $R/prelude_l15_phone_otp.sql \
--     $M/20261205_10_phone_otp.sql $R/prelude_admin_mfa.sql $R/prelude_team_controls.sql \
--     $M/20270115_40_manual_phone_verification.sql $M/20261127_50_admin_mfa.sql \
--     $M/20270116_10_team_controls.sql $R/seed_team_two_step.sql $M/20270118_20_team_two_step.sql \
--     $R/r32d_prelude_account_bans.sql $R/r32d_seed_team_names.sql \
--     $M/20270121_40_team_member_names.sql $M/20270121_40_team_member_names.sql \
--     $M/20270121_41_restore_phone_not_banned.sql $M/20270121_41_restore_phone_not_banned.sql \
--     $R/r32d_team_names_and_restore.test.sql
-- NEGATIVE CONTROLS: without the two _40 lines N1 must FAIL; without the two _41 lines B1 must FAIL.
-- Every assertion RAISES on failure. Synthetic users only.
\set ON_ERROR_STOP on

create or replace function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception '% FAIL: got %, want %', label, got, want; end if;
  raise notice '% PASS: %', label, got;
end $$;
create or replace function pg_temp.u(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000ec00' || n)::uuid $$;
create or replace function pg_temp.name_of(n int) returns text language sql as $$ select display_name from public.profiles where id = pg_temp.u(n) $$;
create or replace function pg_temp.restore(n int, phone text) returns text language sql as $$
  select public.team_control_change(pg_temp.u(1), pg_temp.u(n), 'فك الإيقاف بعد التأكد من الهوية',
    jsonb_build_object('op','restore_phone','value',phone))::text;
$$;

-- 20270121_40
select pg_temp.expect('N1 an enabled member named by the placeholder gets the member''s name', pg_temp.name_of(2), 'فوزان');
select pg_temp.expect('N2 a disabled member is not touched', pg_temp.name_of(3), 'مستخدم جديد');
select pg_temp.expect('N3 a name a person typed is kept', pg_temp.name_of(6), 'رامي بن سعد');
select pg_temp.expect('N4 the same placeholder on an account outside the team is not touched', pg_temp.name_of(4), 'مستخدم جديد');

-- 20270121_41
select pg_temp.expect('B1 a suspended account under an open permanent ban is refused', pg_temp.restore(4, '+966500000004'), 'false');
select pg_temp.expect('B1 and its sign-in stays closed', (select (banned_until > now())::text from auth.users where id = pg_temp.u(4)), 'true');
select pg_temp.expect('B1 and its mobile is not verified', (select (phone_verified_at is null)::text from public.profiles where id = pg_temp.u(4)), 'true');
select pg_temp.expect('B1 and nothing is written in the audit log', (select count(*)::text from public.admin_audit_events where action = 'team_restore_phone'), '0');
update public.account_bans set lifted_at = now() where account_id = pg_temp.u(4);
select pg_temp.expect('B2 once the ban is lifted from its own page the same order runs', pg_temp.restore(4, '+966500000004'), 'true');
select pg_temp.expect('B2 the sign-in is open', (select (banned_until is null)::text from auth.users where id = pg_temp.u(4)), 'true');
select pg_temp.expect('B2 the mobile is verified', (select (phone_verified_at is not null)::text from public.profiles where id = pg_temp.u(4)), 'true');
select pg_temp.expect('B2 the reason is in the audit log', (select metadata ->> 'reason' from public.admin_audit_events where action = 'team_restore_phone'), 'فك الإيقاف بعد التأكد من الهوية');
select pg_temp.expect('B3 an account that is not suspended is refused as before', pg_temp.restore(4, '+966500000004'), 'false');
select pg_temp.expect('B4 a team member is refused as before', pg_temp.restore(2, '+966500000002'), 'false');
select pg_temp.expect('B5 anon and authenticated cannot call it',
  (has_function_privilege('anon', 'public.team_control_change(uuid,uuid,text,jsonb)', 'EXECUTE')
   or has_function_privilege('authenticated', 'public.team_control_change(uuid,uuid,text,jsonb)', 'EXECUTE'))::text, 'false');
