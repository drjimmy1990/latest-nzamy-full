-- =============================================================================
-- Migration: 20261222_10_journal_agent_ingest.sql
-- =============================================================================
-- PURPOSE (batch l22, owner 2026-12-01)
--   The owner's agent uploads the month's «المجلة التشريعية» news and pictures
--   through /api/v1/integrations/journal/* as DRAFTS. Pictures added after the
--   build cannot live in public/ (Next serves only files present at build
--   time), so they go to a Storage bucket:
--     journal-media — PRIVATE, 2 MB per file, image/webp, image/png, image/jpeg.
--   Only the service role (the API routes) reads and writes it; no policy is
--   created, so no session (anon / authenticated) can list or fetch it. The
--   route /journal/<YYYY-MM>/<file> serves the pictures by name.
--
--   Nothing else changes: the feature switch journal_agent_ingest lives in
--   platform_settings.feature_flags (default ON when absent — no row needed),
--   and the entries go into the existing journal tables (20261203_70 +
--   20261220_60).
--
-- RULES: idempotent (safe to run any number of times); one transaction; the
-- self-check RAISES when storage.buckets exists but the bucket is missing or
-- not exactly private / 2 MB / the three types.
--
-- HOW TO RUN — BEFORE the deploy (the code answers 503 not_configured on an
-- upload until the bucket exists, so either order is safe):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261222_10_journal_agent_ingest.sql
--   Expect: NOTICE  l22_journal_agent verify: OK …  and a row with ok = t.
--
-- Docker: supabase/tests/rls/journal_agent_l22.test.sql (chain in its header).
--
-- UNDO (only while the bucket holds no picture the site still shows):
--   delete from storage.buckets where id = 'journal-media';
-- =============================================================================

begin;
set local lock_timeout = '10s';

-- ── 1. the bucket (private, 2 MB, webp / png / jpeg) ─────────────────────────
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice '20261222_10: storage.buckets not found — this database has no Storage; nothing to create';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('journal-media', 'journal-media', false, 2097152, array['image/webp', 'image/png', 'image/jpeg'])
  on conflict (id) do update
    set public = false,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;
end $$;

-- ── 2. self-check (reads no policy or expression text; the empty path keeps
--      it independent of the server's search_path all the same) ─────────────
set local search_path = '';
do $verify$
declare
  b record;
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'l22_journal_agent verify: OK — no Storage schema here (a test database); nothing to check';
    return;
  end if;
  select id, public, file_size_limit, allowed_mime_types into b
    from storage.buckets where id = 'journal-media';
  if not found then
    raise exception 'l22_journal_agent verify: the bucket journal-media is missing';
  end if;
  if b.public is distinct from false then
    raise exception 'l22_journal_agent verify: the bucket journal-media must be private';
  end if;
  if b.file_size_limit is distinct from 2097152 then
    raise exception 'l22_journal_agent verify: journal-media file_size_limit is %, expected 2097152', b.file_size_limit;
  end if;
  if b.allowed_mime_types is null
     or not (b.allowed_mime_types @> array['image/webp', 'image/png', 'image/jpeg']::text[]
             and array['image/webp', 'image/png', 'image/jpeg']::text[] @> b.allowed_mime_types) then
    raise exception 'l22_journal_agent verify: journal-media must allow exactly image/webp, image/png, image/jpeg';
  end if;
  raise notice 'l22_journal_agent verify: OK — private bucket journal-media (2 MB, webp / png / jpeg)';
end
$verify$;

commit;

-- The SQL editor hides NOTICEs — read this row: ok = t (null = no Storage in this database).
-- (query_to_xml runs the check only when storage.buckets exists, so the file also runs on plain Postgres.)
select '20261222_10 journal agent: private bucket journal-media (l22)' as migration,
       case when to_regclass('storage.buckets') is null then null else
         (xpath('/row/ok/text()', query_to_xml(
            $q$select exists (select 1 from storage.buckets
                              where id = 'journal-media' and public = false and file_size_limit = 2097152
                                and allowed_mime_types @> array['image/webp', 'image/png', 'image/jpeg']::text[]
                                and array['image/webp', 'image/png', 'image/jpeg']::text[] @> allowed_mime_types) as ok$q$,
            false, true, '')))[1]::text = 'true'
       end as ok;
