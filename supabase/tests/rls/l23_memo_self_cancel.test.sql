-- l23_memo_self_cancel.test.sql — proves 20261223_30 (owner replies of 1 Dec
-- 2026, file 01 §٥, س٨): the lawyer cancels his LAWYER30 free-memo request
-- HIMSELF, only before the team takes it, once per credit, and the credit
-- comes back exactly once (trg_90).
--   S0  objects and privileges: the function exists, definer, service role
--       only (a session cannot run it); the two columns exist;
--   S1  check-only answers ok and writes nothing; the self-cancel (as the
--       service role, no JWT — the route's path) → cancelled, the credit back
--       to 1, restored_at + self_cancelled_at set, self_cancel_count 1;
--   S2  a replay (double click) → ok replayed; nothing restored twice;
--   S3  he asks again with the restored credit; a SECOND self-cancel (check
--       and write) → already_self_cancelled, nothing changed; the team's
--       cancel (support) still gives the credit back;
--   S4  taken by the team's «استلام» (in_review + assigned_to) → not_cancellable;
--   S5  routed by the team's «توجيه» (assigned_to, status unchanged) → not_cancellable;
--   S6  delivered (deliveredAt) → not_cancellable;
--   S7  another lawyer's request / not a uuid / a request that is not a free
--       memo → not_found, nothing written;
--   S8  the limit is durable: the self-cancelled request row deleted (its use
--       row cascades) → still already_self_cancelled;
--   S9  atomic: with trg_90 disabled the cancel raises and NOTHING changes
--       (status, count, use) — never a cancel without the credit back;
--   S10 an ended credit: the cancel is allowed, the answer carries the end;
--   S11 the session lock of 20261220_20 still holds with the function present:
--       the lawyer's own session cannot cancel, hop or call the function.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself): MEMO_CHAIN of
-- D:\nzwt\reports\l21-fixer-docker.sh, then
--   $M/20261220_20_lawyer30_free_memo.sql $M/20261220_20_lawyer30_free_memo.sql
--   $T/prelude_prod_search_path.sql
--   $M/20261223_30_l23_memo.sql $M/20261223_30_l23_memo.sql
--   <verify:l21_free_memo block> <verify:l23_memo block>
--   $T/l21_free_memo.test.sql          (the l21 test, T10 included, as an input)
--   $T/l23_memo_self_cancel.test.sql   (this file, last)
-- The exact commands: D:\nzwt\reports\l23-memo-docker.sh.
--
-- NEGATIVE CONTROL 1 (must FAIL): the chain without the two 20261223_30 runs,
-- the verify blocks and the l21 test → "S0 FAIL: free_memo_self_cancel does
-- not exist".
-- NEGATIVE CONTROL 2 (must FAIL): a copy of 20261223_30 without the limit
-- (the «if v_credit.self_cancel_count >= v_limit then … end if;» block and the
-- verify's «self_cancel_count >= v_limit» test removed; built by
-- D:\nzwt\reports\l23-memo-docker\make_negs.py) → "S3 FAIL: a second
-- self-cancel (check) answered {"ok": true …}".
-- Every assertion RAISES.

\set ON_ERROR_STOP on

do $$
begin
  if to_regprocedure('public.free_memo_self_cancel(uuid, text, boolean)') is null then
    raise exception 'S0 FAIL: free_memo_self_cancel does not exist (20261223_30 not applied)';
  end if;
  if has_function_privilege('authenticated', 'public.free_memo_self_cancel(uuid, text, boolean)', 'EXECUTE')
     or has_function_privilege('anon', 'public.free_memo_self_cancel(uuid, text, boolean)', 'EXECUTE')
     or has_function_privilege('app_user', 'public.free_memo_self_cancel(uuid, text, boolean)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.free_memo_self_cancel(uuid, text, boolean)', 'EXECUTE') then
    raise exception 'S0 FAIL: privileges';
  end if;
  if not exists (select 1 from pg_attribute where attrelid = 'public.membership_credits'::regclass and attname = 'self_cancel_count')
     or not exists (select 1 from pg_attribute where attrelid = 'public.free_memo_uses'::regclass and attname = 'self_cancelled_at') then
    raise exception 'S0 FAIL: the columns are missing';
  end if;
  raise notice 'S0 PASS: definer function, service role only; self_cancel_count + self_cancelled_at exist';
end $$;

-- actors (…c1NN): 01..08 verified advocates, 99 a team member
insert into auth.users (id)
  select ('00000000-0000-0000-0000-0000000c01' || lpad(n::text, 2, '0'))::uuid from generate_series(1, 8) n
  union all select '00000000-0000-0000-0000-0000000c0199'::uuid;
insert into public.profiles (id, user_type, display_name)
  select ('00000000-0000-0000-0000-0000000c01' || lpad(n::text, 2, '0'))::uuid, 'lawyer', 'C' || n
    from generate_series(1, 8) n
  union all select '00000000-0000-0000-0000-0000000c0199'::uuid, 'admin', 'team';
insert into public.lawyer_profiles (user_id, verification_status, practice_kind)
  select ('00000000-0000-0000-0000-0000000c01' || lpad(n::text, 2, '0'))::uuid, 'verified', 'advocate'
    from generate_series(1, 8) n;
insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at, source)
  select null, ('00000000-0000-0000-0000-0000000c01' || lpad(n::text, 2, '0'))::uuid, 'drafting_work', 1, 1,
         now() + interval '20 days', 'lawyer30_offer_v4'
    from generate_series(1, 8) n;

-- every lawyer asks for his free memo (the team's queue: pending_manual_fulfillment)
do $$
declare n int; r jsonb;
begin
  for n in 1..8 loop
    r := public.free_memo_request_create(('00000000-0000-0000-0000-0000000c01' || lpad(n::text, 2, '0'))::uuid,
           'c1c1c1c1-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'), 'claim', 'صحيفة دعوى — عام', 'وقائع', null, null);
    if (r ->> 'ok')::boolean is not true then raise exception 'setup FAIL: lawyer % answered %', n, r; end if;
  end loop;
  -- a request of c105 that is NOT a free memo (S7)
  insert into public.service_requests (id, requester_user_id, type, title, receiver, status, metadata)
  values ('c1c1c1c1-0000-4000-8000-000000000999', '00000000-0000-0000-0000-0000000c0105', 'ai_draft', 'طلب مدفوع',
          'ai_workspace', 'pending_assignment', '{"service": "draft"}'::jsonb);
end $$;

-- the route's path: the service role, no JWT (auth.uid() null)
select set_config('test.uid', '', false);
set role service_role;

-- S1 check-only, then the self-cancel
do $$
declare r jsonb; c record; u record; s text; id1 text := 'c1c1c1c1-0000-4000-8000-000000000101';
        me uuid := '00000000-0000-0000-0000-0000000c0101';
begin
  r := public.free_memo_self_cancel(me, id1, true);
  if (r ->> 'ok')::boolean is not true or (r ->> 'check_only')::boolean is not true
     or (r ->> 'limit')::int <> 1 or (r ->> 'used')::int <> 0 or r ->> 'credit_ends_at' is null then
    raise exception 'S1 FAIL: check-only answered %', r;
  end if;
  if (select status from public.service_requests where id = id1) <> 'pending_manual_fulfillment'
     or (select remaining from public.membership_credits where user_id = me) <> 0
     or (select self_cancel_count from public.membership_credits where user_id = me) <> 0 then
    raise exception 'S1 FAIL: the check-only call wrote something';
  end if;
  r := public.free_memo_self_cancel(me, id1);
  if (r ->> 'ok')::boolean is not true or (r ->> 'replayed')::boolean or (r ->> 'check_only')::boolean
     or (r ->> 'remaining')::int <> 1 or (r ->> 'used')::int <> 1 then
    raise exception 'S1 FAIL: the self-cancel answered %', r;
  end if;
  select status into s from public.service_requests where id = id1;
  select * into c from public.membership_credits where user_id = me;
  select * into u from public.free_memo_uses where request_id = id1;
  if s <> 'cancelled' or c.remaining <> 1 or c.self_cancel_count <> 1
     or u.restored_at is null or u.self_cancelled_at is null then
    raise exception 'S1 FAIL: status % remaining % count % restored % self %', s, c.remaining, c.self_cancel_count, u.restored_at, u.self_cancelled_at;
  end if;
  raise notice 'S1 PASS: check-only writes nothing; the self-cancel cancels, the credit back to 1 (trg_90), count 1';
end $$;

-- S2 the replay
do $$
declare r jsonb; me uuid := '00000000-0000-0000-0000-0000000c0101';
begin
  r := public.free_memo_self_cancel(me, 'c1c1c1c1-0000-4000-8000-000000000101');
  if (r ->> 'ok')::boolean is not true or (r ->> 'replayed')::boolean is not true then
    raise exception 'S2 FAIL: the replay answered %', r;
  end if;
  if (select remaining from public.membership_credits where user_id = me) <> 1
     or (select self_cancel_count from public.membership_credits where user_id = me) <> 1 then
    raise exception 'S2 FAIL: the replay restored or counted again';
  end if;
  r := public.free_memo_self_cancel(me, 'c1c1c1c1-0000-4000-8000-000000000101', true);
  if r ->> 'error' is distinct from 'not_cancellable' or r ->> 'reason' is distinct from 'cancelled' then
    raise exception 'S2 FAIL: check-only on the cancelled request answered %', r;
  end if;
  raise notice 'S2 PASS: a replay answers ok replayed, restores nothing twice';
end $$;

-- S3 a second request, a second self-cancel refused; the team can still cancel
do $$
declare r jsonb; me uuid := '00000000-0000-0000-0000-0000000c0101'; id2 text := 'c1c1c1c1-0000-4000-8000-000000000201';
begin
  r := public.free_memo_request_create(me, id2, 'reply', 'مذكرة جوابية/رد — عام', '', null, null);
  if (r ->> 'ok')::boolean is not true then raise exception 'S3 FAIL: the restored credit answered %', r; end if;
  if (select remaining from public.membership_credits where user_id = me) <> 0 then
    raise exception 'S3 FAIL: the second request did not spend the credit';
  end if;
  r := public.free_memo_self_cancel(me, id2, true);
  if r ->> 'error' is distinct from 'already_self_cancelled' then
    raise exception 'S3 FAIL: a second self-cancel (check) answered %', r;
  end if;
  r := public.free_memo_self_cancel(me, id2);
  if r ->> 'error' is distinct from 'already_self_cancelled' or (r ->> 'limit')::int <> 1 or (r ->> 'used')::int <> 1 then
    raise exception 'S3 FAIL: a second self-cancel answered %', r;
  end if;
  if (select status from public.service_requests where id = id2) <> 'pending_manual_fulfillment'
     or (select remaining from public.membership_credits where user_id = me) <> 0
     or (select self_cancel_count from public.membership_credits where user_id = me) <> 1
     or (select self_cancelled_at from public.free_memo_uses where request_id = id2) is not null then
    raise exception 'S3 FAIL: the refused self-cancel changed something';
  end if;
  raise notice 'S3 PASS: once per credit — a second self-cancel is refused, nothing changed';
end $$;

reset role;

do $$
declare me uuid := '00000000-0000-0000-0000-0000000c0101'; id2 text := 'c1c1c1c1-0000-4000-8000-000000000201';
begin
  -- the team's cancel (support) is unchanged: trusted role, the credit back once
  update public.service_requests set status = 'cancelled' where id = id2;
  if (select remaining from public.membership_credits where user_id = me) <> 1
     or (select self_cancel_count from public.membership_credits where user_id = me) <> 1 then
    raise exception 'S3 FAIL: the team''s cancel did not restore (or counted as a self-cancel)';
  end if;
  -- S4 / S5 / S6 fixtures, written by the team (trusted role)
  update public.service_requests set status = 'in_review', assigned_to = '00000000-0000-0000-0000-0000000c0199'
   where id = 'c1c1c1c1-0000-4000-8000-000000000102';
  update public.service_requests set assigned_to = '00000000-0000-0000-0000-0000000c0199'
   where id = 'c1c1c1c1-0000-4000-8000-000000000103';
  update public.service_requests set metadata = metadata || '{"deliverable": {"deliveredAt": "2026-12-03T10:00:00Z"}}'::jsonb
   where id = 'c1c1c1c1-0000-4000-8000-000000000104';
  raise notice 'S3 PASS: the team''s cancel still gives the credit back (support path)';
end $$;

select set_config('test.uid', '', false);
set role service_role;

-- S4 / S5 / S6 taken by the team
do $$
declare r jsonb; n int; why text[] := array['status', 'assigned', 'delivered'];
        st text[] := array['in_review', 'pending_manual_fulfillment', 'pending_manual_fulfillment'];
begin
  for n in 2..4 loop
    r := public.free_memo_self_cancel(('00000000-0000-0000-0000-0000000c01' || lpad(n::text, 2, '0'))::uuid,
           'c1c1c1c1-0000-4000-8000-0000000001' || lpad(n::text, 2, '0'));
    if r ->> 'error' is distinct from 'not_cancellable' or r ->> 'reason' is distinct from why[n - 1] then
      raise exception 'S% FAIL: lawyer c10% answered % (expected not_cancellable / %)', n + 2, n, r, why[n - 1];
    end if;
    if (select status from public.service_requests where id = 'c1c1c1c1-0000-4000-8000-0000000001' || lpad(n::text, 2, '0')) <> st[n - 1]
       or (select remaining from public.membership_credits where user_id = ('00000000-0000-0000-0000-0000000c01' || lpad(n::text, 2, '0'))::uuid) <> 0
       or (select self_cancel_count from public.membership_credits where user_id = ('00000000-0000-0000-0000-0000000c01' || lpad(n::text, 2, '0'))::uuid) <> 0 then
      raise exception 'S% FAIL: a refused self-cancel changed something', n + 2;
    end if;
  end loop;
  raise notice 'S4 PASS: claimed (in_review) → refused';
  raise notice 'S5 PASS: routed to a team member (assigned_to, status unchanged) → refused';
  raise notice 'S6 PASS: delivered → refused';
end $$;

-- S7 not his / not a uuid / not a free memo
do $$
declare r jsonb; other uuid := '00000000-0000-0000-0000-0000000c0105';
begin
  r := public.free_memo_self_cancel(other, 'c1c1c1c1-0000-4000-8000-000000000106');
  if r ->> 'error' is distinct from 'not_found' then raise exception 'S7 FAIL: another lawyer''s request answered %', r; end if;
  r := public.free_memo_self_cancel(other, 'not-a-uuid');
  if r ->> 'error' is distinct from 'not_found' then raise exception 'S7 FAIL: a bad id answered %', r; end if;
  r := public.free_memo_self_cancel(other, 'c1c1c1c1-0000-4000-8000-000000000999');
  if r ->> 'error' is distinct from 'not_found' then raise exception 'S7 FAIL: a paid request answered %', r; end if;
  if (select status from public.service_requests where id = 'c1c1c1c1-0000-4000-8000-000000000106') <> 'pending_manual_fulfillment'
     or (select status from public.service_requests where id = 'c1c1c1c1-0000-4000-8000-000000000999') <> 'pending_assignment'
     or (select self_cancel_count from public.membership_credits where user_id = other) <> 0 then
    raise exception 'S7 FAIL: a refused call changed something';
  end if;
  raise notice 'S7 PASS: another lawyer''s request, a bad id and a paid request → not_found, nothing written';
end $$;

reset role;

-- S8 the limit survives the request row (its use row cascades away)
do $$
declare r jsonb; me uuid := '00000000-0000-0000-0000-0000000c0101';
begin
  delete from public.service_requests where id in ('c1c1c1c1-0000-4000-8000-000000000101', 'c1c1c1c1-0000-4000-8000-000000000201');
  if exists (select 1 from public.free_memo_uses where user_id = me) then
    raise exception 'S8 FAIL: fixture — the use rows did not cascade';
  end if;
  r := public.free_memo_request_create(me, 'c1c1c1c1-0000-4000-8000-000000000301', 'closing', 'مذكرة ختامية — عام', '', null, null);
  if (r ->> 'ok')::boolean is not true then raise exception 'S8 FAIL: setup answered %', r; end if;
  r := public.free_memo_self_cancel(me, 'c1c1c1c1-0000-4000-8000-000000000301');
  if r ->> 'error' is distinct from 'already_self_cancelled' then
    raise exception 'S8 FAIL: after the rows were deleted a self-cancel answered % (the limit must live on the credit)', r;
  end if;
  raise notice 'S8 PASS: the once-only limit lives on the credit, not on the request rows';
end $$;

-- S9 atomic: no credit back → no cancel at all
do $$
declare r jsonb; me uuid := '00000000-0000-0000-0000-0000000c0107'; id7 text := 'c1c1c1c1-0000-4000-8000-000000000107';
        raised boolean := false;
begin
  alter table public.service_requests disable trigger trg_90_service_requests_free_memo_restore;
  begin
    r := public.free_memo_self_cancel(me, id7);
  exception when others then
    raised := sqlerrm = 'free_memo_self_cancel_restore_failed';
  end;
  alter table public.service_requests enable trigger trg_90_service_requests_free_memo_restore;
  if not raised then raise exception 'S9 FAIL: without trg_90 the self-cancel answered % (it must raise)', r; end if;
  if (select status from public.service_requests where id = id7) <> 'pending_manual_fulfillment'
     or (select self_cancel_count from public.membership_credits where user_id = me) <> 0
     or (select remaining from public.membership_credits where user_id = me) <> 0
     or (select self_cancelled_at from public.free_memo_uses where request_id = id7) is not null then
    raise exception 'S9 FAIL: a failed restore left a change behind';
  end if;
  r := public.free_memo_self_cancel(me, id7);
  if (r ->> 'ok')::boolean is not true or (r ->> 'remaining')::int <> 1 then
    raise exception 'S9 FAIL: with trg_90 back the self-cancel answered %', r;
  end if;
  raise notice 'S9 PASS: the cancel and the credit back are one transaction (no restore → nothing cancelled)';
end $$;

-- S10 an ended credit: still allowed (the owner's rule is «before the team starts»)
do $$
declare r jsonb; me uuid := '00000000-0000-0000-0000-0000000c0108'; id8 text := 'c1c1c1c1-0000-4000-8000-000000000108';
begin
  update public.membership_credits set ends_at = now() - interval '1 hour' where user_id = me;
  r := public.free_memo_self_cancel(me, id8, true);
  if (r ->> 'ok')::boolean is not true or (r ->> 'credit_ends_at')::timestamptz > now() then
    raise exception 'S10 FAIL: check-only on an ended credit answered %', r;
  end if;
  r := public.free_memo_self_cancel(me, id8);
  if (r ->> 'ok')::boolean is not true or (select status from public.service_requests where id = id8) <> 'cancelled' then
    raise exception 'S10 FAIL: the self-cancel on an ended credit answered %', r;
  end if;
  r := public.free_memo_request_create(me, gen_random_uuid()::text, 'claim', 'دعوى', '', null, null);
  if r ->> 'error' || '/' || (r ->> 'reason') <> 'no_credit/expired' then
    raise exception 'S10 FAIL: an ended credit asked again answered %', r;
  end if;
  raise notice 'S10 PASS: an ended credit — the cancel is allowed and carries the end; no new request after it';
end $$;

-- S11 the l21 session lock still holds with the function present
select set_config('s11.result', '', false);
set role app_user;
do $$
declare v_id text := 'c1c1c1c1-0000-4000-8000-000000000106'; v_out text := '';
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000c0106', true);
  begin
    update public.service_requests set status = 'cancelled', updated_at = now() where id = v_id;
    if found then v_out := v_out || ' session cancel went through;'; end if;
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.free_memo_self_cancel('00000000-0000-0000-0000-0000000c0106', v_id);
    v_out := v_out || ' a session ran free_memo_self_cancel;';
  exception when insufficient_privilege then null;
  end;
  perform set_config('s11.result', v_out, false);
end $$;
reset role;

do $$
begin
  if current_setting('s11.result') <> '' then
    raise exception 'S11 FAIL:%', current_setting('s11.result');
  end if;
  if (select status from public.service_requests where id = 'c1c1c1c1-0000-4000-8000-000000000106') <> 'pending_manual_fulfillment'
     or (select remaining from public.membership_credits where user_id = '00000000-0000-0000-0000-0000000c0106') <> 0 then
    raise exception 'S11 FAIL: the session changed the request or the credit';
  end if;
  raise notice 'S11 PASS: the lawyer''s own session still cannot cancel his free memo or run the function (trg_01 + grants)';
end $$;

\echo 'l23_memo_self_cancel: ALL PASS'
