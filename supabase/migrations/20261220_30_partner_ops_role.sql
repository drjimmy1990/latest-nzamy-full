-- =============================================================================
-- Migration: 20261220_30_partner_ops_role.sql  (batch l21, owner package v4.5,
-- file 01 «دور الشريك التنفيذي partner_ops», TC-16 / TC-17 / TC-18)
-- =============================================================================
-- PURPOSE
--   A fourth staff role, partner_ops («شريك تنفيذي — عمليات ومتابعة»). What it
--   may do in the admin console is src/lib/auth/staffRoles.ts (STAFF_MATRIX);
--   this file makes the database agree:
--     1. public.platform_staff.staff_role accepts 'partner_ops'
--        (platform_staff_role_check: super_admin / operations / auditor /
--        partner_ops). Nothing else changes for the other three roles.
--     2. public.claim_payment_refund — the only database gate of a refund —
--        accepts a super_admin OR a partner_ops actor (still an admin by
--        profiles.user_type). Re-created from its only body (20261022_32);
--        every other line is unchanged. The refund route writes the partner's
--        typed reason to admin_audit_events before this claim, and
--        finish_payment_refund writes the refund row after, as before.
--     3. The library administration stays closed to partner_ops at the
--        database too, not only in the API (owner file 01 §1: «محظورة تماماً»):
--        the session policies that let ANY admin read or change library issue
--        reports and the legislative journal now leave partner_ops out
--        (public.staff_role() = 'partner_ops'). For every other admin they
--        answer exactly as before.
--     3b. (l21 fixer, review money L1) three more admin-wide session write
--        policies leave partner_ops out, on tables whose admin routes the
--        owner's file 01 forbids him (staff / invitations, broadcasts,
--        entitlement grants): invitations_admin_all (20261016_09 body: a raw
--        insert could mint a colleague-invite code with a library trial),
--        broadcasts_admin_all (20261016_09 body), and
--        entitlement_requests_admin_update (20260716_security_hardening body).
--        Same name, command, roles and is_admin() as their latest bodies, plus
--        `public.staff_role() is distinct from 'partner_ops'`; every other
--        admin role is unchanged.
--
-- IDEMPOTENT and order-tolerant: the constraint is dropped and re-added, the
-- function is create-or-replace, the policies drop-if-exists + create. A part
-- whose table / function is not there yet is skipped with a NOTICE.
-- Re-running 20261022_32 (refund) or 20261203_70 (journal) puts their older
-- bodies back: run this file again after either.
--
-- RUN ORDER: BEFORE or WITH the l21 deploy. Either order fails closed: before
-- this file a partner_ops row cannot be written (CHECK), and the old code reads
-- an unknown role as auditor.
--
-- ROLLBACK (only while no platform_staff row is partner_ops)
--   alter table public.platform_staff drop constraint platform_staff_role_check;
--   alter table public.platform_staff add constraint platform_staff_role_check
--     check (staff_role in ('super_admin', 'operations', 'auditor'));
--   then re-run 20261022_32 (refund claim) and 20261203_70 (journal policies).
-- =============================================================================

set lock_timeout = '5s';

begin;

-- ── 0. Prerequisites ─────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.platform_staff') is null then
    raise exception '20261220_30: public.platform_staff does not exist — run 20261019_30 first';
  end if;
end $$;

-- ── 1. platform_staff_role_check: the fourth role ────────────────────────────
do $$
declare
  bad bigint;
begin
  select count(*) into bad from public.platform_staff
   where staff_role not in ('super_admin', 'operations', 'auditor', 'partner_ops');
  if bad > 0 then
    raise exception '20261220_30: % platform_staff row(s) hold a role outside the four — fix them first', bad;
  end if;
end $$;

alter table public.platform_staff drop constraint if exists platform_staff_role_check;
alter table public.platform_staff add constraint platform_staff_role_check
  check (staff_role in ('super_admin', 'operations', 'auditor', 'partner_ops'));

comment on table public.platform_staff is
  'Owner ٢١٠ (20261019_30) + l21 (20261220_30): the staff role of each Nezamy admin — super_admin / operations / auditor / partner_ops. profiles.user_type = ''admin'' says who is staff; this says which kind. Read by admins (RLS, public.is_admin()); written by the service role only. See src/lib/auth/staffRoles.ts.';

-- ── 2. claim_payment_refund: super_admin or partner_ops ──────────────────────
do $$
begin
  if to_regclass('public.payment_orders') is null then
    raise notice '20261220_30: public.payment_orders does not exist yet — the refund claim is left for a later run';
    return;
  end if;
  execute $fn$
create or replace function public.claim_payment_refund(p_order uuid, p_actor uuid, p_method text)
returns jsonb language plpgsql security definer set search_path = '' as $body$
declare o public.payment_orders%rowtype; job jsonb;
begin
  -- l21 (owner file 01 §2): the executive partner refunds too, monitored.
  if not exists (select 1 from public.platform_staff s join public.profiles p on p.id = s.user_id
                 where s.user_id = p_actor and s.staff_role in ('super_admin', 'partner_ops') and p.user_type = 'admin') then
    raise exception 'refund_not_authorized' using errcode = '42501';
  end if;
  if p_method is null or p_method not in ('void','refund') then raise exception 'invalid_refund_method' using errcode = '22023'; end if;
  select * into o from public.payment_orders where id = p_order for update;
  if not found or o.status <> 'paid' or o.fulfilled_at is null or o.merchant <> 'platform' then return null; end if;
  if o.metadata ? 'refund_job' and o.metadata -> 'refund_job' ->> 'state' is distinct from 'retryable' then return null; end if;
  job := jsonb_build_object('token',gen_random_uuid(),'state','processing','method',p_method,'actor_id',p_actor,'started_at',now());
  update public.payment_orders set metadata = metadata || jsonb_build_object('refund_job',job) where id = p_order;
  return job;
end $body$
$fn$;
  execute 'revoke all on function public.claim_payment_refund(uuid,uuid,text) from public, anon, authenticated';
  execute 'grant execute on function public.claim_payment_refund(uuid,uuid,text) to service_role';
  raise notice '20261220_30: claim_payment_refund now accepts super_admin and partner_ops';
end $$;

-- ── 3. The library administration at the database: not for partner_ops ─────
do $$
begin
  if to_regprocedure('public.staff_role()') is null or to_regprocedure('public.is_admin()') is null then
    raise notice '20261220_30: public.staff_role() / is_admin() missing — the library policies are left for a later run';
    return;
  end if;

  if to_regclass('public.library_issue_reports') is not null then
    execute 'drop policy if exists "issue reports own read" on public.library_issue_reports';
    execute $p$create policy "issue reports own read" on public.library_issue_reports for select
      using (user_id = auth.uid()
             or (public.is_admin() and public.staff_role() is distinct from 'partner_ops'))$p$;
    execute 'drop policy if exists "issue reports admin" on public.library_issue_reports';
    execute $p$create policy "issue reports admin" on public.library_issue_reports for update
      using (public.is_admin() and public.staff_role() is distinct from 'partner_ops')
      with check (public.is_admin() and public.staff_role() is distinct from 'partner_ops')$p$;
  else
    raise notice '20261220_30: public.library_issue_reports does not exist — skipped';
  end if;

  -- 3b (l21 fixer, money L1): invitations / broadcasts / entitlement requests
  if to_regclass('public.invitations') is not null then
    execute 'drop policy if exists invitations_admin_all on public.invitations';
    execute $p$create policy invitations_admin_all on public.invitations for all to authenticated
      using (public.is_admin() and public.staff_role() is distinct from 'partner_ops')
      with check (public.is_admin() and public.staff_role() is distinct from 'partner_ops')$p$;
  else
    raise notice '20261220_30: public.invitations does not exist — skipped';
  end if;
  if to_regclass('public.broadcasts') is not null then
    execute 'drop policy if exists broadcasts_admin_all on public.broadcasts';
    execute $p$create policy broadcasts_admin_all on public.broadcasts for all to authenticated
      using (public.is_admin() and public.staff_role() is distinct from 'partner_ops')
      with check (public.is_admin() and public.staff_role() is distinct from 'partner_ops')$p$;
  else
    raise notice '20261220_30: public.broadcasts does not exist — skipped';
  end if;
  if to_regclass('public.entitlement_requests') is not null then
    execute 'drop policy if exists "entitlement_requests_admin_update" on public.entitlement_requests';
    execute $p$create policy "entitlement_requests_admin_update" on public.entitlement_requests
      for update using (public.is_admin() and public.staff_role() is distinct from 'partner_ops')$p$;
  else
    raise notice '20261220_30: public.entitlement_requests does not exist — skipped';
  end if;

  if to_regclass('public.journal_entries') is not null then
    execute 'drop policy if exists journal_entries_admin_all on public.journal_entries';
    execute $p$create policy journal_entries_admin_all on public.journal_entries for all to authenticated
      using (public.is_admin() and public.staff_role() is distinct from 'partner_ops')
      with check (public.is_admin() and public.staff_role() is distinct from 'partner_ops')$p$;
  end if;
  if to_regclass('public.journal_issues') is not null then
    execute 'drop policy if exists journal_issues_admin_all on public.journal_issues';
    execute $p$create policy journal_issues_admin_all on public.journal_issues for all to authenticated
      using (public.is_admin() and public.staff_role() is distinct from 'partner_ops')
      with check (public.is_admin() and public.staff_role() is distinct from 'partner_ops')$p$;
  end if;
  if to_regclass('public.journal_issue_entries') is not null then
    execute 'drop policy if exists journal_issue_entries_admin_all on public.journal_issue_entries';
    execute $p$create policy journal_issue_entries_admin_all on public.journal_issue_entries for all to authenticated
      using (public.is_admin() and public.staff_role() is distinct from 'partner_ops')
      with check (public.is_admin() and public.staff_role() is distinct from 'partner_ops')$p$;
  end if;
  if to_regclass('public.journal_issue_sends') is not null then
    execute 'drop policy if exists journal_issue_sends_admin_read on public.journal_issue_sends';
    execute $p$create policy journal_issue_sends_admin_read on public.journal_issue_sends for select to authenticated
      using (public.is_admin() and public.staff_role() is distinct from 'partner_ops')$p$;
  end if;
end $$;

-- ── 4. Verify (raises) ───────────────────────────────────────────────────────
do $$
declare
  def text;
  missing text := '';
  pol record;
begin
  select pg_get_constraintdef(c.oid) into def from pg_constraint c
   where c.conrelid = 'public.platform_staff'::regclass and c.conname = 'platform_staff_role_check';
  if def is null or strpos(def, 'partner_ops') = 0 or strpos(def, 'super_admin') = 0
     or strpos(def, 'operations') = 0 or strpos(def, 'auditor') = 0 then
    missing := missing || ' platform_staff_role_check does not list the four roles;';
  end if;

  if to_regprocedure('public.claim_payment_refund(uuid,uuid,text)') is not null then
    select pg_get_functiondef(p.oid) into def from pg_proc p where p.oid = 'public.claim_payment_refund(uuid,uuid,text)'::regprocedure;
    if strpos(def, '''partner_ops''') = 0 or strpos(def, '''super_admin''') = 0 or strpos(def, 'user_type = ''admin''') = 0 then
      missing := missing || ' claim_payment_refund does not admit exactly super_admin / partner_ops admins;';
    end if;
    if not exists (select 1 from pg_proc where oid = 'public.claim_payment_refund(uuid,uuid,text)'::regprocedure
                    and prosecdef and proconfig @> array['search_path=""']) then
      missing := missing || ' claim_payment_refund is not SECURITY DEFINER with search_path '''';';
    end if;
    if has_function_privilege('authenticated', 'public.claim_payment_refund(uuid,uuid,text)', 'EXECUTE')
       or has_function_privilege('anon', 'public.claim_payment_refund(uuid,uuid,text)', 'EXECUTE') then
      missing := missing || ' a session role executes claim_payment_refund;';
    end if;
  end if;

  for pol in
    select c.relname, p.polname, coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') as expr
      from pg_policy p join pg_class c on c.oid = p.polrelid
      join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
     where c.relname in ('library_issue_reports', 'journal_entries', 'journal_issues', 'journal_issue_entries', 'journal_issue_sends')
       and coalesce(pg_get_expr(p.polqual, p.polrelid), '') || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') like '%is_admin()%'
  loop
    if strpos(pol.expr, 'partner_ops') = 0 then
      missing := missing || format(' policy %s on %s lets partner_ops in;', pol.polname, pol.relname);
    end if;
  end loop;

  for pol in
    select c.relname, p.polname, coalesce(pg_get_expr(p.polqual, p.polrelid), '') || ' ' || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') as expr
      from pg_policy p join pg_class c on c.oid = p.polrelid
      join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
     where (c.relname, p.polname) in (('invitations', 'invitations_admin_all'), ('broadcasts', 'broadcasts_admin_all'),
                                      ('entitlement_requests', 'entitlement_requests_admin_update'))
  loop
    if strpos(pol.expr, 'partner_ops') = 0 or strpos(pol.expr, 'is_admin()') = 0 then
      missing := missing || format(' policy %s on %s lets partner_ops in (or lost is_admin());', pol.polname, pol.relname);
    end if;
  end loop;

  if missing <> '' then
    raise exception '20261220_30 verify:%', missing;
  end if;
  raise notice '20261220_30 verify: OK — platform_staff takes partner_ops; refund claim admits super_admin and partner_ops admins only; library issue reports, journal, invitations, broadcasts and entitlement-request session policies leave partner_ops out';
end $$;

commit;

notify pgrst, 'reload schema';

select '20261220_30 partner_ops staff role (check + refund claim + library policies)' as migration, true;
