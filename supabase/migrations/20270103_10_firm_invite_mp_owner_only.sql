-- =============================================================================
-- Migration: 20270103_10_firm_invite_mp_owner_only.sql   (verify id: firm_invite_mp_owner_only)
-- =============================================================================
-- PURPOSE (profile review 2026-12-10): the managing-partner role is granted by
-- the firm owner alone. That rule already holds for a role change on an
-- existing member (teamWriteRefusal, src/lib/auth/firmMembershipAccess.ts —
-- «تعيين الشريك المدير أو تعديل دوره لصاحب المكتب وحده»). This applies the
-- same rule to an invitation by link: create_firm_team_invitation now creates
-- a `managing_partner` invitation only when the caller owns the firm. Every
-- other role is unchanged (owner or active managing partner, as before).
--
-- The route (POST /api/v1/firm/invitations) checks the same rule first; this
-- is the database's own copy of it.
--
-- PRODUCTION FACTS (read-only, 2026-12-10): the live function body equals
-- 20261125_40's; zero managing_partner invitations exist, so nothing needs
-- cleaning.
--
-- ORDER: any time (the code of the same patch refuses first). Idempotent;
-- safe to run twice. `create or replace` keeps the existing EXECUTE grants
-- (authenticated, service_role; never anon).
--
-- Docker: supabase/tests/rls/firm_invite_mp_owner_only.test.sql
-- =============================================================================

create or replace function public.create_firm_team_invitation(p_firm uuid, p_email text, p_role text)
returns table (id uuid, token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_uid   uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if v_uid is null then
    raise exception 'create_firm_team_invitation: sign in' using errcode = '42501';
  end if;
  if not public.is_firm_manager(p_firm, v_uid) then
    raise exception 'create_firm_team_invitation: only the firm owner or a managing partner may invite' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 320 then
    raise exception 'create_firm_team_invitation: invalid e-mail' using errcode = '22023';
  end if;
  if p_role is null or p_role not in (
       'managing_partner','partner','senior_lawyer','lawyer','trainee',
       'legal_secretary','office_admin','finance_manager','hr_manager',
       'compliance_manager','external_of_counsel','legal_consultant','in_house_counsel') then
    raise exception 'create_firm_team_invitation: invalid role' using errcode = '22023';
  end if;
  -- 20270103_10: the managing-partner role is the owner's to give.
  if p_role = 'managing_partner' and not exists (
       select 1 from public.firm_profiles fp
        where fp.id = p_firm and fp.owner_user_id = v_uid) then
    raise exception 'create_firm_team_invitation: only the firm owner may invite a managing partner' using errcode = '42501';
  end if;

  -- one live invitation per (firm, e-mail)
  update public.team_invitations ti
     set status = 'cancelled'
   where ti.entity_id = p_firm and ti.entity_type = 'firm'
     and ti.status = 'pending' and lower(ti.invitee_email) = v_email;

  return query
    insert into public.team_invitations as ti
           (entity_id, entity_type, inviter_id, invitee_email, role, scope, token, metadata)
    values (p_firm, 'firm', v_uid, v_email, p_role, 'entity',
            replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''),
            jsonb_build_object('source', 'firm_invite_link'))
    returning ti.id, ti.token, ti.expires_at;
end;
$$;

comment on function public.create_firm_team_invitation(uuid, text, text) is
  'F7 (20261125_40) + 20270103_10: a firm invitation by link for an e-mail address — firm owner or active managing partner; a managing_partner invitation by the owner only; cancels an older pending one for the same e-mail.';
