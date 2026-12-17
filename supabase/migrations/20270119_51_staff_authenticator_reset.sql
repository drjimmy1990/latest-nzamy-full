-- 20270119_51_staff_authenticator_reset.sql  (release 30, G2 / M3; owner v9 OWN16-02)
--
-- A team member who lost the phone with the authenticator app and has no backup
-- code left: the super admin resets the authenticator from the member's page.
--
--   1. public.staff_authenticator_reset(actor, member, reason) — service role only.
--      In ONE transaction, in this order:
--        the member is marked «always needs the app» (app_metadata nezamy_team, the
--        mark 20270118_20 set on the linked accounts: every page and API call then
--        asks for the app, whatever the global switch says);
--        every session and refresh token of his ends;
--        his old backup codes are deleted;
--        an event row and one audit row with the typed reason are written.
--      The server then removes the old authenticator through the sign-in service
--      (the same call the backup-code recovery uses). If that call fails, nothing
--      opened: the account still asks for the old app, and the reset can be repeated.
--      Answers: ok | self | not_authorized | not_staff | invalid.
--      The actor: a super admin whose account is open and who holds a verified
--      authenticator app; never the member himself.
--   2. public.is_admin(): a marked account that holds no verified authenticator is
--      not an administrator in the database, whatever its token says, until he
--      registers the new app. Every other account answers as before: a verified
--      app needs an aal2 session, marketing is left out (20261230_10), an unmarked
--      admin who never enrolled is unchanged.
--      The marked accounts without an app are already refused by the application,
--      so nobody loses a page.
--
-- Run after 20261230_10 and 20270118_20. A re-run of 20261127_50 or 20261230_10
-- puts the older is_admin() back: run this file again after either. Idempotent.
-- Before this file runs the button answers «not available yet».
--
-- ROLLBACK
--   drop function public.staff_authenticator_reset(uuid, uuid, text);
--   and re-create is_admin() from 20261230_10. The marks may stay.

set lock_timeout = '5s';

begin;

create or replace function public.staff_authenticator_reset(p_actor uuid, p_user uuid, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sessions integer;
  v_codes    integer;
  v_factors  integer;
begin
  if p_actor is null or p_user is null
     or p_reason is null or pg_catalog.length(pg_catalog.btrim(p_reason)) not between 10 and 300 then
    return 'invalid';
  end if;
  if p_actor = p_user then return 'self'; end if;

  -- the same actor staff_permissions_change() and team_control_change() accept
  perform 1 from public.platform_staff s
    join public.profiles p on p.id = s.user_id
    join auth.users a on a.id = p.id
   where p.id = p_actor and p.user_type = 'admin' and s.staff_role = 'super_admin'
     and a.deleted_at is null and (a.banned_until is null or a.banned_until <= pg_catalog.now())
     and exists (select 1 from auth.mfa_factors f
                  where f.user_id = p_actor and f.factor_type::text = 'totp' and f.status::text = 'verified')
     for share of s, p;
  if not found then return 'not_authorized'; end if;

  -- an administrator's account, or a lawyer linked to the team
  perform 1 from auth.users a
    join public.profiles p on p.id = a.id
   where a.id = p_user and a.deleted_at is null
     and (p.user_type = 'admin' or exists (select 1 from public.team_controls tc where tc.user_id = p_user))
     for update of a;
  if not found then return 'not_staff'; end if;

  -- 1. first, so that no later step can leave the password alone enough
  update auth.users
     set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"nezamy_team":true}'::jsonb
   where id = p_user and raw_app_meta_data ->> 'nezamy_team' is distinct from 'true';

  -- 2. every open session
  delete from auth.sessions where user_id = p_user;
  get diagnostics v_sessions = row_count;
  delete from auth.refresh_tokens where user_id = p_user::text;

  -- 3. the codes that belonged to the lost authenticator
  delete from public.admin_mfa_backup_codes where user_id = p_user;
  get diagnostics v_codes = row_count;

  select count(*) into v_factors from auth.mfa_factors f where f.user_id = p_user;

  insert into public.admin_mfa_events (user_id, kind, trigger) values (p_user, 'factor_reset', 'admin_api');
  insert into public.admin_audit_events (actor_id, actor_type, action, target_type, target_id, before_state, after_state, metadata)
  values (p_actor, 'admin', 'staff_authenticator_reset', 'user', p_user::text,
          pg_catalog.jsonb_build_object('authenticators', v_factors, 'backup_codes', v_codes),
          pg_catalog.jsonb_build_object('two_step_required', true, 'sessions_ended', v_sessions),
          pg_catalog.jsonb_build_object('reason', pg_catalog.btrim(p_reason)));
  return 'ok';
end;
$$;

comment on function public.staff_authenticator_reset(uuid, uuid, text) is
  'M3 (release 30): the super admin resets a team member''s lost authenticator: two-step required, sessions ended, codes deleted, audited. Service role only (20270119_51).';
revoke all on function public.staff_authenticator_reset(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.staff_authenticator_reset(uuid, uuid, text) to service_role;

create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and user_type = 'admin'
  )
  and case
    when exists (
      select 1 from auth.mfa_factors f
      where f.user_id = auth.uid() and f.status::text = 'verified'
    ) then coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    -- no verified app: an account marked «always needs the app» is not an admin yet
    else not exists (
      select 1 from auth.users u
      where u.id = auth.uid() and u.raw_app_meta_data ->> 'nezamy_team' = 'true'
    )
  end
  and not exists (
    select 1 from public.platform_staff s
    where s.user_id = auth.uid() and s.staff_role = 'marketing'
  );
$$;
comment on function public.is_admin() is
  'Bypasses RLS to check if the current user is an admin. Since 20261127_50: an admin with a verified MFA factor counts only on an aal2 session. Since 20261230_10: staff_role ''marketing'' is never an admin here. Since 20270119_51: an account marked nezamy_team without a verified factor is not an admin until it registers one.';

do $verify$
declare def text := pg_catalog.pg_get_functiondef('public.is_admin()'::regprocedure);
begin
  if pg_catalog.strpos(def, 'aal2') = 0 or pg_catalog.strpos(def, 'mfa_factors') = 0
     or pg_catalog.strpos(def, 'staff_role = ''marketing''') = 0 or pg_catalog.strpos(def, 'nezamy_team') = 0 then
    raise exception '20270119_51: is_admin() lost one of its clauses';
  end if;
  raise notice '20270119_51: OK - staff_authenticator_reset() for the server only; is_admin() asks a marked account for its authenticator';
end
$verify$;

commit;

notify pgrst, 'reload schema';
