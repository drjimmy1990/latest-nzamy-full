-- team_two_step.test.sql — proves 20270118_20 (v9 OWN16-02): linking a team
-- account marks it (app_metadata nezamy_team), accounts linked before the file
-- are marked once, a refused link marks nobody, the rest of app_metadata stays,
-- and a linked, enabled member (not an ordinary lawyer) may hold backup codes.
--
-- CHAIN (run.sh, postgres:16-alpine; stubs.sql loads first by itself), from the
-- worktree root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations
--   bash $R/run.sh $R/prelude_l15_phone_otp.sql $M/20261205_10_phone_otp.sql \
--     $R/prelude_admin_mfa.sql $R/prelude_team_controls.sql \
--     $M/20270115_40_manual_phone_verification.sql $M/20261127_50_admin_mfa.sql \
--     $M/20270116_10_team_controls.sql \
--     $R/seed_team_two_step.sql \
--     $M/20270118_20_team_two_step.sql $M/20270118_20_team_two_step.sql \
--     $R/team_two_step.test.sql
--   (then the verify:team_two_step block of $M/_verify.sql, expected t)
-- NEGATIVE CONTROL (must FAIL at W1): the same chain without the two 20270118_20 lines.
-- Every assertion RAISES on failure. Synthetic users only (seed_team_two_step.sql).
\set ON_ERROR_STOP on

create or replace function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then raise exception '% FAIL: got %, want %', label, got, want; end if;
  raise notice '% PASS: %', label, got;
end $$;
create or replace function pg_temp.meta(n int) returns text language sql as $$
  select coalesce(raw_app_meta_data ->> 'nezamy_team', 'none') || '/' || coalesce(raw_app_meta_data ->> 'provider', 'none')
    from auth.users where id = ('00000000-0000-0000-0000-0000000ec00' || n)::uuid;
$$;
create or replace function pg_temp.link(actor int, target int, m text, addr text) returns text language sql as $$
  select public.team_control_change(('00000000-0000-0000-0000-0000000ec00' || actor)::uuid, ('00000000-0000-0000-0000-0000000ec00' || target)::uuid,
    'ربط حساب الفريق للاختبار', jsonb_build_object('op','member','member',m,'address',addr,'enabled',true,'tasks','[]'::jsonb))::text;
$$;
create or replace function pg_temp.codes(n int) returns text language plpgsql as $$
begin
  return public.admin_mfa_backup_codes_replace(('00000000-0000-0000-0000-0000000ec00' || n)::uuid,
    (select array_agg(encode(sha256((n || ':' || g)::bytea), 'hex')) from generate_series(1, 10) g))::text;
exception when insufficient_privilege then return 'refused';
end $$;

select pg_temp.expect('W1 a member linked before the file is marked, the rest of app_metadata kept', pg_temp.meta(2), 'true/email');
select pg_temp.expect('W2 an ordinary lawyer is not marked', pg_temp.meta(4), 'none/email');
select pg_temp.expect('W3 a link by someone who is not the super admin is refused', pg_temp.link(5, 3, 'bassam', 'bassam@nezamy.sa'), 'false');
select pg_temp.expect('W3 and marks nobody', pg_temp.meta(3), 'none/email');
select pg_temp.expect('W4 the super admin links a lawyer', pg_temp.link(1, 3, 'bassam', 'bassam@nezamy.sa'), 'true');
select pg_temp.expect('W4 and the account is marked in the same step', pg_temp.meta(3), 'true/email');
select pg_temp.expect('W5 a linked member holds ten backup codes', pg_temp.codes(3), '10');
select pg_temp.expect('W5 an admin as before', pg_temp.codes(1), '10');
select pg_temp.expect('W5 an ordinary lawyer is refused', pg_temp.codes(4), 'refused');
update public.team_controls set enabled = false where user_id = '00000000-0000-0000-0000-0000000ec003';
select pg_temp.expect('W6 a disabled member is refused', pg_temp.codes(3), 'refused');
select pg_temp.expect('W6 and stays marked', pg_temp.meta(3), 'true/email');
select pg_temp.expect('W7 anon and authenticated cannot call either function',
  (has_function_privilege('anon', 'public.team_control_change(uuid,uuid,text,jsonb)', 'EXECUTE')
   or has_function_privilege('authenticated', 'public.team_control_change(uuid,uuid,text,jsonb)', 'EXECUTE')
   or has_function_privilege('anon', 'public.admin_mfa_backup_codes_replace(uuid,text[])', 'EXECUTE')
   or has_function_privilege('authenticated', 'public.admin_mfa_backup_codes_replace(uuid,text[])', 'EXECUTE'))::text, 'false');

-- Review M8: the role and the authenticator are asked to OPEN rami's account, never to close it.
create or replace function pg_temp.turn(target int, m text, p_on boolean) returns text language sql as $$
  select public.team_control_change('00000000-0000-0000-0000-0000000ec001', ('00000000-0000-0000-0000-0000000ec00' || target)::uuid,
    'تعطيل أو تفعيل للاختبار', jsonb_build_object('op','member','member',m,'address',m || '@nezamy.sa','enabled',p_on,'tasks','[]'::jsonb,
      'version',(select updated_at from public.team_controls where user_id = ('00000000-0000-0000-0000-0000000ec00' || target)::uuid)))::text;
$$;
select pg_temp.expect('W8 rami is linked as operations with the app', pg_temp.turn(6, 'rami', true), 'true');
update public.platform_staff set staff_role = 'auditor' where user_id = '00000000-0000-0000-0000-0000000ec006';
delete from auth.mfa_factors where user_id = '00000000-0000-0000-0000-0000000ec006';
select pg_temp.expect('W8 another role and no app: he can still be disabled', pg_temp.turn(6, 'rami', false), 'true');
select pg_temp.expect('W8 and his sign-in is closed', (select (banned_until > now())::text from auth.users where id = '00000000-0000-0000-0000-0000000ec006'), 'true');
select pg_temp.expect('W8 but not enabled again without them', pg_temp.turn(6, 'rami', true), 'false');
