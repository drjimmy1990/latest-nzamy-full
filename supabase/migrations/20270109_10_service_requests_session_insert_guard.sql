-- =============================================================================
-- Migration: 20270109_10_service_requests_session_insert_guard.sql
-- =============================================================================
-- PURPOSE (review of 2026-12-12, older gap found beside the memo-review branch)
--   POST /api/v1/service-requests is the only place a signed-in session creates
--   a request, and it inserts with that session (not the service role), so the
--   database's own count (20261228_30) and the N16 guard (20261018_04) see the
--   real user. But the same session can insert straight through PostgREST
--   (/rest/v1/service_requests): the only insert policy checks
--   requester_user_id = auth.uid(), and N16 checks only assigned_to. Such a
--   hand-made row skipped everything the route decides for itself:
--
--     * firm_id / business_id — the route takes them from the caller's own
--       active membership or owned entity, never from the body; by hand, any
--       firm's or company's id put the row in THAT team's case list ("firm
--       members read firm service requests", "business members read business
--       service requests"), and the consultation trigger copied the firm on;
--     * lawyer_client_id — the route links a card only when the caller can read
--       it; by hand, a row could hang on another lawyer's client card;
--     * status — the route allows draft / in_review / pending_payment /
--       pending_assignment, and assigned only for a lawyer's or a firm's own
--       case filed to himself (createStatusFor, ownCaseStatus.ts); by hand, a
--       row could be born completed, cancelled or assigned;
--     * payment — the route writes {amount, currency, status, provider} itself:
--       0 / SAR / not_required / null, or a positive amount / SAR / pending /
--       the gateway on a pending_payment row; by hand, «paid» or any receipt key;
--     * metadata.ai_context — kept only on a personal request (G1,
--       aiContextAllowedForScope); by hand, on a firm or company request too;
--     * source_consultation_id / is_restricted — never sent by the route (the
--       convert route and the admin set them with the service role); by hand, a
--       row could claim another lawyer's consultation (and block its convert)
--       or be born restricted.
--
-- WHAT IT DOES (idempotent — safe to run any number of times)
--   One BEFORE INSERT trigger, trg_00_service_requests_session_insert_guard,
--   which fires right after N16's trg_00_service_requests_session_guard and
--   before the count (trg_03), so a refused row is never counted or locked.
--   Like N16, it guards every role OTHER than the trusted ones — postgres,
--   service_role, supabase_admin (the server routes with the service role, the
--   SQL editor, and the SECURITY DEFINER functions they own, e.g.
--   free_memo_request_create, create_lawyer_invoice). It is SECURITY INVOKER:
--   the membership, profile and client-card reads see exactly what the route's
--   own session reads see. Each refusal is 42501 with a message beginning
--   «service_requests session insert:». Nothing else changes: no policy, no
--   grant, no existing row.
--
-- WHAT IT DOES NOT DO (still the route's alone; said in the report)
--   The request's content: the intake validators (checkOrderIntake), the role
--   fences (a consultant's pleading order, the memo review's 410), the
--   consultation slot check, the server price stamp. A hand-made row can still
--   carry a content the route would have refused — in its requester's OWN
--   request, seen by no other team than the platform's queue.
--
-- SAFE BEFORE OR AFTER ANY DEPLOY: the route already writes only rows that
--   pass (proved in Docker by service_requests_session_insert_guard.test.sql,
--   P1–P10: personal, firm member, firm owner, company manager, company owner,
--   own case on own card, firm's own case, consultation, paid stub, default).
-- =============================================================================

create or replace function public.guard_service_request_session_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_uid  uuid  := auth.uid();
  v_pay  jsonb := new.payment;
  v_amt  numeric;
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;

  -- the team that sees the row: one side at most, and only the caller's own
  if new.firm_id is not null and new.business_id is not null then
    raise exception using errcode = '42501',
      message = 'service_requests session insert: a request belongs to a firm or to a company, not both';
  end if;
  if new.firm_id is not null
     and not exists (select 1 from public.firm_members m
                      where m.firm_id = new.firm_id and m.user_id = v_uid and m.status = 'active')
     and not exists (select 1 from public.firm_profiles f
                      where f.id = new.firm_id and f.owner_user_id = v_uid) then
    raise exception using errcode = '42501',
      message = 'service_requests session insert: firm_id comes from the requester''s own active firm';
  end if;
  if new.business_id is not null
     and not exists (select 1 from public.business_members m
                      where m.business_id = new.business_id and m.user_id = v_uid and m.status = 'active'
                        and m.role in ('owner', 'legal_manager', 'legal_staff', 'department_head',
                                       'hr_manager', 'finance_manager', 'employee'))
     and not exists (select 1 from public.business_profiles b
                      where b.id = new.business_id and b.owner_user_id = v_uid) then
    raise exception using errcode = '42501',
      message = 'service_requests session insert: business_id comes from the requester''s own company';
  end if;

  -- a client card the caller can read (the route's own lawyer_clients read)
  if new.lawyer_client_id is not null
     and not exists (select 1 from public.lawyer_clients c where c.id = new.lawyer_client_id) then
    raise exception using errcode = '42501',
      message = 'service_requests session insert: lawyer_client_id must be a client card the requester can open';
  end if;

  -- the creation status (createStatusFor)
  if new.status = 'assigned' then
    if not (new.assigned_to is not distinct from v_uid
            and v_uid is not null
            and new.receiver = 'lawyer'
            and exists (select 1 from public.profiles p
                         where p.id = v_uid and p.user_type in ('lawyer', 'firm'))) then
      raise exception using errcode = '42501',
        message = 'service_requests session insert: only a lawyer''s or a firm''s own case is born assigned';
    end if;
  elsif new.status is null
        or new.status not in ('draft', 'in_review', 'pending_payment', 'pending_assignment') then
    raise exception using errcode = '42501',
      message = 'service_requests session insert: a request is not born ' || coalesce(new.status, 'without a status');
  end if;

  -- the payment the route writes itself (persistedPayment)
  if v_pay is null or pg_catalog.jsonb_typeof(v_pay) <> 'object'
     or exists (select 1 from pg_catalog.jsonb_object_keys(v_pay) k
                 where k not in ('amount', 'currency', 'status', 'provider'))
     or coalesce(v_pay ->> 'currency', 'SAR') <> 'SAR'
     or (v_pay ? 'amount' and pg_catalog.jsonb_typeof(v_pay -> 'amount') <> 'number') then
    raise exception using errcode = '42501',
      message = 'service_requests session insert: payment is written by the server';
  end if;
  v_amt := coalesce((v_pay ->> 'amount')::numeric, 0);
  if coalesce(v_pay ->> 'status', '') = 'not_required' then
    if v_amt <> 0 or pg_catalog.jsonb_typeof(coalesce(v_pay -> 'provider', 'null'::jsonb)) <> 'null' then
      raise exception using errcode = '42501',
        message = 'service_requests session insert: a free request carries no amount and no provider';
    end if;
  elsif coalesce(v_pay ->> 'status', '') = 'pending' then
    if v_amt <= 0 or new.status <> 'pending_payment' then
      raise exception using errcode = '42501',
        message = 'service_requests session insert: a pending payment is a positive amount on a request waiting for it';
    end if;
  else
    raise exception using errcode = '42501',
      message = 'service_requests session insert: only the server confirms a payment';
  end if;

  -- the AI summary stays on a personal request (G1)
  if (new.firm_id is not null or new.business_id is not null)
     and pg_catalog.jsonb_typeof(new.metadata) = 'object' and new.metadata ? 'ai_context' then
    raise exception using errcode = '42501',
      message = 'service_requests session insert: an AI summary is kept only on a personal request';
  end if;

  -- columns the route never sends
  if new.source_consultation_id is not null then
    raise exception using errcode = '42501',
      message = 'service_requests session insert: a case made from a consultation is created by its lawyer''s convert';
  end if;
  if new.is_restricted is true then
    raise exception using errcode = '42501',
      message = 'service_requests session insert: a request is restricted by the office, not by its requester';
  end if;

  return new;
end $$;

comment on function public.guard_service_request_session_insert() is
  '20270109_10: a session''s own INSERT into service_requests stores no more than POST /api/v1/service-requests would (team, client card, status, payment, AI summary, server-only columns). Trusted roles pass.';

drop trigger if exists trg_00_service_requests_session_insert_guard on public.service_requests;
create trigger trg_00_service_requests_session_insert_guard
  before insert on public.service_requests
  for each row execute function public.guard_service_request_session_insert();

do $$
begin
  raise notice '20270109_10: trg_00_service_requests_session_insert_guard installed (BEFORE INSERT, sessions only)';
end $$;
