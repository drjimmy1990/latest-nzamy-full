-- thinking_spaces.test.sql — proves 20261227_10 (ENH-15 «مساحة التفكير الحر»,
--   owner q٦٢: one free-thinking space per lawyer, private; a firm account may
--   share it with its office, read-only — and members read it ONLY through the
--   server, which removes what they may not see. RLS here is owner-only.)
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself — it carries
-- auth.users, profiles, firm_profiles, firm_members and handle_updated_at,
-- everything this migration reads). The migration runs TWICE (idempotent).
-- From the repo root, in Git Bash:
--   T=supabase/tests/rls; M=supabase/migrations; bash $T/run.sh \
--     $M/20261227_10_enh15_thinking_spaces.sql \
--     $M/20261227_10_enh15_thinking_spaces.sql \
--     $T/thinking_spaces.test.sql
--
-- NEGATIVE CONTROLS (each must FAIL):
--   1. the chain without the two 20261227_10 lines
--      → «relation "public.thinking_spaces" does not exist».
--   2. add $T/thinking_spaces_no_guard.fixture.sql after the 20261227_10 lines
--      (the share guard is gone) → S10: «violates check constraint
--      "thinking_spaces_shared_has_firm"» — a firm with a shared member space
--      cannot be deleted.
--   3. add $T/thinking_spaces_no_leave_trigger.fixture.sql instead (the
--      firm_members trigger is gone) → S13: «a suspended member's space is
--      still shared with the firm».
--
-- People:
--   O  owner of firm F          A  lawyer, active in F (the space's owner)
--   B  lawyer, active in F      R  lawyer, REMOVED from F
--   G  owner of firm G2         X  lawyer, active in G2
--   S  solo lawyer (no firm)
--   H  owner of firm H3         Y  lawyer, active in H3 (H3 is deleted below)
-- Every assertion RAISES on failure. Runs as role `authenticated`.
\set ON_ERROR_STOP 1

insert into auth.users values
  ('00000000-0000-0000-0000-00000000e150'), ('00000000-0000-0000-0000-00000000e151'),
  ('00000000-0000-0000-0000-00000000e152'), ('00000000-0000-0000-0000-00000000e153'),
  ('00000000-0000-0000-0000-00000000e154'), ('00000000-0000-0000-0000-00000000e155'),
  ('00000000-0000-0000-0000-00000000e156'), ('00000000-0000-0000-0000-00000000e157'),
  ('00000000-0000-0000-0000-00000000e158');
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-00000000e150', 'firm',   'O'),
  ('00000000-0000-0000-0000-00000000e151', 'lawyer', 'A'),
  ('00000000-0000-0000-0000-00000000e152', 'lawyer', 'B'),
  ('00000000-0000-0000-0000-00000000e153', 'firm',   'G'),
  ('00000000-0000-0000-0000-00000000e154', 'lawyer', 'X'),
  ('00000000-0000-0000-0000-00000000e155', 'lawyer', 'S'),
  ('00000000-0000-0000-0000-00000000e156', 'lawyer', 'R'),
  ('00000000-0000-0000-0000-00000000e157', 'firm',   'H'),
  ('00000000-0000-0000-0000-00000000e158', 'lawyer', 'Y');
insert into public.firm_profiles (id, owner_user_id, name_ar) values
  ('ffffffff-0000-0000-0000-00000000e1f1', '00000000-0000-0000-0000-00000000e150', 'مكتب F'),
  ('ffffffff-0000-0000-0000-00000000e1f2', '00000000-0000-0000-0000-00000000e153', 'مكتب G2'),
  ('ffffffff-0000-0000-0000-00000000e1f3', '00000000-0000-0000-0000-00000000e157', 'مكتب H3');
insert into public.firm_members (firm_id, user_id, role, status) values
  ('ffffffff-0000-0000-0000-00000000e1f1', '00000000-0000-0000-0000-00000000e151', 'lawyer', 'active'),
  ('ffffffff-0000-0000-0000-00000000e1f1', '00000000-0000-0000-0000-00000000e152', 'lawyer', 'active'),
  ('ffffffff-0000-0000-0000-00000000e1f1', '00000000-0000-0000-0000-00000000e156', 'lawyer', 'removed'),
  ('ffffffff-0000-0000-0000-00000000e1f2', '00000000-0000-0000-0000-00000000e154', 'lawyer', 'active'),
  ('ffffffff-0000-0000-0000-00000000e1f3', '00000000-0000-0000-0000-00000000e158', 'lawyer', 'active');

-- a refused statement: RLS violation, a missing privilege or the share rule (all 42501)
create or replace function pg_temp.refused(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when insufficient_privilege then
  return true;
end $$;
-- a statement a CHECK constraint refuses (23514)
create or replace function pg_temp.checked(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when check_violation then
  return true;
end $$;
-- how many rows a statement touched (an RLS-hidden row is 0, not an error)
create or replace function pg_temp.touched(p_sql text) returns bigint language plpgsql as $$
declare n bigint;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return n;
end $$;
create or replace function pg_temp.as_user(p_uid text) returns void language sql as $$
  select set_config('test.uid', p_uid, false) is not null;
$$;
grant execute on function pg_temp.refused(text), pg_temp.checked(text), pg_temp.touched(text), pg_temp.as_user(text) to authenticated, anon;

set role authenticated;

-- ── S1 the owner creates his space and reads it ─────────────────────────────
select pg_temp.as_user('00000000-0000-0000-0000-00000000e151');
do $$
begin
  insert into public.thinking_spaces (owner_user_id, cards, links, updated_by) values
    ('00000000-0000-0000-0000-00000000e151', '[{"id":"n1","title":"فكرة","text":"","color":"gold","x":0,"y":0}]', '[]',
     '00000000-0000-0000-0000-00000000e151');
  if (select count(*) from public.thinking_spaces) <> 1 then raise exception 'S1 FAIL: the owner does not read his own space'; end if;
  if (select shared_with_firm from public.thinking_spaces) then raise exception 'S1 FAIL: a new space is shared'; end if;
end $$;

-- ── S2 he shares it with his own firm ───────────────────────────────────────
do $$
begin
  update public.thinking_spaces
     set firm_id = 'ffffffff-0000-0000-0000-00000000e1f1', shared_with_firm = true,
         updated_by = '00000000-0000-0000-0000-00000000e151'
   where owner_user_id = '00000000-0000-0000-0000-00000000e151';
  if not (select shared_with_firm from public.thinking_spaces where owner_user_id = '00000000-0000-0000-0000-00000000e151') then
    raise exception 'S2 FAIL: the owner could not share with his own firm';
  end if;
end $$;

-- ── S3 a colleague reads NOTHING directly, even though it is shared ─────────
select pg_temp.as_user('00000000-0000-0000-0000-00000000e152');
do $$
begin
  if (select count(*) from public.thinking_spaces) <> 0 then
    raise exception 'S3 FAIL: a colleague reads a shared space straight from the table';
  end if;
end $$;

-- ── S4 the colleague can neither write the owner's row nor pose as him ──────
do $$
begin
  if not pg_temp.refused($q$insert into public.thinking_spaces (owner_user_id, updated_by) values
       ('00000000-0000-0000-0000-00000000e151', '00000000-0000-0000-0000-00000000e152')$q$) then
    raise exception 'S4 FAIL: a colleague created a space in the owner''s name';
  end if;
  if not pg_temp.refused($q$insert into public.thinking_spaces (owner_user_id, updated_by) values
       ('00000000-0000-0000-0000-00000000e152', '00000000-0000-0000-0000-00000000e151')$q$) then
    raise exception 'S4 FAIL: a save stamped with someone else as updated_by';
  end if;
  if pg_temp.touched($q$update public.thinking_spaces set cards = '[]' where owner_user_id = '00000000-0000-0000-0000-00000000e151'$q$) <> 0 then
    raise exception 'S4 FAIL: a colleague edited the owner''s space';
  end if;
  if pg_temp.touched($q$delete from public.thinking_spaces where owner_user_id = '00000000-0000-0000-0000-00000000e151'$q$) <> 0 then
    raise exception 'S4 FAIL: a colleague deleted the owner''s space';
  end if;
end $$;

-- ── S5 the owner cannot share with a firm he is not in, nor give the row away ─
select pg_temp.as_user('00000000-0000-0000-0000-00000000e151');
do $$
begin
  if not pg_temp.refused($q$update public.thinking_spaces set firm_id = 'ffffffff-0000-0000-0000-00000000e1f2',
       updated_by = '00000000-0000-0000-0000-00000000e151' where owner_user_id = '00000000-0000-0000-0000-00000000e151'$q$) then
    raise exception 'S5 FAIL: the owner shared with a firm he is not a member of';
  end if;
  if not pg_temp.refused($q$update public.thinking_spaces set owner_user_id = '00000000-0000-0000-0000-00000000e152'
       where owner_user_id = '00000000-0000-0000-0000-00000000e151'$q$) then
    raise exception 'S5 FAIL: the owner handed his row to someone else';
  end if;
  if not pg_temp.checked($q$update public.thinking_spaces set cards = (select jsonb_agg(jsonb_build_object('id', 'c' || g)) from generate_series(1, 301) g),
       updated_by = '00000000-0000-0000-0000-00000000e151' where owner_user_id = '00000000-0000-0000-0000-00000000e151'$q$) then
    raise exception 'S5 FAIL: 301 cards were stored';
  end if;
end $$;

-- ── S6 the firm's owner shares his own space with his firm ──────────────────
select pg_temp.as_user('00000000-0000-0000-0000-00000000e150');
do $$
begin
  insert into public.thinking_spaces (owner_user_id, firm_id, shared_with_firm, updated_by) values
    ('00000000-0000-0000-0000-00000000e150', 'ffffffff-0000-0000-0000-00000000e1f1', true, '00000000-0000-0000-0000-00000000e150');
  if (select count(*) from public.thinking_spaces) <> 1 then raise exception 'S6 FAIL: the firm owner reads more or less than his own space'; end if;
end $$;

-- ── S7 a removed member cannot share with the firm he left ──────────────────
select pg_temp.as_user('00000000-0000-0000-0000-00000000e156');
do $$
begin
  if not pg_temp.refused($q$insert into public.thinking_spaces (owner_user_id, firm_id, shared_with_firm, updated_by) values
       ('00000000-0000-0000-0000-00000000e156', 'ffffffff-0000-0000-0000-00000000e1f1', true, '00000000-0000-0000-0000-00000000e156')$q$) then
    raise exception 'S7 FAIL: a removed member shared with his old firm';
  end if;
end $$;

-- ── S8 a solo lawyer has his own space and shares it with no one ────────────
select pg_temp.as_user('00000000-0000-0000-0000-00000000e155');
do $$
begin
  insert into public.thinking_spaces (owner_user_id, updated_by) values
    ('00000000-0000-0000-0000-00000000e155', '00000000-0000-0000-0000-00000000e155');
  if not pg_temp.refused($q$update public.thinking_spaces set firm_id = 'ffffffff-0000-0000-0000-00000000e1f1', shared_with_firm = true,
       updated_by = '00000000-0000-0000-0000-00000000e155' where owner_user_id = '00000000-0000-0000-0000-00000000e155'$q$) then
    raise exception 'S8 FAIL: a solo lawyer shared with a firm';
  end if;
  -- the policy's WITH CHECK refuses it first (42501); thinking_spaces_shared_has_firm is the layer under it
  if not pg_temp.refused($q$update public.thinking_spaces set shared_with_firm = true,
       updated_by = '00000000-0000-0000-0000-00000000e155' where owner_user_id = '00000000-0000-0000-0000-00000000e155'$q$) then
    raise exception 'S8 FAIL: shared with no firm at all';
  end if;
end $$;

-- ── S9 the owner leaves the firm: unshared, his save still goes through ─────
reset role;
update public.firm_members set status = 'removed'
 where user_id = '00000000-0000-0000-0000-00000000e151' and firm_id = 'ffffffff-0000-0000-0000-00000000e1f1';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000e151');
do $$
begin
  update public.thinking_spaces set cards = '[]', updated_by = '00000000-0000-0000-0000-00000000e151'
   where owner_user_id = '00000000-0000-0000-0000-00000000e151';
  if (select shared_with_firm from public.thinking_spaces where owner_user_id = '00000000-0000-0000-0000-00000000e151') then
    raise exception 'S9 FAIL: the space is still shared with a firm its owner left';
  end if;
  if not pg_temp.refused($q$update public.thinking_spaces set shared_with_firm = true,
       updated_by = '00000000-0000-0000-0000-00000000e151' where owner_user_id = '00000000-0000-0000-0000-00000000e151'$q$) then
    raise exception 'S9 FAIL: re-shared with a firm he left';
  end if;
end $$;

-- ── S10 a firm is deleted: its members' shared spaces survive, unshared ─────
select pg_temp.as_user('00000000-0000-0000-0000-00000000e158');
do $$
begin
  insert into public.thinking_spaces (owner_user_id, firm_id, shared_with_firm, updated_by) values
    ('00000000-0000-0000-0000-00000000e158', 'ffffffff-0000-0000-0000-00000000e1f3', true, '00000000-0000-0000-0000-00000000e158');
end $$;
reset role;
delete from public.firm_profiles where id = 'ffffffff-0000-0000-0000-00000000e1f3';
do $$
begin
  if (select firm_id is not null or shared_with_firm from public.thinking_spaces
       where owner_user_id = '00000000-0000-0000-0000-00000000e158') then
    raise exception 'S10 FAIL: a deleted firm left a space shared';
  end if;
end $$;
set role authenticated;

-- ── S11 a signed-out visitor touches nothing ────────────────────────────────
set role anon;
select pg_temp.as_user('');
do $$
begin
  if not pg_temp.refused('select count(*) from public.thinking_spaces') then
    raise exception 'S11 FAIL: anon reads thinking_spaces';
  end if;
  if not pg_temp.refused($q$select public.thinking_space_firm_ok('ffffffff-0000-0000-0000-00000000e1f1')$q$) then
    raise exception 'S11 FAIL: anon runs thinking_space_firm_ok';
  end if;
end $$;
set role authenticated;

-- ── S12 the owner deletes his space ─────────────────────────────────────────
select pg_temp.as_user('00000000-0000-0000-0000-00000000e151');
do $$
begin
  if pg_temp.touched($q$delete from public.thinking_spaces where owner_user_id = '00000000-0000-0000-0000-00000000e151'$q$) <> 1 then
    raise exception 'S12 FAIL: the owner could not delete his space';
  end if;
end $$;

-- ── S13 leaving the firm unshares at once; rejoining does NOT share again ───
-- (CP2 review: the share used to wait for the owner's next save, so a
--  re-invited member's space came back by itself, with what he wrote outside.)
select pg_temp.as_user('00000000-0000-0000-0000-00000000e152');
do $$
begin
  insert into public.thinking_spaces (owner_user_id, firm_id, shared_with_firm, updated_by) values
    ('00000000-0000-0000-0000-00000000e152', 'ffffffff-0000-0000-0000-00000000e1f1', true, '00000000-0000-0000-0000-00000000e152');
end $$;
reset role;
update public.firm_members set status = 'suspended'
 where user_id = '00000000-0000-0000-0000-00000000e152' and firm_id = 'ffffffff-0000-0000-0000-00000000e1f1';
do $$
begin
  if (select shared_with_firm from public.thinking_spaces where owner_user_id = '00000000-0000-0000-0000-00000000e152') then
    raise exception 'S13 FAIL: a suspended member''s space is still shared with the firm';
  end if;
end $$;
update public.firm_members set status = 'active'
 where user_id = '00000000-0000-0000-0000-00000000e152' and firm_id = 'ffffffff-0000-0000-0000-00000000e1f1';
do $$
begin
  if (select shared_with_firm from public.thinking_spaces where owner_user_id = '00000000-0000-0000-0000-00000000e152') then
    raise exception 'S13 FAIL: rejoining the firm shared the space again by itself';
  end if;
end $$;

-- ── S14 a membership row deleted: unshared ──────────────────────────────────
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000e154');
do $$
begin
  insert into public.thinking_spaces (owner_user_id, firm_id, shared_with_firm, updated_by) values
    ('00000000-0000-0000-0000-00000000e154', 'ffffffff-0000-0000-0000-00000000e1f2', true, '00000000-0000-0000-0000-00000000e154');
end $$;
reset role;
delete from public.firm_members
 where user_id = '00000000-0000-0000-0000-00000000e154' and firm_id = 'ffffffff-0000-0000-0000-00000000e1f2';
do $$
begin
  if (select shared_with_firm from public.thinking_spaces where owner_user_id = '00000000-0000-0000-0000-00000000e154') then
    raise exception 'S14 FAIL: a deleted membership left the space shared';
  end if;
end $$;

-- ── S15 a role change, or a status written again as active, keeps the share ─
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000e152');
do $$
begin
  update public.thinking_spaces set shared_with_firm = true, updated_by = '00000000-0000-0000-0000-00000000e152'
   where owner_user_id = '00000000-0000-0000-0000-00000000e152';
end $$;
reset role;
update public.firm_members set role = 'senior_lawyer'
 where user_id = '00000000-0000-0000-0000-00000000e152' and firm_id = 'ffffffff-0000-0000-0000-00000000e1f1';
update public.firm_members set status = 'active'
 where user_id = '00000000-0000-0000-0000-00000000e152' and firm_id = 'ffffffff-0000-0000-0000-00000000e1f1';
do $$
begin
  if not (select shared_with_firm from public.thinking_spaces where owner_user_id = '00000000-0000-0000-0000-00000000e152') then
    raise exception 'S15 FAIL: a role change (or active written again) unshared an active member''s space';
  end if;
end $$;

-- ── S16 the firm's owner keeps his share when a member row of his is removed ─
insert into public.firm_members (firm_id, user_id, role, status) values
  ('ffffffff-0000-0000-0000-00000000e1f1', '00000000-0000-0000-0000-00000000e150', 'managing_partner', 'active');
update public.firm_members set status = 'removed'
 where user_id = '00000000-0000-0000-0000-00000000e150' and firm_id = 'ffffffff-0000-0000-0000-00000000e1f1';
do $$
begin
  if not (select shared_with_firm from public.thinking_spaces where owner_user_id = '00000000-0000-0000-0000-00000000e150') then
    raise exception 'S16 FAIL: the firm''s owner lost his share although he still owns the firm';
  end if;
end $$;

select 'thinking_spaces: S1–S16 passed' as result;
