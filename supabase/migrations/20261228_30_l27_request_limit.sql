-- =============================================================================
-- Migration: 20261228_30_l27_request_limit.sql
-- =============================================================================
-- PURPOSE (batch l27; owner q٦٦; the final review's Important 1 + 2)
--   The limit on service requests — 3 per 15 minutes and 10 per Riyadh day per
--   account — was held only by POST /api/v1/service-requests, which counts and
--   then inserts with no lock. Three ways round it:
--     * a direct write to /rest/v1/service_requests (the insert policy lets a
--       session file its own row), which never passes the route;
--     * a back-dated created_at (the column is the session's to send), which
--       puts a fresh request outside the counted window;
--     * several requests sent at the same instant, each counting before any
--       of the others is stored.
--   This BEFORE INSERT trigger holds the same limit in the database: it
--   stamps created_at with the insert's own time, takes a per-account lock,
--   counts with the route's own rules, and refuses with the route's own code
--   (raise 'service_request_rate_limited', P0001). The route turns that into
--   its usual 429 with the polite Arabic sentence (serviceRequestRateLimit.ts).
--
--   THE SAME RULES AS THE ROUTE (never stricter — the route's 429 must stay
--   the first and only refusal a person meets):
--     * counted: the account's own rows (requester_user_id = auth.uid()),
--       created_at > now − 15 minutes (3) and ≥ the Riyadh midnight (10);
--     * NOT LIMITED: the service role and any insert with no session id (the
--       consultation convert route, the leads route, the admin tools); a row
--       filed for someone else (the insert policy already refuses a session
--       that); an admin (profiles.user_type = 'admin'); the lawyer side's own
--       record — a row assigned to its own requester when he is a lawyer or a
--       firm account, an ACTIVE firm member, or a firm's owner (the route's
--       resolveActiveEntityIds; the final review's Important 2: a firm member
--       with an «individual» account is the lawyer side too);
--     * NOT COUNTED for the lawyer side: his own records (assigned to himself);
--     * never counted: the row's own id — an idempotent retry of a stored
--       request (the same client-made id) reaches the primary key (23505) and
--       the route answers with the stored row.
--   Only the counted insert's created_at is stamped; an exempt caller's row
--   is left as sent.
--
-- WHAT IT CHANGES (idempotent)
--   FUNCTION public.service_requests_request_limit() — SECURITY DEFINER,
--            search_path '', EXECUTE revoked from public / anon / authenticated
--   TRIGGER  trg_03_service_requests_request_limit BEFORE INSERT FOR EACH ROW
--            on public.service_requests (after trg_00 … trg_02 by name)
--   No table, column, grant on a table or policy changes.
--
-- PRECONDITIONS: public.service_requests (assigned_to), public.profiles
--   (user_type), public.firm_members (user_id, status), public.firm_profiles
--   (owner_user_id). 20261228_20's index (requester_user_id, created_at desc)
--   keeps the count an index range read; without it the count still works.
--
-- DEPLOY ORDER: AFTER the deploy. The code that answers the trigger's refusal
--   with the 429 ships with l27; before it, the old route would answer a
--   refused request with the generic error sentence.
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261228_30_l27_request_limit.sql
--   Expect: NOTICE  l27_request_limit verify: OK …  and a row with ok = t.
--
-- Docker: supabase/tests/rls/l27_request_limit.test.sql (chain in its header).
--
-- UNDO (the route's own check still holds the limit, without the lock):
--   begin;
--   drop trigger if exists trg_03_service_requests_request_limit on public.service_requests;
--   drop function if exists public.service_requests_request_limit();
--   commit;
-- =============================================================================

begin;
set local lock_timeout = '10s';

-- ── 0. preconditions ─────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.service_requests') is null then
    raise exception '20261228_30: public.service_requests is missing (20260518_client_workflow_backend_ready.sql)';
  end if;
  if to_regclass('public.firm_members') is null or to_regclass('public.firm_profiles') is null then
    raise exception '20261228_30: public.firm_members / public.firm_profiles are missing (20260616)';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = 'public.profiles'::regclass and attname = 'user_type' and not attisdropped) then
    raise exception '20261228_30: public.profiles.user_type is missing';
  end if;
end $$;

-- ── 1. the limit ─────────────────────────────────────────────────────────────
create or replace function public.service_requests_request_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_uid   uuid := auth.uid();
  v_type  text;
  v_side  boolean;
  v_now   timestamptz := pg_catalog.now();
  v_day   timestamptz;
  v_win   timestamptz;
  v_burst int;
  v_daily int;
begin
  -- the service role / no session, and a row filed for someone else
  if v_uid is null or new.requester_user_id is distinct from v_uid then
    return new;
  end if;
  select p.user_type into v_type from public.profiles p where p.id = v_uid;
  if v_type = 'admin' then
    return new;
  end if;
  -- the lawyer side: a lawyer / firm account, an active firm member, a firm's owner
  v_side := coalesce(v_type in ('lawyer', 'firm'), false)
         or exists (select 1 from public.firm_members m where m.user_id = v_uid and m.status = 'active')
         or exists (select 1 from public.firm_profiles f where f.owner_user_id = v_uid);
  -- his own record (filed to himself) is bookkeeping, not a request to the team
  if v_side and new.assigned_to = v_uid then
    return new;
  end if;

  -- a counted request: its time is the insert's own, never the body's
  new.created_at := v_now;
  -- one count at a time per account: a request sent at the same instant
  -- waits here and then sees this one
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('service_requests_limit:' || v_uid::text));
  v_day := pg_catalog.date_trunc('day', v_now at time zone 'Asia/Riyadh') at time zone 'Asia/Riyadh';
  v_win := v_now - interval '15 minutes';
  select count(*) filter (where sr.created_at > v_win),
         count(*) filter (where sr.created_at >= v_day)
    into v_burst, v_daily
    from public.service_requests sr
   where sr.requester_user_id = v_uid
     and sr.created_at >= least(v_day, v_win)
     and sr.id is distinct from new.id
     and (not v_side or sr.assigned_to is null or sr.assigned_to <> v_uid);
  if v_burst >= 3 or v_daily >= 10 then
    raise exception 'service_request_rate_limited' using errcode = 'P0001', detail = 'service_requests';
  end if;
  return new;
end
$fn$;

comment on function public.service_requests_request_limit() is
  'l27 (owner q٦٦, 20261228_30): 3 service requests per 15 minutes and 10 per Riyadh day per account, held in the database (the route''s 429 counts the same way). Stamps created_at, locks per account, raises service_request_rate_limited. Not limited: no session id, admins, the lawyer side''s own records (lawyer / firm account, active firm member, firm owner).';

revoke all on function public.service_requests_request_limit() from public, anon, authenticated;

drop trigger if exists trg_03_service_requests_request_limit on public.service_requests;
create trigger trg_03_service_requests_request_limit
  before insert on public.service_requests
  for each row execute function public.service_requests_request_limit();

comment on trigger trg_03_service_requests_request_limit on public.service_requests is
  'REQUEST LIMIT since 20261228_30 (l27, owner q٦٦) — read by _verify.sql.';

-- ── 2. self-check (catalog only; the empty path keeps it independent of the
--      server's search_path) ─────────────────────────────────────────────────
set local search_path = '';
do $verify$
declare
  missing text := '';
begin
  if not exists (
       select 1 from pg_catalog.pg_trigger t
        where t.tgrelid = 'public.service_requests'::regclass
          and t.tgname = 'trg_03_service_requests_request_limit'
          and t.tgenabled = 'O'
          and t.tgfoid = 'public.service_requests_request_limit()'::regprocedure
          and (t.tgtype & 7) = 7 and (t.tgtype & 16) = 0) then
    missing := missing || ' trg_03_service_requests_request_limit (BEFORE INSERT, per row, enabled) is missing;';
  end if;
  if not exists (select 1 from pg_catalog.pg_proc p
                  where p.oid = 'public.service_requests_request_limit()'::regprocedure
                    and p.prosecdef and p.proconfig @> array['search_path=""']) then
    missing := missing || ' service_requests_request_limit() is not SECURITY DEFINER with an empty search_path;';
  end if;
  if pg_catalog.has_function_privilege('authenticated', 'public.service_requests_request_limit()', 'EXECUTE')
     or pg_catalog.has_function_privilege('anon', 'public.service_requests_request_limit()', 'EXECUTE') then
    missing := missing || ' a session role may call service_requests_request_limit();';
  end if;
  if missing <> '' then
    raise exception 'l27_request_limit verify:%', missing;
  end if;
  raise notice 'l27_request_limit verify: OK — trg_03_service_requests_request_limit holds 3 per 15 minutes and 10 per Riyadh day per account in the database';
end
$verify$;

commit;

-- The SQL editor hides NOTICEs — read this row: ok must be t.
select '20261228_30 l27 request limit (3 per 15 minutes, 10 per Riyadh day, held in the database)' as migration,
       exists (select 1 from pg_catalog.pg_trigger t
                where t.tgrelid = 'public.service_requests'::regclass
                  and t.tgname = 'trg_03_service_requests_request_limit'
                  and t.tgenabled = 'O')
       as ok;
