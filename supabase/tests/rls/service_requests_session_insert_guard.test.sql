-- service_requests_session_insert_guard.test.sql — proves 20270109_10: a
-- signed-in session that inserts into public.service_requests straight through
-- PostgREST (/rest/v1/service_requests) gets no more than POST
-- /api/v1/service-requests would have stored for it. The route inserts with
-- the user's own session too, so every row shape the route writes must still
-- pass (P*), and the shapes only a hand-made insert can produce are refused
-- (N*). The service role and definer functions (trusted roles) are untouched.
--
-- CHAIN (run.sh, postgres:16-alpine; stubs.sql loads first by itself). The
-- l27_business_case_map chain (real firm / company / lawyer_clients /
-- consultations layers) without its own fixture and migration, then this
-- file's migration TWICE. From the repo root, in Git Bash:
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
--     $M/20270109_10_service_requests_session_insert_guard.sql \
--     $M/20270109_10_service_requests_session_insert_guard.sql \
--     $T/service_requests_session_insert_guard.test.sql
--
-- NEGATIVE CONTROL (must FAIL): the same chain without the two 20270109_10
-- lines → «N1 an unrelated lawyer put a request in firm F's list FAIL (got ok)».
--
-- People:
--   I  individual                 S  solo lawyer (a client card SC)
--   X  lawyer, unrelated          O  owner of firm F; L lawyer of F
--   C1 corporate, owner of B1     CM legal_manager of B1
--   C2 corporate, owner of B2     Z  owns firm F2 AND company B3
-- Every assertion RAISES on failure. Sessions run as role `authenticated`.
\set ON_ERROR_STOP 1

insert into auth.users values
  ('00000000-0000-0000-0000-0000000109a0'), ('00000000-0000-0000-0000-0000000109a1'),
  ('00000000-0000-0000-0000-0000000109a2'), ('00000000-0000-0000-0000-0000000109a3'),
  ('00000000-0000-0000-0000-0000000109a4'), ('00000000-0000-0000-0000-0000000109a5'),
  ('00000000-0000-0000-0000-0000000109a6'), ('00000000-0000-0000-0000-0000000109a7'),
  ('00000000-0000-0000-0000-0000000109a8');
insert into public.profiles (id, user_type, display_name, email) values
  ('00000000-0000-0000-0000-0000000109a0', 'individual', 'I',  'i@g109.test'),
  ('00000000-0000-0000-0000-0000000109a1', 'lawyer',     'S',  's@g109.test'),
  ('00000000-0000-0000-0000-0000000109a2', 'lawyer',     'X',  'x@g109.test'),
  ('00000000-0000-0000-0000-0000000109a3', 'firm',       'O',  'o@g109.test'),
  ('00000000-0000-0000-0000-0000000109a4', 'lawyer',     'L',  'l@g109.test'),
  ('00000000-0000-0000-0000-0000000109a5', 'corporate',  'C1', 'c1@g109.test'),
  ('00000000-0000-0000-0000-0000000109a6', 'corporate',  'CM', 'cm@g109.test'),
  ('00000000-0000-0000-0000-0000000109a7', 'corporate',  'C2', 'c2@g109.test'),
  ('00000000-0000-0000-0000-0000000109a8', 'firm',       'Z',  'z@g109.test');

insert into public.firm_profiles (id, owner_user_id, name_ar) values
  ('ffffffff-0000-0000-0000-0000000109f1', '00000000-0000-0000-0000-0000000109a3', 'مكتب F'),
  ('ffffffff-0000-0000-0000-0000000109f2', '00000000-0000-0000-0000-0000000109a8', 'مكتب F2');
insert into public.firm_members (firm_id, user_id, role, status, accepted_at) values
  ('ffffffff-0000-0000-0000-0000000109f1', '00000000-0000-0000-0000-0000000109a4', 'lawyer', 'active', now());
insert into public.business_profiles (id, owner_user_id, company_name_ar) values
  ('bbbbbbbb-0000-0000-0000-0000000109b1', '00000000-0000-0000-0000-0000000109a5', 'شركة أولى'),
  ('bbbbbbbb-0000-0000-0000-0000000109b2', '00000000-0000-0000-0000-0000000109a7', 'شركة ثانية'),
  ('bbbbbbbb-0000-0000-0000-0000000109b3', '00000000-0000-0000-0000-0000000109a8', 'شركة ثالثة');
-- the owners' rows come from 20260914's trigger
insert into public.business_members (business_id, user_id, role, status, accepted_at) values
  ('bbbbbbbb-0000-0000-0000-0000000109b1', '00000000-0000-0000-0000-0000000109a6', 'legal_manager', 'active', now());
insert into public.lawyer_clients (id, owner_user_id, name) values
  ('cccccccc-0000-0000-0000-0000000109c1', '00000000-0000-0000-0000-0000000109a1', 'موكّل S');

-- one insert as the current session: 'ok', or SQLSTATE + message
create or replace function pg_temp.ins(p_uid text, p_cols text, p_vals text) returns text
language plpgsql as $$
begin
  perform set_config('test.uid', p_uid, false);
  execute pg_catalog.format('insert into public.service_requests (%s) values (%s)', p_cols, p_vals);
  return 'ok';
exception when others then
  return sqlstate || ': ' || sqlerrm;
end $$;
-- a row the route would write must pass
create or replace function pg_temp.pass(p_label text, p_uid text, p_cols text, p_vals text) returns void
language plpgsql as $$
declare r text := pg_temp.ins(p_uid, p_cols, p_vals);
begin
  if r <> 'ok' then
    raise exception '% FAIL: refused a row the route writes (got %)', p_label, r;
  end if;
  raise notice '% PASS', p_label;
end $$;
-- a hand-made row must be refused BY THIS GUARD (not by RLS or another trigger)
create or replace function pg_temp.refuse(p_label text, p_uid text, p_cols text, p_vals text) returns void
language plpgsql as $$
declare r text := pg_temp.ins(p_uid, p_cols, p_vals);
begin
  if r not like '42501: service_requests session insert:%' then
    raise exception '% FAIL (got %)', p_label, r;
  end if;
  raise notice '% PASS', p_label;
end $$;
grant execute on function pg_temp.ins(text, text, text), pg_temp.pass(text, text, text, text),
  pg_temp.refuse(text, text, text, text) to authenticated;

set role authenticated;

-- ── P: every row shape the route writes (persistedPayment, createStatusFor,
--    resolveActiveEntityIds, the lawyer_clients read, aiContextAllowedForScope)
select pg_temp.pass('P1 an individual''s personal request with his AI summary', '00000000-0000-0000-0000-0000000109a0',
  'id, requester_user_id, title, type, receiver, status, payment, metadata',
  $q$'p1', '00000000-0000-0000-0000-0000000109a0', 'طلب', 'service', 'lawyer', 'pending_assignment',
     '{"amount": 0, "currency": "SAR", "status": "not_required", "provider": null}', '{"ai_context": {"summary": "ملخص"}}'$q$);
select pg_temp.pass('P2 a firm lawyer files in his firm''s name', '00000000-0000-0000-0000-0000000109a4',
  'id, requester_user_id, title, type, receiver, status, firm_id',
  $q$'p2', '00000000-0000-0000-0000-0000000109a4', 'طلب', 'service', 'lawyer', 'pending_assignment', 'ffffffff-0000-0000-0000-0000000109f1'$q$);
select pg_temp.pass('P3 the firm''s owner files in its name', '00000000-0000-0000-0000-0000000109a3',
  'id, requester_user_id, title, type, receiver, status, firm_id',
  $q$'p3', '00000000-0000-0000-0000-0000000109a3', 'طلب', 'service', 'lawyer', 'draft', 'ffffffff-0000-0000-0000-0000000109f1'$q$);
select pg_temp.pass('P4 a company legal manager files in its name', '00000000-0000-0000-0000-0000000109a6',
  'id, requester_user_id, title, type, receiver, status, business_id',
  $q$'p4', '00000000-0000-0000-0000-0000000109a6', 'طلب', 'service', 'lawyer', 'pending_assignment', 'bbbbbbbb-0000-0000-0000-0000000109b1'$q$);
select pg_temp.pass('P5 the company''s owner files in its name', '00000000-0000-0000-0000-0000000109a5',
  'id, requester_user_id, title, type, receiver, status, business_id',
  $q$'p5', '00000000-0000-0000-0000-0000000109a5', 'طلب', 'service', 'lawyer', 'in_review', 'bbbbbbbb-0000-0000-0000-0000000109b1'$q$);
select pg_temp.pass('P6 a lawyer files his own case, assigned to himself, on his own client card', '00000000-0000-0000-0000-0000000109a1',
  'id, requester_user_id, assigned_to, title, type, receiver, status, lawyer_client_id',
  $q$'p6', '00000000-0000-0000-0000-0000000109a1', '00000000-0000-0000-0000-0000000109a1', 'قضيتي', 'service', 'lawyer', 'assigned', 'cccccccc-0000-0000-0000-0000000109c1'$q$);
select pg_temp.pass('P7 a firm account files its own case to itself', '00000000-0000-0000-0000-0000000109a3',
  'id, requester_user_id, assigned_to, title, type, receiver, status',
  $q$'p7', '00000000-0000-0000-0000-0000000109a3', '00000000-0000-0000-0000-0000000109a3', 'قضيتي', 'service', 'lawyer', 'assigned'$q$);
select pg_temp.pass('P8 a consultation booking', '00000000-0000-0000-0000-0000000109a0',
  'id, requester_user_id, title, type, receiver, status, metadata',
  $q$'p8', '00000000-0000-0000-0000-0000000109a0', 'استشارة', 'consultation', 'lawyer', 'pending_assignment', '{"mode": "text"}'$q$);
select pg_temp.pass('P9 a paid request through the stub (route: pending + pending_payment)', '00000000-0000-0000-0000-0000000109a0',
  'id, requester_user_id, title, type, receiver, status, payment',
  $q$'p9', '00000000-0000-0000-0000-0000000109a0', 'طلب مدفوع', 'service', 'lawyer', 'pending_payment',
     '{"amount": 250, "currency": "SAR", "status": "pending", "provider": "stub"}'$q$);
select pg_temp.pass('P10 a free request with the column''s own default payment', '00000000-0000-0000-0000-0000000109a2',
  'id, requester_user_id, title, type, receiver, status',
  $q$'p10', '00000000-0000-0000-0000-0000000109a2', 'طلب', 'ai_draft', 'ai_workspace', 'pending_assignment'$q$);

-- ── N: what only a hand-made insert can produce
select pg_temp.refuse('N1 an unrelated lawyer put a request in firm F''s list', '00000000-0000-0000-0000-0000000109a2',
  'id, requester_user_id, title, type, receiver, status, firm_id',
  $q$'n1', '00000000-0000-0000-0000-0000000109a2', 'طلب', 'service', 'lawyer', 'pending_assignment', 'ffffffff-0000-0000-0000-0000000109f1'$q$);
select pg_temp.refuse('N2 an individual put a request in company B2''s list', '00000000-0000-0000-0000-0000000109a0',
  'id, requester_user_id, title, type, receiver, status, business_id',
  $q$'n2', '00000000-0000-0000-0000-0000000109a0', 'طلب', 'service', 'lawyer', 'pending_assignment', 'bbbbbbbb-0000-0000-0000-0000000109b2'$q$);
select pg_temp.refuse('N3 one company''s owner put a request in another company''s list', '00000000-0000-0000-0000-0000000109a7',
  'id, requester_user_id, title, type, receiver, status, business_id',
  $q$'n3', '00000000-0000-0000-0000-0000000109a7', 'طلب', 'service', 'lawyer', 'pending_assignment', 'bbbbbbbb-0000-0000-0000-0000000109b1'$q$);
select pg_temp.refuse('N4 one request shown to a firm and a company at once', '00000000-0000-0000-0000-0000000109a8',
  'id, requester_user_id, title, type, receiver, status, firm_id, business_id',
  $q$'n4', '00000000-0000-0000-0000-0000000109a8', 'طلب', 'service', 'lawyer', 'pending_assignment',
     'ffffffff-0000-0000-0000-0000000109f2', 'bbbbbbbb-0000-0000-0000-0000000109b3'$q$);
select pg_temp.refuse('N5 a request hung on another lawyer''s client card', '00000000-0000-0000-0000-0000000109a2',
  'id, requester_user_id, title, type, receiver, status, lawyer_client_id',
  $q$'n5', '00000000-0000-0000-0000-0000000109a2', 'طلب', 'service', 'lawyer', 'pending_assignment', 'cccccccc-0000-0000-0000-0000000109c1'$q$);
select pg_temp.refuse('N6 a request born completed', '00000000-0000-0000-0000-0000000109a0',
  'id, requester_user_id, title, type, receiver, status',
  $q$'n6', '00000000-0000-0000-0000-0000000109a0', 'طلب', 'service', 'lawyer', 'completed'$q$);
select pg_temp.refuse('N7 an individual''s request born assigned to himself', '00000000-0000-0000-0000-0000000109a0',
  'id, requester_user_id, assigned_to, title, type, receiver, status',
  $q$'n7', '00000000-0000-0000-0000-0000000109a0', '00000000-0000-0000-0000-0000000109a0', 'طلب', 'service', 'lawyer', 'assigned'$q$);
select pg_temp.refuse('N8 a lawyer''s request born assigned to nobody', '00000000-0000-0000-0000-0000000109a1',
  'id, requester_user_id, title, type, receiver, status',
  $q$'n8', '00000000-0000-0000-0000-0000000109a1', 'طلب', 'service', 'lawyer', 'assigned'$q$);
select pg_temp.refuse('N9 a lawyer''s team order born assigned to himself', '00000000-0000-0000-0000-0000000109a1',
  'id, requester_user_id, assigned_to, title, type, receiver, status',
  $q$'n9', '00000000-0000-0000-0000-0000000109a1', '00000000-0000-0000-0000-0000000109a1', 'طلب', 'ai_draft', 'ai_workspace', 'assigned'$q$);
select pg_temp.refuse('N10 a payment marked paid by its payer', '00000000-0000-0000-0000-0000000109a0',
  'id, requester_user_id, title, type, receiver, status, payment',
  $q$'n10', '00000000-0000-0000-0000-0000000109a0', 'طلب', 'service', 'lawyer', 'pending_payment',
     '{"amount": 250, "currency": "SAR", "status": "paid", "provider": "moyasar"}'$q$);
select pg_temp.refuse('N11 a free payment carrying a receipt key', '00000000-0000-0000-0000-0000000109a0',
  'id, requester_user_id, title, type, receiver, status, payment',
  $q$'n11', '00000000-0000-0000-0000-0000000109a0', 'طلب', 'service', 'lawyer', 'pending_assignment',
     '{"amount": 0, "status": "not_required", "paid_at": "2026-12-12T00:00:00Z"}'$q$);
select pg_temp.refuse('N12 a «free» payment with an amount', '00000000-0000-0000-0000-0000000109a0',
  'id, requester_user_id, title, type, receiver, status, payment',
  $q$'n12', '00000000-0000-0000-0000-0000000109a0', 'طلب', 'service', 'lawyer', 'pending_assignment',
     '{"amount": 5000, "currency": "SAR", "status": "not_required", "provider": null}'$q$);
select pg_temp.refuse('N13 a pending payment on a request not waiting for payment', '00000000-0000-0000-0000-0000000109a0',
  'id, requester_user_id, title, type, receiver, status, payment',
  $q$'n13', '00000000-0000-0000-0000-0000000109a0', 'طلب', 'service', 'lawyer', 'pending_assignment',
     '{"amount": 250, "currency": "SAR", "status": "pending", "provider": "stub"}'$q$);
select pg_temp.refuse('N14 a payment in another currency', '00000000-0000-0000-0000-0000000109a0',
  'id, requester_user_id, title, type, receiver, status, payment',
  $q$'n14', '00000000-0000-0000-0000-0000000109a0', 'طلب', 'service', 'lawyer', 'pending_payment',
     '{"amount": 250, "currency": "USD", "status": "pending", "provider": "stub"}'$q$);
select pg_temp.refuse('N15 an AI summary on a firm request', '00000000-0000-0000-0000-0000000109a4',
  'id, requester_user_id, title, type, receiver, status, firm_id, metadata',
  $q$'n15', '00000000-0000-0000-0000-0000000109a4', 'طلب', 'service', 'lawyer', 'pending_assignment',
     'ffffffff-0000-0000-0000-0000000109f1', '{"ai_context": {"summary": "ملخص"}}'$q$);
select pg_temp.refuse('N16 an AI summary on a company request', '00000000-0000-0000-0000-0000000109a6',
  'id, requester_user_id, title, type, receiver, status, business_id, metadata',
  $q$'n16', '00000000-0000-0000-0000-0000000109a6', 'طلب', 'service', 'lawyer', 'pending_assignment',
     'bbbbbbbb-0000-0000-0000-0000000109b1', '{"ai_context": {"summary": "ملخص"}}'$q$);
select pg_temp.refuse('N17 a request claiming another lawyer''s consultation', '00000000-0000-0000-0000-0000000109a2',
  'id, requester_user_id, title, type, receiver, status, source_consultation_id',
  $q$'n17', '00000000-0000-0000-0000-0000000109a2', 'طلب', 'service', 'lawyer', 'pending_assignment', 'p8'$q$);
select pg_temp.refuse('N18 a request born restricted', '00000000-0000-0000-0000-0000000109a0',
  'id, requester_user_id, title, type, receiver, status, is_restricted',
  $q$'n18', '00000000-0000-0000-0000-0000000109a0', 'طلب', 'service', 'lawyer', 'pending_assignment', true$q$);
select pg_temp.refuse('N19 a payment that is not an object', '00000000-0000-0000-0000-0000000109a0',
  'id, requester_user_id, title, type, receiver, status, payment',
  $q$'n19', '00000000-0000-0000-0000-0000000109a0', 'طلب', 'service', 'lawyer', 'pending_assignment', '"free"'$q$);

-- none of the refused rows was stored
reset role;
do $$
declare n int;
begin
  select count(*) into n from public.service_requests where id like 'n%';
  if n <> 0 then
    raise exception 'R1 FAIL: % refused row(s) were stored', n;
  end if;
  select count(*) into n from public.service_requests where id like 'p%';
  if n <> 10 then
    raise exception 'R2 FAIL: % of the 10 route rows were stored', n;
  end if;
  raise notice 'R PASS: 10 route rows stored, 0 refused rows';
end $$;

-- ── T: trusted roles (the service role, a definer function's owner) pass
--    whatever they write — the server routes make their own checks
set role service_role;
select set_config('test.uid', '', false);
insert into public.service_requests (id, requester_user_id, title, type, receiver, status, firm_id, payment, is_restricted)
values ('t1', '00000000-0000-0000-0000-0000000109a2', 'طلب', 'service', 'lawyer', 'completed',
        'ffffffff-0000-0000-0000-0000000109f1', '{"amount": 250, "status": "paid"}', true);
reset role;
insert into public.service_requests (id, requester_user_id, title, type, receiver, status, business_id)
values ('t2', '00000000-0000-0000-0000-0000000109a0', 'طلب', 'service', 'lawyer', 'assigned',
        'bbbbbbbb-0000-0000-0000-0000000109b2');
do $$ begin raise notice 'T PASS: the service role and postgres are not guarded'; end $$;

do $$ begin raise notice 'service_requests_session_insert_guard: ALL PASS'; end $$;
