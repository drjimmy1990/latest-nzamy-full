-- l21_partner_ops_role.test.sql — proves 20261220_30 (owner package v4.5,
-- file 01 «partner_ops», TC-16 / TC-17 at the database):
--   * platform_staff takes 'partner_ops' and still refuses anything else;
--   * public.staff_role() answers 'partner_ops' for such an admin;
--   * the session policies of the library issue reports and the legislative
--     journal leave partner_ops out (read and write), while a super_admin and
--     an operations admin keep exactly what they had; the reporter still reads
--     his own report.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first). 20261220_30 runs TWICE
-- (idempotent). From the repo root, in Git Bash:
--   T=supabase/tests/rls; M=supabase/migrations; bash $T/run.sh \
--     $T/prelude_admin_policies_live.sql \
--     $M/20261016_09_admin_policies_is_admin.sql \
--     $T/prelude_admin_audit_events_live.sql \
--     $M/20261019_30_platform_staff_roles.sql \
--     $M/20261203_70_legislative_journal.sql \
--     $T/prelude_l21_library_issue_reports.sql \
--     $M/20261220_30_partner_ops_role.sql \
--     $M/20261220_30_partner_ops_role.sql \
--     $T/l21_partner_ops_role.test.sql
-- NEGATIVE CONTROL: drop both 20261220_30 lines — T1 fails (the CHECK refuses
-- 'partner_ops'); keep them but remove the policy part of §3 and T3 fails
-- (partner_ops reads the report and the journal).
-- NEGATIVE CONTROL 2 (l21 fixer, money L1): a copy of 20261220_30 without the
-- «3b» block (invitations / broadcasts / entitlement requests) and without its
-- verify loop → "T3b FAIL: partner_ops reads 1 broadcast(s)".
-- Every assertion RAISES on failure.

-- T0 setup (as postgres): p1 is an admin with partner_ops, o1 an admin with
-- operations; a1 is the super_admin of the 20261019_30 backfill.
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000f1'), ('00000000-0000-0000-0000-0000000000f2');
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-0000000000f1', 'admin', 'شريك'),
  ('00000000-0000-0000-0000-0000000000f2', 'admin', 'عمليات');

-- T1 the CHECK: partner_ops yes, anything else no
do $$
begin
  insert into public.platform_staff (user_id, staff_role) values ('00000000-0000-0000-0000-0000000000f1', 'partner_ops');
  insert into public.platform_staff (user_id, staff_role) values ('00000000-0000-0000-0000-0000000000f2', 'operations');
  begin
    update public.platform_staff set staff_role = 'Partner_Ops' where user_id = '00000000-0000-0000-0000-0000000000f1';
    raise exception 'T1 FAIL: Partner_Ops was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.platform_staff set staff_role = 'owner' where user_id = '00000000-0000-0000-0000-0000000000f1';
    raise exception 'T1 FAIL: owner was accepted';
  exception when check_violation then null;
  end;
  if (select staff_role from public.platform_staff where user_id = '00000000-0000-0000-0000-0000000000a1') <> 'super_admin' then
    raise exception 'T1 FAIL: a1 is not the super_admin of the backfill';
  end if;
  raise notice 'T1 PASS: platform_staff takes partner_ops; Partner_Ops and owner are refused';
end $$;

-- journal rows to read (as postgres)
insert into public.journal_entries (id, title, published_on, status)
values ('00000000-0000-0000-0000-0000000e1001', 'مسودة خبر', '2026-12-01', 'draft');

-- T2 staff_role(): partner_ops for p1
set role authenticated;
do $$
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000000f1', true);
  if public.staff_role() is distinct from 'partner_ops' or public.is_super_admin() then
    raise exception 'T2 FAIL: p1 reads staff_role() = %', public.staff_role();
  end if;
  raise notice 'T2 PASS: staff_role() is partner_ops for p1, and he is not a super admin';
end $$;
reset role;

-- T3 partner_ops: no library issue report, no journal — read or write
set role authenticated;
do $$
declare
  n int;
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000000f1', true);
  select count(*) into n from public.library_issue_reports;
  if n <> 0 then raise exception 'T3 FAIL: partner_ops reads % issue report(s)', n; end if;
  update public.library_issue_reports set status = 'fixed';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'T3 FAIL: partner_ops changed % issue report(s)', n; end if;
  select count(*) into n from public.journal_entries;
  if n <> 0 then raise exception 'T3 FAIL: partner_ops reads % journal entr(ies)', n; end if;
  begin
    insert into public.journal_entries (title, published_on) values ('خبر من الشريك', '2026-12-01');
    raise exception 'T3 FAIL: partner_ops wrote a journal entry';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from public.journal_issues;
  if n <> 0 then raise exception 'T3 FAIL: partner_ops reads journal issues'; end if;
  raise notice 'T3 PASS: partner_ops reads and changes no issue report and no journal row';
end $$;
reset role;

-- T3b (l21 fixer, money L1) invitations / broadcasts: no admin read or write
-- for partner_ops; operations keeps both
set role authenticated;
do $$
declare
  n int;
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000000f1', true);
  select count(*) into n from public.broadcasts;
  if n <> 0 then raise exception 'T3b FAIL: partner_ops reads % broadcast(s)', n; end if;
  begin
    insert into public.broadcasts (title) values ('تعميم من الشريك');
    raise exception 'T3b FAIL: partner_ops wrote a broadcast';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from public.invitations;
  if n <> 0 then raise exception 'T3b FAIL: partner_ops reads % invitation(s) of others', n; end if;
  begin
    insert into public.invitations (inviter_id) values (auth.uid());
    raise exception 'T3b FAIL: partner_ops minted an invitation';
  exception when insufficient_privilege then null;
  end;

  perform set_config('test.uid', '00000000-0000-0000-0000-0000000000f2', true);
  select count(*) into n from public.broadcasts;
  if n <> 1 then raise exception 'T3b FAIL: operations reads % broadcast(s), expected 1', n; end if;
  select count(*) into n from public.invitations;
  if n <> 1 then raise exception 'T3b FAIL: operations reads % invitation(s), expected 1', n; end if;
  insert into public.broadcasts (title) values ('تعميم من العمليات');
  raise notice 'T3b PASS: partner_ops reads and writes no broadcast and no invitation; operations keeps both';
end $$;
reset role;

-- T4 every other admin keeps what he had; the reporter keeps his own report
set role authenticated;
do $$
declare
  n int;
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000000a1', true);
  select count(*) into n from public.library_issue_reports;
  if n <> 1 then raise exception 'T4 FAIL: the super_admin reads % report(s), expected 1', n; end if;
  select count(*) into n from public.journal_entries;
  if n <> 1 then raise exception 'T4 FAIL: the super_admin reads % journal entr(ies), expected 1', n; end if;
  insert into public.journal_entries (title, published_on) values ('خبر من المشرف', '2026-12-01');

  perform set_config('test.uid', '00000000-0000-0000-0000-0000000000f2', true);
  update public.library_issue_reports set status = 'reviewed';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'T4 FAIL: operations changed % report(s), expected 1', n; end if;
  select count(*) into n from public.journal_entries;
  if n <> 2 then raise exception 'T4 FAIL: operations reads % journal entr(ies), expected 2', n; end if;

  perform set_config('test.uid', '00000000-0000-0000-0000-0000000000c1', true);
  select count(*) into n from public.library_issue_reports;
  if n <> 1 then raise exception 'T4 FAIL: the reporter reads % of his report(s), expected 1', n; end if;
  select count(*) into n from public.journal_entries;
  if n <> 0 then raise exception 'T4 FAIL: a client reads journal rows'; end if;
  raise notice 'T4 PASS: super_admin and operations keep the reports and the journal; the reporter reads his own; a client reads no journal row';
end $$;
reset role;

-- T5 a demoted partner (no longer an admin) is nobody: staff_role() NULL
update public.profiles set user_type = 'lawyer' where id = '00000000-0000-0000-0000-0000000000f1';
set role authenticated;
do $$
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000000f1', true);
  if public.staff_role() is not null then raise exception 'T5 FAIL: a demoted partner keeps staff_role()'; end if;
  if (select count(*) from public.library_issue_reports) <> 0 then raise exception 'T5 FAIL: a demoted partner reads reports'; end if;
  raise notice 'T5 PASS: a demoted partner holds no staff role and reads nothing';
end $$;
reset role;

do $$ begin raise notice 'l21_partner_ops_role: ALL PASS'; end $$;
