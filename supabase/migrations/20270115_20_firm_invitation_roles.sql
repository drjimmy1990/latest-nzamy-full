-- R1-3 and R1-6. Keep the existing manager and seat checks.
begin;
create or replace function public.protect_managing_partner_invitation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Includes implicit cancellation when an invite for the same address is replaced.
  if old.entity_type = 'firm' and old.role = 'managing_partner' and old.status = 'pending'
     and (new.status = 'cancelled' or new.role is distinct from old.role)
     and auth.uid() is not null
     and not exists (select 1 from public.firm_profiles f where f.id = old.entity_id and f.owner_user_id = auth.uid()) then
    raise exception 'Only the firm owner may replace or cancel a managing partner invitation' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.protect_managing_partner_invitation() from public, anon, authenticated;
drop trigger if exists trg_protect_mp_invitation on public.team_invitations;
create trigger trg_protect_mp_invitation before update on public.team_invitations
  for each row execute function public.protect_managing_partner_invitation();

-- Based on 20261125_40, preserving token, mailbox, expiry and inviter checks.
create or replace function public.redeem_firm_team_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_inv    public.team_invitations;
  v_email  text;
  v_type   text;
  v_member public.firm_members;
begin
  if v_uid is null then
    raise exception 'redeem_firm_team_invitation: sign in' using errcode = '42501';
  end if;
  select * into v_inv from public.team_invitations ti
   where ti.token = p_token and ti.entity_type = 'firm'
   for update;
  if not found or v_inv.status <> 'pending' then
    raise exception 'redeem_firm_team_invitation: no pending invitation' using errcode = 'P0002';
  end if;
  if v_inv.expires_at <= now() then
    update public.team_invitations set status = 'expired' where id = v_inv.id;
    raise exception 'redeem_firm_team_invitation: expired' using errcode = 'P0003';
  end if;
  if not public.is_firm_manager(v_inv.entity_id, v_inv.inviter_id) then
    raise exception 'redeem_firm_team_invitation: the inviter no longer manages this firm' using errcode = '42501';
  end if;
  if exists (select 1 from public.firm_profiles fp where fp.id = v_inv.entity_id and fp.owner_user_id = v_uid) then
    raise exception 'redeem_firm_team_invitation: the firm owner is already a member' using errcode = '22023';
  end if;

  -- the signed-in e-mail (auth.users is authoritative; profiles.email where the
  -- auth table carries none) must be the invited one
  select coalesce(nullif(to_jsonb(u) ->> 'email', ''), p.email), p.user_type
    into v_email, v_type
    from public.profiles p
    left join auth.users u on u.id = p.id
   where p.id = v_uid;
  if v_email is null or lower(btrim(v_email)) <> lower(btrim(coalesce(v_inv.invitee_email, ''))) then
    raise exception 'redeem_firm_team_invitation: this invitation was sent to another e-mail address' using errcode = '42501';
  end if;
  if v_type is null or v_type not in ('lawyer', 'individual') then
    raise exception 'redeem_firm_team_invitation: only a lawyer or individual account can join a firm team' using errcode = '42501';
  end if;

  -- Record acceptance in this transaction. Failure to write membership rolls it back.
  if v_inv.role = 'managing_partner' and not exists (
    select 1 from public.firm_profiles fp where fp.id = v_inv.entity_id and fp.owner_user_id = v_inv.inviter_id
  ) then
    raise exception 'Only the owner can invite a managing partner' using errcode = '42501';
  end if;
  update public.team_invitations
     set status = 'accepted', accepted_at = now(),
         metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('redeemed_by', v_uid)
   where id = v_inv.id;
  select * into v_member from public.firm_members m
   where m.firm_id = v_inv.entity_id and m.user_id = v_uid
   for update;
  if not found then
    insert into public.firm_members (firm_id, user_id, role, status, accepted_at)
    values (v_inv.entity_id, v_uid, v_inv.role, 'invited', null)
    returning * into v_member;
  elsif v_member.status in ('removed', 'suspended') then
    update public.firm_members
       set role = v_inv.role, status = 'invited', accepted_at = null
     where id = v_member.id
    returning * into v_member;
  end if;
  -- 'invited' or 'active' rows are left as they are

  return v_member.id;
end;
$$;

-- Based on 20261206_70, preserving the manager and self-edit restrictions.
create or replace function public.firm_members_manager_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid    uuid := auth.uid();
  v_owner  uuid;
  v_mp     boolean;
  -- l16 review: the senior roles a manager below the managing partner never
  -- grants, changes or touches (managing_partner itself: the owner only)
  v_senior constant text[] := array['partner', 'finance_manager', 'hr_manager'];
begin
  -- the service role, a migration, an internal trigger, an admin: not this guard's business
  if v_uid is null or public.is_admin() then
    return new;
  end if;
  select fp.owner_user_id into v_owner from public.firm_profiles fp where fp.id = new.firm_id;
  if v_owner = v_uid then
    return new;   -- the owner
  end if;
  -- Re-invite only. The invitation table is written by the invitation functions.
  -- Match the acceptance written by redeem in this same transaction and the exact new role.
  if tg_op = 'UPDATE' and new.user_id = v_uid and old.user_id = v_uid
     and new.firm_id = old.firm_id and new.id = old.id
     and old.status in ('removed','suspended') and new.status = 'invited' and new.accepted_at is null
     and exists (
       select 1 from public.team_invitations ti
       where ti.entity_type = 'firm' and ti.entity_id = new.firm_id and ti.role = new.role
         and ti.status = 'accepted' and ti.metadata ->> 'redeemed_by' = v_uid::text
         and ti.accepted_at = now() and ti.xmin = pg_catalog.pg_current_xact_id()::xid
         and public.is_firm_manager(new.firm_id, ti.inviter_id)
         and (new.role <> 'managing_partner' or ti.inviter_id = v_owner)
     ) then
    return new;
  end if;
  -- a member's own row: the invitee's answer (20260922_02) and nothing else —
  -- nobody but the owner changes his own role or moves his own row
  if new.user_id = v_uid or (tg_op = 'UPDATE' and old.user_id = v_uid) then
    if tg_op = 'UPDATE'
       and (new.role is distinct from old.role or new.firm_id is distinct from old.firm_id
            or new.user_id is distinct from old.user_id) then
      raise exception 'firm_members_manager_guard: only the firm owner changes your role' using errcode = '42501';
    end if;
    if tg_op = 'INSERT' and public.firm_team_manager(new.firm_id) then
      raise exception 'firm_members_manager_guard: a manager does not add himself' using errcode = '42501';
    end if;
    return new;
  end if;
  if not public.firm_team_manager(new.firm_id) then
    return new;   -- RLS decides every other writer
  end if;
  -- a team manager acting on somebody else's row
  if new.user_id = v_owner then
    raise exception 'firm_members_manager_guard: the owner''s membership is the owner''s' using errcode = '42501';
  end if;
  if new.role = 'managing_partner' or (tg_op = 'UPDATE' and old.role = 'managing_partner') then
    raise exception 'firm_members_manager_guard: only the firm owner grants or changes a managing partner' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and (new.firm_id is distinct from old.firm_id or new.user_id is distinct from old.user_id) then
    raise exception 'firm_members_manager_guard: a membership does not move' using errcode = '42501';
  end if;
  -- l16 review: partner / finance_manager / hr_manager — granted, changed,
  -- suspended or removed only by the owner or an ACTIVE managing partner of
  -- this firm (an hr_manager manages the rest of the team, never these)
  if new.role = any (v_senior) or (tg_op = 'UPDATE' and old.role = any (v_senior)) then
    v_mp := exists (select 1 from public.firm_members m
                     where m.firm_id = new.firm_id and m.user_id = v_uid
                       and m.status = 'active' and m.role = 'managing_partner');
    if not v_mp then
      raise exception 'firm_members_manager_guard: only the firm owner or the managing partner grants or changes a partner, finance manager or HR manager' using errcode = '42501';
    end if;
  end if;
  -- l16 review: a manager INVITES — the person's own answer (20260922_02) is
  -- the only way a row he adds becomes active (consent at entry)
  if tg_op = 'INSERT' then
    new.status := 'invited';
    new.accepted_at := null;
  end if;
  return new;
end
$fn$;
commit;
