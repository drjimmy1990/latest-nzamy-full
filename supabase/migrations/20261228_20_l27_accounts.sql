-- =============================================================================
-- Migration: 20261228_20_l27_accounts.sql
-- =============================================================================
-- PURPOSE (batch l27; owner replies of 6 Dec 2026)
--   1. q٦٦ — the server's limit on service requests (3 per 15 minutes and 10
--      per Riyadh day per account) counts the account's own rows in
--      public.service_requests by (requester_user_id, created_at): an index on
--      exactly that pair, so the count stays an index range read
--      (src/lib/services/serviceRequestRateLimit.ts). Only a single-column
--      index on requester_user_id existed (20261026_65).
--   2. Journal, «صفر اعتماد يدوي من المالك» (section ٧ item 2): a draft typed
--      in by the team goes through the SAME automatic gate as the agent's
--      (Layer 1 rules + two model checks in the hourly sweep,
--      src/lib/journal/journalGateServer.ts), so it is approved and enters the
--      28th's automatic issue with no manual approval. From now on the admin
--      route writes auto_review_state = 'pending' on a staff draft dated
--      December 2026 on (src/app/api/v1/admin/journal/entries/route.ts); this
--      file moves the staff drafts already waiting to the same state.
--
-- WHAT IT CHANGES (idempotent)
--   INDEX idx_service_requests_requester_created
--         on public.service_requests (requester_user_id, created_at desc)
--   ONE-TIME BACKFILL of public.journal_entries
--         auto_review_state = 'pending' for every typed-in draft (source_key
--         null — the agent's own items were backfilled by 20261226_20) that:
--           * is a draft dated December 2026 on (November and before stay the
--             operator's, exactly as 20261226_20 left the agent's: the sweep
--             never reads them);
--           * was never gated (auto_review_state null);
--           * was never returned to draft by an admin — no returned_at stamp
--             AND no audit row that returned it («إعادة إلى مسودة», an edit of
--             an approved item, or an audit row marked returned_to_draft).
--             Such an entry is approved by an admin only (q٤٢); the sweep
--             would only hold it again and alert.
--         Each backfilled row's updated_at moves (its touch trigger); no other
--         column changes. Nothing is approved here: the sweep decides.
--   comment on journal_entries.auto_review_state (the new meaning of null).
--   No grant or policy changes.
--
-- PRECONDITIONS: 20261203_70 + 20261220_60 + 20261226_20 (the gate columns).
--
-- DEPLOY ORDER: either first. Without this file the code still marks NEW staff
--   drafts pending (the old ones stay as they are until it runs), and the
--   request limit still counts — on the single-column index.
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261228_20_l27_accounts.sql
--   Expect: NOTICE  l27_accounts verify: OK …  and a row with ok = t.
--
-- Docker: supabase/tests/rls/l27_accounts.test.sql (chain in its header).
--
-- UNDO (the backfilled drafts then wait for an admin again; nothing else):
--   begin;
--   drop index if exists public.idx_service_requests_requester_created;
--   update public.journal_entries set auto_review_state = null
--    where source_key is null and status = 'draft' and auto_review_state = 'pending';
--   commit;
-- =============================================================================

begin;
set local lock_timeout = '10s';

-- ── 0. preconditions ─────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.service_requests') is null then
    raise exception '20261228_20: public.service_requests is missing (20260518_client_workflow_backend_ready.sql)';
  end if;
  if to_regclass('public.journal_entries') is null then
    raise exception '20261228_20: run 20261203_70_legislative_journal.sql first';
  end if;
  if (select count(*) from pg_catalog.pg_attribute
       where attrelid = 'public.journal_entries'::regclass
         and attname in ('source_key', 'auto_review_state', 'returned_at') and not attisdropped) <> 3 then
    raise exception '20261228_20: run 20261220_60 and 20261226_20 first (journal_entries.source_key / auto_review_state / returned_at missing)';
  end if;
end $$;

-- ── 1. the request limit's index ─────────────────────────────────────────────
create index if not exists idx_service_requests_requester_created
  on public.service_requests (requester_user_id, created_at desc);

-- ── 2. the team's drafts join the automatic gate ─────────────────────────────
comment on column public.journal_entries.auto_review_state is
  '20261226_20 (owner 4-Dec, AI Multi-Filter Gate): pending (passed the rules, the model checks follow) | approved (both layers passed) | held (an admin decides); null = never gated. 20261228_20 (owner 6-Dec, no manual sign-off): a draft typed in by the team from December 2026 on starts pending too, and an edit of its text sets it pending again.';

update public.journal_entries e
   set auto_review_state = 'pending'
 where e.source_key is null
   and e.status = 'draft'
   and e.published_on >= date '2026-12-01'
   and e.auto_review_state is null
   and e.returned_at is null
   and not exists (
         select 1
           from public.admin_audit_events a
          where a.target_type = 'journal_entry'
            and a.target_id = e.id::text
            and (a.action = 'journal_entry_unapprove'
                 or (a.action = 'journal_entry_update'
                     and (a.metadata ->> 'returned_to_draft' = 'true'
                          or (a.before_state ->> 'status' = 'approved'
                              and a.after_state ->> 'status' = 'draft')))));

-- ── 3. self-check (catalog only; the empty path keeps it independent of the
--      server's search_path) ─────────────────────────────────────────────────
set local search_path = '';
do $verify$
declare
  missing text := '';
begin
  if not exists (
       select 1
         from pg_catalog.pg_index i
         join pg_catalog.pg_class c on c.oid = i.indexrelid
        where i.indrelid = 'public.service_requests'::regclass
          and c.relname = 'idx_service_requests_requester_created'
          and i.indisvalid
          and i.indnatts = 2
          and i.indkey[0] = (select attnum from pg_catalog.pg_attribute
                              where attrelid = 'public.service_requests'::regclass and attname = 'requester_user_id')
          and i.indkey[1] = (select attnum from pg_catalog.pg_attribute
                              where attrelid = 'public.service_requests'::regclass and attname = 'created_at')) then
    missing := missing || ' the index (requester_user_id, created_at) on service_requests is missing or invalid;';
  end if;
  if exists (select 1 from public.journal_entries
              where source_key is null and status = 'draft' and published_on >= date '2026-12-01'
                and auto_review_state is null and returned_at is null
                and not exists (select 1 from public.admin_audit_events a
                                 where a.target_type = 'journal_entry' and a.target_id = journal_entries.id::text
                                   and a.action in ('journal_entry_unapprove', 'journal_entry_update'))) then
    missing := missing || ' a typed-in December draft was left ungated;';
  end if;
  if has_table_privilege('anon', 'public.journal_entries', 'SELECT') then
    missing := missing || ' anon holds SELECT on journal_entries;';
  end if;
  if missing <> '' then
    raise exception 'l27_accounts verify:%', missing;
  end if;
  raise notice 'l27_accounts verify: OK — the (requester_user_id, created_at) index on service_requests; every typed-in December draft that no admin returned is in the gate';
end
$verify$;

commit;

-- The SQL editor hides NOTICEs — read this row: ok must be t.
select '20261228_20 l27 accounts (service-request limit index; typed-in journal drafts join the automatic gate)' as migration,
       exists (select 1 from pg_catalog.pg_class c
                where c.relname = 'idx_service_requests_requester_created'
                  and c.relnamespace = 'public'::regnamespace and c.relkind = 'i')
       and not exists (select 1 from public.journal_entries
                        where source_key is null and status = 'draft' and published_on >= date '2026-12-01'
                          and auto_review_state is null and returned_at is null
                          and not exists (select 1 from public.admin_audit_events a
                                           where a.target_type = 'journal_entry' and a.target_id = journal_entries.id::text
                                             and a.action in ('journal_entry_unapprove', 'journal_entry_update')))
       as ok;
