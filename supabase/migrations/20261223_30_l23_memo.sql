-- =============================================================================
-- Migration: 20261223_30_l23_memo.sql   (verify id: l23_memo)
-- =============================================================================
-- PURPOSE (owner replies of 1 Dec 2026, file 01 section ٥, question س٨; batch
-- l23 «memo»)
--
--   «يُسمح للمحامي بإلغاء طلبه للمذكرة المجانية بنفسه فقط قبل أن يستلمه/يبدأه
--   الفريق (طالما الحالة pending_manual_fulfillment وغير مسند/مبدوء) … يُردّ
--   رصيد المذكرة مرة واحدة فقط (self_cancel_limit = 1)».
--
--   The l21 fixer's lock (20261220_20 §7b, trg_01_service_requests_free_memo_lock)
--   stays exactly as it is: a session still never changes a free-memo row's
--   status. The lawyer's own cancel goes through ONE server function instead:
--
--   1. public.membership_credits.self_cancel_count (int, default 0, >= 0):
--      how many times the lawyer cancelled a request paid by this credit
--      himself. The durable counter of self_cancel_limit. It lives on the
--      credit, not on free_memo_uses: the credit row is one per lawyer, ever
--      (membership_credits_lawyer30_once), it is what the owner's «مرة واحدة»
--      is about, and it is already the row the free-memo functions lock;
--      free_memo_uses rows cascade away with their service request, so a
--      count kept there could be lost. Sessions read membership_credits
--      (owner reads own) and never write it (SELECT only since 20261101_10).
--
--   2. public.free_memo_uses.self_cancelled_at (timestamptz): which use the
--      lawyer cancelled himself (the team's cancel leaves it NULL). An audit
--      mark and the replay key — not the limit.
--
--   3. public.free_memo_self_cancel(p_user, p_request_id, p_check_only) →
--      jsonb. SECURITY DEFINER, search_path '', service role only. Under the
--      per-user advisory lock of free_memo_request_create, the request row's
--      lock, the use row's lock and the credit row's lock:
--        * not his request / not a free memo / not a uuid → not_found (one
--          answer, so nothing tells whether another lawyer's request exists);
--        * already cancelled by himself (the replay of a double click) → ok,
--          replayed (nothing written again);
--        * «taken» → not_cancellable: the status is not
--          pending_manual_fulfillment (the team's «استلام» moves it to
--          in_review — claim_service_request), or assigned_to is set (the
--          team's «توجيه» routes it to a member without a status change), or
--          metadata.deliverable.deliveredAt is set. reason: cancelled |
--          status | assigned | delivered;
--        * self_cancel_count >= self_cancel_limit (1) → already_self_cancelled;
--        * p_check_only → ok, check_only (nothing written: the order page's
--          «إلغاء الطلب» button shows only on this answer);
--        * else: self_cancel_count + 1, use.self_cancelled_at, status →
--          cancelled. The credit comes back through the EXISTING trigger
--          trg_90_service_requests_free_memo_restore (once: restored_at), never
--          a second restore here; the function then checks that the credit
--          really came back (restored_at set, remaining + 1) and raises —
--          rolling the whole cancel back — when it did not.
--      The status write passes trg_01 because a SECURITY DEFINER function runs
--      as its owner (current_user = postgres / supabase_admin, the trusted
--      roles); the verify below refuses any other owner.
--      The credit may have ended: the cancel is still allowed (the owner's rule
--      is «before the team starts»), the page warns that the memo cannot be
--      asked for again; the answer carries credit_ends_at.
--
-- HOW TO RUN:
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261223_30_l23_memo.sql
--   Expect: NOTICE  l23_memo verify: OK …   and a row with `t`.
--   Rows changed: none (two columns added with their defaults).
--
-- RUN ORDER: BEFORE THE DEPLOY (the new POST/GET /api/v1/ai/free-memo/cancel
-- calls the function; without it the route answers 503 and the page shows no
-- button). After 20261220_20. Safe to run any number of times.
--
-- ROLLBACK (only with the owner's yes; a cancel already made stays made):
--   drop function if exists public.free_memo_self_cancel(uuid, text, boolean);
--   alter table public.free_memo_uses drop column if exists self_cancelled_at;
--   alter table public.membership_credits drop column if exists self_cancel_count;
--   notify pgrst, 'reload schema';
-- =============================================================================

begin;
set local lock_timeout = '10s';

do $pre$
begin
  if to_regclass('public.membership_credits') is null or to_regclass('public.free_memo_uses') is null
     or to_regprocedure('public.free_memo_request_create(uuid, text, text, text, text, jsonb, jsonb)') is null then
    raise exception '20261223_30: run 20261220_20_lawyer30_free_memo.sql first';
  end if;
  if not exists (select 1 from pg_catalog.pg_trigger
                  where tgrelid = 'public.service_requests'::regclass
                    and tgname = 'trg_90_service_requests_free_memo_restore' and not tgisinternal) then
    raise exception '20261223_30: trg_90_service_requests_free_memo_restore is missing — re-run 20261220_20 first (the self-cancel gives the credit back through it)';
  end if;
end
$pre$;

-- ── 1. the durable counter on the credit ─────────────────────────────────────
alter table public.membership_credits add column if not exists self_cancel_count integer not null default 0;

do $ck$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.membership_credits'::regclass
                    and conname = 'membership_credits_self_cancel_count_check') then
    alter table public.membership_credits add constraint membership_credits_self_cancel_count_check
      check (self_cancel_count >= 0);
  end if;
end
$ck$;

comment on column public.membership_credits.self_cancel_count is
  '20261223_30 (owner س٨, self_cancel_limit = 1): how many requests paid by this credit the lawyer cancelled HIMSELF (free_memo_self_cancel) before the team took them. Written only by free_memo_self_cancel; never reset.';

-- ── 2. the per-use mark ──────────────────────────────────────────────────────
alter table public.free_memo_uses add column if not exists self_cancelled_at timestamptz null;

comment on column public.free_memo_uses.self_cancelled_at is
  '20261223_30 (owner س٨): set when the lawyer cancelled this request himself (free_memo_self_cancel); NULL when the team cancelled it or it is not cancelled. Audit + replay key; the limit is membership_credits.self_cancel_count.';

-- ── 3. the lawyer's own cancel ───────────────────────────────────────────────
create or replace function public.free_memo_self_cancel(
  p_user        uuid,
  p_request_id  text,
  p_check_only  boolean default false
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  -- the owner's self_cancel_limit (file 01 §٥, س٨): once per LAWYER30 credit,
  -- i.e. once per lawyer (one such credit per lawyer, ever)
  v_limit    constant int := 1;
  v_sr       public.service_requests%rowtype;
  v_use      public.free_memo_uses%rowtype;
  v_credit   public.membership_credits%rowtype;
  v_after    public.membership_credits%rowtype;
  v_restored timestamptz;
begin
  if p_user is null then
    raise exception 'free_memo_self_cancel: p_user is required' using errcode = '22023';
  end if;
  if p_request_id is null or p_request_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  -- the same per-user lock as free_memo_request_create: no new request while
  -- this one is being cancelled
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('free_memo:' || p_user::text, 0));

  -- the request row first (the team's claim / assign / cancel write this row:
  -- they wait for this transaction, then see it cancelled — or this waits for
  -- theirs and sees it taken)
  select sr.* into v_sr from public.service_requests sr where sr.id = p_request_id for update;
  if not found or v_sr.requester_user_id is distinct from p_user
     or coalesce(v_sr.metadata ->> 'free_memo', '') <> 'true' then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select u.* into v_use from public.free_memo_uses u where u.request_id = p_request_id for update;
  if not found or v_use.user_id is distinct from p_user then
    return jsonb_build_object('ok', false, 'error', 'no_use');
  end if;

  -- a double click / a lost answer: the first call already cancelled it
  if v_sr.status = 'cancelled' and v_use.self_cancelled_at is not null then
    if p_check_only then
      return jsonb_build_object('ok', false, 'error', 'not_cancellable', 'reason', 'cancelled');
    end if;
    select c.* into v_after from public.membership_credits c where c.id = v_use.credit_id;
    return jsonb_build_object('ok', true, 'replayed', true, 'check_only', false,
                              'request_id', p_request_id, 'credit_id', v_use.credit_id,
                              'remaining', v_after.remaining, 'credit_ends_at', v_after.ends_at,
                              'limit', v_limit, 'used', v_after.self_cancel_count);
  end if;

  -- «قبل أن يستلمه/يبدأه الفريق»: still pending_manual_fulfillment, nobody
  -- assigned, nothing delivered
  if v_sr.status = 'cancelled' then
    return jsonb_build_object('ok', false, 'error', 'not_cancellable', 'reason', 'cancelled');
  end if;
  if nullif(btrim(coalesce(v_sr.metadata #>> '{deliverable,deliveredAt}', '')), '') is not null
     or v_sr.status = 'completed' then
    return jsonb_build_object('ok', false, 'error', 'not_cancellable', 'reason', 'delivered');
  end if;
  if v_sr.status is distinct from 'pending_manual_fulfillment' then
    return jsonb_build_object('ok', false, 'error', 'not_cancellable', 'reason', 'status');
  end if;
  if v_sr.assigned_to is not null then
    return jsonb_build_object('ok', false, 'error', 'not_cancellable', 'reason', 'assigned');
  end if;
  if v_use.restored_at is not null then
    -- cannot happen while the request is open (only a cancel restores); fail closed
    return jsonb_build_object('ok', false, 'error', 'no_use');
  end if;

  select c.* into v_credit from public.membership_credits c where c.id = v_use.credit_id for update;
  if not found or v_credit.user_id is distinct from p_user then
    return jsonb_build_object('ok', false, 'error', 'no_use');
  end if;
  if v_credit.self_cancel_count >= v_limit then
    return jsonb_build_object('ok', false, 'error', 'already_self_cancelled',
                              'limit', v_limit, 'used', v_credit.self_cancel_count);
  end if;

  if p_check_only then
    return jsonb_build_object('ok', true, 'replayed', false, 'check_only', true,
                              'request_id', p_request_id, 'credit_id', v_credit.id,
                              'credit_ends_at', v_credit.ends_at,
                              'limit', v_limit, 'used', v_credit.self_cancel_count);
  end if;

  update public.membership_credits c
     set self_cancel_count = c.self_cancel_count + 1
   where c.id = v_credit.id;

  update public.free_memo_uses u
     set self_cancelled_at = pg_catalog.now()
   where u.id = v_use.id;

  -- trg_01 lets this through (current_user is this function's owner, a trusted
  -- role); trg_90 gives the credit back once (free_memo_uses.restored_at)
  update public.service_requests sr
     set status = 'cancelled', updated_at = pg_catalog.now()
   where sr.id = p_request_id;

  select u.restored_at into v_restored from public.free_memo_uses u where u.id = v_use.id;
  select c.* into v_after from public.membership_credits c where c.id = v_credit.id;
  if v_restored is null or v_after.remaining <> least(v_credit.total, v_credit.remaining + 1) then
    raise exception 'free_memo_self_cancel_restore_failed'
      using detail = 'free_memo_self_cancel: the credit did not come back through trg_90 — nothing was cancelled';
  end if;

  return jsonb_build_object('ok', true, 'replayed', false, 'check_only', false,
                            'request_id', p_request_id, 'credit_id', v_credit.id,
                            'remaining', v_after.remaining, 'credit_ends_at', v_after.ends_at,
                            'limit', v_limit, 'used', v_after.self_cancel_count);
end;
$$;

comment on function public.free_memo_self_cancel(uuid, text, boolean) is
  'l23 memo (20261223_30, owner س٨): the lawyer cancels his own LAWYER30 free-memo request — only while it is pending_manual_fulfillment, unassigned and undelivered, and only once per credit (self_cancel_limit = 1, membership_credits.self_cancel_count). Status → cancelled; the credit comes back once through trg_90 (checked, else rolled back). p_check_only answers without writing. Answers ok (replayed, check_only, remaining, credit_ends_at, limit, used) | not_found | no_use | not_cancellable (reason cancelled | delivered | status | assigned) | already_self_cancelled. Per-user advisory lock + row locks. Service role only.';

revoke all on function public.free_memo_self_cancel(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.free_memo_self_cancel(uuid, text, boolean) to service_role;

-- ── verify ───────────────────────────────────────────────────────────────────
-- prod trap: supabase_admin's search_path carries auth; read text with ''
set local search_path = '';

do $verify$
declare
  missing text := '';
  fn constant text := 'public.free_memo_self_cancel(uuid, text, boolean)';
  src text;
begin
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = 'public.membership_credits'::regclass and attname = 'self_cancel_count'
                    and not attisdropped and attnotnull) then
    missing := missing || ' membership_credits.self_cancel_count is missing or nullable;';
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.membership_credits'::regclass
                    and conname = 'membership_credits_self_cancel_count_check') then
    missing := missing || ' membership_credits_self_cancel_count_check is missing;';
  end if;
  -- a session must not be able to reset the count: no UPDATE grant on the
  -- column, or RLS on with no UPDATE policy (20261101_10: SELECT only)
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated')
     and pg_catalog.has_column_privilege('authenticated', 'public.membership_credits', 'self_cancel_count', 'UPDATE')
     and (not coalesce((select c.relrowsecurity from pg_catalog.pg_class c where c.oid = 'public.membership_credits'::regclass), false)
          or exists (select 1 from pg_catalog.pg_policy p
                      where p.polrelid = 'public.membership_credits'::regclass and p.polcmd in ('w', '*'))) then
    missing := missing || ' a session can write membership_credits.self_cancel_count (it must stay server-only);';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = 'public.free_memo_uses'::regclass and attname = 'self_cancelled_at' and not attisdropped) then
    missing := missing || ' free_memo_uses.self_cancelled_at is missing;';
  end if;
  if pg_catalog.to_regprocedure(fn) is null then
    missing := missing || format(' %s is missing;', fn);
  else
    if not coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
                      where p.oid = pg_catalog.to_regprocedure(fn)), false) then
      missing := missing || format(' %s is not SECURITY DEFINER with search_path = '''';', fn);
    end if;
    if pg_catalog.has_function_privilege('anon', fn, 'EXECUTE') or pg_catalog.has_function_privilege('authenticated', fn, 'EXECUTE')
       or not pg_catalog.has_function_privilege('service_role', fn, 'EXECUTE') then
      missing := missing || format(' %s is not service role only;', fn);
    end if;
    -- trg_01 trusts current_user: the definer must be one of its trusted roles
    if not coalesce((select pg_catalog.pg_get_userbyid(p.proowner) in ('postgres', 'supabase_admin', 'service_role')
                       from pg_catalog.pg_proc p where p.oid = pg_catalog.to_regprocedure(fn)), false) then
      missing := missing || format(' %s is owned by a role trg_01 does not trust (run this file as supabase_admin or postgres);', fn);
    end if;
    select p.prosrc into src from pg_catalog.pg_proc p where p.oid = pg_catalog.to_regprocedure(fn);
    if pg_catalog.strpos(src, '''pending_manual_fulfillment''') = 0 or pg_catalog.strpos(src, 'assigned_to is not null') = 0
       or pg_catalog.strpos(src, 'deliveredAt') = 0 or pg_catalog.strpos(src, 'v_limit    constant int := 1') = 0
       or pg_catalog.strpos(src, 'self_cancel_count >= v_limit') = 0 or pg_catalog.strpos(src, 'pg_advisory_xact_lock') = 0
       or pg_catalog.strpos(src, 'free_memo_self_cancel_restore_failed') = 0 then
      missing := missing || ' free_memo_self_cancel lost its status / assignment / delivery rule, its limit of 1, its lock or its restore check;';
    end if;
  end if;
  if not exists (select 1 from pg_catalog.pg_trigger
                  where tgrelid = 'public.service_requests'::regclass
                    and tgname = 'trg_90_service_requests_free_memo_restore' and not tgisinternal and tgenabled <> 'D') then
    missing := missing || ' trg_90_service_requests_free_memo_restore is missing or disabled (the self-cancel restores through it);';
  end if;
  if not exists (select 1 from pg_catalog.pg_trigger
                  where tgrelid = 'public.service_requests'::regclass
                    and tgname = 'trg_01_service_requests_free_memo_lock' and not tgisinternal and tgenabled <> 'D') then
    missing := missing || ' trg_01_service_requests_free_memo_lock is missing or disabled (sessions must stay locked out);';
  end if;
  if missing <> '' then
    raise exception 'l23_memo verify:%', missing;
  end if;
  raise notice 'l23_memo verify: OK — free_memo_self_cancel (definer, trusted owner, service role only): pending_manual_fulfillment + unassigned + undelivered only, once per credit (self_cancel_count, server only), the credit back once through trg_90; trg_01 still locks every session';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261223_30 l23 memo: the lawyer cancels his free memo himself, once, before the team takes it' as migration,
       pg_catalog.to_regprocedure('public.free_memo_self_cancel(uuid, text, boolean)') is not null
       and not pg_catalog.has_function_privilege('anon', 'public.free_memo_self_cancel(uuid, text, boolean)', 'EXECUTE')
       as ok;
