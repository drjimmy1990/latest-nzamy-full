-- r30_admin_direct_writes.test.sql — proves 20270119_53 (release 30, M4): a
-- permission the super admin switches off (or a role never had) is not left open
-- by a direct database write.
--
-- Run on a database that carries the whole migration chain up to 20270119_53:
-- the 17 tables come from 12 different files.
-- NEGATIVE CONTROL (must FAIL at the first table): the same without 20270119_53.
-- Every assertion RAISES on failure. Synthetic users only.
\set ON_ERROR_STOP on

insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000ee00' || n)::uuid, 'ee' || n || '@r30.test' from generate_series(1, 4) n;
insert into public.profiles (id, user_type, display_name)
  select ('00000000-0000-0000-0000-0000000ee00' || n)::uuid, case when n <= 2 then 'admin' else 'lawyer' end, 'ee' || n from generate_series(1, 4) n
  on conflict (id) do update set user_type = excluded.user_type;
delete from public.platform_staff where user_id::text like '%ee00_';
insert into public.platform_staff (user_id, staff_role) values
  ('00000000-0000-0000-0000-0000000ee001', 'super_admin'), ('00000000-0000-0000-0000-0000000ee002', 'operations');
insert into public.lawyer_profiles (user_id) values ('00000000-0000-0000-0000-0000000ee003') on conflict do nothing;
insert into public.provider_profiles (user_id, sub_role) select '00000000-0000-0000-0000-0000000ee004', 'notary' on conflict do nothing;

insert into public.articles (slug, title) values ('r30', 'r30');
insert into public.blog_sections (code, ar_label) values ('r30', 'r30');
insert into public.broadcasts (title) values ('r30');
insert into public.community_reports (target_id, target_type, reason, reporter_user_id) values (gen_random_uuid(), 'post', 'spam', '00000000-0000-0000-0000-0000000ee003');
insert into public.contact_messages default values;
insert into public.entitlement_requests (user_id, kind) values ('00000000-0000-0000-0000-0000000ee003', 'plan');
insert into public.invitations (code) values ('r30');
insert into public.journal_entries (title, published_on) values ('r30 entry', '2026-11-20');
insert into public.journal_issues (period_month, title) values (date_trunc('month', current_date), 'r30 issue');
insert into public.journal_issue_entries (issue_id, entry_id) select i.id, e.id from public.journal_issues i, public.journal_entries e limit 1;
insert into public.library_issue_reports (description, law_slug, user_id) values ('r30 report', 'x', '00000000-0000-0000-0000-0000000ee003');
insert into public.feature_requests (user_id, title) values ('00000000-0000-0000-0000-0000000ee003', 'r30 feature request');
insert into public.support_tickets (subject, user_id) values ('r30', '00000000-0000-0000-0000-0000000ee003');
insert into public.cases (id, title, assigned_user_id) values ('r30-case', 'r30', '00000000-0000-0000-0000-0000000ee003');
insert into public.case_disbursements (case_id, invoice_issued_to, amount, category, description_ar, created_by)
  values ('r30-case', 'client', 10, 'copies', 'r30', '00000000-0000-0000-0000-0000000ee003');
insert into public.court_cost_notices (case_id, created_by) values ('r30-case', '00000000-0000-0000-0000-0000000ee003');

create temp table r30_t (t text, col text);
insert into r30_t values
  ('articles', 'title'), ('blog_sections', 'ar_label'), ('broadcasts', 'title'),
  ('community_reports', 'status'), ('contact_messages', 'id'), ('entitlement_requests', 'status'),
  ('invitations', 'status'), ('journal_entries', 'title'), ('journal_issues', 'title'),
  ('feature_requests', 'status'), ('journal_issue_entries', 'position'), ('library_issue_reports', 'status'), ('support_tickets', 'status'),
  ('lawyer_profiles', 'bio_ar'), ('provider_profiles', 'metadata'),
  ('case_disbursements', 'description_ar'), ('court_cost_notices', 'case_id');
grant select on r30_t to authenticated;

create or replace function pg_temp.as_user(n int, sql text) returns int language plpgsql as $$
declare c int; j text := jsonb_build_object('sub', '00000000-0000-0000-0000-0000000ee00' || n, 'role', 'authenticated', 'aal', 'aal2')::text;
begin
  perform set_config('request.jwt.claims', j, true);
  set local role authenticated;
  begin
    execute sql; get diagnostics c = row_count;
  exception when insufficient_privilege then c := -1;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return c;
end $$;

do $$
declare r record; ops int; sup int;
begin
  for r in select * from r30_t loop
    ops := pg_temp.as_user(2, format('update public.%I set %I = %I', r.t, r.col, r.col));
    if ops > 0 then raise exception 'W1 FAIL [%]: an operations session wrote % rows directly', r.t, ops; end if;
    sup := pg_temp.as_user(1, format('update public.%I set %I = %I', r.t, r.col, r.col));
    if r.t <> 'contact_messages' and sup < 1 then raise exception 'W2 FAIL [%]: the super admin''s direct write touched %', r.t, sup; end if;
  end loop;
end $$;

-- reads are as they were: an operations member still sees every one of these tables
-- (but the journal's three: one policy each, and no page reads them with a session)
do $$
declare r record; n int; c int;
begin
  for r in select * from r30_t where t not like 'journal%' loop
    perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000ee002","role":"authenticated","aal":"aal2"}', true);
    set local role authenticated;
    if r.t in ('lawyer_profiles', 'provider_profiles') then
      execute format('select count(user_id) from public.%I', r.t) into n;
    else
      execute format('select count(*) from public.%I', r.t) into n;
    end if;
    reset role;
    if n < 1 then raise exception 'W3 FAIL [%]: an operations member no longer reads it', r.t; end if;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  raise notice 'W1-W3 PASS on % tables', (select count(*) from r30_t);
end $$;

-- inserts and deletes of the tables an admin could fill directly
do $$
declare q text; n int;
begin
  foreach q in array array[
    'insert into public.invitations (code) values (''r30-x'')',
    'insert into public.broadcasts (title) values (''r30-x'')',
    'insert into public.articles (slug, title) values (''r30-x'', ''x'')',
    'insert into public.journal_entries (title, published_on) values (''r30 x entry'', current_date)',
    'insert into public.case_disbursements (case_id, invoice_issued_to, amount, category, description_ar) values (''r30-case'', ''client'', 5, ''copies'', ''x'')',
    'delete from public.invitations', 'delete from public.support_tickets', 'delete from public.articles', 'delete from public.broadcasts'
  ] loop
    n := pg_temp.as_user(2, q);
    if n > 0 then raise exception 'W4 FAIL: an operations session ran % (% rows)', q, n; end if;
  end loop;
  raise notice 'W4 PASS';
  -- the people whose own rows these are keep their own arms
  if pg_temp.as_user(3, 'update public.lawyer_profiles set bio_ar = ''mine''') <> 1 then raise exception 'W5 FAIL: a lawyer no longer edits his own profile'; end if;
  if pg_temp.as_user(3, 'update public.case_disbursements set description_ar = ''mine''') <> 1 then raise exception 'W5 FAIL: the assigned lawyer no longer edits his disbursement'; end if;
  if pg_temp.as_user(3, 'insert into public.case_disbursements (case_id, invoice_issued_to, amount, category, description_ar, created_by) values (''r30-case'', ''client'', 5, ''copies'', ''x'', ''00000000-0000-0000-0000-0000000ee003'')') <> 1 then raise exception 'W5 FAIL: the assigned lawyer no longer records a disbursement'; end if;
  if pg_temp.as_user(3, 'update public.court_cost_notices set case_id = case_id') <> 1 then raise exception 'W5 FAIL: the assigned lawyer no longer edits his notice'; end if;
  if pg_temp.as_user(3, 'insert into public.support_tickets (subject, user_id) values (''own'', ''00000000-0000-0000-0000-0000000ee003'')') <> 1 then raise exception 'W5 FAIL: a user no longer opens a ticket'; end if;
  raise notice 'W5 PASS';
end $$;
select 'ALL PASS r30 admin direct writes';
