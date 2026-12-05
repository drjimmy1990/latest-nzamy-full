-- journal_gate_l26.test.sql — proves 20261226_20 (batch l26: the journal's
-- two-layer auto-approval gate, and q٤٢ — an item an admin returned to draft
-- is never approved again by the system).
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). The
-- migration runs TWICE (idempotent) under production's search_path, after a
-- prelude of synthetic rows (the one-time backfill's input); the _verify
-- block (extracted to a scratch file) runs before it (prints f f) and after
-- it (t t). From the repo root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations
--   sed -n '/^-- >>> verify:l26_journal_gate/,/^-- <<< verify:l26_journal_gate/p' $M/_verify.sql > /tmp/l26_gate_verify.sql
--   bash $R/run.sh $R/prelude_prod_search_path.sql \
--     $M/20261203_70_legislative_journal.sql $M/20261220_60_journal_media_links.sql \
--     $R/prelude_l26_journal_gate.sql \
--     /tmp/l26_gate_verify.sql \
--     $M/20261226_20_l26_journal_gate.sql $M/20261226_20_l26_journal_gate.sql \
--     /tmp/l26_gate_verify.sql \
--     $R/journal_gate_l26.test.sql
-- (/tmp/mig6.sql inside the container is the migration: T9 re-runs it.)
-- NEGATIVE CONTROL: the same chain without the two 20261226_20 files must
-- FAIL at T0 (the columns are missing).
-- Every assertion RAISES on failure.

-- T0 the columns, the checks, ONE foreign key after two runs, the guard trigger
do $$
begin
  if (select count(*) from pg_catalog.pg_attribute
       where attrelid = 'public.journal_entries'::regclass
         and attname in ('auto_review_state', 'auto_review_reason', 'auto_checked_at', 'returned_at', 'returned_by')
         and not attisdropped) <> 5 then
    raise exception 'T0 FAIL: the gate columns are missing (20261226_20 not applied)';
  end if;
  if (select count(*) from pg_catalog.pg_constraint
       where conrelid = 'public.journal_entries'::regclass
         and conname in ('journal_entries_auto_review_state_check', 'journal_entries_auto_review_reason_check',
                         'journal_entries_returned_stamp_check')) <> 3 then
    raise exception 'T0 FAIL: a check is missing';
  end if;
  if (select count(*) from pg_catalog.pg_constraint
       where conrelid = 'public.journal_entries'::regclass and contype = 'f'
         and conkey = array[(select attnum from pg_catalog.pg_attribute
                              where attrelid = 'public.journal_entries'::regclass and attname = 'returned_by')]::smallint[]) <> 1 then
    raise exception 'T0 FAIL: returned_by does not carry exactly one foreign key after two runs';
  end if;
  if not exists (select 1 from pg_catalog.pg_trigger
                  where tgrelid = 'public.journal_entries'::regclass and tgname = 'trg_journal_entries_returned_guard') then
    raise exception 'T0 FAIL: the returned guard trigger is missing';
  end if;
end $$;

-- T1 the backfill: returned_* from the audit trail (latest return), pending for the agent's December drafts
do $$
declare r record;
begin
  select * into r from public.journal_entries where id = '00000000-0000-0000-0000-0000000000e1';
  if r.returned_at is distinct from '2026-12-04 09:00+00'::timestamptz
     or r.returned_by is distinct from '00000000-0000-0000-0000-0000000000a2'::uuid then
    raise exception 'T1 FAIL: e1 (returned twice) should carry the latest return, got % / %', r.returned_at, r.returned_by;
  end if;
  select * into r from public.journal_entries where id = '00000000-0000-0000-0000-0000000000e2';
  if r.returned_at is distinct from '2026-12-05 10:00+00'::timestamptz or r.returned_by is not null then
    raise exception 'T1 FAIL: e2 (edit of an approved item, actor gone) got % / %', r.returned_at, r.returned_by;
  end if;
  if (select returned_at from public.journal_entries where id = '00000000-0000-0000-0000-0000000000e3') is not null then
    raise exception 'T1 FAIL: e3 (an edit of a draft, and a journal_issue row with its id) was marked returned';
  end if;
  if (select returned_at from public.journal_entries where id = '00000000-0000-0000-0000-0000000000e4') is distinct from '2026-12-06 12:00+00'::timestamptz then
    raise exception 'T1 FAIL: e4 (returned, then approved by an admin) lost its return';
  end if;
  if (select count(*) from public.journal_entries where returned_at is not null) <> 3 then
    raise exception 'T1 FAIL: % items marked returned, expected 3 (e1, e2, e4)', (select count(*) from public.journal_entries where returned_at is not null);
  end if;
  if (select array_agg(id order by id)::text from public.journal_entries where auto_review_state = 'pending')
     is distinct from '{00000000-0000-0000-0000-0000000000e1,00000000-0000-0000-0000-0000000000e2,00000000-0000-0000-0000-0000000000e3,00000000-0000-0000-0000-0000000000e5}' then
    raise exception 'T1 FAIL: pending set is %', (select array_agg(id order by id)::text from public.journal_entries where auto_review_state = 'pending');
  end if;
  if exists (select 1 from public.journal_entries
              where id in ('00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000e6',
                           '00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-0000000000e8')
                and (auto_review_state is not null or auto_review_reason is not null or auto_checked_at is not null)) then
    raise exception 'T1 FAIL: an approved / November / typed-in item got a gate state';
  end if;
end $$;

set role service_role;

-- T2 the system (approved_by null) cannot approve a returned draft (q٤٢)
do $$
declare ok boolean := false;
begin
  begin
    update public.journal_entries set status = 'approved', approved_by = null, approved_at = now(), auto_review_state = 'approved'
     where id = '00000000-0000-0000-0000-0000000000e1';
  exception when raise_exception then ok := true;
  end;
  if not ok then raise exception 'T2 FAIL: a system approval of a returned draft was accepted'; end if;
end $$;

-- T3 clearing the stamp in the same statement does not get round it; nor does clearing it alone
do $$
declare ok boolean := false;
begin
  begin
    update public.journal_entries set status = 'approved', approved_by = null, approved_at = now(), returned_at = null, returned_by = null
     where id = '00000000-0000-0000-0000-0000000000e2';
  exception when raise_exception then ok := true;
  end;
  if not ok then raise exception 'T3 FAIL: approve + clear returned_at in one statement was accepted'; end if;
  ok := false;
  begin
    update public.journal_entries set returned_at = null, returned_by = null where id = '00000000-0000-0000-0000-0000000000e2';
  exception when raise_exception then ok := true;
  end;
  if not ok then raise exception 'T3 FAIL: returned_at was cleared'; end if;
  -- a fresh return (the admin PATCH stamping again) is accepted
  update public.journal_entries set returned_at = '2026-12-10 09:00+00', returned_by = '00000000-0000-0000-0000-0000000000a1'
   where id = '00000000-0000-0000-0000-0000000000e2';
end $$;

-- T4 an admin's approval (approved_by set) of a returned draft is not affected
update public.journal_entries set status = 'approved', approved_by = '00000000-0000-0000-0000-0000000000a1', approved_at = now()
 where id = '00000000-0000-0000-0000-0000000000e1';
do $$
begin
  if (select status from public.journal_entries where id = '00000000-0000-0000-0000-0000000000e1') <> 'approved' then
    raise exception 'T4 FAIL: the admin approval of e1 did not land';
  end if;
end $$;

-- T5 the system approves a gated draft nobody returned (the sweep's write)
update public.journal_entries set status = 'approved', approved_by = null, approved_at = now(), auto_review_state = 'approved',
       auto_review_reason = 'ai_pass', auto_checked_at = now()
 where id = '00000000-0000-0000-0000-0000000000e5';
do $$
begin
  if (select status from public.journal_entries where id = '00000000-0000-0000-0000-0000000000e5') <> 'approved' then
    raise exception 'T5 FAIL: the system approval of a never-returned draft was refused';
  end if;
end $$;

-- T6 the checks: the state enum, the reason ≤ 300, returned_by only with returned_at
do $$
declare ok boolean;
begin
  ok := false;
  begin
    update public.journal_entries set auto_review_state = 'maybe' where id = '00000000-0000-0000-0000-0000000000e3';
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'T6 FAIL: auto_review_state ''maybe'' was accepted'; end if;
  ok := false;
  begin
    update public.journal_entries set auto_review_reason = repeat('س', 301) where id = '00000000-0000-0000-0000-0000000000e3';
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'T6 FAIL: a 301-character reason was accepted'; end if;
  update public.journal_entries set auto_review_state = 'held', auto_review_reason = repeat('س', 300) where id = '00000000-0000-0000-0000-0000000000e3';
  ok := false;
  begin
    update public.journal_entries set returned_by = '00000000-0000-0000-0000-0000000000a1' where id = '00000000-0000-0000-0000-0000000000e7';
  exception when check_violation then ok := true;
  end;
  if not ok then raise exception 'T6 FAIL: returned_by without returned_at was accepted'; end if;
end $$;

reset role;

-- T7 a deleted admin account: returned_by → null, the return itself stays
delete from auth.users where id = '00000000-0000-0000-0000-0000000000a2';
do $$
begin
  if (select returned_by from public.journal_entries where id = '00000000-0000-0000-0000-0000000000e1') is not null
     or (select returned_at from public.journal_entries where id = '00000000-0000-0000-0000-0000000000e1') is null then
    raise exception 'T7 FAIL: deleting the admin did not SET NULL returned_by, or lost returned_at';
  end if;
end $$;

-- T8 a visitor holds nothing on the entries; the guard is not callable by the API roles
do $$
declare p text;
begin
  foreach p in array array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] loop
    if has_table_privilege('anon', 'public.journal_entries', p) then
      raise exception 'T8 FAIL: anon holds % on journal_entries', p;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.journal_entry_returned_guard()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.journal_entry_returned_guard()', 'EXECUTE') then
    raise exception 'T8 FAIL: the guard function is executable by an API role';
  end if;
end $$;

-- T9 a re-run of the migration changes no row (the backfill is one-time: stamped rows are skipped)
create temp table l26_before as
  select id, status, approved_by, auto_review_state, auto_review_reason, auto_checked_at, returned_at, returned_by
    from public.journal_entries;
\i /tmp/mig6.sql
do $$
begin
  if exists (
    (select id, status, approved_by, auto_review_state, auto_review_reason, auto_checked_at, returned_at, returned_by
       from public.journal_entries
     except select * from l26_before)
    union all
    (select * from l26_before
     except select id, status, approved_by, auto_review_state, auto_review_reason, auto_checked_at, returned_at, returned_by
              from public.journal_entries)
  ) then
    raise exception 'T9 FAIL: re-running 20261226_20 changed a row';
  end if;
end $$;

select 'journal_gate_l26: all assertions passed' as result;
