-- =============================================================================
-- Migration: 20270122_41_member_rows_space.sql   (verify id: member_rows_space)
-- =============================================================================
-- PURPOSE (owner v10, 19 Dec 2026, R30 Q17): what a firm member keeps in his
-- personal space «تظل خاصة». 20270121_30 holds a row on a case to that case's
-- space. This file replaces two functions of it, each with its whole body:
--
--   1. public.private_case_row_no_firm() (trg_05_private_case_row, eight
--      tables). Every rule it had stays. Added:
--        * a date on a contract with no firm carries none either (deadlines.
--          contract_id; the trigger on deadlines now reads that column too), and
--          a date of the office is not moved onto such a contract. What the firm
--          account files on its own older contracts is left as it wrote it;
--        * a signed-in account does not give a stored row a firm by itself. A
--          task, a hearing, a date, a stage, a map or a board takes one together
--          with a case (a date: or a contract) of that same firm, as the
--          hearings page does. A contract takes none: the firm of a contract is
--          set when it is made. The firm's own account has one space.
--      A row that is ADDED in the office, on a case or on none, is the office's
--      as before.
--   2. public.solo_lawyer_client_cap() (trg_solo_lawyer_client_cap). A firm that
--      is removed leaves its cards in no firm (on delete set null). Nobody filed
--      them in their lawyer's own space, so they are not refused there. They
--      count from then on: the next card he adds meets his limit.
--
-- Rows already stored are not moved.
--
-- RUN ORDER: after 20270121_30 and 20270121_33; any time with the code of
-- release 32 or 33, which write nothing this file refuses. Running 20270121_30
-- again puts the older bodies back: run this file again after it. Idempotent.
--
-- ROLLBACK: run 20270121_30 again (both functions and the nine triggers).
-- =============================================================================

set lock_timeout = '5s';

begin;

-- 1) the space of a row --------------------------------------------------------

create or replace function public.private_case_row_no_firm()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_new      jsonb := pg_catalog.to_jsonb(new);
  v_old      jsonb := case when tg_op = 'UPDATE' then pg_catalog.to_jsonb(old) end;
  v_case     text  := v_new ->> tg_argv[0];
  v_contract text  := v_new ->> 'contract_id';  -- deadlines only; null on the other tables
  v_firm     uuid  := new.firm_id;
  v_private  boolean;
begin
  if tg_op = 'UPDATE' then
    v_firm := coalesce(new.firm_id, old.firm_id);
  end if;
  v_private := (v_case is not null
      and exists (select 1 from public.service_requests sr where sr.id = v_case and sr.firm_id is null)
      and not public.firm_account_case(v_case, v_firm))
    or (v_contract is not null
      and exists (select 1 from public.contracts c
                   where c.id = v_contract and c.firm_id is null
                     and not exists (select 1 from public.firm_profiles f
                                      where f.id = v_firm and f.owner_user_id = c.owner_user_id)));
  if tg_op = 'UPDATE' and old.firm_id is not null
     and ((v_private and (v_case is distinct from (v_old ->> tg_argv[0]) or v_contract is distinct from (v_old ->> 'contract_id')))
          or (not v_private and new.firm_id is null and auth.uid() is not null)) then
    raise exception using errcode = '42501', message = 'office_row_private_case',
      detail = 'a row of the office stays in the office';
  end if;
  if v_private then
    new.firm_id := null;
    return new;
  end if;
  if tg_op = 'UPDATE' and auth.uid() is not null
     and new.firm_id is not null and new.firm_id is distinct from old.firm_id
     and not (tg_table_name <> 'contracts'
              and (exists (select 1 from public.service_requests sr where sr.id = v_case and sr.firm_id = new.firm_id)
                   or exists (select 1 from public.contracts c where c.id = v_contract and c.firm_id = new.firm_id)))
     and not exists (select 1 from public.firm_profiles f where f.id = new.firm_id and f.owner_user_id = auth.uid()) then
    raise exception using errcode = '42501', message = 'private_row_office_space',
      detail = 'a row takes the firm of the case it is put on';
  end if;
  return new;
end
$$;

revoke all on function public.private_case_row_no_firm() from public, anon, authenticated;
grant execute on function public.private_case_row_no_firm() to service_role;

drop trigger if exists trg_05_private_case_row on public.deadlines;
create trigger trg_05_private_case_row
  before insert or update of firm_id, case_request_id, contract_id on public.deadlines
  for each row execute function public.private_case_row_no_firm('case_request_id');

-- 2) the limit on client cards: the body of 20270121_30, and a removed firm ----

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
  -- the firm is removed and the foreign key clears the column: nobody filed it here
  if tg_op = 'UPDATE' and v_firm is null and (v_old ->> 'firm_id') is not null
     and coalesce(v_old ->> 'status', 'active') <> 'archived'
     and (v_old ->> 'owner_user_id') = (v_new ->> 'owner_user_id')
     and not exists (select 1 from public.firm_profiles f where f.id = (v_old ->> 'firm_id')::uuid) then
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

revoke all on function public.solo_lawyer_client_cap() from public, anon, authenticated;
grant execute on function public.solo_lawyer_client_cap() to service_role;

commit;
