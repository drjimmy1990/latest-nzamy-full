-- Fixture: run the next files with prod's search_path.
-- On prod, supabase_admin has `auth` on its search_path, so pg_get_expr prints
-- auth.uid() as uid(). A migration's own verify must pass under it:
-- 20261227_10 was refused on prod on 2026-12-06 because its check expected
-- the qualified name (nothing was applied; the transaction rolled back).
-- Applies to every later psql session of this role (run.sh opens one per file).
alter role postgres set search_path = "$user", public, auth, extensions;
