-- =============================================================================
-- Migration: 20270111_10_service_request_ai_context_withdraw.sql
-- =============================================================================
-- PURPOSE (owner v3, 09 item 3 — what release 7 left: «لا يستطيع الفرد سحب موافقته
-- بعد إرسال الطلب»)
--   With his consent, a request carries the summary of his question and the AI's
--   answer (service_requests.metadata.ai_context, src/lib/services/
--   requestAiContext.ts). Until now he could not take it back. This function
--   lets the REQUESTER remove it, at any status, and removes nothing else.
--
--   Why a function: a session cannot write `metadata` (20260917 column REVOKE,
--   20261018_04 session guard), and PostgREST cannot drop one key of a jsonb in
--   one statement — a read-then-write from the server would race the other
--   writers of `metadata` (revisions, deliverables, admin notes) and could drop
--   their change. `metadata - 'ai_context'` in one UPDATE cannot.
--
-- WHAT IT DOES (idempotent — safe to run any number of times)
--   public.withdraw_service_request_ai_context(p_request_id text) → boolean
--     SECURITY DEFINER, search_path ''. Raises 'not_found' / 'not_owner'
--     (auth.uid() must be the requester). true = the summary was removed,
--     false = there was none (nothing written).
--   Execute: authenticated only (revoked from public and anon).
--   Called by DELETE /api/v1/service-requests/<id>/ai-context.
--
-- ORDER: any time; the route answers «غير متاح بعد» (503) until it runs.
-- ROLLBACK: drop function public.withdraw_service_request_ai_context(text);
-- Docker: supabase/tests/rls/service_request_ai_context_withdraw.test.sql
-- =============================================================================

begin;

do $$
begin
  if to_regclass('public.service_requests') is null then
    raise exception '20270111_10: public.service_requests is missing';
  end if;
end $$;

create or replace function public.withdraw_service_request_ai_context(p_request_id text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_owner uuid;
  v_has boolean;
begin
  select r.requester_user_id,
         coalesce(pg_catalog.jsonb_typeof(r.metadata) = 'object' and r.metadata ? 'ai_context', false)
    into v_owner, v_has
    from public.service_requests r
   where r.id = p_request_id
   for update;
  if not found then
    raise exception 'not_found';
  end if;
  if auth.uid() is null or v_owner is null or v_owner is distinct from auth.uid() then
    raise exception 'not_owner';
  end if;
  if not v_has then
    return false;
  end if;
  update public.service_requests
     set metadata = metadata - 'ai_context',
         updated_at = pg_catalog.now()
   where id = p_request_id;
  return true;
end;
$$;

revoke all on function public.withdraw_service_request_ai_context(text) from public, anon;
grant execute on function public.withdraw_service_request_ai_context(text) to authenticated;

-- verify (inside the transaction: a failure rolls the whole file back)
do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_proc p
     where p.oid = to_regprocedure('public.withdraw_service_request_ai_context(text)')
       and p.prosecdef and p.proconfig @> array['search_path=""']) then
    raise exception '20270111_10: the function is missing, or not SECURITY DEFINER with search_path ''''';
  end if;
  if has_function_privilege('anon', 'public.withdraw_service_request_ai_context(text)', 'EXECUTE') then
    raise exception '20270111_10: anon can execute the function';
  end if;
  if not has_function_privilege('authenticated', 'public.withdraw_service_request_ai_context(text)', 'EXECUTE') then
    raise exception '20270111_10: authenticated cannot execute the function';
  end if;
  raise notice '20270111_10 verify: OK — the requester withdraws his attached AI summary; no one else, no guest';
end $$;

commit;
