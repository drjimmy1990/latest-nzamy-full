-- r30_authenticator_reset.test.sql — proves 20270119_51 (release 30, M3): the
-- super admin resets a team member's lost authenticator, and no moment of it
-- leaves an account that opens administration data with a password alone.
--
-- CHAIN (run.sh; stubs.sql loads first by itself), from the repo root:
--   R=supabase/tests/rls; M=supabase/migrations
--   bash $R/run.sh $R/prelude_l15_phone_otp.sql $M/20261205_10_phone_otp.sql \
--     $R/prelude_admin_mfa.sql $R/prelude_team_controls.sql $R/prelude_auth_sessions.sql \
--     $M/20270115_40_manual_phone_verification.sql $M/20261127_50_admin_mfa.sql \
--     $M/20270116_10_team_controls.sql \
--     $M/20270119_51_staff_authenticator_reset.sql $M/20270119_51_staff_authenticator_reset.sql \
--     $R/r30_authenticator_reset.test.sql
-- NEGATIVE CONTROL (must FAIL at A1): the chain without the two 20270119_51 lines.
-- Every assertion RAISES on failure. Synthetic users only.
\set ON_ERROR_STOP on

create or replace function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception '% FAIL: got %, want %', label, got, want; end if;
  raise notice '% PASS: %', label, got;
end $$;
create or replace function pg_temp.id(n int) returns uuid language sql as $$ select ('00000000-0000-0000-0000-0000000ed00' || n)::uuid $$;
create or replace function pg_temp.admin_as(n int, aal text) returns text language plpgsql as $$
declare r boolean; j text := jsonb_build_object('sub', pg_temp.id(n), 'role', 'authenticated', 'aal', aal)::text;
begin
  perform set_config('test.uid', pg_temp.id(n)::text, true), set_config('test.jwt', j, true), set_config('request.jwt.claims', j, true);
  r := public.is_admin();
  perform set_config('test.uid', '', true), set_config('test.jwt', '', true), set_config('request.jwt.claims', '', true);
  return r::text;
end $$;
create or replace function pg_temp.reset_by(actor int, target int, reason text default 'فقد هاتفه ولا يملك رمز احتياط') returns text language sql as $$
  select public.staff_authenticator_reset(pg_temp.id(actor), pg_temp.id(target), reason);
$$;

insert into auth.users (id, email) select pg_temp.id(n), 'u' || n || '@r30.test' from generate_series(1, 7) n;
insert into public.profiles (id, user_type, display_name)
  select pg_temp.id(n), case when n in (5, 6) then 'lawyer' else 'admin' end, 'u' || n from generate_series(1, 7) n
  on conflict (id) do update set user_type = excluded.user_type;
delete from public.platform_staff where user_id in (select pg_temp.id(n) from generate_series(1, 7) n);
insert into public.platform_staff (user_id, staff_role) values
  (pg_temp.id(1), 'super_admin'), (pg_temp.id(2), 'operations'), (pg_temp.id(3), 'super_admin'), (pg_temp.id(7), 'operations');
-- 4: an admin without a role row; 5: a linked lawyer of the team; 6: an ordinary lawyer; 7: never enrolled, not marked
insert into public.team_controls (user_id, member, address, enabled) values (pg_temp.id(5), 'majed', 'majed@nezamy.sa', true);
insert into auth.mfa_factors (id, user_id, factor_type, status) select gen_random_uuid(), pg_temp.id(n), 'totp', 'verified' from unnest(array[1, 2, 5, 6]) n;
insert into auth.sessions (id, user_id) select gen_random_uuid(), pg_temp.id(n) from generate_series(1, 6) n, generate_series(1, 2);
insert into auth.refresh_tokens (user_id, token) values (pg_temp.id(2)::text, 'tok-r30-2'), (pg_temp.id(6)::text, 'tok-r30-6');
insert into public.admin_mfa_backup_codes (user_id, code_hash) values (pg_temp.id(2), repeat('a', 64)), (pg_temp.id(1), repeat('b', 64));
update auth.users set raw_app_meta_data = '{"provider":"email"}' where id = pg_temp.id(2);

-- A. the function exists for the server only
select pg_temp.expect('A1 service role only', (select (has_function_privilege('service_role', p, 'EXECUTE')
    and not has_function_privilege('authenticated', p, 'EXECUTE') and not has_function_privilege('anon', p, 'EXECUTE'))::text
  from (select 'public.staff_authenticator_reset(uuid,uuid,text)'::regprocedure as p) q), 'true');

-- B. who may, and to whom
select pg_temp.expect('B1 an operations member cannot', pg_temp.reset_by(2, 5), 'not_authorized');
select pg_temp.expect('B2 a super admin without a verified app cannot', pg_temp.reset_by(3, 2), 'not_authorized');
select pg_temp.expect('B3 never for himself', pg_temp.reset_by(1, 1), 'self');
select pg_temp.expect('B4 a reason is required', pg_temp.reset_by(1, 2, '   قصير  '), 'invalid');
select pg_temp.expect('B5 not a team account', pg_temp.reset_by(1, 6), 'not_staff');
select pg_temp.expect('B6 nothing was touched', (select count(*)::text from auth.sessions where user_id in (select pg_temp.id(n) from generate_series(1, 6) n)), '12');

-- C. before the reset: the second step opens, the password alone does not
select pg_temp.expect('C1 aal2 session is admin', pg_temp.admin_as(2, 'aal2'), 'true');
select pg_temp.expect('C2 aal1 session is not', pg_temp.admin_as(2, 'aal1'), 'false');

-- D. the reset
select pg_temp.expect('D1 done', pg_temp.reset_by(1, 2), 'ok');
select pg_temp.expect('D2 every session of his ended, nobody else''s',
  (select count(*) filter (where user_id = pg_temp.id(2)) || '/' || count(*) filter (where user_id = pg_temp.id(6)) from auth.sessions), '0/2');
select pg_temp.expect('D3 refresh tokens too', (select string_agg(token, ',') from auth.refresh_tokens where token like 'tok-r30-%'), 'tok-r30-6');
select pg_temp.expect('D4 his old backup codes are gone, the actor''s stay',
  (select count(*) filter (where user_id = pg_temp.id(2)) || '/' || count(*) filter (where user_id = pg_temp.id(1)) from public.admin_mfa_backup_codes), '0/1');
select pg_temp.expect('D5 the account now always needs the app, the rest of its mark stays',
  (select raw_app_meta_data ->> 'nezamy_team' || '/' || (raw_app_meta_data ->> 'provider') from auth.users where id = pg_temp.id(2)), 'true/email');
select pg_temp.expect('D6 one audit row with the reason', (select count(*) || '/' || min(metadata ->> 'reason') from public.admin_audit_events
  where action = 'staff_authenticator_reset' and target_id = pg_temp.id(2)::text and actor_id = pg_temp.id(1)), '1/فقد هاتفه ولا يملك رمز احتياط');
select pg_temp.expect('D7 an event row', (select count(*)::text from public.admin_mfa_events where user_id = pg_temp.id(2) and kind = 'factor_reset'), '1');

-- E. no password-only window: not while the old authenticator is still there…
select pg_temp.expect('E1 password alone, old app still registered', pg_temp.admin_as(2, 'aal1'), 'false');
-- …and not after the server removes it (what GoTrue does right after)
delete from auth.mfa_factors where user_id = pg_temp.id(2);
select pg_temp.expect('E2 password alone, no app', pg_temp.admin_as(2, 'aal1'), 'false');
select pg_temp.expect('E3 a token from before the reset', pg_temp.admin_as(2, 'aal2'), 'false');
-- he registers the new app and signs in with it
insert into auth.mfa_factors (id, user_id, factor_type, status) values (gen_random_uuid(), pg_temp.id(2), 'totp', 'unverified');
select pg_temp.expect('E4 registered but not confirmed', pg_temp.admin_as(2, 'aal1'), 'false');
update auth.mfa_factors set status = 'verified' where user_id = pg_temp.id(2);
select pg_temp.expect('E5 password alone, new app', pg_temp.admin_as(2, 'aal1'), 'false');
select pg_temp.expect('E6 the new app opens it', pg_temp.admin_as(2, 'aal2'), 'true');

-- F. a linked lawyer of the team, and an admin without a role row
select pg_temp.expect('F1 a linked team lawyer', pg_temp.reset_by(1, 5), 'ok');
select pg_temp.expect('F2 an admin without a role row', pg_temp.reset_by(1, 4), 'ok');

-- G. nobody else changed: an admin who never enrolled and is not marked is as before
select pg_temp.expect('G1 not marked, not enrolled', pg_temp.admin_as(7, 'aal1'), 'true');
select pg_temp.expect('G2 a lawyer is never admin', pg_temp.admin_as(6, 'aal2'), 'false');
update public.platform_staff set staff_role = 'marketing' where user_id = pg_temp.id(7);
select pg_temp.expect('G3 marketing is still left out', pg_temp.admin_as(7, 'aal2'), 'false');
select 'ALL PASS r30 authenticator reset';
