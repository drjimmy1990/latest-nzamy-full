-- l27_accounts.test.sql — proves 20261228_20 (batch l27, owner replies of
-- 6 Dec 2026): the (requester_user_id, created_at) index behind the
-- service-request limit (q٦٦), and the one-time move of the team's typed-in
-- journal drafts into the automatic gate («صفر اعتماد يدوي من المالك») —
-- never a November draft, never one an admin returned, never the agent's.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). The
-- migration runs TWICE (idempotent) under production's search_path, after
-- l26's chain and its fixtures plus this batch's; the _verify block
-- (extracted to a scratch file) runs before it (prints f) and after it (t).
-- From the repo root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations
--   sed -n '/^-- >>> verify:l27_accounts/,/^-- <<< verify:l27_accounts/p' $M/_verify.sql > /tmp/l27_accounts_verify.sql
--   bash $R/run.sh $R/prelude_prod_search_path.sql \
--     $M/20261203_70_legislative_journal.sql $M/20261220_60_journal_media_links.sql \
--     $R/prelude_l26_journal_gate.sql $M/20261226_20_l26_journal_gate.sql \
--     $R/prelude_l27_accounts.sql \
--     /tmp/l27_accounts_verify.sql \
--     $M/20261228_20_l27_accounts.sql $M/20261228_20_l27_accounts.sql \
--     /tmp/l27_accounts_verify.sql \
--     $R/l27_accounts.test.sql
-- NEGATIVE CONTROL: the same chain without the two 20261228_20 files must
-- FAIL at T0 (no index) — and at T1 if T0 is skipped (f1 / f6 / e7 not pending).
-- Every assertion RAISES on failure.

-- T0 the index: two columns, in order, valid; and only one of it after two runs
do $$
begin
  if not exists (
       select 1
         from pg_catalog.pg_index i
         join pg_catalog.pg_class c on c.oid = i.indexrelid
        where i.indrelid = 'public.service_requests'::regclass
          and c.relname = 'idx_service_requests_requester_created'
          and i.indisvalid and i.indnatts = 2
          and pg_catalog.pg_get_indexdef(i.indexrelid) like '%(requester_user_id, created_at DESC)%') then
    raise exception 'T0 FAIL: idx_service_requests_requester_created (requester_user_id, created_at desc) is missing';
  end if;
  if (select count(*) from pg_catalog.pg_indexes
       where schemaname = 'public' and tablename = 'service_requests'
         and indexdef like '%(requester_user_id, created_at DESC)%') <> 1 then
    raise exception 'T0 FAIL: the composite index is not there exactly once';
  end if;
end $$;

-- T1 the backfill: exactly the typed-in December drafts no admin returned
do $$
declare
  pending_ids text;
begin
  select array_agg(id order by id)::text into pending_ids
    from public.journal_entries where source_key is null and auto_review_state = 'pending';
  if pending_ids is distinct from '{00000000-0000-0000-0000-0000000000e7,00000000-0000-0000-0000-0000000000f1,00000000-0000-0000-0000-0000000000f6}' then
    raise exception 'T1 FAIL: the typed-in pending set is %, expected e7, f1, f6', pending_ids;
  end if;
  -- returned (stamp), returned (audit mark only), returned («إعادة إلى مسودة» only), November, approved → no gate state
  if exists (select 1 from public.journal_entries
              where id in ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000f3',
                           '00000000-0000-0000-0000-0000000000f4', '00000000-0000-0000-0000-0000000000f5',
                           '00000000-0000-0000-0000-0000000000f8')
                and auto_review_state is not null) then
    raise exception 'T1 FAIL: a returned / November / approved typed-in item got a gate state';
  end if;
  -- the held one stays held, its reason kept
  if (select auto_review_state || '|' || auto_review_reason from public.journal_entries
       where id = '00000000-0000-0000-0000-0000000000f7') is distinct from 'held|l1:image_missing' then
    raise exception 'T1 FAIL: the held typed-in draft changed';
  end if;
  -- nothing was approved, no other column moved
  if exists (select 1 from public.journal_entries
              where id in ('00000000-0000-0000-0000-0000000000e7', '00000000-0000-0000-0000-0000000000f1',
                           '00000000-0000-0000-0000-0000000000f6')
                and (status <> 'draft' or approved_at is not null or approved_by is not null
                     or auto_review_reason is not null or auto_checked_at is not null or returned_at is not null)) then
    raise exception 'T1 FAIL: the backfill changed more than the gate state';
  end if;
  -- the agent's rows are exactly as 20261226_20 left them (e1, e2, e3, e5 pending; e6 November null)
  if (select array_agg(id order by id)::text from public.journal_entries
       where source_key is not null and auto_review_state = 'pending')
     is distinct from '{00000000-0000-0000-0000-0000000000e1,00000000-0000-0000-0000-0000000000e2,00000000-0000-0000-0000-0000000000e3,00000000-0000-0000-0000-0000000000e5}' then
    raise exception 'T1 FAIL: an agent row changed';
  end if;
  if (select auto_review_state from public.journal_entries where id = '00000000-0000-0000-0000-0000000000e6') is not null then
    raise exception 'T1 FAIL: the agent''s November draft got a gate state';
  end if;
end $$;

set role service_role;

-- T2 the returned typed-in draft stays out of the automatic path: the system
--    (approved_by null) may not approve it (q٤٢, 20261226_20's guard) …
do $$
declare ok boolean := false;
begin
  begin
    update public.journal_entries set status = 'approved', approved_by = null, approved_at = now(), auto_review_state = 'approved'
     where id = '00000000-0000-0000-0000-0000000000f2';
  exception when raise_exception then ok := true;
  end;
  if not ok then raise exception 'T2 FAIL: a system approval of a returned typed-in draft was accepted'; end if;
end $$;

-- T3 … while a backfilled one is approved by the system exactly as the sweep writes it
--    (guarded on the draft state and the gate state)
do $$
declare n int;
begin
  update public.journal_entries
     set status = 'approved', approved_by = null, approved_at = now(),
         auto_review_state = 'approved', auto_review_reason = 'ai_a:pass;ai_b:pass', auto_checked_at = now()
   where id = '00000000-0000-0000-0000-0000000000f1' and status = 'draft' and auto_review_state = 'pending' and returned_at is null;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'T3 FAIL: the sweep''s write did not approve the backfilled typed-in draft'; end if;
end $$;

reset role;

-- T4 the requests count reads the new index (seq scans off: the planner must use an index on requester_user_id)
do $$
declare plan text := '';
        line text;
begin
  set local enable_seqscan = off;
  set local enable_bitmapscan = off;
  for line in execute
    'explain select created_at from public.service_requests
      where requester_user_id = ''00000000-0000-0000-0000-0000000000c1''
        and created_at >= now() - interval ''1 day''
      order by created_at desc limit 20'
  loop
    plan := plan || line || E'\n';
  end loop;
  if plan not like '%idx_service_requests_requester_created%' then
    raise exception 'T4 FAIL: the count does not use idx_service_requests_requester_created:%', E'\n' || plan;
  end if;
end $$;

select 'l27_accounts: all assertions passed' as result;
