-- service_request_ai_context_withdraw.test.sql — proves 20270111_10 (owner v3, 09 item 3
-- follow-up): the requester withdraws the AI summary he consented to attach
-- (metadata.ai_context), at any status, and nothing else in metadata moves; no one
-- else can, and a guest cannot call it at all.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). From the repo root, in
-- Git Bash — the requests prelude, the live session guard (so the DEFINER path is
-- tested through it), then this file's migration twice (idempotent):
--   R=supabase/tests/rls; M=supabase/migrations; bash $R/run.sh \
--     $R/prelude_service_requests_live.sql \
--     $M/20261018_04_service_requests_session_write_guard.sql \
--     $M/20270111_10_service_request_ai_context_withdraw.sql \
--     $M/20270111_10_service_request_ai_context_withdraw.sql \
--     $R/service_request_ai_context_withdraw.test.sql
-- With the prod search_path prelude first ($R/prelude_prod_search_path.sql) too.
--
-- NEGATIVE CONTROL (must FAIL): the same chain without the two 20270111_10 lines →
-- «function public.withdraw_service_request_ai_context(unknown) does not exist».
--
-- Actors (prelude): C c001 the requester of R1–R3, L a001 assigned to R2, X a002.
-- Every assertion RAISES on failure.
\set ON_ERROR_STOP 1

update public.service_requests
   set metadata = jsonb_build_object(
         'ai_context', jsonb_build_object('question', 'س', 'answer', 'ج', 'tool', 'quick-answer'),
         'service', 'contract-review',
         'revisions', jsonb_build_array(jsonb_build_object('index', 1)))
 where id in ('R1', 'R2');
update public.service_requests set metadata = jsonb_build_object('service', 'general') where id = 'R3';

-- T0 the function's shape: SECURITY DEFINER, empty search_path; a guest cannot run it, a session can.
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc p
     where p.oid = to_regprocedure('public.withdraw_service_request_ai_context(text)')
       and p.prosecdef and p.proconfig @> array['search_path=""']) then
    raise exception 'T0 FAIL: not a SECURITY DEFINER function with search_path ''''';
  end if;
  if has_function_privilege('anon', 'public.withdraw_service_request_ai_context(text)', 'EXECUTE') then
    raise exception 'T0 FAIL: anon can execute it';
  end if;
  if not has_function_privilege('authenticated', 'public.withdraw_service_request_ai_context(text)', 'EXECUTE') then
    raise exception 'T0 FAIL: authenticated cannot execute it';
  end if;
  raise notice 'T0 PASS: definer, search_path '''', anon refused, authenticated allowed';
end $$;

-- T1 the assigned lawyer and another lawyer cannot withdraw it; a session with no user cannot either.
set role app_user;
do $$
declare
  who text;
begin
  foreach who in array array['00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-00000000a002', ''] loop
    perform set_config('test.uid', who, true);
    begin
      perform public.withdraw_service_request_ai_context('R2');
      raise exception 'T1 FAIL: % withdrew the summary of R2', coalesce(nullif(who, ''), 'no user');
    exception when others then
      if sqlerrm <> 'not_owner' then raise; end if;
    end;
  end loop;
  raise notice 'T1 PASS: the assigned lawyer, another lawyer and no user are refused (not_owner)';
end $$;
reset role;
do $$
begin
  if (select metadata ? 'ai_context' from public.service_requests where id = 'R2') is not true then
    raise exception 'T1 FAIL: a refused call still removed the summary';
  end if;
end $$;

-- T2 the requester withdraws it: only ai_context leaves, every other key stays; on an assigned request too.
set role app_user;
do $$
declare
  removed boolean;
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-00000000c001', true);
  removed := public.withdraw_service_request_ai_context('R1');
  if removed is not true then raise exception 'T2 FAIL: R1 answered %', removed; end if;
  removed := public.withdraw_service_request_ai_context('R2');
  if removed is not true then raise exception 'T2 FAIL: R2 (assigned) answered %', removed; end if;
end $$;
reset role;
do $$
begin
  if exists (select 1 from public.service_requests where id in ('R1', 'R2') and metadata ? 'ai_context') then
    raise exception 'T2 FAIL: the summary is still there';
  end if;
  if exists (select 1 from public.service_requests where id in ('R1', 'R2')
               and (metadata->>'service' is distinct from 'contract-review'
                    or metadata->'revisions' is distinct from jsonb_build_array(jsonb_build_object('index', 1)))) then
    raise exception 'T2 FAIL: another metadata key moved';
  end if;
  if (select status from public.service_requests where id = 'R2') is distinct from 'assigned' then
    raise exception 'T2 FAIL: the status moved';
  end if;
  raise notice 'T2 PASS: the requester withdrew it (pending and assigned), nothing else moved';
end $$;

-- T3 nothing to withdraw: false, the row untouched; a second call is the same; an unknown id is not_found.
set role app_user;
do $$
declare
  before jsonb;
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-00000000c001', true);
  before := (select metadata from public.service_requests where id = 'R3');
  if public.withdraw_service_request_ai_context('R3') is not false then raise exception 'T3 FAIL: R3 did not answer false'; end if;
  if public.withdraw_service_request_ai_context('R1') is not false then raise exception 'T3 FAIL: a second withdraw did not answer false'; end if;
  if (select metadata from public.service_requests where id = 'R3') is distinct from before then
    raise exception 'T3 FAIL: R3 changed';
  end if;
  begin
    perform public.withdraw_service_request_ai_context('NOPE');
    raise exception 'T3 FAIL: an unknown id answered';
  exception when others then
    if sqlerrm <> 'not_found' then raise; end if;
  end;
  raise notice 'T3 PASS: nothing to withdraw → false, idempotent, unknown id → not_found';
end $$;
reset role;

select 'service_request_ai_context_withdraw: ALL PASS' as result;
