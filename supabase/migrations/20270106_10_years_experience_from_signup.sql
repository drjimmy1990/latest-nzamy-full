-- =============================================================================
-- Migration: 20270106_10_years_experience_from_signup.sql
--            (review note S2-a; verify id: years_experience_from_signup)
-- =============================================================================
-- PURPOSE
--   A lawyer picks his years of experience at sign-up as a band
--   (src/app/register/provider/stableOptions.ts, EXPERIENCE_OPTIONS; the value
--   sent in the auth metadata `experience_years` is the Arabic text in both
--   languages since L-34, the English label before it). The band is meant to
--   land in lawyer_profiles.years_experience as one number.
--
--   What the code did:
--   * 20260614_auto_create_role_profiles.sql:66-75 parsed it with a LIKE
--     cascade that tests '%١٥%' FIRST — «٧-١٥ سنة» contains ١٥, so it became
--     15, the number of «أكثر من ١٥ سنة» (the 7-15 branch below it was never
--     reached; the same for "7-15 years").
--   * 20260616 and every later handle_new_user (the latest is 20260921_04)
--     insert `lawyer_profiles (user_id, is_accepting_clients)` only. Since
--     then NOTHING reads `experience_years`: every band is stored as 0 («not
--     stated» everywhere it is read) and the choice survives only in
--     auth.users.raw_user_meta_data.
--
--   This file:
--   1. public.signup_experience_years(text) → integer — the one mapping, an
--      exact match (no LIKE), trimmed:
--        «أقل من سنة» / "Less than 1 year"   → 1
--        «١-٣ سنوات» / "1-3 years"           → 2
--        «٣-٧ سنوات» / "3-7 years"           → 5
--        «٧-١٥ سنة» / "7-15 years"           → 10
--        «أكثر من ١٥ سنة» / "15+ years"      → 15
--      a plain number of years (1-2 ASCII digits) → that number; anything
--      else → 0 (not stated). The numbers are 20260614's own convention (one
--      number inside each band); only «٧-١٥ سنة» was wrong. No reader maps a
--      number back to a band — the dashboard, the public profile, the
--      directory and the edit form all print the number — so the round trip
--      is: five distinct numbers, each inside its own band. 10 is; 15 was
--      not (it is the next band's number). «أقل من سنة» → 1 is the edge of its
--      band: 0 is «not stated» (src/lib/services/lawyerDirectory.ts), so it
--      cannot be stored as 0.
--   2. public.lawyer_profile_experience_from_signup() — SECURITY DEFINER,
--      search_path '' — and the BEFORE INSERT trigger
--      trg_lawyer_profiles_experience_from_signup. On a new lawyer_profiles
--      row whose years_experience is 0 it reads auth.users.raw_user_meta_data
--      ->> 'experience_years' for NEW.user_id and stores the number above when
--      it is > 0. An explicit non-zero value is kept. INSERT only: the
--      lawyer's later edits are never touched. Wrapped so it can never raise
--      and block a signup (a failure is a WARNING; the row keeps 0) — the
--      same shape as 20261019_20's trg_lawyer_profiles_from_signup, which it
--      sits beside and does not touch.
--   3. EXECUTE on both functions revoked from PUBLIC, anon, authenticated.
--   4. Raising verify (mapping, trigger, definer, grants).
--
-- WHAT IT DOES NOT DO
--   * It does not re-create handle_new_user (no carry-forward of its body).
--   * It changes NO existing row. Lawyers who signed up since 20260616 hold 0;
--     their band is still in their auth metadata. The block at the end
--     («OPTIONAL DATA FIX») fills them from it — commented out, OFF by
--     default; see the report of S2-a before running it.
--
-- ORDER: after 20261019_20 (only so the two fills are verified together; the
--   trigger itself needs only lawyer_profiles.years_experience and
--   auth.users.raw_user_meta_data). Any time relative to the deploy: no code
--   changes with it.
-- SAFE TO RE-RUN: yes (create or replace / drop trigger if exists).
-- RUN: docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
--        < supabase/migrations/20270106_10_years_experience_from_signup.sql
--   Expect: NOTICE  20270106_10 verify: OK …
-- DOCKER: supabase/tests/rls/years_experience_signup.test.sql (its header has
--   the chain and the negative control).
-- ROLLBACK
--   drop trigger if exists trg_lawyer_profiles_experience_from_signup on public.lawyer_profiles;
--   drop function if exists public.lawyer_profile_experience_from_signup();
--   drop function if exists public.signup_experience_years(text);
-- =============================================================================

SET search_path = public, extensions;

begin;

-- ── 0. Prerequisites ─────────────────────────────────────────────────────────
do $pre$
begin
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = to_regclass('public.lawyer_profiles')
                    and attname = 'years_experience' and not attisdropped
                    and atttypid = 'integer'::regtype) then
    raise exception '20270106_10: public.lawyer_profiles.years_experience (integer) is missing';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = to_regclass('auth.users')
                    and attname = 'raw_user_meta_data' and not attisdropped) then
    raise exception '20270106_10: auth.users.raw_user_meta_data is missing — the signup fill would have nothing to read';
  end if;
end
$pre$;

-- ── 1. The mapping ───────────────────────────────────────────────────────────
create or replace function public.signup_experience_years(p_band text)
returns integer
language sql
immutable
set search_path = ''
as $fn$
  select case s.b
           when 'أقل من سنة'       then 1
           when 'Less than 1 year' then 1
           when '١-٣ سنوات'        then 2
           when '1-3 years'        then 2
           when '٣-٧ سنوات'        then 5
           when '3-7 years'        then 5
           when '٧-١٥ سنة'         then 10
           when '7-15 years'       then 10
           when 'أكثر من ١٥ سنة'   then 15
           when '15+ years'        then 15
           -- a plain number of years; substring() is NULL on no match, so the
           -- cast never sees text it cannot read
           else coalesce(pg_catalog."substring"(s.b, '^[0-9]{1,2}$')::integer, 0)
         end
    from (select pg_catalog.btrim(coalesce(p_band, '')) as b) s
$fn$;

comment on function public.signup_experience_years(text) is
  'S2-a (20270106_10): the sign-up experience band (stableOptions.ts EXPERIENCE_OPTIONS, Arabic value or pre-L-34 English label) as years: <1 → 1, 1-3 → 2, 3-7 → 5, 7-15 → 10, 15+ → 15; a 1-2 digit number as itself; else 0 (not stated).';

revoke all on function public.signup_experience_years(text) from public, anon, authenticated;

-- ── 2. The signup fill ───────────────────────────────────────────────────────
create or replace function public.lawyer_profile_experience_from_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_meta  jsonb;
  v_years integer;
begin
  if new.years_experience is distinct from 0 then
    return new;                      -- an explicit value stands
  end if;
  begin
    select u.raw_user_meta_data into v_meta
      from auth.users u
     where u.id = new.user_id;

    if v_meta is null or pg_catalog.jsonb_typeof(v_meta) <> 'object'
       or coalesce(pg_catalog.jsonb_typeof(v_meta -> 'experience_years'), 'absent') not in ('string', 'number') then
      return new;
    end if;

    v_years := public.signup_experience_years(v_meta ->> 'experience_years');
    if v_years > 0 then
      new.years_experience := v_years;
    end if;
  exception when others then
    -- Never block a signup: handle_new_user's insert is inside the auth.users
    -- insert, so an error here would abort the account creation itself.
    raise warning 'lawyer_profile_experience_from_signup: % (%) — lawyer_profiles row for % kept with years_experience 0',
      sqlerrm, sqlstate, new.user_id;
  end;
  return new;
end
$fn$;

comment on function public.lawyer_profile_experience_from_signup() is
  'S2-a (20270106_10): BEFORE INSERT on lawyer_profiles — years_experience from the signup metadata experience_years (signup_experience_years) when the row has 0. Never raises.';

revoke all on function public.lawyer_profile_experience_from_signup() from public, anon, authenticated;

drop trigger if exists trg_lawyer_profiles_experience_from_signup on public.lawyer_profiles;
create trigger trg_lawyer_profiles_experience_from_signup
  before insert on public.lawyer_profiles
  for each row execute function public.lawyer_profile_experience_from_signup();

comment on trigger trg_lawyer_profiles_experience_from_signup on public.lawyer_profiles is
  'SIGNUP FILL since 20270106_10 (review note S2-a) — read by _verify.sql.';

-- ── 3. Verify — raises, so the transaction rolls back ────────────────────────
do $v$
declare
  fn_fill constant text := 'public.lawyer_profile_experience_from_signup()';
  fn_map  constant text := 'public.signup_experience_years(text)';
  r       text;
  f       text;
  cfg     text[];
  owner   text;
  missing text := '';
begin
  if public.signup_experience_years('أقل من سنة') <> 1
     or public.signup_experience_years('١-٣ سنوات') <> 2
     or public.signup_experience_years('٣-٧ سنوات') <> 5
     or public.signup_experience_years('٧-١٥ سنة') <> 10
     or public.signup_experience_years('أكثر من ١٥ سنة') <> 15
     or public.signup_experience_years('7-15 years') <> 10
     or public.signup_experience_years('15+ years') <> 15
     or public.signup_experience_years(' 12 ') <> 12
     or public.signup_experience_years('عشر سنوات') <> 0
     or public.signup_experience_years(null) <> 0 then
    missing := missing || ' signup_experience_years maps a band wrongly;';
  end if;

  if not exists (select 1 from pg_catalog.pg_trigger t
                  where t.tgrelid = 'public.lawyer_profiles'::regclass
                    and t.tgname = 'trg_lawyer_profiles_experience_from_signup'
                    and not t.tgisinternal and t.tgenabled <> 'D'
                    and (t.tgtype & 31) = 7          -- ROW | BEFORE | INSERT only
                    and t.tgfoid = fn_fill::regprocedure) then
    missing := missing || ' trg_lawyer_profiles_experience_from_signup is missing, disabled, or not BEFORE INSERT FOR EACH ROW;';
  end if;

  select p.proconfig, pg_catalog.pg_get_userbyid(p.proowner) into cfg, owner
    from pg_catalog.pg_proc p where p.oid = fn_fill::regprocedure;
  if not (select prosecdef from pg_catalog.pg_proc where oid = fn_fill::regprocedure)
     or cfg is null or not ('search_path=""' = any (cfg)) then
    missing := missing || format(' %s is not SECURITY DEFINER with search_path '''';', fn_fill);
  end if;
  if not exists (select 1 from pg_catalog.pg_roles where rolname = owner and rolsuper)
     and not pg_catalog.has_column_privilege(owner, 'auth.users', 'raw_user_meta_data', 'SELECT') then
    missing := missing || format(' the function owner %s cannot read auth.users.raw_user_meta_data — the fill would silently do nothing;', owner);
  end if;

  foreach f in array array[fn_fill, fn_map] loop
    foreach r in array array['public', 'anon', 'authenticated'] loop
      if (r = 'public' or exists (select 1 from pg_catalog.pg_roles where rolname = r))
         and pg_catalog.has_function_privilege(r, f, 'EXECUTE') then
        missing := missing || format(' %s can EXECUTE %s;', r, f);
      end if;
    end loop;
  end loop;

  if missing <> '' then
    raise exception '20270106_10 verify FAILED:%', missing;
  end if;
  raise notice '20270106_10 verify: OK — «٧-١٥ سنة» → 10 (and the other bands 1/2/5/15); trg_lawyer_profiles_experience_from_signup fills years_experience at signup (definer %), never on update; no API EXECUTE', owner;
end
$v$;

commit;

-- =============================================================================
-- OPTIONAL DATA FIX — OFF BY DEFAULT. Read the S2-a report first.
-- =============================================================================
-- Lawyers who signed up after 20260616 hold years_experience = 0 although the
-- band they picked is still in auth.users.raw_user_meta_data ->>
-- 'experience_years' (the original text, so the band is known exactly — no
-- guess). This fills them with the same mapping as the trigger.
--   Caveat: a lawyer who later cleared the field in /dashboard/lawyer/profile/
--   edit (a blank saves 0) cannot be told apart from one never filled, and
--   would get his sign-up band back.
--   The second condition is only for rows written by 20260614's body (15 from
--   «٧-١٥ سنة»); it matches nothing if that body never ran on this database.
--   Caveat for it: a lawyer who typed 15 himself after picking 7-15 would be
--   set to 10.
-- Count first (read-only):
--   select count(*) filter (where lp.years_experience = 0)  as zero_with_band,
--          count(*) filter (where lp.years_experience = 15) as fifteen_from_7_15
--     from public.lawyer_profiles lp
--     join auth.users u on u.id = lp.user_id
--    where public.signup_experience_years(u.raw_user_meta_data ->> 'experience_years') > 0
--      and (lp.years_experience = 0
--           or (lp.years_experience = 15
--               and pg_catalog.btrim(u.raw_user_meta_data ->> 'experience_years') in ('٧-١٥ سنة', '7-15 years')));
-- Then, only with the owner's yes:
--   begin;
--   update public.lawyer_profiles lp
--      set years_experience = public.signup_experience_years(u.raw_user_meta_data ->> 'experience_years')
--     from auth.users u
--    where u.id = lp.user_id
--      and public.signup_experience_years(u.raw_user_meta_data ->> 'experience_years') > 0
--      and (lp.years_experience = 0
--           or (lp.years_experience = 15
--               and pg_catalog.btrim(u.raw_user_meta_data ->> 'experience_years') in ('٧-١٥ سنة', '7-15 years')));
--   -- expect the two counts above added together, then:
--   commit;
-- =============================================================================
