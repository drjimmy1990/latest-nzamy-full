-- lawyer_verified_at_sync.test.sql — proves 20270102_20 (owner reply of 8 Dec
-- 2026, note 1 item 2): a verified lawyer with an empty profiles.verified_at
-- gets it stamped; nothing else changes — an earlier stamp is kept, a pending
-- lawyer stays empty, and the reverse case (stamped, lawyer row not verified)
-- is not cleared.
--
-- CHAIN (run.sh, postgres:16-alpine; stubs.sql loads first by itself). From
-- the worktree root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations
--   bash $R/run.sh $R/prelude_profiles_live_columns.sql $R/lawyer_verified_at_sync.fixture.sql \
--     $M/20270102_20_lawyer_verified_at_sync.sql $M/20270102_20_lawyer_verified_at_sync.sql \
--     $R/lawyer_verified_at_sync.test.sql
-- NEGATIVE CONTROL (must FAIL): the same chain without the two 20270102_20
-- lines → «V1 … FAIL: got null, want stamped».
-- Every assertion RAISES on failure. Synthetic users only.
\set ON_ERROR_STOP on

create or replace function pg_temp.expect(label text, got text, want text) returns void language plpgsql as $$
begin
  if got is distinct from want then
    raise exception '% FAIL: got %, want %', label, got, want;
  end if;
  raise notice '% PASS: %', label, got;
end $$;
create or replace function pg_temp.stamp(p_user uuid) returns text language sql as $$
  select case when p.verified_at is null then 'null'
              when p.verified_at = '2026-01-01 00:00:00+00'::timestamptz then 'kept'
              else 'stamped' end
    from public.profiles p where p.id = p_user;
$$;

select pg_temp.expect('V1 a verified lawyer with an empty verified_at: stamped', pg_temp.stamp('00000000-0000-0000-0000-0000000ee001'), 'stamped');
select pg_temp.expect('V2 a verified lawyer stamped before: kept', pg_temp.stamp('00000000-0000-0000-0000-0000000ee002'), 'kept');
select pg_temp.expect('V3 a pending lawyer: still empty', pg_temp.stamp('00000000-0000-0000-0000-0000000ee003'), 'null');
select pg_temp.expect('V4 stamped, lawyer row rejected: not cleared', pg_temp.stamp('00000000-0000-0000-0000-0000000ee004'), 'kept');
select pg_temp.expect('V5 an account with no lawyer row: untouched', pg_temp.stamp('00000000-0000-0000-0000-0000000ee005'), 'null');

do $$ begin raise notice 'lawyer_verified_at_sync: ALL PASS'; end $$;
