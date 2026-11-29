-- live29_delete_test_accounts.test.sql (batch l20, LIVE-29-04)
--
-- RUN (twice):
--   supabase/tests/rls/run.sh \
--     supabase/tests/rls/live29_delete_test_accounts.fixture.sql \
--     supabase/migrations/20261215_70_live29_delete_test_accounts.sql \
--     supabase/tests/rls/live29_delete_test_accounts.test.sql
--
-- run.sh applies the fixture (/tmp/mig1.sql), then the script once as a
-- DRY RUN (/tmp/mig2.sql — no variables), then this file, which re-runs the
-- script with psql variables. Negative controls first (each must refuse and
-- change nothing), then the real delete, then a re-run (a no-op).

\set ON_ERROR_STOP on

create or replace function pg_temp.l29_census() returns text language sql as $$
  select (select count(*) from auth.users)::text || '/' || (select count(*) from public.profiles)::text || '/'
      || (select count(*) from public.l29_case_notes)::text || '/' || (select count(*) from public.l29_note_tags)::text || '/'
      || (select count(*) from public.l29_shared_docs)::text || '/' || (select count(*) from public.payment_orders)::text || '/'
      || (select count(*) from public.receipts)::text || '/' || (select count(*) from public.firm_members)::text || '/'
      || (select count(*) from library.smart_folders)::text || '/' || (select count(*) from public.notifications)::text || '/'
      || (select count(*) from public.l29_threads)::text || '/' || (select count(*) from public.l29_reviews_nn)::text
$$;

-- 0. the dry run that run.sh made changed nothing
do $$ begin
  if pg_temp.l29_census() <> '11/11/3/3/2/2/2/2/1/2/4/0' then
    raise exception 'FAIL 0: the dry run changed something: %', pg_temp.l29_census();
  end if;
  raise notice 'PASS 0: the dry run (no variables) changed nothing';
end $$;
select set_config('test.census', pg_temp.l29_census(), false);

-- ── negative controls (each: refused, nothing changed) ──────────────────────
\set ON_ERROR_STOP off
\set confirm DELETE-6-TEST-ACCOUNTS-LIVE29
\set expected 6

-- N1: a staff row on one of the six
insert into public.platform_staff (user_id, role) values ('00000000-0000-4000-8000-000000000005', 'operations');
\i /tmp/mig2.sql
\set ON_ERROR_STOP on
do $$ begin
  if pg_temp.l29_census() <> current_setting('test.census') then raise exception 'FAIL N1: a staff account did not stop the delete'; end if;
  raise notice 'PASS N1: a staff account in the list → refused, nothing changed';
end $$;
delete from public.platform_staff where user_id = '00000000-0000-4000-8000-000000000005';

-- N2: a protected row (wallet transaction, CASCADE, NOT NULL) would be removed
\set ON_ERROR_STOP off
insert into public.wallet_transactions (user_id, amount) values ('00000000-0000-4000-8000-000000000006', 10);
\i /tmp/mig2.sql
\set ON_ERROR_STOP on
do $$ begin
  if pg_temp.l29_census() <> current_setting('test.census') or (select count(*) from public.wallet_transactions) <> 1 then
    raise exception 'FAIL N2: a protected NOT NULL row did not stop the delete';
  end if;
  raise notice 'PASS N2: a protected row that cannot be detached → ABORT, nothing changed';
end $$;
delete from public.wallet_transactions;

-- N3: firm-owner's firm has a member who is not one of the six
\set ON_ERROR_STOP off
insert into public.firm_members (firm_id, user_id, role, status)
  values ('00000000-0000-4000-8000-00000000f1f1', '00000000-0000-4000-8000-0000000000c1', 'lawyer', 'active');
\i /tmp/mig2.sql
\set ON_ERROR_STOP on
do $$ begin
  if (select count(*) from auth.users) <> 11 then raise exception 'FAIL N3: a kept member did not stop the delete'; end if;
  raise notice 'PASS N3: a firm with a kept member → refused, nothing changed';
end $$;
delete from public.firm_members where user_id = '00000000-0000-4000-8000-0000000000c1';

-- N4: a test account that is not registered as one
\set ON_ERROR_STOP off
delete from public.test_accounts where user_id = '00000000-0000-4000-8000-000000000003';
\i /tmp/mig2.sql
\set ON_ERROR_STOP on
do $$ begin
  if (select count(*) from auth.users) <> 11 then raise exception 'FAIL N4: an unregistered account was deleted'; end if;
  raise notice 'PASS N4: an account not registered as a test account → refused, nothing changed';
end $$;
insert into public.test_accounts (user_id) values ('00000000-0000-4000-8000-000000000003');

-- N7 (review M-1): a CASCADE row that also points at a kept account and whose
-- reference is NOT NULL — the cascade would delete the kept account's row → ABORT
\set ON_ERROR_STOP off
insert into public.l29_reviews_nn (author_id, subject_id)
  values ('00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-0000000000c1');
\i /tmp/mig2.sql
\set ON_ERROR_STOP on
do $$ begin
  if (select count(*) from auth.users) <> 11 or (select count(*) from public.l29_reviews_nn) <> 1 then
    raise exception 'FAIL N7: a NOT NULL cascade row shared with a kept account did not stop the delete';
  end if;
  raise notice 'PASS N7: a cascade row shared with a kept account (NOT NULL) → ABORT, nothing changed';
end $$;
delete from public.l29_reviews_nn;

-- N5: the confirm text is not exact
\set ON_ERROR_STOP off
\set confirm delete-6-test-accounts-live29
\i /tmp/mig2.sql
\set ON_ERROR_STOP on
do $$ begin
  if pg_temp.l29_census() <> current_setting('test.census') then raise exception 'FAIL N5: a wrong confirm text deleted'; end if;
  raise notice 'PASS N5: a wrong confirm text → nothing changed';
end $$;

-- N6: the wrong expected count
\set ON_ERROR_STOP off
\set confirm DELETE-6-TEST-ACCOUNTS-LIVE29
\set expected 5
\i /tmp/mig2.sql
\set ON_ERROR_STOP on
do $$ begin
  if pg_temp.l29_census() <> current_setting('test.census') then raise exception 'FAIL N6: a wrong expected count deleted'; end if;
  raise notice 'PASS N6: a wrong expected count → nothing changed';
end $$;

-- ── the real delete ──────────────────────────────────────────────────────────
\set expected 6
\i /tmp/mig2.sql
do $$ begin
  if exists (select 1 from auth.users where lower(email) in ('lawyer1@nezamy.sa','lawyer3@nezamy.sa','lawyer5@nezamy.sa','lawyer6@nezamy.sa','lawyer-solo@nezamy.sa','firm-owner@nezamy.sa')) then
    raise exception 'FAIL P1: one of the six is still there';
  end if;
  if (select count(*) from auth.users where email in ('admin@nezamy.sa','lawyer10@nezamy.sa','xlawyer1@nezamy.sa','kept-one@example.com','kept-two@example.com')) <> 5 then
    raise exception 'FAIL P2: a kept account was touched';
  end if;
  if (select count(*) from public.profiles) <> 5 then raise exception 'FAIL P2b: profiles %', (select count(*) from public.profiles); end if;
  -- the blocking test rows went, the kept account's stayed
  if (select array_agg(id order by id) from public.l29_case_notes) <> array[3] then raise exception 'FAIL P3: case notes'; end if;
  if (select array_agg(tag order by tag) from public.l29_note_tags) <> array['kept'] then raise exception 'FAIL P3b: note tags'; end if;
  -- the shared document stayed, detached from the deleted owner, its kept reviewer intact
  if (select count(*) from public.l29_shared_docs) <> 2
     or exists (select 1 from public.l29_shared_docs where owner_id = '00000000-0000-4000-8000-000000000005')
     or not exists (select 1 from public.l29_shared_docs where owner_id is null and reviewer_id = '00000000-0000-4000-8000-0000000000c1') then
    raise exception 'FAIL P4: the shared document';
  end if;
  -- money rows: all kept, the deleted account's reference cleared
  if (select count(*) from public.payment_orders) <> 2 or (select count(*) from public.receipts) <> 2 then
    raise exception 'FAIL P5: a protected row was removed';
  end if;
  if exists (select 1 from public.payment_orders where user_id = '00000000-0000-4000-8000-000000000003')
     or exists (select 1 from public.receipts where issued_to = '00000000-0000-4000-8000-000000000006')
     or not exists (select 1 from public.receipts where issued_to = '00000000-0000-4000-8000-0000000000c2') then
    raise exception 'FAIL P5b: protected references';
  end if;
  -- cascades: the test folder, the firm and its members, the test notification; the kept notification stays
  if (select count(*) from library.smart_folders) <> 0 or (select count(*) from public.firm_members) <> 0
     or (select count(*) from public.firm_profiles) <> 0 or (select count(*) from public.notifications) <> 1 then
    raise exception 'FAIL P6: cascades';
  end if;
  -- cascades with a kept account (review M-1): thread 1 (lawyer1 ↔ kept c1) and thread 4
  -- (kept c2 ↔ lawyer3) stay, detached from the deleted side; threads 2 and 3 cascade away
  if (select array_agg(id order by id) from public.l29_threads) is distinct from array[1, 4]
     or not exists (select 1 from public.l29_threads where id = 1 and lawyer_id is null and client_id = '00000000-0000-4000-8000-0000000000c1')
     or not exists (select 1 from public.l29_threads where id = 4 and lawyer_id = '00000000-0000-4000-8000-0000000000c2' and client_id is null) then
    raise exception 'FAIL P7: a cascade took a row shared with a kept account: %', (select array_agg(id order by id) from public.l29_threads);
  end if;
  raise notice 'PASS P7: cascade rows shared with a kept account are kept and detached; test-only rows cascade';
  raise notice 'PASS P: the six deleted; admin@, lawyer10@, the look-alike and the two kept accounts untouched; money rows kept and detached; blocking test rows deleted';
end $$;
select set_config('test.census', pg_temp.l29_census(), false);

-- ── re-run: nothing to do ────────────────────────────────────────────────────
\i /tmp/mig2.sql
do $$ begin
  if pg_temp.l29_census() <> current_setting('test.census') then raise exception 'FAIL R: the re-run changed something'; end if;
  raise notice 'PASS R: a re-run finds none of the six and changes nothing';
end $$;
\unset confirm
\unset expected
\i /tmp/mig2.sql
do $$ begin
  if pg_temp.l29_census() <> current_setting('test.census') then raise exception 'FAIL R2: the dry re-run changed something'; end if;
  raise notice 'PASS R2: the dry run after the delete changes nothing';
end $$;
