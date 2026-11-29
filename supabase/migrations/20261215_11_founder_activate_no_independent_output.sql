-- =============================================================================
-- Migration: 20261215_11_founder_activate_no_independent_output.sql   (verify id: l20_founder_no_output)
-- =============================================================================
-- PURPOSE (owner package 28 Nov 2026, LAWYER30 spec v3.4 §7.2 item 2 and
-- T-LIB30-21; batch l20 «campaign» — the data side of the /founder cleanup
-- the «campaignui» builder makes in the code)
--
--   The founder membership no longer includes «الأداة المتخصصة الإضافية /
--   المخرج المستقل» (`independent_output`). The offer is: 6 drafting works
--   (drafting_work 6) + the library for a year (lib-founder 365 days) + 100
--   library-assistant points (library_question 20 × 5) + the badge + the
--   lifetime 15 % discount.
--
--   public.founder_activate(uuid) is re-created from its LATEST body
--   (20261127_10 §4; 20261101_10 and 20261124_10 are older, nothing later
--   re-creates it) with exactly two changes:
--     1. the `independent_output` credit row is no longer written for a NEW
--        activation (drafting_work 6 and library_question 20 stay, word for
--        word, so the older _verify checks «'library_question', 20, 20» pass);
--     2. `set search_path = ''` (was `public, pg_temp`): every table and
--        function in the body is already schema-qualified, and pg_catalog is
--        always searched first.
--   Nothing else changes: the seat lock, pending_verification, the oversell
--   rule, the live-hold test (reserved_until > now()), the library grant
--   (library_grant_access — which starts the founder's 365 days at the END of
--   any running library grant, e.g. the LAWYER30 free month: T-LIB30-13), the
--   badge and the metadata.
--
--   NO DATA CHANGE ON PURPOSE: a member who was activated before this file
--   keeps the independent_output credit he was sold (membership_credits rows
--   are untouched, the kind CHECK keeps 'independent_output').
--
-- HOW TO RUN:
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261215_11_founder_activate_no_independent_output.sql
--   Expect: NOTICE  l20_founder_no_output verify: OK …  and a row with `t`.
--   Rows changed: none (one function replaced).
--
-- RUN ORDER: BEFORE OR AFTER THE DEPLOY (independent of the code). Requires
-- 20261127_10 (on prod). Safe to run any number of times.
--
-- ROLLBACK: re-run section 4 of 20261127_10_founder_pay_before_verification.sql.
-- =============================================================================

begin;
set local lock_timeout = '10s';

do $pre$
begin
  if to_regprocedure('public.founder_activate(uuid)') is null
     or pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.founder_activate(uuid)'::regprocedure), 'pending_verification') = 0 then
    raise exception '20261215_11: run 20261127_10_founder_pay_before_verification.sql first';
  end if;
  if to_regprocedure('public.library_grant_access(uuid, text, text, integer, uuid, uuid, text, text)') is null
     or to_regprocedure('public.founder_seat_counted(uuid, uuid)') is null
     or to_regprocedure('public.merge_payment_order_metadata(uuid, jsonb)') is null then
    raise exception '20261215_11: library_grant_access / founder_seat_counted / merge_payment_order_metadata is missing';
  end if;
end
$pre$;

-- ── founder_activate: 20261127_10 §4 without independent_output ─────────────
create or replace function public.founder_activate(p_order uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  c_campaign constant text := 'founder-2026';
  v_order    record;
  v_own      record;   -- the seat that carries p_order
  v_cur      record;   -- the user's OTHER reserved, pending_verification or active seat
  v_lim      record;
  v_taken    int;
  v_target   uuid;
  v_ends     timestamptz := now() + interval '12 months';
  v_verified boolean;
  v_oversold boolean := false;
begin
  if p_order is null then
    raise exception 'founder_activate: p_order is required' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('founder_seats:founder-2026'));

  select o.id, o.user_id, o.kind, o.status into v_order from public.payment_orders o where o.id = p_order;
  if v_order.id is null or v_order.kind <> 'membership' then
    raise exception 'founder_activate: % is not a membership order', p_order using errcode = '22023';
  end if;
  if v_order.status <> 'paid' then
    return 'not_paid';
  end if;

  select s.id, s.status, s.reserved_until into v_own from public.founder_seats s where s.order_id = p_order;
  if v_own.status in ('active', 'revoked') then
    return 'already';
  end if;

  select s.id, s.status, s.reserved_until into v_cur
    from public.founder_seats s
   where s.campaign_id = c_campaign and s.user_id = v_order.user_id
     and s.status in ('reserved', 'pending_verification', 'active') and s.id is distinct from v_own.id;
  if v_cur.status in ('active', 'pending_verification') then
    perform public.merge_payment_order_metadata(p_order, '{"founder": "already_member"}'::jsonb);
    return 'already';
  end if;

  v_verified := exists (select 1 from public.lawyer_profiles lp
                         where lp.user_id = v_order.user_id and lp.verification_status = 'verified');
  -- 20261127_10 (decision 1): only a PENDING lawyer waits; a rejected,
  -- suspended or missing lawyer row is the refund case it always was
  if not v_verified
     and not exists (select 1 from public.lawyer_profiles lp
                      where lp.user_id = v_order.user_id and lp.verification_status = 'pending') then
    perform public.merge_payment_order_metadata(p_order, '{"founder": "not_verified"}'::jsonb);
    return 'not_verified';
  end if;

  -- 20261127_10 (decision 2): a PAID order is never refused for want of a
  -- seat. A seat that is not already counted (the order's own live
  -- reservation or pending seat, or the user's other live reservation that
  -- this call takes over) is taken past capacity when none is free, and the
  -- order is marked founder_oversold for the admin.
  if not (coalesce(v_own.status = 'pending_verification', false)
          or coalesce(v_own.status = 'reserved' and v_own.reserved_until > now(), false)
          or coalesce(v_cur.reserved_until > now(), false)) then
    select * into v_lim from public.founder_campaign_limits();
    select count(*) into v_taken
      from public.founder_seats s
     where s.campaign_id = c_campaign
       and s.id is distinct from v_own.id
       and s.id is distinct from v_cur.id
       and (s.status in ('active', 'pending_verification')
            or (s.status = 'reserved' and s.reserved_until > now()))
       and public.founder_seat_counted(s.user_id, s.order_id);
    v_oversold := v_taken >= v_lim.capacity;
  end if;

  if not v_verified then
    -- paid, licence not checked yet: the seat is held (counted, never
    -- expiring) until the admin approves (→ this function again) or rejects
    -- (→ the full refund, founder_revoke)
    if v_own.id is not null then
      if v_cur.id is not null then
        update public.founder_seats set status = 'released' where id = v_cur.id;
      end if;
      v_target := v_own.id;
      update public.founder_seats
         set status = 'pending_verification', reserved_until = null
       where id = v_target;
    elsif v_cur.id is not null then
      v_target := v_cur.id;
      update public.founder_seats
         set order_id = p_order, status = 'pending_verification', reserved_until = null
       where id = v_target;
    else
      insert into public.founder_seats (campaign_id, user_id, order_id, status)
      values (c_campaign, v_order.user_id, p_order, 'pending_verification')
      returning id into v_target;
    end if;
    perform public.merge_payment_order_metadata(p_order,
      case when v_oversold then '{"founder": "pending_verification", "founder_oversold": true}'::jsonb
           else '{"founder": "pending_verification"}'::jsonb end);
    return 'pending_verification';
  end if;

  if v_own.id is not null then
    if v_cur.id is not null then
      update public.founder_seats set status = 'released' where id = v_cur.id;
    end if;
    v_target := v_own.id;
    update public.founder_seats
       set status = 'active', activated_at = now(), ends_at = v_ends
     where id = v_target;
  elsif v_cur.id is not null then
    v_target := v_cur.id;
    update public.founder_seats
       set order_id = p_order, status = 'active', activated_at = now(), ends_at = v_ends
     where id = v_target;
  else
    insert into public.founder_seats (campaign_id, user_id, order_id, status, activated_at, ends_at)
    values (c_campaign, v_order.user_id, p_order, 'active', now(), v_ends)
    returning id into v_target;
  end if;

  insert into public.membership_credits (seat_id, user_id, kind, total, remaining, ends_at)
  values (v_target, v_order.user_id, 'drafting_work', 6, 6, v_ends),
         -- 20261124_10 (owner ٨ / ١٥ / ١٨): 100 founder points for the library
         -- assistant only = 20 questions at 5 points, ending with the seat
         (v_target, v_order.user_id, 'library_question', 20, 20, v_ends);

  perform public.library_grant_access(v_order.user_id, 'lib-founder', 'purchase', 365, null,
                                      p_order, 'founder membership', null);

  update public.lawyer_profiles set founder_badge = true where user_id = v_order.user_id;

  -- founder_oversold is written only when THIS call took a seat past
  -- capacity; a pending seat activated later keeps the flag it got then
  perform public.merge_payment_order_metadata(p_order,
    case when v_oversold then '{"founder": "activated", "founder_oversold": true}'::jsonb
         else '{"founder": "activated"}'::jsonb end);
  return 'activated';
end $$;

comment on function public.founder_activate(uuid) is
  'Activates the founder membership of a PAID membership order under the seats lock (20261101_10): activated | already | not_paid | not_verified | pending_verification. Never full since 20261127_10 (decision 2): a seat past capacity is still given and metadata.founder_oversold = true. A pending lawyer (20261127_10, decision 1) gets a pending_verification seat (counted, never expiring) until the admin approves him — then this function again activates it. Seat active 12 months, credits drafting_work 6 + library_question 20 (20261124_10: 100 points for the library assistant at 5 a question; no independent_output since 20261215_11, LAWYER30 spec v3.4 §7.2), lib-founder 365 days from the end of any running library grant, badge. not_verified writes metadata.founder. Does not check the window. Service role only.';

revoke all on function public.founder_activate(uuid) from public, anon, authenticated;
grant execute on function public.founder_activate(uuid) to service_role;

-- ── verify ───────────────────────────────────────────────────────────────────
do $verify$
declare
  def text := pg_catalog.pg_get_functiondef('public.founder_activate(uuid)'::regprocedure);
  missing text := '';
begin
  if pg_catalog.strpos(def, 'independent_output') > 0 then
    missing := missing || ' founder_activate still writes independent_output;';
  end if;
  if pg_catalog.strpos(def, '''drafting_work'', 6, 6') = 0 or pg_catalog.strpos(def, '''library_question'', 20, 20') = 0 then
    missing := missing || ' founder_activate lost drafting_work 6 or library_question 20;';
  end if;
  if pg_catalog.strpos(def, 'founder_oversold') = 0 or pg_catalog.strpos(def, 'pending_verification') = 0
     or pg_catalog.strpos(def, 'reserved_until > now()') = 0 or pg_catalog.strpos(def, 'library_grant_access') = 0 then
    missing := missing || ' founder_activate lost its oversell / pending / live-hold / library grant step;';
  end if;
  if not coalesce((select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_catalog.pg_proc p
                    where p.oid = 'public.founder_activate(uuid)'::regprocedure), false) then
    missing := missing || ' founder_activate is not SECURITY DEFINER with search_path = '''';';
  end if;
  if has_function_privilege('anon', 'public.founder_activate(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.founder_activate(uuid)', 'EXECUTE') then
    missing := missing || ' founder_activate is callable by anon / authenticated;';
  end if;
  if missing <> '' then
    raise exception 'l20_founder_no_output verify:%', missing;
  end if;
  raise notice 'l20_founder_no_output verify: OK — founder_activate writes drafting_work 6 + library_question 20 (no independent_output), definer with search_path '''', service role only';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261215_11 founder_activate without independent_output (LAWYER30 v3.4 §7.2)' as migration,
       pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.founder_activate(uuid)'::regprocedure), 'independent_output') = 0 as ok, true;
