-- Production's search_path for supabase_admin (read on the server 2026-12-01):
-- "$user", public, auth, extensions. With auth on the path, pg_policies.qual prints
-- auth.uid() as uid(); a verify that reads policy text must run under this path.
-- Every later psql session in the run picks it up (run.sh connects as postgres).
alter role postgres set search_path = "$user", public, auth, extensions;
