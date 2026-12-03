-- journal_auto_l23.test.sql — proves 20261223_20 (batch l23-journal, owner
-- 1-Dec §٢ ENH-17: the journal's automatic monthly publication with the
-- owner's 48-hour veto).
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). The
-- migration runs TWICE (idempotent) under production's search_path; the
-- _verify block (extracted to a scratch file) runs before it (prints f f)
-- and after it (t t). From the repo root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations
--   sed -n '/^-- >>> verify:l23_journal_auto/,/^-- <<< verify:l23_journal_auto/p' $M/_verify.sql > /tmp/l23_journal_verify.sql
--   bash $R/run.sh $R/prelude_prod_search_path.sql \
--     $M/20261203_70_legislative_journal.sql \
--     /tmp/l23_journal_verify.sql \
--     $M/20261223_20_l23_journal_auto_publish.sql $M/20261223_20_l23_journal_auto_publish.sql \
--     /tmp/l23_journal_verify.sql \
--     $R/journal_auto_l23.test.sql
-- (/tmp/mig4.sql inside the container is the migration: T10 re-runs it.)
-- NEGATIVE CONTROL: the same chain without the two 20261223_20 files must
-- FAIL at T0 (the columns are missing).
-- Every assertion RAISES on failure.

-- T0 the columns, the two checks and the guard trigger exist
do $$
begin
  if (select count(*) from pg_catalog.pg_attribute
       where attrelid = 'public.journal_issues'::regclass
         and attname in ('preview_sent_at', 'auto_publish_at', 'vetoed_at', 'vetoed_by') and not attisdropped) <> 4 then
    raise exception 'T0 FAIL: the automation columns are missing (20261223_20 not applied)';
  end if;
  if (select count(*) from pg_catalog.pg_constraint
       where conrelid = 'public.journal_issues'::regclass
         and conname in ('journal_issues_auto_publish_window_check', 'journal_issues_veto_stamp_check')) <> 2 then
    raise exception 'T0 FAIL: a check is missing';
  end if;
  if not exists (select 1 from pg_catalog.pg_trigger
                  where tgrelid = 'public.journal_issues'::regclass and tgname = 'trg_journal_issues_auto_approve_guard') then
    raise exception 'T0 FAIL: the approval guard trigger is missing';
  end if;
  -- the migration ran twice: still ONE foreign key on vetoed_by
  if (select count(*) from pg_catalog.pg_constraint
       where conrelid = 'public.journal_issues'::regclass and contype = 'f'
         and conkey = array[(select attnum from pg_catalog.pg_attribute
                              where attrelid = 'public.journal_issues'::regclass and attname = 'vetoed_by')]::smallint[]) <> 1 then
    raise exception 'T0 FAIL: vetoed_by does not carry exactly one foreign key after two runs';
  end if;
end $$;

-- fixtures: an admin account, and four December+ draft issues (with one entry each)
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000a1') on conflict do nothing;
insert into public.journal_issues (period_month, title) values
  ('2026-12-01', 'عدد ديسمبر'), ('2027-01-01', 'عدد يناير'), ('2027-02-01', 'عدد فبراير'), ('2027-03-01', 'عدد مارس')
on conflict (period_month) do nothing;

set role service_role;

-- T1 auto_publish_at needs a preview and at least 48 hours after it
do $$
declare ok boolean := false;
begin
  begin
    update public.journal_issues set preview_sent_at = now(), auto_publish_at = now() + interval '47 hours'
     where period_month = '2026-12-01';
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'T1 FAIL: an auto_publish_at 47 hours after the preview was accepted'; end if;
  ok := false;
  begin
    update public.journal_issues set auto_publish_at = now() + interval '3 days' where period_month = '2026-12-01';
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'T1 FAIL: an auto_publish_at without a preview was accepted'; end if;
end $$;

-- T2 the automation (approved_by null) cannot approve a draft that was never previewed
do $$
declare ok boolean := false;
begin
  begin
    update public.journal_issues set status = 'approved', approved_at = now(), approved_by = null
     where period_month = '2026-12-01';
  exception when raise_exception then ok := sqlerrm like '%previewed first%';
  end;
  if not ok then raise exception 'T2 FAIL: a never-previewed issue was approved without an admin'; end if;
end $$;

-- T3 previewed an hour ago, publish time 47 hours ahead: refused (the owner's 48 hours)
update public.journal_issues set preview_sent_at = now() - interval '1 hour', auto_publish_at = now() + interval '47 hours'
 where period_month = '2026-12-01';
do $$
declare ok boolean := false;
begin
  begin
    update public.journal_issues set status = 'approved', approved_at = now(), approved_by = null
     where period_month = '2026-12-01';
  exception when raise_exception then ok := sqlerrm like '%48-hour window%';
  end;
  if not ok then raise exception 'T3 FAIL: an issue was approved inside the 48-hour veto window'; end if;
  if (select status from public.journal_issues where period_month = '2026-12-01') <> 'draft' then
    raise exception 'T3 FAIL: the refused issue left the draft state';
  end if;
end $$;

-- T4 due but VETOED: refused; un-vetoed: approved by the automation
reset role;
update public.journal_issues
   set preview_sent_at = now() - interval '50 hours', auto_publish_at = now() - interval '1 hour',
       vetoed_at = now(), vetoed_by = '00000000-0000-0000-0000-0000000000a1'
 where period_month = '2027-01-01';
set role service_role;
do $$
declare ok boolean := false;
begin
  begin
    update public.journal_issues set status = 'approved', approved_at = now(), approved_by = null
     where period_month = '2027-01-01';
  exception when raise_exception then ok := sqlerrm like '%vetoed%';
  end;
  if not ok then raise exception 'T4 FAIL: a vetoed issue was approved by the automation'; end if;
  -- clearing the veto in the SAME statement as the approval does not get round it
  ok := false;
  begin
    update public.journal_issues set status = 'approved', approved_at = now(), approved_by = null, vetoed_at = null, vetoed_by = null
     where period_month = '2027-01-01';
  exception when raise_exception then ok := sqlerrm like '%vetoed%';
  end;
  if not ok then raise exception 'T4 FAIL: un-veto + approval in one statement passed the guard'; end if;
end $$;

-- T5 «إلغاء الإيقاف», then the automation approves it (previewed 50 h ago, time passed)
update public.journal_issues set vetoed_at = null, vetoed_by = null where period_month = '2027-01-01';
update public.journal_issues set status = 'approved', approved_at = now(), approved_by = null where period_month = '2027-01-01';
do $$
begin
  if not exists (select 1 from public.journal_issues
                  where period_month = '2027-01-01' and status = 'approved' and approved_by is null and approved_at is not null) then
    raise exception 'T5 FAIL: a due, previewed, un-vetoed issue was not approved by the automation';
  end if;
end $$;

-- T6 an ADMIN's approval needs no preview (the manual path is untouched)
update public.journal_issues set status = 'approved', approved_at = now(), approved_by = '00000000-0000-0000-0000-0000000000a1'
 where period_month = '2027-02-01';
do $$
begin
  if (select status from public.journal_issues where period_month = '2027-02-01') <> 'approved' then
    raise exception 'T6 FAIL: an admin could not approve an issue without a preview';
  end if;
end $$;

-- T7 vetoed_by never without vetoed_at
do $$
declare ok boolean := false;
begin
  begin
    update public.journal_issues set vetoed_by = '00000000-0000-0000-0000-0000000000a1', vetoed_at = null
     where period_month = '2027-03-01';
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'T7 FAIL: vetoed_by was stored without vetoed_at'; end if;
end $$;

-- T8 the send path after an automatic approval (approved → sending → sent) is not blocked
update public.journal_issues set status = 'sending', send_started_at = now() where period_month = '2027-01-01';
update public.journal_issues set status = 'sent', sent_at = now() where period_month = '2027-01-01';
reset role;

-- T9 deleting the admin account still works (approved_by / vetoed_by are ON DELETE SET NULL;
-- no check reads approved_by)
update public.journal_issues set vetoed_at = now(), vetoed_by = '00000000-0000-0000-0000-0000000000a1'
 where period_month = '2027-03-01';
delete from auth.users where id = '00000000-0000-0000-0000-0000000000a1';
do $$
begin
  if exists (select 1 from public.journal_issues where approved_by is not null or vetoed_by is not null) then
    raise exception 'T9 FAIL: the deleted admin is still referenced';
  end if;
  if (select vetoed_at from public.journal_issues where period_month = '2027-03-01') is null then
    raise exception 'T9 FAIL: the veto itself was lost with the account';
  end if;
end $$;

-- T10 a re-run of the migration changes no row
create temp table l23_before as
  select id, status, preview_sent_at, auto_publish_at, vetoed_at, vetoed_by, approved_by from public.journal_issues;
\i /tmp/mig4.sql
do $$
begin
  if exists (
    (select id, status, preview_sent_at, auto_publish_at, vetoed_at, vetoed_by, approved_by from public.journal_issues
     except select * from l23_before)
    union all
    (select * from l23_before
     except select id, status, preview_sent_at, auto_publish_at, vetoed_at, vetoed_by, approved_by from public.journal_issues)
  ) then
    raise exception 'T10 FAIL: re-running 20261223_20 changed a row';
  end if;
end $$;

-- T11 a visitor still holds nothing on the issues, and the guard is not callable by the API roles
do $$
declare p text;
begin
  foreach p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
    if has_table_privilege('anon', 'public.journal_issues', p) then
      raise exception 'T11 FAIL: anon holds % on journal_issues', p;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.journal_issue_auto_approve_guard()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.journal_issue_auto_approve_guard()', 'EXECUTE') then
    raise exception 'T11 FAIL: the guard function is executable by an API role';
  end if;
end $$;

select 'journal_auto_l23: all assertions passed' as result;
