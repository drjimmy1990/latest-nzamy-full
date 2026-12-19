-- =============================================================================
-- Migration: 20270121_30_member_private_space.sql  (verify id: member_private_space)
-- =============================================================================
-- PURPOSE (owner v10, 19 Dec 2026, R30 Q17, ح٢٣): a case opened in the firm's
-- dashboard belongs to the firm; one opened in «مساحتي الشخصية» «تظل خاصة وتتبع
-- باقته الشخصية». The API now stores a member's private case, and its client
-- card, with no firm_id. Two things follow in the database:
--
--   1. THE LIMIT READS THE SCOPE THAT IS STORED. The case and the client caps
--      (20261126_50, 20261206_70) asked one question of the person: is he
--      entitled, by his own plan OR by his firm's? They now ask it of the row:
--        firm_id null  → his own office plan or founder seat;
--        firm_id set   → that firm's (its owner's plan or seat, or the plan
--                        keyed on the firm).
--      public.office_scope_capped(user, firm); a session asks it of itself with
--      public.my_office_scope_locked(firm). Everything else stays: who is
--      exempt (a demo account, staff, a client, a company), an account with no
--      entitlement at all, the firm's own account, the already-counted case or
--      card that is merely edited, the lock, the error tokens. The count is per
--      scope too. office_features_locked(), office_plan_entitled() and
--      solo_lawyer_is_capped() are NOT changed: the pages, the API gates and
--      the storage quota keep asking them.
--   2. WHAT HANGS ON A CASE WITHOUT A FIRM CARRIES NO FIRM. case_visible()
--      hides nothing on a case that has no firm, so one task, contract, map,
--      board, hearing, deadline, stage or activity line stamped with the
--      writer's firm would tell the office about a private case. The API files
--      each of them with the case's own firm; the trigger keeps it so for every
--      writer. A row of the office is not moved out of it: an update that puts
--      it on a case with no firm, or takes its firm off in a session, is
--      refused (42501). (Ledger, trust, time, expense and tracking rows are already held
--      to the case's firm by case_row_scope_ok().)
--   3. A NOTE ON A PRIVATE CARD IS NOT SHARED WITH AN OFFICE
--      (public.client_note_scope_ok; a case's notes are in 20270121_31).
-- The firm's own account has one space: what it holds is the office's even with
-- no firm_id on it (public.firm_account_case).
--
-- Rows already stored are not moved: a case stamped with a firm stays its case.
--
-- RUN ORDER: THE CODE FIRST, then this file (any time after 20270120_10). The
-- code that was live before release 32 moves a hearing of the office onto any
-- case; this file refuses that, and only the new code says why. Idempotent.
--
-- ROLLBACK: recreate solo_lawyer_case_cap() and solo_lawyer_client_cap() from
--   20261126_50 / 20261206_70 (and the trigger trg_solo_lawyer_client_cap, whose
--   column list now has firm_id); drop trigger trg_05_private_case_row on the eight
--   tables below; drop function public.private_case_row_no_firm(),
--   public.my_office_scope_locked(uuid), public.office_scope_capped(uuid, uuid), public.firm_account_case(text, uuid)
--   (after client_note_scope_ok() from 20261017_41, and 20270121_31 rolled back), public.office_plan_entitled_self(uuid),
--   public.office_plan_entitled_firm(uuid).
-- =============================================================================

set lock_timeout = '5s';

begin;

-- 1) the entitlement of each scope — the two halves of office_plan_entitled()
--    (20261206_70), same plans (office_plan_ids()), same seat, same dates.

create or replace function public.office_plan_entitled_self(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select p_user is not null and (
       exists (select 1 from public.subscriptions s
                where s.user_id = p_user and s.status = 'active'
                  and s.plan_id = any (public.office_plan_ids())
                  and (s.current_period_end is null or s.current_period_end > pg_catalog.now()))
    or exists (select 1 from public.founder_seats f
                where f.user_id = p_user and f.campaign_id = 'founder-2026' and f.status = 'active'
                  and (f.ends_at is null or f.ends_at > pg_catalog.now())));
$$;

create or replace function public.office_plan_entitled_firm(p_firm uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1 from public.firm_profiles fp
     where fp.id = p_firm
       and (public.office_plan_entitled_self(fp.owner_user_id)
            or exists (select 1 from public.subscriptions s
                        where s.entity_type = 'firm' and s.entity_id = fp.id and s.status = 'active'
                          and s.plan_id = any (public.office_plan_ids())
                          and (s.current_period_end is null or s.current_period_end > pg_catalog.now()))));
$$;

create or replace function public.office_scope_capped(p_user uuid, p_firm uuid)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_profile jsonb;
begin
  -- nothing entitles him at all: capped, as before this file
  if public.solo_lawyer_is_capped(p_user) then
    return true;
  end if;
  select pg_catalog.to_jsonb(p) into v_profile from public.profiles p where p.id = p_user;
  -- the accounts the cap never counted (office_features_locked): an unknown
  -- user, a demo account, staff, a client or a company outside any firm
  if v_profile is null
     or coalesce((v_profile ->> 'is_demo')::boolean, false)
     or (v_profile ->> 'user_type') = 'admin'
     or ((v_profile ->> 'user_type') is distinct from 'lawyer'
         and (v_profile ->> 'user_type') is distinct from 'firm'
         and not exists (select 1 from public.firm_members m where m.user_id = p_user and m.status = 'active')) then
    return false;
  end if;
  if p_firm is not null then
    return not public.office_plan_entitled_firm(p_firm);
  end if;
  -- the firm's own account has one space, whatever the row says
  if (v_profile ->> 'user_type') = 'firm' then
    return false;
  end if;
  return not public.office_plan_entitled_self(p_user);
end
$$;

revoke all on function public.office_plan_entitled_self(uuid) from public, anon, authenticated;
revoke all on function public.office_plan_entitled_firm(uuid) from public, anon, authenticated;
revoke all on function public.office_scope_capped(uuid, uuid) from public, anon, authenticated;
grant execute on function public.office_plan_entitled_self(uuid) to service_role;
grant execute on function public.office_plan_entitled_firm(uuid) to service_role;
grant execute on function public.office_scope_capped(uuid, uuid) to service_role;

-- The same question for the caller, before a form is filled or a row is written:
-- is the space it would be stored in closed to him? A firm he is not in is.
create or replace function public.my_office_scope_locked(p_firm uuid default null)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select auth.uid() is not null
     and (public.office_scope_capped(auth.uid(), p_firm)
          or (p_firm is not null
              and not exists (select 1 from public.firm_members m where m.firm_id = p_firm and m.user_id = auth.uid() and m.status = 'active')
              and not exists (select 1 from public.firm_profiles f where f.id = p_firm and f.owner_user_id = auth.uid())
              and not exists (select 1 from public.profiles p where p.id = auth.uid() and p.user_type = 'admin')));
$$;
revoke all on function public.my_office_scope_locked(uuid) from public, anon;
grant execute on function public.my_office_scope_locked(uuid) to authenticated, service_role;

-- 2) the two caps: the live bodies, asking the row's own scope.

create or replace function public.solo_lawyer_case_cap()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_new  jsonb := pg_catalog.to_jsonb(new);
  v_old  jsonb := case when tg_op = 'UPDATE' then pg_catalog.to_jsonb(old) end;
  v_user uuid;
  v_firm uuid := nullif(v_new ->> 'firm_id', '')::uuid;
  v_cap  int;
  v_n    int;
begin
  if not public.solo_lawyer_case_counts(v_new) then
    return new;
  end if;
  v_user := (v_new ->> 'assigned_to')::uuid;
  -- already one of his counted cases: an ordinary edit, never refused
  if tg_op = 'UPDATE'
     and public.solo_lawyer_case_counts(v_old)
     and (v_old ->> 'assigned_to') = (v_new ->> 'assigned_to') then
    return new;
  end if;
  if not public.office_scope_capped(v_user, v_firm) then
    return new;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('solo_cap:cases:' || v_user::text));
  select l.cases into v_cap from public.solo_lawyer_limits() l;
  select count(*) into v_n
    from public.service_requests sr
   where sr.assigned_to = v_user
     and sr.id is distinct from new.id
     and sr.firm_id is not distinct from v_firm
     and public.solo_lawyer_case_counts(pg_catalog.to_jsonb(sr));
  if v_n >= v_cap then
    raise exception 'plan_limit:cases' using errcode = 'P0001', detail = 'service_requests';
  end if;
  return new;
end
$$;

create or replace function public.solo_lawyer_client_cap()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_new  jsonb := pg_catalog.to_jsonb(new);
  v_old  jsonb := case when tg_op = 'UPDATE' then pg_catalog.to_jsonb(old) end;
  v_user uuid  := nullif(v_new ->> 'owner_user_id', '')::uuid;
  v_firm uuid  := nullif(v_new ->> 'firm_id', '')::uuid;
  v_cap  int;
  v_n    int;
begin
  if v_user is null or coalesce(v_new ->> 'status', 'active') = 'archived' then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and coalesce(v_old ->> 'status', 'active') <> 'archived'
     and (v_old ->> 'owner_user_id') = (v_new ->> 'owner_user_id')
     and (v_old ->> 'firm_id') is not distinct from (v_new ->> 'firm_id') then
    return new;
  end if;
  if not public.office_scope_capped(v_user, v_firm) then
    return new;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('solo_cap:clients:' || v_user::text));
  select l.clients into v_cap from public.solo_lawyer_limits() l;
  select count(*) into v_n
    from public.lawyer_clients lc
   where lc.owner_user_id = v_user
     and lc.id is distinct from new.id
     and lc.firm_id is not distinct from v_firm
     and coalesce(pg_catalog.to_jsonb(lc) ->> 'status', 'active') <> 'archived';
  if v_n >= v_cap then
    raise exception 'plan_limit:clients' using errcode = 'P0001', detail = 'lawyer_clients';
  end if;
  return new;
end
$$;

revoke all on function public.solo_lawyer_case_cap() from public, anon, authenticated;
revoke all on function public.solo_lawyer_client_cap() from public, anon, authenticated;
grant execute on function public.solo_lawyer_case_cap() to service_role;
grant execute on function public.solo_lawyer_client_cap() to service_role;

-- a card that changes space meets the limit of the space it enters
drop trigger if exists trg_solo_lawyer_client_cap on public.lawyer_clients;
create trigger trg_solo_lawyer_client_cap
  before insert or update of status, owner_user_id, firm_id on public.lawyer_clients
  for each row execute function public.solo_lawyer_client_cap();

-- A platform client's case sent to the firm account carries no firm_id, and it
-- is the office's: the account has one space. True for the owner of that firm's
-- own case only.
create or replace function public.firm_account_case(p_request text, p_firm uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1
      from public.service_requests sr
      join public.firm_profiles f on f.id = p_firm and f.owner_user_id in (sr.assigned_to, sr.requester_user_id)
     where sr.id = p_request and sr.firm_id is null);
$$;
revoke all on function public.firm_account_case(text, uuid) from public, anon, authenticated;
grant execute on function public.firm_account_case(text, uuid) to service_role;

-- 3) a row on a case with no firm carries no firm, and a row of the office stays
--    in the office: it is not moved onto a case with no firm, and a session does
--    not take its firm off. The case column is named by the trigger's argument
--    (request_id on contracts, case_request_id elsewhere). What the firm account
--    files on its own cases is left as it wrote it (firm_account_case).

create or replace function public.private_case_row_no_firm()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_case    text := pg_catalog.to_jsonb(new) ->> tg_argv[0];
  v_firm    uuid := new.firm_id;
  v_private boolean;
begin
  if tg_op = 'UPDATE' then
    v_firm := coalesce(new.firm_id, old.firm_id);
  end if;
  v_private := v_case is not null
    and exists (select 1 from public.service_requests sr where sr.id = v_case and sr.firm_id is null)
    and not public.firm_account_case(v_case, v_firm);
  if tg_op = 'UPDATE' and old.firm_id is not null
     and ((v_private and v_case is distinct from (pg_catalog.to_jsonb(old) ->> tg_argv[0]))
          or (not v_private and new.firm_id is null and auth.uid() is not null)) then
    raise exception using errcode = '42501', message = 'office_row_private_case',
      detail = 'a row of the office stays in the office';
  end if;
  if v_private then
    new.firm_id := null;
  end if;
  return new;
end
$$;

revoke all on function public.private_case_row_no_firm() from public, anon, authenticated;
grant execute on function public.private_case_row_no_firm() to service_role;

do $do$
declare
  t text;
begin
  foreach t in array array['tasks', 'hearings', 'deadlines', 'case_stages', 'case_graphs', 'canvas_boards', 'activity_events'] loop
    execute format('drop trigger if exists trg_05_private_case_row on public.%I', t);
    execute format('create trigger trg_05_private_case_row before insert or update of firm_id, case_request_id on public.%I
                      for each row execute function public.private_case_row_no_firm(%L)', t, 'case_request_id');
  end loop;
end
$do$;
drop trigger if exists trg_05_private_case_row on public.contracts;
create trigger trg_05_private_case_row before insert or update of firm_id, request_id on public.contracts
  for each row execute function public.private_case_row_no_firm('request_id');

-- 4) a note on a private card is not shared with an office. The body of
--    20261017_41, which took the writer's firm when the card had none.

create or replace function public.client_note_scope_ok(p_client uuid, p_visibility text, p_firm uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select case p_visibility
    when 'private' then true
    when 'firm' then
      p_firm is not null
      and exists (select 1 from public.firm_members m
                   where m.firm_id = p_firm and m.user_id = auth.uid() and m.status = 'active')
      and exists (select 1 from public.lawyer_clients c
                   where c.id = p_client
                     and (c.firm_id = p_firm
                          or (c.firm_id is null
                              and exists (select 1 from public.firm_profiles f
                                           where f.id = p_firm and f.owner_user_id = c.owner_user_id))))
    else false
  end;
$$;
revoke all on function public.client_note_scope_ok(uuid, text, uuid) from public, anon;
grant execute on function public.client_note_scope_ok(uuid, text, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
