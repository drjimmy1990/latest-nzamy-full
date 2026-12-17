-- =============================================================================
-- Migration: 20270118_10_staff_permissions.sql   (verify id: staff_permissions)
-- =============================================================================
-- PURPOSE (owner package v9, OWN16-02): the super admin widens or narrows ONE
-- staff member's permissions on top of their role. Two lists on platform_staff:
--   extra_actions    what this member may do beyond the role,
--   revoked_actions  what the role may do and this member may not.
-- src/lib/auth/staffRoles.ts (staffCan) reads them; both empty = the role alone,
-- which is every row after this file runs. Nothing changes for anyone.
--
-- What can be switched is a closed list (SWITCHABLE_ACTIONS there, the CHECK
-- here; src/lib/auth/staffAccess.test.ts compares the two). Refunds and credit
-- notes, managing the team, deleting a user and «عرض كمستخدم» are not in it
-- (v9 ح٢١: the super admin's alone). super_admin and marketing cannot be
-- switched at all.
--
-- A role change empties both lists: permissions given to an «operations» member
-- do not follow them into another role, and setting a role again gives the role
-- as it is. The trigger fires whenever an UPDATE names staff_role.
--
-- Written only through staff_permissions_change(): a super admin with a verified
-- authenticator app, on somebody else, with a reason, against the version they
-- read, in the same transaction as its audit row.
--
-- RUN ORDER: any time; before or after the deploy. Before it the app reads no
-- lists (the role alone) and the new route answers 503.
-- Idempotent: a second run changes nothing and keeps every member's lists.
-- =============================================================================

set lock_timeout = '5s';

begin;

alter table public.platform_staff add column if not exists extra_actions text[] not null default '{}';
alter table public.platform_staff add column if not exists revoked_actions text[] not null default '{}';
alter table public.platform_staff add column if not exists permissions_updated_at timestamptz;

alter table public.platform_staff drop constraint if exists platform_staff_permissions_check;
alter table public.platform_staff add constraint platform_staff_permissions_check check (
  (extra_actions || revoked_actions) <@ array[
    'orders.manage','tickets.manage','verifications.decide','community.moderate','reviews.moderate',
    'users.suspend','users.change_type','payments.read','payment_links.write','subscriptions.write',
    'entitlements.decide','entitlements.grant','credits.adjust','settings.write','coupons.delete',
    'content.delete','broadcasts.send','outreach.manage','library.admin','library.lock_lift','library.delete'
  ]::text[]
  and pg_catalog.array_position(extra_actions, null) is null
  and pg_catalog.array_position(revoked_actions, null) is null
  and not (extra_actions && revoked_actions)
  and (staff_role in ('operations', 'partner_ops', 'auditor')
       or (extra_actions = '{}'::text[] and revoked_actions = '{}'::text[]))
);

create or replace function public.platform_staff_role_resets_permissions()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.extra_actions <> '{}'::text[] or old.revoked_actions <> '{}'::text[] then
    new.extra_actions := '{}'::text[];
    new.revoked_actions := '{}'::text[];
    new.permissions_updated_at := pg_catalog.clock_timestamp();
  end if;
  return new;
end;
$$;
revoke all on function public.platform_staff_role_resets_permissions() from public, anon, authenticated;

drop trigger if exists trg_platform_staff_role_resets_permissions on public.platform_staff;
create trigger trg_platform_staff_role_resets_permissions
  before update of staff_role on public.platform_staff
  for each row execute function public.platform_staff_role_resets_permissions();

create or replace function public.staff_permissions_change(
  p_actor uuid, p_user uuid, p_reason text, p_extra text[], p_revoked text[], p_version timestamptz)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.platform_staff%rowtype;
  v_extra   text[];
  v_revoked text[];
begin
  if p_actor is null or p_user is null or p_extra is null or p_revoked is null
     or p_reason is null or pg_catalog.length(pg_catalog.btrim(p_reason)) not between 10 and 300 then
    return 'invalid';
  end if;
  if p_actor = p_user then return 'self'; end if;

  -- The same caller team_control_change() accepts: a super admin whose account
  -- is open and who signs in with a verified authenticator app.
  perform 1 from public.platform_staff s
    join public.profiles p on p.id = s.user_id
    join auth.users a on a.id = p.id
   where p.id = p_actor and p.user_type = 'admin' and s.staff_role = 'super_admin'
     and a.deleted_at is null and (a.banned_until is null or a.banned_until <= pg_catalog.now())
     and exists (select 1 from auth.mfa_factors f
                  where f.user_id = p_actor and f.factor_type = 'totp' and f.status = 'verified')
     for share of s, p;
  if not found then return 'not_authorized'; end if;

  select s.* into v_row from public.platform_staff s
    join public.profiles p on p.id = s.user_id
   where s.user_id = p_user and p.user_type = 'admin'
     for update of s;
  if not found then return 'not_staff'; end if;
  if v_row.staff_role not in ('operations', 'partner_ops', 'auditor') then return 'fixed_role'; end if;
  if v_row.permissions_updated_at is distinct from p_version then return 'stale'; end if;

  select coalesce(pg_catalog.array_agg(distinct a order by a), '{}') into v_extra from pg_catalog.unnest(p_extra) a;
  select coalesce(pg_catalog.array_agg(distinct a order by a), '{}') into v_revoked from pg_catalog.unnest(p_revoked) a;
  if v_extra = v_row.extra_actions and v_revoked = v_row.revoked_actions then return 'unchanged'; end if;

  begin
    update public.platform_staff
       set extra_actions = v_extra, revoked_actions = v_revoked, permissions_updated_at = pg_catalog.clock_timestamp()
     where user_id = p_user;
  exception when check_violation then
    return 'invalid';
  end;

  insert into public.admin_audit_events (actor_id, actor_type, action, target_type, target_id, before_state, after_state, metadata)
  values (p_actor, 'admin', 'staff_permissions_changed', 'profile', p_user::text,
          pg_catalog.jsonb_build_object('staff_role', v_row.staff_role, 'extra', v_row.extra_actions, 'revoked', v_row.revoked_actions),
          pg_catalog.jsonb_build_object('staff_role', v_row.staff_role, 'extra', v_extra, 'revoked', v_revoked),
          pg_catalog.jsonb_build_object('reason', pg_catalog.btrim(p_reason)));
  return 'ok';
end;
$$;
revoke all on function public.staff_permissions_change(uuid, uuid, text, text[], text[], timestamptz) from public, anon, authenticated;
grant execute on function public.staff_permissions_change(uuid, uuid, text, text[], text[], timestamptz) to service_role;

notify pgrst, 'reload schema';

commit;
