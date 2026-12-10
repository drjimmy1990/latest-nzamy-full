-- firm_invite_mp_owner_only.test.sql — proves 20270103_10: a managing_partner
-- invitation by link is created by the firm owner only.
--
--   M=supabase/migrations; R=supabase/tests/rls; bash $R/run.sh \
--     $R/prelude_prod_search_path.sql \
--     $M/20260903_phase2_clients_and_firm_membership.sql \
--     $M/20260904_phase5_deadline_radar.sql \
--     $M/20260905_phase3_consultations_and_contracts.sql \
--     $M/20260910_case_notes.sql \
--     $M/20261017_41_notes_visibility_case_team.sql \
--     $M/20261018_04_service_requests_session_write_guard.sql \
--     $M/20261125_40_restricted_cases.sql \
--     $M/20270103_10_firm_invite_mp_owner_only.sql \
--     $M/20270103_10_firm_invite_mp_owner_only.sql \
--     $R/firm_invite_mp_owner_only.test.sql
--
-- NEGATIVE CONTROL (must FAIL): the same chain without the two 20270103_10
-- lines → T2 «a managing partner who is not the owner invited a managing partner».
--
-- People (firm F, owner O): P active managing_partner (not the owner),
-- M plain lawyer member. Every assertion RAISES on failure.
\set ON_ERROR_STOP 1

insert into auth.users values
  ('00000000-0000-0000-0000-0000000000b0'),
  ('00000000-0000-0000-0000-0000000000b1'),
  ('00000000-0000-0000-0000-0000000000b2');
insert into public.profiles (id, user_type, display_name, email) values
  ('00000000-0000-0000-0000-0000000000b0', 'firm',   'O', 'o@mp.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'lawyer', 'P', 'p@mp.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'lawyer', 'M', 'm@mp.test');
insert into public.firm_profiles (id, owner_user_id, name_ar) values
  ('ffffffff-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000b0', 'مكتب الاختبار');
insert into public.firm_members (firm_id, user_id, role, status, accepted_at) values
  ('ffffffff-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000b1', 'managing_partner', 'active', now()),
  ('ffffffff-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000b2', 'lawyer',           'active', now());

set role authenticated;

-- ── T1 a managing partner still invites every other role ─────────────────────
select set_config('test.uid', '00000000-0000-0000-0000-0000000000b1', false);
do $$
declare r record;
begin
  select * into r from public.create_firm_team_invitation('ffffffff-0000-0000-0000-0000000000e1', 'lawyer@mp.test', 'lawyer');
  if r.token is null then raise exception 'T1 FAIL: the managing partner could not invite a lawyer'; end if;
  select * into r from public.create_firm_team_invitation('ffffffff-0000-0000-0000-0000000000e1', 'partner@mp.test', 'partner');
  if r.token is null then raise exception 'T1 FAIL: the managing partner could not invite a partner'; end if;
  raise notice 'T1 PASS: a managing partner invites the other roles';
end $$;

-- ── T2 … but not another managing partner ────────────────────────────────────
do $$
begin
  begin
    perform public.create_firm_team_invitation('ffffffff-0000-0000-0000-0000000000e1', 'mp2@mp.test', 'managing_partner');
    raise exception 'T2 FAIL: a managing partner who is not the owner invited a managing partner';
  exception when insufficient_privilege then null;
  end;
  raise notice 'T2 PASS: a managing_partner invitation is refused to a non-owner';
end $$;

-- ── T3 a plain member still invites nobody ───────────────────────────────────
select set_config('test.uid', '00000000-0000-0000-0000-0000000000b2', false);
do $$
begin
  begin
    perform public.create_firm_team_invitation('ffffffff-0000-0000-0000-0000000000e1', 'x@mp.test', 'lawyer');
    raise exception 'T3 FAIL: a plain member created an invitation';
  exception when insufficient_privilege then null;
  end;
  raise notice 'T3 PASS: a plain member is refused';
end $$;

-- ── T4 the owner invites a managing partner ──────────────────────────────────
select set_config('test.uid', '00000000-0000-0000-0000-0000000000b0', false);
do $$
declare r record;
begin
  select * into r from public.create_firm_team_invitation('ffffffff-0000-0000-0000-0000000000e1', 'mp@mp.test', 'managing_partner');
  if r.token is null then raise exception 'T4 FAIL: the owner could not invite a managing partner'; end if;
  raise notice 'T4 PASS: the owner invites a managing partner';
end $$;

-- ── T5 the function keeps its grants and its fixed search_path ───────────────
reset role;
do $$
begin
  if has_function_privilege('anon', 'public.create_firm_team_invitation(uuid, text, text)', 'EXECUTE') then
    raise exception 'T5 FAIL: anon may execute create_firm_team_invitation';
  end if;
  if not has_function_privilege('authenticated', 'public.create_firm_team_invitation(uuid, text, text)', 'EXECUTE') then
    raise exception 'T5 FAIL: authenticated lost EXECUTE';
  end if;
  if not exists (select 1 from pg_proc p
                  where p.oid = 'public.create_firm_team_invitation(uuid, text, text)'::regprocedure
                    and p.prosecdef and p.proconfig @> array['search_path=""']) then
    raise exception 'T5 FAIL: the function is not SECURITY DEFINER with search_path=''''';
  end if;
  raise notice 'T5 PASS: grants and search_path unchanged';
end $$;

\echo ALL firm_invite_mp_owner_only TESTS PASSED
