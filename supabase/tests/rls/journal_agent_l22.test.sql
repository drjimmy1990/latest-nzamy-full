-- journal_agent_l22.test.sql — proves 20261222_10 (batch l22: the private
-- Storage bucket journal-media for the owner's agent uploads).
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). The
-- migration runs TWICE (idempotent) under production's search_path; the
-- _verify block (extracted to a scratch file) runs before it (must print f)
-- and after it (t). From the repo root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations
--   sed -n '/^-- >>> verify:l22_journal_agent/,/^-- <<< verify:l22_journal_agent/p' $M/_verify.sql > /tmp/l22_verify.sql
--   bash $R/run.sh $R/prelude_prod_search_path.sql $R/prelude_l22_storage_buckets.sql \
--     /tmp/l22_verify.sql \
--     $M/20261222_10_journal_agent_ingest.sql $M/20261222_10_journal_agent_ingest.sql \
--     /tmp/l22_verify.sql \
--     $R/journal_agent_l22.test.sql
-- NEGATIVE CONTROL: the same chain without the two migration files must FAIL
-- at T1 (the bucket is missing).
-- Every assertion RAISES on failure.

-- T1 the bucket exists, private, 2 MB, exactly the three image types
do $$
declare b record;
begin
  select * into b from storage.buckets where id = 'journal-media';
  if not found then raise exception 'T1 FAIL: the bucket journal-media is missing'; end if;
  if b.public is distinct from false then raise exception 'T1 FAIL: journal-media is public'; end if;
  if b.file_size_limit is distinct from 2097152 then raise exception 'T1 FAIL: limit %', b.file_size_limit; end if;
  if not (b.allowed_mime_types @> array['image/webp','image/png','image/jpeg']::text[]
          and array['image/webp','image/png','image/jpeg']::text[] @> b.allowed_mime_types) then
    raise exception 'T1 FAIL: mime types %', b.allowed_mime_types;
  end if;
end $$;

-- T2 one row only (the second run updated, never duplicated)
do $$
begin
  if (select count(*) from storage.buckets where id = 'journal-media') <> 1 then
    raise exception 'T2 FAIL: journal-media is not exactly one row';
  end if;
end $$;

-- T3 a bucket changed by hand (public, wrong limit / types) is put back by a
-- re-run: /tmp/mig4.sql is the migration (4th file of the chain above).
update storage.buckets set public = true, file_size_limit = 1, allowed_mime_types = array['image/gif'] where id = 'journal-media';
\i /tmp/mig4.sql
do $$
begin
  if not exists (select 1 from storage.buckets where id = 'journal-media' and public = false and file_size_limit = 2097152
                   and allowed_mime_types = array['image/webp','image/png','image/jpeg']::text[]) then
    raise exception 'T3 FAIL: a re-run did not restore the private 2 MB bucket';
  end if;
end $$;

select 'journal_agent_l22: all assertions passed' as result;
