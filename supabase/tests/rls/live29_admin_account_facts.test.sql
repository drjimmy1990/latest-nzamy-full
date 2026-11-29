-- live29_admin_account_facts.test.sql (batch l20, LIVE-29-01/02)
-- RUN (twice):
--   supabase/tests/rls/run.sh supabase/tests/rls/live29_admin_account_facts.fixture.sql \
--     supabase/migrations/20261215_71_live29_admin_account_facts.sql supabase/tests/rls/live29_admin_account_facts.test.sql
-- Negative control: the function with the raw phone instead of the fold → T2
-- fails (the «05…», «9665…» and «+9665…» spellings no longer count as one number).
\set ON_ERROR_STOP on

insert into auth.users (id, created_at, last_sign_in_at) values
  ('10000000-0000-4000-8000-00000000000a', '2026-11-01T10:00:00Z', '2026-11-28T09:00:00Z'),
  ('10000000-0000-4000-8000-00000000000b', '2026-11-20T10:00:00Z', null),
  ('10000000-0000-4000-8000-00000000000c', '2026-11-21T10:00:00Z', null),
  ('10000000-0000-4000-8000-00000000000d', '2026-11-22T10:00:00Z', null);
insert into public.profiles (id, user_type, phone, phone_verified_at) values
  ('10000000-0000-4000-8000-00000000000a', 'lawyer', '0551234567', '2026-11-02T10:00:00Z'),
  ('10000000-0000-4000-8000-00000000000b', 'lawyer', '+966551234567', null),
  ('10000000-0000-4000-8000-00000000000c', 'individual', null, null),
  ('10000000-0000-4000-8000-00000000000d', 'individual', '966551234567', null);

insert into public.platform_settings (key, value) values ('library_min_points_to_browse', '{"points": 50}');
-- A: a running admin grant, a renewal stacked after it, a revoked one
insert into public.library_access_grants (user_id, plan_ref, starts_at, ends_at, revoked_at) values
  ('10000000-0000-4000-8000-00000000000a', 'lib-admin', now() - interval '1 day', now() + interval '10 days', null),
  ('10000000-0000-4000-8000-00000000000a', 'lib-q1', now() + interval '10 days', now() + interval '100 days', null),
  ('10000000-0000-4000-8000-00000000000a', 'lib-annual', now() - interval '1 day', now() + interval '400 days', now());
-- B: only a revoked grant
insert into public.library_access_grants (user_id, plan_ref, starts_at, ends_at, revoked_at) values
  ('10000000-0000-4000-8000-00000000000b', 'lib-admin', now() - interval '1 day', now() + interval '30 days', now());
-- A: 20 points spendable, 10 expired; 3 library-question credits left, 1 ended, 2 drafting (not counted)
insert into public.points_lots (user_id, points_left, expires_at) values
  ('10000000-0000-4000-8000-00000000000a', 20, now() + interval '30 days'),
  ('10000000-0000-4000-8000-00000000000a', 10, now() - interval '1 day');
insert into public.membership_credits (user_id, kind, total, remaining, ends_at) values
  ('10000000-0000-4000-8000-00000000000a', 'library_question', 5, 3, now() + interval '30 days'),
  ('10000000-0000-4000-8000-00000000000a', 'library_question', 5, 1, now() - interval '1 day'),
  ('10000000-0000-4000-8000-00000000000a', 'drafting_work', 2, 2, now() + interval '30 days');

do $$
declare r record;
begin
  -- T1: A
  select * into r from public.admin_account_facts(array['10000000-0000-4000-8000-00000000000a'::uuid]);
  if r.phone_verified_at is null or r.last_sign_in_at is null or r.created_at <> '2026-11-01T10:00:00Z' then
    raise exception 'FAIL T1: dates %', r;
  end if;
  if r.library_plan_ref <> 'lib-admin' or not r.library_active
     or r.library_ends_at < now() + interval '99 days' or r.library_ends_at > now() + interval '101 days' then
    raise exception 'FAIL T1b: library % % %', r.library_plan_ref, r.library_active, r.library_ends_at;
  end if;
  if r.wallet_points <> 20 or r.library_credits <> 3 or r.library_min_points <> 50 then
    raise exception 'FAIL T1c: balance %/%/%', r.wallet_points, r.library_credits, r.library_min_points;
  end if;
  -- T2: the folded number is held by B and D too (neither confirmed)
  if r.phone_shared_with <> 2 or r.phone_shared_confirmed <> 0 then
    raise exception 'FAIL T2: shared % / %', r.phone_shared_with, r.phone_shared_confirmed;
  end if;
  -- T3: B — unconfirmed, shares with A (confirmed) and D; a revoked grant is no subscription
  select * into r from public.admin_account_facts(array['10000000-0000-4000-8000-00000000000b'::uuid]);
  if r.phone_verified_at is not null or r.phone_shared_with <> 2 or r.phone_shared_confirmed <> 1 then
    raise exception 'FAIL T3: %', r;
  end if;
  if r.library_plan_ref is not null or r.library_active or r.library_ends_at is not null then
    raise exception 'FAIL T3b: a revoked grant is shown';
  end if;
  if r.wallet_points <> 0 or r.library_credits <> 0 then
    raise exception 'FAIL T3c';
  end if;
  -- T4: C has no number — shares nothing; an unknown id comes back empty; null input → nothing
  if (select f.phone_shared_with from public.admin_account_facts(array['10000000-0000-4000-8000-00000000000c'::uuid]) f) <> 0 then
    raise exception 'FAIL T4';
  end if;
  if (select count(*) from public.admin_account_facts(array['10000000-0000-4000-8000-0000000000ff'::uuid, null])) <> 1 then
    raise exception 'FAIL T4b';
  end if;
  if (select count(*) from public.admin_account_facts(null)) <> 0 then
    raise exception 'FAIL T4c';
  end if;
  -- T5: the gate off → 0; a malformed value → 50
  update public.platform_settings set value = '{"points": 0}' where key = 'library_min_points_to_browse';
  if (select f.library_min_points from public.admin_account_facts(array['10000000-0000-4000-8000-00000000000a'::uuid]) f) <> 0 then
    raise exception 'FAIL T5';
  end if;
  update public.platform_settings set value = '{"points": "x"}' where key = 'library_min_points_to_browse';
  if (select f.library_min_points from public.admin_account_facts(array['10000000-0000-4000-8000-00000000000a'::uuid]) f) <> 50 then
    raise exception 'FAIL T5b';
  end if;
  -- T6: who may call it
  if has_function_privilege('anon', 'public.admin_account_facts(uuid[])', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.admin_account_facts(uuid[])', 'EXECUTE')
     or has_function_privilege('app_user', 'public.admin_account_facts(uuid[])', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.admin_account_facts(uuid[])', 'EXECUTE') then
    raise exception 'FAIL T6: grants';
  end if;
  raise notice 'PASS T1-T6: dates, mobile confirmed, the folded shared number, the running grant + stacked end, wallet + library credits, the gate minimum, service role only';
end $$;

-- T7: a session role really is refused
set role authenticated;
do $$ begin
  perform public.admin_account_facts(array['10000000-0000-4000-8000-00000000000a'::uuid]);
  raise exception 'FAIL T7: authenticated could call it';
exception when insufficient_privilege then
  raise notice 'PASS T7: authenticated → permission denied';
end $$;
reset role;
