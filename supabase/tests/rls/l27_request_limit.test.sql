-- l27_request_limit.test.sql — proves 20261228_30 (batch l27, owner q٦٦; the
-- final review's Important 1 + 2): the database itself holds the request
-- limit — 3 per 15 minutes, 10 per Riyadh day, per account — so neither a
-- direct write to /rest/v1/service_requests, nor a back-dated created_at, nor
-- two requests sent at the same instant gets round it; and a firm member is
-- the lawyer side (his own records free) whatever his account type.
--
-- CHAIN (run.sh, postgres:16-alpine; stubs.sql loads first by itself). The
-- migration runs TWICE (idempotent) under production's search_path; the
-- _verify block (extracted to a scratch file) runs before it (prints f) and
-- after it (t). From the repo root, in Git Bash:
--   R=supabase/tests/rls; M=supabase/migrations
--   sed -n '/^-- >>> verify:l27_request_limit/,/^-- <<< verify:l27_request_limit/p' $M/_verify.sql > $R/_l27_request_limit_verify.tmp.sql
--   bash $R/run.sh $R/prelude_prod_search_path.sql \
--     $R/_l27_request_limit_verify.tmp.sql \
--     $M/20261228_30_l27_request_limit.sql $M/20261228_30_l27_request_limit.sql \
--     $R/_l27_request_limit_verify.tmp.sql \
--     $R/l27_request_limit.test.sql
--   rm $R/_l27_request_limit_verify.tmp.sql
-- NEGATIVE CONTROL: the same chain without the two 20261228_30 lines must
-- FAIL at Q0 (no trigger) — and at Q1 if Q0 is skipped (the 4th is stored).
-- Every assertion RAISES on failure. Synthetic users only.
--
--   c1..c5  clients          l1  lawyer (owns firm F1)
--   m1      «individual», ACTIVE member of F1
--   o1      «individual», owns firm F2 (no member row)
--   x1      «individual», SUSPENDED member of F1
--   a1      admin

-- ── fixtures (superuser, no session id: the limit is not in play) ───────────
select set_config('test.uid', '', false);
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000c001'), ('00000000-0000-0000-0000-00000000c002'),
  ('00000000-0000-0000-0000-00000000c003'), ('00000000-0000-0000-0000-00000000c004'),
  ('00000000-0000-0000-0000-00000000c005'), ('00000000-0000-0000-0000-00000000d001'),
  ('00000000-0000-0000-0000-00000000e001'), ('00000000-0000-0000-0000-00000000e002'),
  ('00000000-0000-0000-0000-00000000e003'), ('00000000-0000-0000-0000-00000000a001')
on conflict do nothing;
insert into public.profiles (id, user_type) values
  ('00000000-0000-0000-0000-00000000c001', 'client'), ('00000000-0000-0000-0000-00000000c002', 'client'),
  ('00000000-0000-0000-0000-00000000c003', 'client'), ('00000000-0000-0000-0000-00000000c004', 'client'),
  ('00000000-0000-0000-0000-00000000c005', 'client'), ('00000000-0000-0000-0000-00000000d001', 'lawyer'),
  ('00000000-0000-0000-0000-00000000e001', 'individual'), ('00000000-0000-0000-0000-00000000e002', 'individual'),
  ('00000000-0000-0000-0000-00000000e003', 'individual'), ('00000000-0000-0000-0000-00000000a001', 'admin');
insert into public.firm_profiles (id, owner_user_id, name_ar) values
  ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000d001', 'مكتب تجريبي'),
  ('00000000-0000-0000-0000-00000000f002', '00000000-0000-0000-0000-00000000e002', 'مكتب تجريبي ٢');
insert into public.firm_members (firm_id, user_id, role, status) values
  ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000e001', 'lawyer', 'active'),
  ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000e003', 'lawyer', 'suspended');
-- c2: ten requests today (at Riyadh midnight). c3: nine today + five yesterday.
insert into public.service_requests (id, requester_user_id, title, created_at)
select 'D2-' || g, '00000000-0000-0000-0000-00000000c002', 'طلب تجريبي',
       date_trunc('day', now() at time zone 'Asia/Riyadh') at time zone 'Asia/Riyadh'
  from generate_series(1, 10) g;
insert into public.service_requests (id, requester_user_id, title, created_at)
select 'D3-' || g, '00000000-0000-0000-0000-00000000c003', 'طلب تجريبي',
       date_trunc('day', now() at time zone 'Asia/Riyadh') at time zone 'Asia/Riyadh'
  from generate_series(1, 9) g;
insert into public.service_requests (id, requester_user_id, title, created_at)
select 'Y3-' || g, '00000000-0000-0000-0000-00000000c003', 'طلب تجريبي',
       (date_trunc('day', now() at time zone 'Asia/Riyadh') at time zone 'Asia/Riyadh') - interval '2 hours'
  from generate_series(1, 5) g;

-- ── helpers ─────────────────────────────────────────────────────────────────
create or replace function pg_temp.as_user(p_uid text) returns void language sql as $$
  select set_config('test.uid', p_uid, false) is not null;
$$;
-- one insert as the current role: 'ok', or the SQLSTATE and the message
create or replace function pg_temp.ins(p_id text, p_requester text, p_assigned text default null,
                                       p_created timestamptz default null)
returns text language plpgsql as $$
begin
  insert into public.service_requests (id, requester_user_id, title, assigned_to, created_at)
  values (p_id, p_requester::uuid, 'طلب تجريبي', p_assigned::uuid, coalesce(p_created, now()));
  return 'ok';
exception when others then
  return sqlstate || ' ' || sqlerrm;
end $$;
grant execute on function pg_temp.as_user(text), pg_temp.ins(text, text, text, timestamptz)
  to authenticated, service_role;

-- Q0 the trigger: BEFORE INSERT, per row, enabled; SECURITY DEFINER with an
-- empty search_path; no session role may call the function itself
do $$
begin
  if not exists (
       select 1 from pg_catalog.pg_trigger t
        where t.tgrelid = 'public.service_requests'::regclass
          and t.tgname = 'trg_03_service_requests_request_limit'
          and t.tgenabled = 'O'
          and t.tgfoid = to_regprocedure('public.service_requests_request_limit()')
          and (t.tgtype & 1) = 1      -- ROW
          and (t.tgtype & 2) = 2      -- BEFORE
          and (t.tgtype & 4) = 4      -- INSERT
          and (t.tgtype & 16) = 0) then  -- not UPDATE
    raise exception 'Q0 FAIL: trg_03_service_requests_request_limit (BEFORE INSERT, per row) is missing';
  end if;
  if not coalesce((select p.prosecdef and p.proconfig @> array['search_path=""']
                     from pg_catalog.pg_proc p
                    where p.oid = to_regprocedure('public.service_requests_request_limit()')), false) then
    raise exception 'Q0 FAIL: service_requests_request_limit() is not SECURITY DEFINER with an empty search_path';
  end if;
  if has_function_privilege('authenticated', 'public.service_requests_request_limit()', 'EXECUTE')
     or has_function_privilege('anon', 'public.service_requests_request_limit()', 'EXECUTE') then
    raise exception 'Q0 FAIL: a session role may call service_requests_request_limit() itself';
  end if;
  raise notice 'Q0 PASS: the trigger is in place, definer, empty path, not callable by a session';
end $$;

set role authenticated;

-- Q1 a client: three in 15 minutes are filed, the 4th is refused with the code
select pg_temp.as_user('00000000-0000-0000-0000-00000000c001');
do $$
declare r text;
begin
  for i in 1..3 loop
    r := pg_temp.ins('Q1-' || i, '00000000-0000-0000-0000-00000000c001');
    if r <> 'ok' then raise exception 'Q1 FAIL: request % of 3 was refused: %', i, r; end if;
  end loop;
  r := pg_temp.ins('Q1-4', '00000000-0000-0000-0000-00000000c001');
  if r <> 'P0001 service_request_rate_limited' then
    raise exception 'Q1 FAIL: the 4th request in 15 minutes was stored or refused otherwise: %', r;
  end if;
  raise notice 'Q1 PASS: 3 in 15 minutes filed, the 4th refused (P0001 service_request_rate_limited)';
end $$;

-- Q2 an idempotent retry of a stored request (the same client-made id) at the
-- limit meets the primary key (23505, the route answers with the stored row),
-- not the limit: the row's own id is never counted against it
do $$
declare r text;
begin
  r := pg_temp.ins('Q1-2', '00000000-0000-0000-0000-00000000c001');
  if r not like '23505 %' then
    raise exception 'Q2 FAIL: a retry of a stored id at the limit did not reach the primary key: %', r;
  end if;
  raise notice 'Q2 PASS: a retry of a stored id gets 23505 (replayed by the route), never the limit';
end $$;

-- Q3 a back-dated created_at is overwritten with the time of the insert, so
-- back-dating opens no way round the window
select pg_temp.as_user('00000000-0000-0000-0000-00000000c004');
do $$
declare r text; v_at timestamptz;
begin
  for i in 1..3 loop
    r := pg_temp.ins('Q3-' || i, '00000000-0000-0000-0000-00000000c004', null, now() - interval '2 days');
    if r <> 'ok' then raise exception 'Q3 FAIL: back-dated request % was refused: %', i, r; end if;
  end loop;
  select created_at into v_at from public.service_requests where id = 'Q3-1';
  if v_at is null or v_at < now() - interval '1 minute' then
    raise exception 'Q3 FAIL: the back-dated created_at was kept: %', v_at;
  end if;
  r := pg_temp.ins('Q3-4', '00000000-0000-0000-0000-00000000c004', null, now() - interval '2 days');
  if r <> 'P0001 service_request_rate_limited' then
    raise exception 'Q3 FAIL: a 4th back-dated request was not refused: %', r;
  end if;
  raise notice 'Q3 PASS: created_at is the insert''s own time; the 4th back-dated request refused';
end $$;

-- Q4 a lawyer: his own records (assigned to himself) are free and not counted;
-- his requests to the team are limited like anyone's
select pg_temp.as_user('00000000-0000-0000-0000-00000000d001');
do $$
declare r text;
begin
  for i in 1..5 loop
    r := pg_temp.ins('Q4-own-' || i, '00000000-0000-0000-0000-00000000d001', '00000000-0000-0000-0000-00000000d001');
    if r <> 'ok' then raise exception 'Q4 FAIL: the lawyer''s own record % was refused: %', i, r; end if;
  end loop;
  for i in 1..3 loop
    r := pg_temp.ins('Q4-req-' || i, '00000000-0000-0000-0000-00000000d001');
    if r <> 'ok' then raise exception 'Q4 FAIL: the lawyer''s request % was refused (own records counted?): %', i, r; end if;
  end loop;
  r := pg_temp.ins('Q4-req-4', '00000000-0000-0000-0000-00000000d001');
  if r <> 'P0001 service_request_rate_limited' then
    raise exception 'Q4 FAIL: the lawyer''s 4th request to the team was not refused: %', r;
  end if;
  raise notice 'Q4 PASS: a lawyer''s own records free and uncounted; his 4th request refused';
end $$;

-- Q5 an ACTIVE firm member with an «individual» account is the lawyer side
-- (the final review's Important 2): his own records are free
select pg_temp.as_user('00000000-0000-0000-0000-00000000e001');
do $$
declare r text;
begin
  for i in 1..5 loop
    r := pg_temp.ins('Q5-own-' || i, '00000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-00000000e001');
    if r <> 'ok' then raise exception 'Q5 FAIL: an active firm member''s own record % was refused: %', i, r; end if;
  end loop;
  for i in 1..3 loop
    r := pg_temp.ins('Q5-req-' || i, '00000000-0000-0000-0000-00000000e001');
    if r <> 'ok' then raise exception 'Q5 FAIL: the member''s request % was refused: %', i, r; end if;
  end loop;
  r := pg_temp.ins('Q5-req-4', '00000000-0000-0000-0000-00000000e001');
  if r <> 'P0001 service_request_rate_limited' then
    raise exception 'Q5 FAIL: the member''s 4th request to the team was not refused: %', r;
  end if;
  raise notice 'Q5 PASS: an active firm member (individual account) keeps his own records free; his 4th request refused';
end $$;

-- Q6 the owner of a firm with an «individual» account (no member row): the
-- lawyer side too
select pg_temp.as_user('00000000-0000-0000-0000-00000000e002');
do $$
declare r text;
begin
  for i in 1..5 loop
    r := pg_temp.ins('Q6-own-' || i, '00000000-0000-0000-0000-00000000e002', '00000000-0000-0000-0000-00000000e002');
    if r <> 'ok' then raise exception 'Q6 FAIL: a firm owner''s own record % was refused: %', i, r; end if;
  end loop;
  raise notice 'Q6 PASS: a firm owner (individual account) keeps his own records free';
end $$;

-- Q7 a SUSPENDED member is not the lawyer side: assigning his rows to himself
-- is no pass
select pg_temp.as_user('00000000-0000-0000-0000-00000000e003');
do $$
declare r text;
begin
  for i in 1..3 loop
    r := pg_temp.ins('Q7-' || i, '00000000-0000-0000-0000-00000000e003', '00000000-0000-0000-0000-00000000e003');
    if r <> 'ok' then raise exception 'Q7 FAIL: request % was refused: %', i, r; end if;
  end loop;
  r := pg_temp.ins('Q7-4', '00000000-0000-0000-0000-00000000e003', '00000000-0000-0000-0000-00000000e003');
  if r <> 'P0001 service_request_rate_limited' then
    raise exception 'Q7 FAIL: a suspended member''s 4th self-assigned request was not refused: %', r;
  end if;
  raise notice 'Q7 PASS: a suspended member is counted like a client';
end $$;

-- Q8 a client who sends his own id as assigned_to (the N16 guard allows it)
-- is still counted
select pg_temp.as_user('00000000-0000-0000-0000-00000000c005');
do $$
declare r text;
begin
  for i in 1..3 loop
    r := pg_temp.ins('Q8-' || i, '00000000-0000-0000-0000-00000000c005', '00000000-0000-0000-0000-00000000c005');
    if r <> 'ok' then raise exception 'Q8 FAIL: request % was refused: %', i, r; end if;
  end loop;
  r := pg_temp.ins('Q8-4', '00000000-0000-0000-0000-00000000c005', '00000000-0000-0000-0000-00000000c005');
  if r <> 'P0001 service_request_rate_limited' then
    raise exception 'Q8 FAIL: a client''s 4th self-assigned request was not refused: %', r;
  end if;
  raise notice 'Q8 PASS: a client assigning his request to himself is still counted';
end $$;

-- Q9 an admin is never limited
select pg_temp.as_user('00000000-0000-0000-0000-00000000a001');
do $$
declare r text;
begin
  for i in 1..6 loop
    r := pg_temp.ins('Q9-' || i, '00000000-0000-0000-0000-00000000a001');
    if r <> 'ok' then raise exception 'Q9 FAIL: the admin''s request % was refused: %', i, r; end if;
  end loop;
  raise notice 'Q9 PASS: an admin is not limited';
end $$;

-- Q10 the Riyadh day: ten today → the 11th refused; nine today and five
-- yesterday → the 10th of today filed
select pg_temp.as_user('00000000-0000-0000-0000-00000000c002');
do $$
declare r text;
begin
  r := pg_temp.ins('Q10-c2', '00000000-0000-0000-0000-00000000c002');
  if r <> 'P0001 service_request_rate_limited' then
    raise exception 'Q10 FAIL: the 11th request of the Riyadh day was not refused: %', r;
  end if;
  raise notice 'Q10a PASS: the 11th request of the Riyadh day refused';
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000c003');
do $$
declare r text;
begin
  -- in the first 15 minutes after Riyadh midnight the nine are also in the burst window
  if now() - interval '15 minutes' < date_trunc('day', now() at time zone 'Asia/Riyadh') at time zone 'Asia/Riyadh' then
    raise notice 'Q10b SKIPPED: run within 15 minutes of Riyadh midnight';
    return;
  end if;
  r := pg_temp.ins('Q10-c3', '00000000-0000-0000-0000-00000000c003');
  if r <> 'ok' then
    raise exception 'Q10 FAIL: the 10th request of the day was refused (yesterday counted?): %', r;
  end if;
  raise notice 'Q10b PASS: the 10th request of the day filed; yesterday''s not counted';
end $$;

-- Q11 the service role (no session id) is never limited: the convert route,
-- the leads route and the admin tools file for others with it
reset role;
set role service_role;
select pg_temp.as_user('');
do $$
declare r text;
begin
  r := pg_temp.ins('Q11-1', '00000000-0000-0000-0000-00000000c001');
  if r <> 'ok' then raise exception 'Q11 FAIL: a service-role insert for a client at the limit was refused: %', r; end if;
  raise notice 'Q11 PASS: the service role is not limited';
end $$;
reset role;
