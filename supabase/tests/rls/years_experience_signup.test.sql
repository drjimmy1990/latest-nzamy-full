-- years_experience_signup.test.sql — proves 20270106_10 (review note S2-a: the
-- band a lawyer picks at sign-up reaches lawyer_profiles.years_experience, and
-- «٧-١٥ سنة» is 10 — not 15, the value 20260614's LIKE cascade gave it, and
-- not 0, what the current handle_new_user leaves).
--
-- CHAIN (run.sh; the rules ask for postgres:15). The migration runs TWICE
-- (idempotent). From the repo root:
--   T=supabase/tests/rls; M=supabase/migrations; PG_IMAGE=postgres:15-alpine bash $T/run.sh \
--     $T/prelude_lawyer_profiles_live.sql \
--     $T/prelude_signup_metadata_live.sql \
--     $M/20260921_04_profiles_phone_e164_check.sql \
--     $M/20261016_10_lawyer_profiles_select_column_lock.sql \
--     $M/20261019_20_lawyer_practice_kind.sql \
--     $M/20270106_10_years_experience_from_signup.sql \
--     $M/20270106_10_years_experience_from_signup.sql \
--     $T/years_experience_signup.test.sql
-- The same chain as lawyer_practice_kind.test.sql (see its header for why each
-- link): 20260921_04 is the latest handle_new_user — its lawyer branch inserts
-- `lawyer_profiles (user_id, is_accepting_clients)` and nothing else — and
-- 20261019_20 is the other BEFORE INSERT fill on that table, kept in the chain
-- so the two triggers are proven to live side by side.
--
-- NEGATIVE CONTROL (must FAIL) — the chain without the two 20270106_10 files:
--   → "T1 FAIL: «٧-١٥ سنة» is stored as 0, expected 10" (today's live result).
--
-- Actors (all created through auth.users → handle_new_user unless noted):
--   e1..e5 the five Arabic bands · f1..f5 the five English labels (what an
--   English screen sent before L-34) · g1 no band · g2 blank · g3 unknown text
--   · g4 numeric string · g5 JSON number · g6 object · h1 explicit non-zero
--   insert · h2 an individual · h3 NULL metadata · h4 a definer that cannot
--   read auth.users · h5 the trigger disabled (control).
-- Every assertion RAISES on failure.
\set ON_ERROR_STOP on

-- ── fixtures as postgres: wire handle_new_user to auth.users as on live ─────
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- T1 the five canonical (Arabic) values of stableOptions.ts EXPERIENCE_OPTIONS
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000e1', 'e1@example.test', '{"user_type":"lawyer","experience_years":"أقل من سنة"}'::jsonb),
  ('00000000-0000-0000-0000-0000000000e2', 'e2@example.test', '{"user_type":"lawyer","experience_years":"١-٣ سنوات"}'::jsonb),
  ('00000000-0000-0000-0000-0000000000e3', 'e3@example.test', '{"user_type":"lawyer","experience_years":"٣-٧ سنوات"}'::jsonb),
  ('00000000-0000-0000-0000-0000000000e4', 'e4@example.test', '{"user_type":"lawyer","experience_years":"٧-١٥ سنة"}'::jsonb),
  ('00000000-0000-0000-0000-0000000000e5', 'e5@example.test', '{"user_type":"lawyer","experience_years":"أكثر من ١٥ سنة"}'::jsonb);
do $$
declare
  rec record;
  y   int;
begin
  -- the band of the review note first, so the negative control names it
  select years_experience into y from public.lawyer_profiles where user_id = '00000000-0000-0000-0000-0000000000e4';
  if y is distinct from 10 then
    raise exception 'T1 FAIL: «٧-١٥ سنة» is stored as %, expected 10', y;
  end if;
  for rec in
    select v.uid, v.band, v.want, lp.years_experience as got
      from (values ('00000000-0000-0000-0000-0000000000e1'::uuid, 'أقل من سنة', 1),
                   ('00000000-0000-0000-0000-0000000000e2'::uuid, '١-٣ سنوات', 2),
                   ('00000000-0000-0000-0000-0000000000e3'::uuid, '٣-٧ سنوات', 5),
                   ('00000000-0000-0000-0000-0000000000e5'::uuid, 'أكثر من ١٥ سنة', 15)) v(uid, band, want)
      left join public.lawyer_profiles lp on lp.user_id = v.uid
  loop
    if rec.got is null then raise exception 'T1 FAIL: handle_new_user built no lawyer row for «%»', rec.band; end if;
    if rec.got <> rec.want then
      raise exception 'T1 FAIL: «%» is stored as %, expected %', rec.band, rec.got, rec.want;
    end if;
  end loop;
  raise notice 'T1 PASS: the five Arabic bands are stored as 1 / 2 / 5 / 10 / 15 — «٧-١٥ سنة» is 10';
end $$;

-- T2 the English labels an English screen sent before L-34 (086661f2)
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000f1', 'f1@example.test', '{"user_type":"lawyer","experience_years":"Less than 1 year"}'::jsonb),
  ('00000000-0000-0000-0000-0000000000f2', 'f2@example.test', '{"user_type":"lawyer","experience_years":"1-3 years"}'::jsonb),
  ('00000000-0000-0000-0000-0000000000f3', 'f3@example.test', '{"user_type":"lawyer","experience_years":"3-7 years"}'::jsonb),
  ('00000000-0000-0000-0000-0000000000f4', 'f4@example.test', '{"user_type":"lawyer","experience_years":"7-15 years"}'::jsonb),
  ('00000000-0000-0000-0000-0000000000f5', 'f5@example.test', '{"user_type":"lawyer","experience_years":"15+ years"}'::jsonb);
do $$
declare rec record;
begin
  for rec in
    select v.uid, v.band, v.want, lp.years_experience as got
      from (values ('00000000-0000-0000-0000-0000000000f1'::uuid, 'Less than 1 year', 1),
                   ('00000000-0000-0000-0000-0000000000f2'::uuid, '1-3 years', 2),
                   ('00000000-0000-0000-0000-0000000000f3'::uuid, '3-7 years', 5),
                   ('00000000-0000-0000-0000-0000000000f4'::uuid, '7-15 years', 10),
                   ('00000000-0000-0000-0000-0000000000f5'::uuid, '15+ years', 15)) v(uid, band, want)
      left join public.lawyer_profiles lp on lp.user_id = v.uid
  loop
    if rec.got is distinct from rec.want then
      raise exception 'T2 FAIL: «%» is stored as %, expected %', rec.band, rec.got, rec.want;
    end if;
  end loop;
  raise notice 'T2 PASS: the five English labels map to the same numbers as their Arabic values';
end $$;

-- T3 round trip: one distinct number per band, each inside its own band
-- (every reader prints the number; none maps it back to a band)
do $$
declare
  rec  record;
  nums int[] := '{}';
begin
  for rec in
    select v.band, v.lo, v.hi, public.signup_experience_years(v.band) as n
      from (values ('أقل من سنة', 0, 1), ('١-٣ سنوات', 1, 3), ('٣-٧ سنوات', 3, 7),
                   ('٧-١٥ سنة', 7, 15), ('أكثر من ١٥ سنة', 15, 99)) v(band, lo, hi)
  loop
    if rec.n = any (nums) then
      raise exception 'T3 FAIL: «%» shares the number % with another band', rec.band, rec.n;
    end if;
    nums := nums || rec.n;
    -- «أقل من سنة» → 1 is the edge of its band: 0 means «not stated»
    -- (lawyerDirectory.ts), so it cannot be stored as 0.
    if rec.n < rec.lo or rec.n > rec.hi then
      raise exception 'T3 FAIL: «%» is stored as %, outside its band % - %', rec.band, rec.n, rec.lo, rec.hi;
    end if;
  end loop;
  if public.signup_experience_years('٧-١٥ سنة') = public.signup_experience_years('أكثر من ١٥ سنة') then
    raise exception 'T3 FAIL: «٧-١٥ سنة» and «أكثر من ١٥ سنة» store the same number';
  end if;
  raise notice 'T3 PASS: five bands, five distinct numbers, each inside its band';
end $$;

-- T4 anything else: absent / blank / unknown text → 0 (not stated); a plain
-- number of years (string or JSON number) is kept; an object is ignored
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000a1', 'g1@example.test', '{"user_type":"lawyer"}'::jsonb),
  ('00000000-0000-0000-0000-0000000000a2', 'g2@example.test', '{"user_type":"lawyer","experience_years":"  "}'::jsonb),
  ('00000000-0000-0000-0000-0000000000a3', 'g3@example.test', '{"user_type":"lawyer","experience_years":"عشر سنوات و15"}'::jsonb),
  ('00000000-0000-0000-0000-0000000000a4', 'g4@example.test', '{"user_type":"lawyer","experience_years":" 12 "}'::jsonb),
  ('00000000-0000-0000-0000-0000000000a5', 'g5@example.test', '{"user_type":"lawyer","experience_years":7}'::jsonb),
  ('00000000-0000-0000-0000-0000000000a6', 'g6@example.test', '{"user_type":"lawyer","experience_years":{"y":9}}'::jsonb);
do $$
declare rec record;
begin
  for rec in
    select v.uid, v.want, lp.years_experience as got
      from (values ('00000000-0000-0000-0000-0000000000a1'::uuid, 0),
                   ('00000000-0000-0000-0000-0000000000a2'::uuid, 0),
                   ('00000000-0000-0000-0000-0000000000a3'::uuid, 0),
                   ('00000000-0000-0000-0000-0000000000a4'::uuid, 12),
                   ('00000000-0000-0000-0000-0000000000a5'::uuid, 7),
                   ('00000000-0000-0000-0000-0000000000a6'::uuid, 0)) v(uid, want)
      left join public.lawyer_profiles lp on lp.user_id = v.uid
  loop
    if rec.got is distinct from rec.want then
      raise exception 'T4 FAIL: % is stored as %, expected %', rec.uid, rec.got, rec.want;
    end if;
  end loop;
  raise notice 'T4 PASS: absent / blank / unknown / object → 0; "12" and 7 are kept as numbers';
end $$;

-- T5 an explicit non-zero value wins; the fill runs as the definer (the
-- service role cannot read auth.users in this harness); the other fill
-- (20261019_20) still runs on the same insert
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c2', 'h1@example.test',
   '{"user_type":"individual","experience_years":"٧-١٥ سنة","practice_kind":"consultant"}'::jsonb),
  ('00000000-0000-0000-0000-0000000000c3', 'h2@example.test',
   '{"user_type":"individual","experience_years":"٣-٧ سنوات"}'::jsonb);
do $$
declare rec record;
begin
  if has_table_privilege('service_role', 'auth.users', 'SELECT') then
    raise exception 'T5 SETUP: service_role can read auth.users here — the definer half of this test would prove nothing';
  end if;
  execute 'set local role service_role';
  insert into public.lawyer_profiles (user_id, years_experience) values ('00000000-0000-0000-0000-0000000000c2', 4);
  insert into public.lawyer_profiles (user_id) values ('00000000-0000-0000-0000-0000000000c3');
  reset role;
  select years_experience, practice_kind into rec from public.lawyer_profiles where user_id = '00000000-0000-0000-0000-0000000000c2';
  if rec.years_experience <> 4 or rec.practice_kind <> 'consultant' then
    raise exception 'T5 FAIL: h1 is (%, %), expected (4, consultant)', rec.years_experience, rec.practice_kind;
  end if;
  select years_experience into rec from public.lawyer_profiles where user_id = '00000000-0000-0000-0000-0000000000c3';
  if rec.years_experience <> 5 then
    raise exception 'T5 FAIL: a service-role insert with no value got %, expected 5 from «٣-٧ سنوات»', rec.years_experience;
  end if;
  raise notice 'T5 PASS: an explicit 4 is kept; a service-role insert with none is filled (5) through the definer; practice_kind still filled';
end $$;

-- T6 a later UPDATE is never touched (BEFORE INSERT only): the lawyer's own
-- edit to 0 or to another number stays
do $$
declare y int;
begin
  update public.lawyer_profiles set years_experience = 0 where user_id = '00000000-0000-0000-0000-0000000000e4';
  select years_experience into y from public.lawyer_profiles where user_id = '00000000-0000-0000-0000-0000000000e4';
  if y <> 0 then raise exception 'T6 FAIL: an UPDATE to 0 was refilled to %', y; end if;
  update public.lawyer_profiles set years_experience = 9 where user_id = '00000000-0000-0000-0000-0000000000e4';
  select years_experience into y from public.lawyer_profiles where user_id = '00000000-0000-0000-0000-0000000000e4';
  if y <> 9 then raise exception 'T6 FAIL: an UPDATE to 9 reads %', y; end if;
  raise notice 'T6 PASS: the fill is insert-only; the lawyer''s later edits stand';
end $$;

-- T7 never raises: NULL metadata, scalar metadata, no auth.users row
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c4', 'h3@example.test', null),
  ('00000000-0000-0000-0000-0000000000c5', 'h3b@example.test', '"٧-١٥ سنة"'::jsonb);
do $$
declare rec record;
begin
  insert into public.lawyer_profiles (user_id) values ('00000000-0000-0000-0000-0000000000c4'), ('00000000-0000-0000-0000-0000000000c5');
  for rec in select user_id, years_experience from public.lawyer_profiles
              where user_id in ('00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-0000000000c5') loop
    if rec.years_experience <> 0 then
      raise exception 'T7 FAIL: % got %, expected 0', rec.user_id, rec.years_experience;
    end if;
  end loop;
  create table public.t7_scratch (user_id uuid, years_experience int not null default 0);
  create trigger t7_scratch_exp before insert on public.t7_scratch
    for each row execute function public.lawyer_profile_experience_from_signup();
  insert into public.t7_scratch (user_id) values ('00000000-0000-0000-0000-00000000ffff');
  if (select years_experience from public.t7_scratch) <> 0 then
    raise exception 'T7 FAIL: a row with no auth.users user was filled';
  end if;
  drop table public.t7_scratch;
  raise notice 'T7 PASS: NULL metadata, scalar metadata and a missing auth.users row leave 0, without an error';
end $$;

-- T8 never blocks a signup: a definer that cannot read auth.users (owner moved
-- to app_user for this block only) → WARNING, the row is kept with 0
alter function public.lawyer_profile_experience_from_signup() owner to app_user;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c6', 'h4@example.test', '{"user_type":"lawyer","experience_years":"٧-١٥ سنة"}'::jsonb);
alter function public.lawyer_profile_experience_from_signup() owner to postgres;
do $$
declare y int;
begin
  select years_experience into y from public.lawyer_profiles where user_id = '00000000-0000-0000-0000-0000000000c6';
  if y is null then raise exception 'T8 FAIL: the signup lost its lawyer row'; end if;
  if y <> 0 then raise exception 'T8 FAIL: an unreadable auth.users still filled %', y; end if;
  raise notice 'T8 PASS: a definer that cannot read auth.users logs a WARNING and the signup goes through with 0';
end $$;

-- T9 control: with the trigger disabled the same signup stores 0 — so T1 is
-- this trigger's doing, not handle_new_user's or a default's
alter table public.lawyer_profiles disable trigger trg_lawyer_profiles_experience_from_signup;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-0000000000c7', 'h5@example.test', '{"user_type":"lawyer","experience_years":"٧-١٥ سنة"}'::jsonb);
alter table public.lawyer_profiles enable trigger trg_lawyer_profiles_experience_from_signup;
do $$
declare y int;
begin
  select years_experience into y from public.lawyer_profiles where user_id = '00000000-0000-0000-0000-0000000000c7';
  if y <> 0 then raise exception 'T9 FAIL: without the trigger «٧-١٥ سنة» became % — something else fills it', y; end if;
  raise notice 'T9 PASS: control — without the trigger the band is stored as 0 (today''s live behaviour)';
end $$;

-- T10 catalog: trigger, definer, empty search_path, no API EXECUTE
do $$
declare
  r   text;
  fn  text;
  cfg text[];
begin
  if not exists (select 1 from pg_trigger t
                  where t.tgrelid = 'public.lawyer_profiles'::regclass
                    and t.tgname = 'trg_lawyer_profiles_experience_from_signup'
                    and not t.tgisinternal and t.tgenabled <> 'D'
                    and (t.tgtype & 31) = 7            -- ROW | BEFORE | INSERT only
                    and t.tgfoid = 'public.lawyer_profile_experience_from_signup()'::regprocedure) then
    raise exception 'T10 FAIL: trg_lawyer_profiles_experience_from_signup is missing, disabled, or not BEFORE INSERT FOR EACH ROW';
  end if;
  if not exists (select 1 from pg_trigger t
                  where t.tgrelid = 'public.lawyer_profiles'::regclass
                    and t.tgname = 'trg_lawyer_profiles_from_signup' and t.tgenabled <> 'D') then
    raise exception 'T10 FAIL: 20261019_20''s trg_lawyer_profiles_from_signup is gone';
  end if;
  select p.proconfig into cfg from pg_proc p where p.oid = 'public.lawyer_profile_experience_from_signup()'::regprocedure;
  if not (select prosecdef from pg_proc where oid = 'public.lawyer_profile_experience_from_signup()'::regprocedure)
     or cfg is null or not ('search_path=""' = any (cfg)) then
    raise exception 'T10 FAIL: lawyer_profile_experience_from_signup is not SECURITY DEFINER with search_path '''' (proconfig %)', cfg;
  end if;
  foreach fn in array array['public.lawyer_profile_experience_from_signup()', 'public.signup_experience_years(text)'] loop
    foreach r in array array['public', 'anon', 'authenticated'] loop
      if has_function_privilege(r, fn, 'EXECUTE') then
        raise exception 'T10 FAIL: % can EXECUTE %', r, fn;
      end if;
    end loop;
  end loop;
  raise notice 'T10 PASS: trigger BEFORE INSERT FOR EACH ROW beside 20261019_20''s; definer, search_path ''''; no API EXECUTE on either function';
end $$;
