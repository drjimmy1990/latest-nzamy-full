-- l27_business_case_map.test.sql — proves 20261228_10 (l27, owner 6 Dec 2026
--   section ٦: «خريطة القضية» of ENH-15 on the company case file
--   /dashboard/business/cases/[id]).
--
-- WHY TWO NEW TABLES, NOT A WIDER case_graphs POLICY: a company case is ONE
-- service_requests row that the assigned lawyer opens too, and case_graphs /
-- case_free_boards are keyed on that id (one row per case). A company row
-- there would lock the lawyer out of his own map (B8 below), and a lawyer row
-- read by the company would hand it his working notes. So the company map
-- lives in business_case_graphs / business_case_free_boards, beside the
-- lawyer's, and neither side reads the other's.
--
-- CHAIN (run.sh, postgres:16-alpine; stubs.sql loads first by itself). The
-- case_graph_insert_scope.test.sql chain (the real firm-role and restricted-
-- case layers on service_requests), the production search_path first, the
-- company tables + 20260914 so 20261129_10 installs the real
-- business_case_reader, the legacy fixture, then 20261228_10 TWICE. From the
-- repo root, in Git Bash:
--   T=supabase/tests/rls; M=supabase/migrations; bash $T/run.sh \
--     $T/prelude_prod_search_path.sql \
--     $M/20260627_platform_settings.sql \
--     $M/20261128_10_payref_settings.sql \
--     $T/prelude_lawyer_profiles_live.sql \
--     $T/prelude_signup_metadata_live.sql \
--     $M/20261016_10_lawyer_profiles_select_column_lock.sql \
--     $M/20261019_20_lawyer_practice_kind.sql \
--     $T/prelude_case_tables_real.sql \
--     $T/prelude_l27_business_min.sql \
--     $M/20260903_phase1_case_tables.sql \
--     $M/20260903_phase2_clients_and_firm_membership.sql \
--     $M/20260914_entity_memberships_and_business_requests.sql \
--     $M/20260904_phase5_deadline_radar.sql \
--     $M/20260905_phase3_consultations_and_contracts.sql \
--     $M/20260910_case_notes.sql \
--     $M/20261017_41_notes_visibility_case_team.sql \
--     $M/20261018_04_service_requests_session_write_guard.sql \
--     $M/20261019_21_consultant_court_write_guard.sql \
--     $M/20261025_31_dashboard_notes.sql \
--     $M/20261122_31_firm_row_write_check.sql \
--     $M/20261124_50_hearings_assignee.sql \
--     $M/20261125_40_restricted_cases.sql \
--     $T/prelude_invoice_payments_live.sql \
--     $M/20261126_40_time_trust_expenses.sql \
--     $M/20261129_10_firm_company_roles_seats.sql \
--     $M/20261201_10_l11_sec_fees_scope_device_phone.sql \
--     $M/20261202_80_l12_firm_roles_log_badge_storage.sql \
--     $M/20261203_60_case_free_board.sql \
--     $M/20261203_95_case_graph_insert_scope.sql \
--     $T/l27_business_case_map_legacy.fixture.sql \
--     $M/20261228_10_l27_business_case_map.sql \
--     $M/20261228_10_l27_business_case_map.sql \
--     $T/l27_business_case_map.test.sql
--
-- NEGATIVE CONTROLS (each must FAIL):
--   1. the chain without the two 20261228_10 lines
--      → «M1 FAIL: the company's old map still holds the case's lawyer key in
--      case_graphs» (and, past it, no business_case_graphs at all).
--   2. add $T/l27_business_case_map_any_reader.fixture.sql after the two
--      20261228_10 lines (anyone who reads the case opens the company map —
--      what a wider policy on the lawyer's tables would amount to)
--      → «B7 FAIL: the assigned lawyer reads the company's own map».
--
-- ALSO RUN with this chain + the two 20261228_10 lines (lawyer side
-- unchanged): case_free_board.test.sql and case_graph_insert_scope.test.sql
-- (drop the legacy fixture line for those two).
--
-- People:
--   C1 corporate, owner of company B1      CM corporate, legal_manager of B1
--   CE corporate, employee of B1           C2 corporate, owner of company B2
--   S  solo lawyer (assignee of case-biz)  X  lawyer, unrelated to every case
--   I  individual client                   O  owner of firm F; L, M lawyers of F
--   LC / LL: the legacy fixture (a company map saved in case_graphs before)
-- Cases: case-biz (C1, B1, solo S) · case-biz-f (C1, B1, firm F, lead L)
--        case-ce (CE, B1, solo S) · case-b2 (C2, B2) · case-ind (I, solo S)
-- Every assertion RAISES on failure. Runs as role `authenticated`.
\set ON_ERROR_STOP 1

insert into auth.users values
  ('00000000-0000-0000-0000-0000000027a0'), ('00000000-0000-0000-0000-0000000027a1'),
  ('00000000-0000-0000-0000-0000000027a2'), ('00000000-0000-0000-0000-0000000027a3'),
  ('00000000-0000-0000-0000-0000000027a4'), ('00000000-0000-0000-0000-0000000027a5'),
  ('00000000-0000-0000-0000-0000000027a6'), ('00000000-0000-0000-0000-0000000027a7'),
  ('00000000-0000-0000-0000-0000000027a8'), ('00000000-0000-0000-0000-0000000027a9');
insert into public.profiles (id, user_type, display_name, email) values
  ('00000000-0000-0000-0000-0000000027a0', 'corporate',  'C1', 'c1@l27.test'),
  ('00000000-0000-0000-0000-0000000027a1', 'corporate',  'CM', 'cm@l27.test'),
  ('00000000-0000-0000-0000-0000000027a2', 'corporate',  'CE', 'ce@l27.test'),
  ('00000000-0000-0000-0000-0000000027a3', 'corporate',  'C2', 'c2@l27.test'),
  ('00000000-0000-0000-0000-0000000027a4', 'lawyer',     'S',  's@l27.test'),
  ('00000000-0000-0000-0000-0000000027a5', 'lawyer',     'X',  'x@l27.test'),
  ('00000000-0000-0000-0000-0000000027a6', 'individual', 'I',  'i@l27.test'),
  ('00000000-0000-0000-0000-0000000027a7', 'firm',       'O',  'o@l27.test'),
  ('00000000-0000-0000-0000-0000000027a8', 'lawyer',     'L',  'l@l27.test'),
  ('00000000-0000-0000-0000-0000000027a9', 'lawyer',     'M',  'm@l27.test');

insert into public.business_profiles (id, owner_user_id, company_name_ar) values
  ('bbbbbbbb-0000-0000-0000-0000000027b1', '00000000-0000-0000-0000-0000000027a0', 'شركة أولى'),
  ('bbbbbbbb-0000-0000-0000-0000000027b2', '00000000-0000-0000-0000-0000000027a3', 'شركة ثانية');
-- the owners' rows come from 20260914's trigger
insert into public.business_members (business_id, user_id, role, status, accepted_at) values
  ('bbbbbbbb-0000-0000-0000-0000000027b1', '00000000-0000-0000-0000-0000000027a1', 'legal_manager', 'active', now()),
  ('bbbbbbbb-0000-0000-0000-0000000027b1', '00000000-0000-0000-0000-0000000027a2', 'employee',      'active', now());

insert into public.firm_profiles (id, owner_user_id, name_ar) values
  ('ffffffff-0000-0000-0000-0000000027f1', '00000000-0000-0000-0000-0000000027a7', 'مكتب F');
insert into public.firm_members (firm_id, user_id, role, status, accepted_at) values
  ('ffffffff-0000-0000-0000-0000000027f1', '00000000-0000-0000-0000-0000000027a8', 'lawyer', 'active', now()),
  ('ffffffff-0000-0000-0000-0000000027f1', '00000000-0000-0000-0000-0000000027a9', 'lawyer', 'active', now());

insert into public.service_requests (id, requester_user_id, assigned_to, title, firm_id, business_id) values
  ('case-biz',   '00000000-0000-0000-0000-0000000027a0', '00000000-0000-0000-0000-0000000027a4', 'قضية الشركة',        null,                                   'bbbbbbbb-0000-0000-0000-0000000027b1'),
  ('case-biz-f', '00000000-0000-0000-0000-0000000027a0', '00000000-0000-0000-0000-0000000027a8', 'قضية الشركة لدى مكتب', 'ffffffff-0000-0000-0000-0000000027f1', 'bbbbbbbb-0000-0000-0000-0000000027b1'),
  ('case-ce',    '00000000-0000-0000-0000-0000000027a2', '00000000-0000-0000-0000-0000000027a4', 'طلب الموظف',          null,                                   'bbbbbbbb-0000-0000-0000-0000000027b1'),
  ('case-b2',    '00000000-0000-0000-0000-0000000027a3', '00000000-0000-0000-0000-0000000027a4', 'قضية شركة أخرى',      null,                                   'bbbbbbbb-0000-0000-0000-0000000027b2'),
  ('case-ind',   '00000000-0000-0000-0000-0000000027a6', '00000000-0000-0000-0000-0000000027a4', 'قضية فرد',            null,                                   null);

-- ── M: the legacy move (superuser: what the migration did to case_graphs) ────
do $$
declare v record;
begin
  if exists (select 1 from public.case_graphs where case_request_id = 'legacy-biz') then
    raise exception 'M1 FAIL: the company''s old map still holds the case''s lawyer key in case_graphs';
  end if;
  select * into v from public.business_case_graphs where case_request_id = 'legacy-biz';
  if not found or v.nodes -> 0 ->> 'title' <> 'بطاقة الشركة' or v.viewport <> '{}'::jsonb
     or v.created_by <> '00000000-0000-0000-0000-0000000027c0' then
    raise exception 'M2 FAIL: the company''s old map did not arrive whole in business_case_graphs: %', row_to_json(v);
  end if;
  if not exists (select 1 from public.case_graphs where case_request_id = 'legacy-own'
                  and owner_user_id = '00000000-0000-0000-0000-0000000027c1') then
    raise exception 'M3 FAIL: a lawyer''s own map was moved';
  end if;
  raise notice 'M PASS: the company''s old map moved to its own table; the lawyer''s map stayed';
end $$;

-- a refused statement: RLS violation or a missing privilege (both 42501)
create or replace function pg_temp.refused(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when insufficient_privilege then
  return true;
end $$;
-- how many rows a statement touched (an RLS-hidden row is 0, not an error)
create or replace function pg_temp.touched(p_sql text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end $$;
-- how many rows a query returns to this session
create or replace function pg_temp.cnt(p_sql text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute 'select count(*) from (' || p_sql || ') q' into n;
  return n;
end $$;
create or replace function pg_temp.as_user(p_uid text) returns void language sql as $$
  select set_config('test.uid', p_uid, false) is not null;
$$;
grant execute on function pg_temp.refused(text), pg_temp.touched(text), pg_temp.cnt(text), pg_temp.as_user(text)
  to authenticated, anon;

set role authenticated;

-- B1 the company owner creates and edits the map and the quick board of its case
select pg_temp.as_user('00000000-0000-0000-0000-0000000027a0');
do $$
begin
  insert into public.business_case_graphs (case_request_id, nodes, edges, viewport, created_by, updated_by)
    values ('case-biz', '[]', '[]', '{}', '00000000-0000-0000-0000-0000000027a0', '00000000-0000-0000-0000-0000000027a0');
  if pg_temp.touched($s$update public.business_case_graphs set nodes = '[{"id":"a"}]', updated_by = '00000000-0000-0000-0000-0000000027a0'
      where case_request_id = 'case-biz'$s$) <> 1 then
    raise exception 'B1 FAIL: the company cannot edit its own map';
  end if;
  insert into public.business_case_free_boards (case_request_id, cards, links, created_by, updated_by)
    values ('case-biz', '[]', '[]', '00000000-0000-0000-0000-0000000027a0', '00000000-0000-0000-0000-0000000027a0');
  if pg_temp.touched($s$update public.business_case_free_boards set cards = '[{"id":"c"}]', updated_by = '00000000-0000-0000-0000-0000000027a0'
      where case_request_id = 'case-biz'$s$) <> 1 then
    raise exception 'B1 FAIL: the company cannot edit its own quick board';
  end if;
  if pg_temp.cnt($s$select 1 from public.business_case_graphs where case_request_id = 'case-biz'$s$) <> 1
     or pg_temp.cnt($s$select 1 from public.business_case_free_boards where case_request_id = 'case-biz'$s$) <> 1 then
    raise exception 'B1 FAIL: the company cannot read back its own map / board';
  end if;
  raise notice 'B1 PASS: the company creates, edits and reads its case map and quick board';
end $$;

-- B2 the writer is always the session user; no delete, no moving a row
do $$
begin
  if not pg_temp.refused($s$insert into public.business_case_graphs (case_request_id, created_by, updated_by)
      values ('case-biz-f', '00000000-0000-0000-0000-0000000027a1', '00000000-0000-0000-0000-0000000027a1')$s$) then
    raise exception 'B2 FAIL: the company wrote a map in a colleague''s name';
  end if;
  if not pg_temp.refused($s$update public.business_case_graphs set updated_by = '00000000-0000-0000-0000-0000000027a1'
      where case_request_id = 'case-biz'$s$) then
    raise exception 'B2 FAIL: the company edited the map in a colleague''s name';
  end if;
  if not pg_temp.refused($s$delete from public.business_case_graphs where case_request_id = 'case-biz'$s$)
     or not pg_temp.refused($s$delete from public.business_case_free_boards where case_request_id = 'case-biz'$s$) then
    raise exception 'B2 FAIL: a map or board can be deleted';
  end if;
  if not pg_temp.refused($s$update public.business_case_graphs set case_request_id = 'case-b2' where case_request_id = 'case-biz'$s$)
     or not pg_temp.refused($s$update public.business_case_free_boards set created_by = null where case_request_id = 'case-biz'$s$) then
    raise exception 'B2 FAIL: a map or board can be moved or re-attributed';
  end if;
  raise notice 'B2 PASS: written in the session user''s name only; no delete, no move';
end $$;

-- B3 a legal manager of the same company works on the same company map
select pg_temp.as_user('00000000-0000-0000-0000-0000000027a1');
do $$
begin
  if pg_temp.cnt($s$select 1 from public.business_case_graphs where case_request_id = 'case-biz'$s$) <> 1
     or pg_temp.touched($s$update public.business_case_free_boards set links = '[]', updated_by = '00000000-0000-0000-0000-0000000027a1'
          where case_request_id = 'case-biz'$s$) <> 1 then
    raise exception 'B3 FAIL: the company''s legal manager cannot work on the company map';
  end if;
  raise notice 'B3 PASS: the company''s legal manager reads and edits it';
end $$;

-- B4 an employee of the company (not a case reader) sees nothing of it, but maps his own request
select pg_temp.as_user('00000000-0000-0000-0000-0000000027a2');
do $$
begin
  if pg_temp.cnt($s$select 1 from public.business_case_graphs where case_request_id = 'case-biz'$s$) <> 0
     or pg_temp.cnt($s$select 1 from public.business_case_free_boards where case_request_id = 'case-biz'$s$) <> 0 then
    raise exception 'B4 FAIL: an employee reads the map of a request that is not his';
  end if;
  if not pg_temp.refused($s$insert into public.business_case_graphs (case_request_id, created_by, updated_by)
      values ('case-biz-f', '00000000-0000-0000-0000-0000000027a2', '00000000-0000-0000-0000-0000000027a2')$s$)
     or pg_temp.touched($s$update public.business_case_graphs set nodes = '[]', updated_by = '00000000-0000-0000-0000-0000000027a2'
          where case_request_id = 'case-biz'$s$) <> 0 then
    raise exception 'B4 FAIL: an employee writes the map of a request that is not his';
  end if;
  insert into public.business_case_graphs (case_request_id, created_by, updated_by)
    values ('case-ce', '00000000-0000-0000-0000-0000000027a2', '00000000-0000-0000-0000-0000000027a2');
  raise notice 'B4 PASS: an employee maps his own request only';
end $$;

-- B5 another company: nothing of B1's
select pg_temp.as_user('00000000-0000-0000-0000-0000000027a3');
do $$
begin
  if pg_temp.cnt($s$select 1 from public.business_case_graphs where case_request_id in ('case-biz', 'case-ce', 'legacy-biz')$s$) <> 0
     or pg_temp.cnt($s$select 1 from public.business_case_free_boards where case_request_id = 'case-biz'$s$) <> 0 then
    raise exception 'B5 FAIL: another company reads B1''s maps';
  end if;
  if not pg_temp.refused($s$insert into public.business_case_graphs (case_request_id, created_by, updated_by)
      values ('case-biz-f', '00000000-0000-0000-0000-0000000027a3', '00000000-0000-0000-0000-0000000027a3')$s$)
     or not pg_temp.refused($s$insert into public.business_case_free_boards (case_request_id, created_by, updated_by)
      values ('case-biz-f', '00000000-0000-0000-0000-0000000027a3', '00000000-0000-0000-0000-0000000027a3')$s$)
     or pg_temp.touched($s$update public.business_case_graphs set nodes = '[]', updated_by = '00000000-0000-0000-0000-0000000027a3'
          where case_request_id = 'case-biz'$s$) <> 0
     or pg_temp.touched($s$update public.business_case_free_boards set cards = '[]', updated_by = '00000000-0000-0000-0000-0000000027a3'
          where case_request_id = 'case-biz'$s$) <> 0 then
    raise exception 'B5 FAIL: another company writes B1''s maps';
  end if;
  insert into public.business_case_graphs (case_request_id, created_by, updated_by)
    values ('case-b2', '00000000-0000-0000-0000-0000000027a3', '00000000-0000-0000-0000-0000000027a3');
  raise notice 'B5 PASS: another company neither reads nor writes B1''s maps (and keeps its own)';
end $$;

-- B6 a lawyer unrelated to the case: nothing
select pg_temp.as_user('00000000-0000-0000-0000-0000000027a5');
do $$
begin
  if pg_temp.cnt($s$select 1 from public.business_case_graphs$s$) <> 0
     or pg_temp.cnt($s$select 1 from public.business_case_free_boards$s$) <> 0 then
    raise exception 'B6 FAIL: an unrelated lawyer reads a company map';
  end if;
  if not pg_temp.refused($s$insert into public.business_case_graphs (case_request_id, created_by, updated_by)
      values ('case-biz-f', '00000000-0000-0000-0000-0000000027a5', '00000000-0000-0000-0000-0000000027a5')$s$)
     or pg_temp.touched($s$update public.business_case_graphs set nodes = '[]', updated_by = '00000000-0000-0000-0000-0000000027a5'
          where case_request_id = 'case-biz'$s$) <> 0 then
    raise exception 'B6 FAIL: an unrelated lawyer writes a company map';
  end if;
  raise notice 'B6 PASS: an unrelated lawyer neither reads nor writes a company map';
end $$;

-- B7 the case's own lawyer: never the company's map; his own map and board as before, AFTER the company saved
select pg_temp.as_user('00000000-0000-0000-0000-0000000027a4');
do $$
begin
  if pg_temp.cnt($s$select 1 from public.business_case_graphs$s$) <> 0
     or pg_temp.cnt($s$select 1 from public.business_case_free_boards$s$) <> 0 then
    raise exception 'B7 FAIL: the assigned lawyer reads the company''s own map';
  end if;
  if not pg_temp.refused($s$insert into public.business_case_free_boards (case_request_id, created_by, updated_by)
      values ('case-ind', '00000000-0000-0000-0000-0000000027a4', '00000000-0000-0000-0000-0000000027a4')$s$)
     or pg_temp.touched($s$update public.business_case_graphs set nodes = '[]', updated_by = '00000000-0000-0000-0000-0000000027a4'
          where case_request_id = 'case-biz'$s$) <> 0 then
    raise exception 'B7 FAIL: the assigned lawyer writes a company map';
  end if;
  insert into public.case_graphs (case_request_id, owner_user_id, nodes)
    values ('case-biz', '00000000-0000-0000-0000-0000000027a4', '[{"id":"lawyer-note"}]');
  insert into public.case_free_boards (case_request_id, cards, links, created_by, updated_by)
    values ('case-biz', '[{"id":"lawyer-card"}]', '[]', '00000000-0000-0000-0000-0000000027a4', '00000000-0000-0000-0000-0000000027a4');
  if pg_temp.touched($s$update public.case_graphs set nodes = '[]', updated_by = '00000000-0000-0000-0000-0000000027a4'
      where case_request_id = 'case-biz'$s$) <> 1 then
    raise exception 'B7 FAIL: the assigned lawyer cannot save his own map';
  end if;
  raise notice 'B7 PASS: the lawyer creates and saves his own map and board after the company saved its own';
end $$;

-- B8 the company never reads or takes the lawyer's map / board of the same case
select pg_temp.as_user('00000000-0000-0000-0000-0000000027a0');
do $$
begin
  if pg_temp.cnt($s$select 1 from public.case_graphs where case_request_id in ('case-biz', 'case-biz-f')$s$) <> 0
     or pg_temp.cnt($s$select 1 from public.case_free_boards where case_request_id in ('case-biz', 'case-biz-f')$s$) <> 0 then
    raise exception 'B8 FAIL: the company reads the lawyer''s map or board';
  end if;
  if not pg_temp.refused($s$insert into public.case_graphs (case_request_id, owner_user_id)
      values ('case-biz-f', '00000000-0000-0000-0000-0000000027a0')$s$)
     or not pg_temp.refused($s$insert into public.case_free_boards (case_request_id, created_by, updated_by)
      values ('case-biz-f', '00000000-0000-0000-0000-0000000027a0', '00000000-0000-0000-0000-0000000027a0')$s$) then
    raise exception 'B8 FAIL: the company took the lawyer''s map key of its case';
  end if;
  raise notice 'B8 PASS: the company never reads or takes the lawyer''s map / board';
end $$;

-- B9 a firm case of the company: firm map for the firm, company map for the company
select pg_temp.as_user('00000000-0000-0000-0000-0000000027a8');
do $$
begin
  insert into public.case_graphs (case_request_id, owner_user_id, firm_id)
    values ('case-biz-f', '00000000-0000-0000-0000-0000000027a8', 'ffffffff-0000-0000-0000-0000000027f1');
  raise notice 'B9a PASS: the firm lead creates the firm''s map';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000027a0');
do $$
begin
  insert into public.business_case_graphs (case_request_id, created_by, updated_by)
    values ('case-biz-f', '00000000-0000-0000-0000-0000000027a0', '00000000-0000-0000-0000-0000000027a0');
  raise notice 'B9b PASS: the company creates its own map of the firm case';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000027a9');
do $$
begin
  if pg_temp.cnt($s$select 1 from public.case_graphs where case_request_id = 'case-biz-f'$s$) <> 1 then
    raise exception 'B9 FAIL: a firm colleague lost the firm''s map';
  end if;
  if pg_temp.cnt($s$select 1 from public.business_case_graphs$s$) <> 0 then
    raise exception 'B9 FAIL: a firm colleague reads the company''s map';
  end if;
  raise notice 'B9c PASS: the firm keeps its map; the firm does not read the company''s';
end $$;

-- B10 an individual client is not a company: no company map, even of his own case
select pg_temp.as_user('00000000-0000-0000-0000-0000000027a6');
do $$
begin
  if not pg_temp.refused($s$insert into public.business_case_graphs (case_request_id, created_by, updated_by)
      values ('case-ind', '00000000-0000-0000-0000-0000000027a6', '00000000-0000-0000-0000-0000000027a6')$s$)
     or not pg_temp.refused($s$insert into public.business_case_free_boards (case_request_id, created_by, updated_by)
      values ('case-ind', '00000000-0000-0000-0000-0000000027a6', '00000000-0000-0000-0000-0000000027a6')$s$) then
    raise exception 'B10 FAIL: a non-company account created a company map';
  end if;
  raise notice 'B10 PASS: only a company account has a company map';
end $$;

-- B11 the legacy company reads its moved map; the case's lawyer can now create his own
select pg_temp.as_user('00000000-0000-0000-0000-0000000027c0');
do $$
begin
  if pg_temp.cnt($s$select 1 from public.business_case_graphs where case_request_id = 'legacy-biz'$s$) <> 1 then
    raise exception 'B11 FAIL: the company cannot read its moved map';
  end if;
  raise notice 'B11a PASS: the company reads its moved map';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-0000000027c1');
do $$
begin
  insert into public.case_graphs (case_request_id, owner_user_id)
    values ('legacy-biz', '00000000-0000-0000-0000-0000000027c1');
  raise notice 'B11b PASS: the lawyer creates the map the old company row used to block';
end $$;

-- B12 a guest: nothing at all
reset role;
set role anon;
select pg_temp.as_user('');
do $$
begin
  if not pg_temp.refused($s$select 1 from public.business_case_graphs$s$)
     or not pg_temp.refused($s$select 1 from public.business_case_free_boards$s$)
     or not pg_temp.refused($s$select public.business_case_map_open('case-biz')$s$) then
    raise exception 'B12 FAIL: a guest reaches the company maps or their rule';
  end if;
  raise notice 'B12 PASS: a guest has no grant on the tables or the rule';
end $$;

reset role;
select 'l27_business_case_map: ALL PASS' as result;
