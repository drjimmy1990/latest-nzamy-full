-- =============================================================================
-- Migration: 20261220_51_sayegh_v2_credit_run.sql   (verify id: l21_sayegh_v2_credit)
-- =============================================================================
-- Written in batch l21 (staging/sayegh-v2); merged to main in batch l23 «sayegh» — RUN IT after 50 (l23-sayegh report, SQL step 2).
--
-- PURPOSE (owner package v4.5, 1 Dec 2026 — file 05 §٢ «المرحلة د», file 03 §٢،
-- file 00 TC-11 / TC-28): once the admin turns platform_settings.sayegh_v2_enabled
-- on, a drafting-work credit pays a Sayegh v2 run (tool 'sayegh-v2') — the
-- founder's six works AND the LAWYER30 free memo — instead of the manual path.
--
-- public.ai_start_run_with_credit is re-created from its LATEST body
-- (20261124_10; nothing after it re-creates it). Everything it did is kept:
-- legal-drafter's eight kinds (rejoinder 20261107_60), the four output tools,
-- library_question for library-assistant only, points_enforcement off → a
-- free run with nothing consumed, a duplicate key → the existing run. Added:
--
--   a. eligibility: 'sayegh-v2' + 'drafting_work' + one of the eight kinds,
--      ONLY while sayegh_v2_enabled is true (absent / false → credit_not_eligible);
--   b. a 'sayegh-v2' credit run always needs a real credit, whatever
--      points_enforcement says (the tool is staff-only; the credit is what
--      opens it to a lawyer — runCore staffCreditRun);
--   c. the credit chosen: a founder credit of an ACTIVE seat (as before), or —
--      for 'sayegh-v2' only — a LAWYER30 free-memo credit, the
--      membership_credits row with source = 'lawyer30_offer_v4' (the memo
--      builder's contract, batch l21). The source is read through
--      to_jsonb(c) ->> 'source', so this function works whether or not that
--      column exists yet (order-tolerant with the memo migration). A LAWYER30
--      credit never pays legal-drafter or any other tool. Earliest ends_at first.
--   d. SECURITY DEFINER with search_path = '' and fully qualified names
--      (was public, pg_temp). Grants unchanged: service role only.
--
-- RUN: after 20261220_50 (it inserts the flag; without it the flag reads false,
-- which is the safe default). Before or after the deploy of the staging branch:
-- the old code never asks it for 'sayegh-v2', and a sayegh-v2 credit run is
-- refused (credit_not_eligible) until the flag is on.
-- Idempotent: safe to re-run.
--
--   docker exec -i supabase-db psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
--     < supabase/migrations/20261220_51_sayegh_v2_credit_run.sql
--   expected: NOTICE  l21_sayegh_v2_credit verify: OK — …
--
-- ROLLBACK: re-run 20261124_10 section 4 (its ai_start_run_with_credit body).
-- =============================================================================

begin;
set local lock_timeout = '10s';

do $pre$
begin
  if to_regprocedure('public.ai_start_run(uuid, text, text, text, int, int, text, timestamptz, boolean, jsonb, text[], int, uuid, jsonb)') is null then
    raise exception '20261220_51: public.ai_start_run is missing — run 20261027_10_ai_runs.sql first';
  end if;
  if to_regclass('public.membership_credits') is null or to_regclass('public.membership_credit_uses') is null
     or to_regclass('public.founder_seats') is null then
    raise exception '20261220_51: the founder credit tables are missing — run 20261101_10_founder_membership.sql (and 20261124_10) first';
  end if;
end
$pre$;

create or replace function public.ai_start_run_with_credit(
  p_user            uuid,
  p_tool            text,
  p_variant         text,
  p_class           text,
  p_price           int,
  p_daily_limit     int,
  p_idempotency_key text,
  p_deadline        timestamptz,
  p_exempt          boolean default false,
  p_input           jsonb default null,
  p_file_ids        text[] default '{}',
  p_pages           int default null,
  p_conversation    uuid default null,
  p_source_ids      jsonb default null,
  p_credit_kind     text default null)
returns table (run_id uuid, created boolean, status text, charged boolean, charged_points int, credit_used boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ok      boolean;
  v_enforce boolean;
  v_sayegh  boolean;
  v_credit  uuid;
  v_run     record;
begin
  -- 20261220_51: Sayegh v2 takes a drafting work only while the admin flag is on.
  select coalesce((select ps.value = 'true'::jsonb from public.platform_settings ps
                    where ps.key = 'sayegh_v2_enabled'), false) into v_sayegh;

  v_ok := coalesce(
       (p_credit_kind = 'drafting_work'
        and p_tool = 'legal-drafter'
        and p_input ->> 'kind' in ('claim', 'reply', 'rejoinder', 'supplementary', 'closing', 'appeal', 'cassation', 'petition'))
    or (p_credit_kind = 'drafting_work'
        and p_tool = 'sayegh-v2'
        and v_sayegh
        and p_input ->> 'kind' in ('claim', 'reply', 'rejoinder', 'supplementary', 'closing', 'appeal', 'cassation', 'petition'))
    or (p_credit_kind = 'independent_output'
        and p_tool in ('contracts-pro', 'legal-opinion-consult', 'legal-opinion-letter', 'wargaming'))
    -- 20261124_10: the founder's library points pay for the library assistant only
    or (p_credit_kind = 'library_question'
        and p_tool = 'library-assistant'),
    false);
  if not v_ok then
    raise exception 'credit_not_eligible' using errcode = 'P0001',
      detail = pg_catalog.format('credit kind %s does not pay for tool %s (kind %s)',
                      coalesce(p_credit_kind, '(none)'), coalesce(p_tool, '(none)'),
                      coalesce(p_input ->> 'kind', '(none)'));
  end if;

  select coalesce((select ps.value = 'true'::jsonb from public.platform_settings ps
                    where ps.key = 'points_enforcement'), false) into v_enforce;

  -- A sayegh-v2 credit run always spends a real credit (the tool is staff-only;
  -- the credit is what opens it to a lawyer), whatever points_enforcement says.
  if v_enforce or p_tool = 'sayegh-v2' then
    select c.id into v_credit
      from public.membership_credits c
      left join public.founder_seats fs on fs.id = c.seat_id
     where c.user_id = p_user and c.kind = p_credit_kind
       and c.remaining > 0 and c.ends_at > now()
       and (
             -- a founder credit of an active seat (never a LAWYER30 credit)
             (fs.status = 'active'
              and coalesce(pg_catalog.to_jsonb(c) ->> 'source', '') <> 'lawyer30_offer_v4')
             -- the LAWYER30 free memo (memo builder, l21): Sayegh v2 only
          or (p_tool = 'sayegh-v2'
              and pg_catalog.to_jsonb(c) ->> 'source' = 'lawyer30_offer_v4')
           )
     order by c.ends_at, c.id
     limit 1
       for update of c;

    if v_credit is null
       and not exists (select 1 from public.ai_runs a
                        where a.user_id = p_user and a.idempotency_key = p_idempotency_key) then
      raise exception 'no_credit' using errcode = 'P0001',
        detail = pg_catalog.format('no %s credit left', p_credit_kind);
    end if;
  end if;

  select s.run_id, s.created, s.status, s.charged, s.charged_points into v_run
    from public.ai_start_run(
           p_user            => p_user,
           p_tool            => p_tool,
           p_variant         => p_variant,
           p_class           => p_class,
           p_price           => 0,
           p_daily_limit     => p_daily_limit,
           p_idempotency_key => p_idempotency_key,
           p_deadline        => p_deadline,
           p_exempt          => p_exempt,
           p_input           => p_input,
           p_file_ids        => p_file_ids,
           p_pages           => p_pages,
           p_conversation    => p_conversation,
           p_source_ids      => p_source_ids) s;

  if v_credit is not null and v_run.created then
    insert into public.membership_credit_uses (credit_id, run_id, tool)
      values (v_credit, v_run.run_id, p_tool);
    update public.membership_credits c
       set remaining = c.remaining - 1
     where c.id = v_credit;
    return query select v_run.run_id, v_run.created, v_run.status, v_run.charged, v_run.charged_points, true;
    return;
  end if;

  return query select v_run.run_id, v_run.created, v_run.status, v_run.charged, v_run.charged_points, false;
end $$;

comment on function public.ai_start_run_with_credit(uuid, text, text, text, int, int, text, timestamptz, boolean, jsonb, text[], int, uuid, jsonb, text) is
  'Starts an AI run paid with a credit instead of points (20261101_10; rejoinder 20261107_60; library_question for library-assistant 20261124_10; sayegh-v2 + the LAWYER30 free-memo credit (source lawyer30_offer_v4) while sayegh_v2_enabled 20261220_51): ai_start_run''s arguments plus p_credit_kind; the run starts at price 0. P0001 credit_not_eligible | P0001 no_credit. points_enforcement off → a free run, nothing consumed — except sayegh-v2, which always spends a credit. A duplicate key → the existing run, credit_used false. Service role only.';

revoke all on function public.ai_start_run_with_credit(uuid, text, text, text, int, int, text, timestamptz, boolean, jsonb, text[], int, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.ai_start_run_with_credit(uuid, text, text, text, int, int, text, timestamptz, boolean, jsonb, text[], int, uuid, jsonb, text) to service_role;

-- ── verify ───────────────────────────────────────────────────────────────────
do $verify$
declare
  fn  text := 'public.ai_start_run_with_credit(uuid, text, text, text, int, int, text, timestamptz, boolean, jsonb, text[], int, uuid, jsonb, text)';
  def text;
  missing text := '';
begin
  if to_regprocedure(fn) is null then
    raise exception 'l21_sayegh_v2_credit verify: % is missing', fn;
  end if;
  if (select pg_catalog.count(*) from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname = 'ai_start_run_with_credit') <> 1 then
    missing := missing || ' ai_start_run_with_credit must have exactly one overload;';
  end if;
  def := pg_catalog.pg_get_functiondef(to_regprocedure(fn));
  if pg_catalog.strpos(def, '''rejoinder''') = 0 or pg_catalog.strpos(def, '''library-assistant''') = 0
     or pg_catalog.strpos(def, '''independent_output''') = 0 then
    missing := missing || ' the earlier kinds (rejoinder, library_question, independent_output) are lost;';
  end if;
  if pg_catalog.strpos(def, '''sayegh-v2''') = 0 or pg_catalog.strpos(def, 'sayegh_v2_enabled') = 0
     or pg_catalog.strpos(def, '''lawyer30_offer_v4''') = 0 then
    missing := missing || ' the sayegh-v2 / flag / LAWYER30 credit rules are missing;';
  end if;
  if not coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
                    where p.oid = to_regprocedure(fn)), false) then
    missing := missing || ' not SECURITY DEFINER with search_path = '''';';
  end if;
  if has_function_privilege('anon', fn, 'EXECUTE') or has_function_privilege('authenticated', fn, 'EXECUTE') then
    missing := missing || ' callable by anon / authenticated;';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role')
     and not has_function_privilege('service_role', fn, 'EXECUTE') then
    missing := missing || ' service_role cannot execute it;';
  end if;
  if missing <> '' then
    raise exception 'l21_sayegh_v2_credit verify:%', missing;
  end if;
  raise notice 'l21_sayegh_v2_credit verify: OK — ai_start_run_with_credit keeps every earlier kind; sayegh-v2 takes a drafting work (founder or LAWYER30) only while sayegh_v2_enabled; definer, search_path '''', service role only';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261220_51 Sayegh v2: ai_start_run_with_credit pays sayegh-v2 with a drafting work while sayegh_v2_enabled (staging)' as migration,
       coalesce((select pg_catalog.strpos(pg_catalog.pg_get_functiondef(p.oid), '''lawyer30_offer_v4''') > 0
                   from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'public' and p.proname = 'ai_start_run_with_credit' limit 1), false)
       as ok, true;
