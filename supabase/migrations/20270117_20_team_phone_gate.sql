-- =============================================================================
-- Migration: 20270117_20_team_phone_gate.sql   (verify id: team_phone_gate)
-- =============================================================================
-- PURPOSE (owner package v9, OWN16-02): the three team lawyers (@nezamy.sa)
-- are created by the super admin with no mobile on record, so phone_otp_gate
-- held them at /verify-phone for good: a code cannot be sent to a number that
-- is not there, and the manual confirmation needs a recorded number too.
--
-- public.phone_otp_gate(uuid): an account linked to the team and ENABLED
-- (public.team_controls, written only by team_control_change: super admin,
-- two-step sign-in, reason, audit row) is not asked for a mobile code. Its
-- answer is {gated: false, reason: 'team'}. Every other account: the same
-- answer as before. A disabled member is banned from signing in by
-- team_control_change itself; if that ban were ever lifted elsewhere, the
-- exemption is still gone, because it asks for enabled = true.
--
-- phone_verified_at is NOT written: the account is exempt, not confirmed, and
-- no screen shows a confirmed mobile that nobody confirmed.
--
-- The body is production's (read-only check 2026-12-17: identical to
-- 20270102_10) with that one branch added. CREATE OR REPLACE keeps the owner,
-- the grants (service_role only) and the signature. Idempotent.
--
-- ORDER: after 20270102_10 and 20270116_10. Independent of the code: run it
-- before or after the deploy.
--   A later re-run of 20261205_10 or 20270102_10 puts the old body back:
--   _verify.sql «verify:team_phone_gate» turns f — run this file again.
-- ROLLBACK: re-run the phone_otp_gate block of 20270102_10 and remove the
-- verify:team_phone_gate block from _verify.sql.
-- Docker: supabase/tests/rls/team_phone_gate.test.sql
-- =============================================================================

set lock_timeout = '5s';

begin;

do $$
begin
  if to_regprocedure('public.phone_otp_gate(uuid)') is null then
    raise exception '20270117_20: public.phone_otp_gate(uuid) missing — run 20261205_10 first';
  end if;
  if to_regclass('public.team_controls') is null then
    raise exception '20270117_20: public.team_controls missing — run 20270116_10 first';
  end if;
end $$;

create or replace function public.phone_otp_gate(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_value    jsonb;
  v_enabled  boolean := false;
  v_since    timestamptz;
  v_created  timestamptz;
  v_profile  jsonb;
begin
  if p_user is null then
    return pg_catalog.jsonb_build_object('gated', false, 'reason', 'no_user');
  end if;

  select pg_catalog.to_jsonb(p.*) into v_profile from public.profiles p where p.id = p_user;

  -- 20270102_10 (owner 2026-12-08 decision 4): a «تسويق» account confirms its
  -- mobile by WhatsApp whatever the sign-up switch says and however old it is.
  -- The role holds only while the account is an admin (requireStaff's rule).
  if v_profile ->> 'user_type' = 'admin' and to_regclass('public.platform_staff') is not null then
    if exists (select 1 from public.platform_staff ps where ps.user_id = p_user and ps.staff_role = 'marketing') then
      if v_profile ->> 'phone_verified_at' is not null then
        return pg_catalog.jsonb_build_object('gated', false, 'reason', 'verified');
      end if;
      return pg_catalog.jsonb_build_object('gated', true, 'reason', 'marketing');
    end if;
  end if;

  select s.value into v_value from public.platform_settings s where s.key = 'signup_phone_otp';
  if pg_catalog.jsonb_typeof(v_value) = 'object' and pg_catalog.jsonb_typeof(v_value -> 'enabled') = 'boolean' then
    v_enabled := (v_value ->> 'enabled')::boolean;
  end if;
  begin
    v_since := (v_value ->> 'enabled_at')::timestamptz;
  exception when others then
    v_since := null;
  end;
  if not v_enabled or v_since is null then
    return pg_catalog.jsonb_build_object('gated', false, 'reason', 'off');
  end if;

  select u.created_at into v_created from auth.users u where u.id = p_user;
  if v_created is null or v_created < v_since then
    return pg_catalog.jsonb_build_object('gated', false, 'reason', 'before_switch', 'enabled_at', v_since);
  end if;

  if v_profile ->> 'user_type' = 'admin' then
    return pg_catalog.jsonb_build_object('gated', false, 'reason', 'staff');
  end if;
  if to_regclass('public.platform_staff') is not null then
    if exists (select 1 from public.platform_staff ps where ps.user_id = p_user) then
      return pg_catalog.jsonb_build_object('gated', false, 'reason', 'staff');
    end if;
  end if;
  -- 20270117_20 (v9 OWN16-02): a linked, enabled team member.
  if exists (select 1 from public.team_controls tc where tc.user_id = p_user and tc.enabled) then
    return pg_catalog.jsonb_build_object('gated', false, 'reason', 'team');
  end if;
  if v_profile ->> 'is_demo' = 'true'
     or exists (select 1 from public.test_accounts t where t.user_id = p_user) then
    return pg_catalog.jsonb_build_object('gated', false, 'reason', 'test_account');
  end if;
  if v_profile ->> 'phone_verified_at' is not null then
    return pg_catalog.jsonb_build_object('gated', false, 'reason', 'verified');
  end if;
  return pg_catalog.jsonb_build_object('gated', true, 'reason', 'unverified', 'enabled_at', v_since);
end
$$;

commit;
