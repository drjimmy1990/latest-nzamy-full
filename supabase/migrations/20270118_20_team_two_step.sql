-- =============================================================================
-- Migration: 20270118_20_team_two_step.sql   (verify id: team_two_step)
-- =============================================================================
-- PURPOSE (owner package v9, OWN16-02: every team account signs in with the
-- authenticator app). The rule already covers the admins. A linked lawyer of the
-- team (public.team_controls, 20270116_10) met it on /team-tasks only.
--
--   1. team_control_change() marks the account it links: app_metadata
--      nezamy_team = true, which the app reads from the user GoTrue returns
--      (src/lib/auth/staffMfa.ts) on every page and API call. The account holder
--      cannot write app_metadata. The rest of the body is production's.
--   2. The accounts linked before this file are marked once.
--   3. admin_mfa_backup_codes_replace() (20261127_50) also serves a linked,
--      enabled team member, so a lawyer who loses the phone recovers with a
--      backup code like an admin.
--
-- RUN ORDER: after 20270116_10 and BEFORE the deploy that reads the mark.
-- Idempotent.
-- =============================================================================

set lock_timeout = '5s';

begin;

-- 1. the link marks the account
create or replace function public.team_control_change(p_actor uuid,p_user uuid,p_reason text,p_input jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  op text := p_input->>'op';
  m text := p_input->>'member';
  addr text := lower(p_input->>'address');
  enabled_now boolean := (p_input->>'enabled')::boolean;
  assigned text[];
  u auth.users%rowtype;
  pr public.profiles%rowtype;
  old_row public.team_controls%rowtype;
  previous jsonb := '{}';
  changed jsonb := '{}';
  pid uuid;
begin
  if p_actor is null or p_user is null or p_actor=p_user or p_reason is null
    or length(btrim(p_reason)) not between 10 and 300 or op is null then return false; end if;
  perform 1 from public.platform_staff s join public.profiles p on p.id=s.user_id
    join auth.users a on a.id=p.id
    where p.id=p_actor and p.user_type='admin' and s.staff_role='super_admin'
    and a.deleted_at is null and (a.banned_until is null or a.banned_until<=now())
    and exists(select 1 from auth.mfa_factors where user_id=p_actor and factor_type='totp' and status='verified')
    for share of s,p;
  if not found then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended('team:'||p_user::text,0));
  select * into u from auth.users where id=p_user and deleted_at is null for update;
  if not found then return false; end if;
  select * into pr from public.profiles where id=p_user for update;
  if not found then return false; end if;
  select * into old_row from public.team_controls where user_id=p_user for update;
  if op='member' then
    if addr is null or lower(u.email) is distinct from addr or u.email_confirmed_at is null
      or m is null or enabled_now is null or jsonb_typeof(p_input->'tasks') is distinct from 'array'
      or addr<>(m||'@nezamy.sa')
      or (old_row.user_id is not null and (old_row.member<>m or old_row.address<>addr
        or old_row.updated_at is distinct from (p_input->>'version')::timestamptz))
      or (old_row.user_id is null and p_input->>'version' is not null)
      then return false; end if;
    if m in ('ashraf','rami') then
      -- The role and the authenticator are asked to open the account, never to close it.
      if (m='ashraf' and not enabled_now) or (enabled_now and (
        pr.user_type<>'admin' or not exists(select 1 from public.platform_staff where user_id=p_user
        and staff_role=case when m='ashraf' then 'super_admin' else 'operations' end)
        or not exists(select 1 from auth.mfa_factors where user_id=p_user and factor_type='totp' and status='verified')))
        then return false; end if;
    elsif pr.user_type<>'lawyer' or exists(select 1 from public.platform_staff where user_id=p_user)
      then return false;
    end if;
    assigned:=array(select distinct jsonb_array_elements_text(p_input->'tasks'));
    if 'resolve'=any(assigned) and not 'tickets'=any(assigned) then return false; end if;
    if old_row.user_id is not null then previous:=to_jsonb(old_row); end if;
    if not enabled_now and coalesce(old_row.enabled,true) then
      if u.banned_until>now() then return false; end if;
      update auth.users set banned_until='9999-12-31 00:00:00+00',updated_at=now() where id=p_user;
    elsif enabled_now and old_row.enabled is false then
      if u.banned_until is distinct from '9999-12-31 00:00:00+00'::timestamptz then return false; end if;
      update auth.users set banned_until=null,updated_at=now() where id=p_user;
    elsif enabled_now and u.banned_until>now() then return false;
    end if;
    insert into public.team_controls(user_id,member,address,enabled,tasks)
      values (p_user,m,addr,enabled_now,assigned)
      on conflict(user_id) do update set enabled=excluded.enabled,tasks=excluded.tasks,updated_at=clock_timestamp()
      returning to_jsonb(team_controls.*) into changed;
    -- 20270118_20: a linked account always signs in with the authenticator app
    -- (src/lib/auth/staffMfa.ts isTeamAccount). Never taken off again.
    update auth.users set raw_app_meta_data=coalesce(raw_app_meta_data,'{}'::jsonb)||'{"nezamy_team":true}'::jsonb
      where id=p_user and raw_app_meta_data->>'nezamy_team' is distinct from 'true';
  else
    if pr.user_type='admin' or old_row.user_id is not null or exists(select 1 from public.platform_staff where user_id=p_user)
      or (u.banned_until>now() and op<>'restore_phone') then return false; end if;
    if op in ('phone','restore_phone') then
      if op='restore_phone' then
        if u.banned_until is null or u.banned_until<=now() then return false; end if;
        previous:=jsonb_build_object('banned_until',u.banned_until);
        update auth.users set banned_until=null,updated_at=now() where id=p_user;
      end if;
      if not public.admin_verify_phone_manually(p_actor,p_user,p_input->>'value',p_reason)
        then raise exception 'phone rejected' using errcode='23514'; end if;
      changed:=jsonb_build_object('phone_verified',true,'restored',op='restore_phone');
    elsif op='email' then
      if u.email_confirmed_at is not null or u.email is null or u.email is distinct from p_input->>'value'
         or u.email_change<>'' or u.email !~ '^[^@ ]+@[^@ ]+[.][^@ ]+$' then return false; end if;
      update auth.users set email_confirmed_at=now(),confirmation_token='',updated_at=now() where id=p_user;
      changed:='{"email_confirmed":true}';
    elsif op='license' then
      if pr.user_type<>'lawyer' or pr.phone_verified_at is null then return false; end if;
      update public.lawyer_profiles set verification_status='verified',updated_at=now()
        where user_id=p_user and verification_status='pending' and license_number=p_input->>'value'
          and btrim(license_number)<>'' and (license_expiry is null or license_expiry>=current_date);
      if not found then return false; end if;
      update public.profiles set verified_at=coalesce(verified_at,now()) where id=p_user;
      previous:='{"verification_status":"pending"}'; changed:='{"verification_status":"verified"}';
    elsif op in ('plan','arrears') then
      pid:=(p_input->>'value')::uuid;
      perform 1 from public.subscriptions where id=pid and user_id=p_user
        and status=case when op='plan' then 'trialing' else 'past_due' end
        and current_period_start<=now() and current_period_end>now() for update;
      if not found or exists(select 1 from public.subscriptions where user_id=p_user and status='active')
        then return false; end if;
      update public.subscriptions set status='active' where id=pid;
      previous:=jsonb_build_object('status',case when op='plan' then 'trialing' else 'past_due' end);
      changed:=jsonb_build_object('subscription_id',pid,'status','active');
    else return false; end if;
  end if;
  insert into public.admin_audit_events(actor_id,actor_type,action,target_type,target_id,before_state,after_state,metadata)
    values(p_actor,'admin','team_'||op,'user',p_user::text,previous,changed,jsonb_build_object('reason',btrim(p_reason)));
  return true;
end;
$$;

-- 2. the accounts already linked
update auth.users u
   set raw_app_meta_data = coalesce(u.raw_app_meta_data, '{}'::jsonb) || '{"nezamy_team":true}'::jsonb
  from public.team_controls tc
 where tc.user_id = u.id
   and u.raw_app_meta_data ->> 'nezamy_team' is distinct from 'true';

-- 3. backup codes for a linked team member
CREATE OR REPLACE FUNCTION public.admin_mfa_backup_codes_replace(p_user uuid, p_hashes text[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_n integer;
begin
  if p_user is null or p_hashes is null
     or coalesce(array_length(p_hashes, 1), 0) <> 10
     or (select count(distinct h) from unnest(p_hashes) h where h ~ '^[0-9a-f]{64}$') <> 10 then
    raise exception 'admin_mfa_backup_codes_replace: exactly 10 distinct sha-256 hex hashes are required'
      using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_user and user_type = 'admin')
     and not exists (select 1 from public.team_controls tc where tc.user_id = p_user and tc.enabled) then
    raise exception 'admin_mfa_backup_codes_replace: not a staff account' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('admin_mfa_codes:' || p_user::text));
  delete from public.admin_mfa_backup_codes where user_id = p_user;
  insert into public.admin_mfa_backup_codes (user_id, code_hash)
    select p_user, h from unnest(p_hashes) h;
  get diagnostics v_n = row_count;
  insert into public.admin_mfa_events (user_id, kind) values (p_user, 'backup_codes_generated');
  return v_n;
end;
$function$;

commit;
