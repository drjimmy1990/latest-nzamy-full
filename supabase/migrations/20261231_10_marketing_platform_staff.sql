-- =============================================================================
-- 20261231_10_marketing_platform_staff.sql — marketing role unlock (2026-12-07)
--
-- WHY
--   20261230_10 added a fifth staff role, `marketing` («تسويق»): an admin by
--   profiles.user_type that holds ONLY outreach.manage, and took it out of
--   public.is_admin() (ruling R1). Eight more functions still read
--   profiles.user_type = 'admin' as "full staff" and would have let a
--   marketing account:
--     - open the paid library (library_access_for → 'admin');
--     - get every admin's notifications (library_monitor_notify_admins — the
--       fan-out every server alert uses — and request_attachment_hold_lift);
--     - skip the library device limit (library_device_check — no caller today,
--       kept consistent for any later one);
--     - be refused as a library lock target (library_security_lock_create);
--     - publish community texts with no review (community_review_on_write);
--     - send unlimited service requests (service_requests_request_limit);
--     - be left at 0 points on a library grant though the app gates it
--       (library_grant_points_topup).
--   The app now answers the same through one shared check
--   (src/lib/auth/platformStaff.ts, staffMayActAsPlatformStaff); this
--   migration is the database's half.
--
-- WHAT
--   1. public.acts_as_platform_staff(uuid): an admin whose platform_staff role
--      is super_admin, operations, auditor or partner_ops — no row is an
--      auditor, as requireStaff. A positive list: a role added later is not
--      staff here until it is listed (platform_staff_role_check allows only
--      the five, so today this equals is_admin()'s «not marketing»).
--      SECURITY DEFINER, search_path ''. EXECUTE: service_role and the owner
--      of every function below (postgres on production — not a superuser
--      there — so without it the notices would fail and be swallowed as a
--      warning); never anon / authenticated.
--   2. The eight functions, re-created from their LATEST bodies (identical to
--      production's pg_get_functiondef, read 2026-12-07) with only the admin
--      test changed to «admin AND acts_as_platform_staff(...)». CREATE OR
--      REPLACE keeps each function's owner, grants and triggers.
--   3. A self-check that raises.
--
-- KEPT AS THEY ARE (each reads 'admin' but is safe for marketing):
--   is_admin() / staff_role()          R1, 20261230_10 already leaves marketing out
--   office_features_locked / office_plan_level   the same answer either way
--   marketplace_assign_lawyer          an assignee test, permissive only toward staff routing
--   is_test_account                    restrictive (an admin is never a test account)
--   phone_otp_gate / pw_reset_target / account_device_gate / account_device_self_remove
--                                      the account's OWN sign-in rules (staff rows counted too)
--   admin_mfa_backup_codes_replace     the admin MFA rule applies to marketing too
--   request_account_deletion / account_deletion_request_for   protective (an admin is not self-deleted)
--   admin_change_account_type          service_role only, behind requireStaff in the app
--   library_counter_real               public counters (staff excluded from the numbers)
--   claim_payment_refund / restricted_case_access_approve     already name their roles
--   handle_new_user / redeem_account_coupon                   type labels, not staff tests
--
-- ORDER
--   After 20261230_10 (needs the marketing role). Run it BEFORE deploying the
--   code that makes the role assignable. Run as supabase_admin, like every
--   migration (it replaces functions other roles own). Idempotent: twice is
--   the same as once.
--   A later re-run of any file below puts its function back to the admin-only
--   test: _verify.sql «verify:marketing_platform_staff» turns f — run this
--   one again.
--     library_access_for              20261202_50_l12_rules.sql
--     library_monitor_notify_admins   20261031_10_library_activity_monitor.sql
--     request_attachment_hold_lift    20261206_11_attachment_hold_owner.sql
--     library_device_check            20261108_20_library_device_limit.sql
--     library_security_lock_create    20261103_10_library_auto_lock_hours.sql
--     community_review_on_write       20261127_60_community_review_devices_freeze.sql
--     service_requests_request_limit  20261228_30_l27_request_limit.sql
--     library_grant_points_topup      20261209_50_l19_library_grant_points_topup.sql
--
-- ROLLBACK
--   Re-create the eight functions from the files above (their create or
--   replace blocks only), then
--     drop function public.acts_as_platform_staff(uuid);
--   and remove the verify:marketing_platform_staff block from _verify.sql.
--
-- Docker: supabase/tests/rls/marketing_platform_staff.test.sql
-- =============================================================================

set lock_timeout = '5s';

begin;

-- ── 0. Prerequisites ─────────────────────────────────────────────────────────
do $$
declare
  fn text;
begin
  if to_regclass('public.platform_staff') is null or to_regclass('public.profiles') is null then
    raise exception '20261231_10: public.platform_staff / public.profiles missing — run 20261019_30, 20261220_30 and 20261230_10 first';
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint c
                  where c.conrelid = 'public.platform_staff'::regclass and c.conname = 'platform_staff_role_check'
                    and pg_catalog.strpos(pg_catalog.pg_get_constraintdef(c.oid), 'marketing') > 0) then
    raise exception '20261231_10: platform_staff_role_check has no marketing role — run 20261230_10 first';
  end if;
  -- Only REPLACED here: a missing function would be created with PUBLIC execute.
  foreach fn in array array[
    'public.library_access_for(uuid)',
    'public.library_monitor_notify_admins(text, text, text)',
    'public.request_attachment_hold_lift(bigint, text)',
    'public.library_device_check(uuid, text, text)',
    'public.library_security_lock_create(uuid, uuid, text, timestamp with time zone)',
    'public.community_review_on_write()',
    'public.service_requests_request_limit()',
    'public.library_grant_points_topup(uuid)'
  ] loop
    if to_regprocedure(fn) is null then
      raise exception '20261231_10: % does not exist — run its own migration first (this one only replaces it)', fn;
    end if;
  end loop;
end
$$;

-- ── 1. The shared check ──────────────────────────────────────────────────────
create or replace function public.acts_as_platform_staff(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.id = p_user and p.user_type = 'admin')
     and coalesce((select s.staff_role from public.platform_staff s where s.user_id = p_user), 'auditor')
         in ('super_admin', 'operations', 'auditor', 'partner_ops');
$$;

comment on function public.acts_as_platform_staff(uuid) is
  '20261231_10 (marketing role unlock): true for an admin whose platform_staff role is super_admin, operations, auditor or partner_ops (no row = auditor, as requireStaff); false for a marketing admin, any other account and null. The database half of staffMayActAsPlatformStaff (src/lib/auth/platformStaff.ts).';

revoke all on function public.acts_as_platform_staff(uuid) from public;
revoke all on function public.acts_as_platform_staff(uuid) from anon, authenticated;
grant execute on function public.acts_as_platform_staff(uuid) to service_role;

-- ── 2. The eight functions (latest bodies; only the admin test changes) ─────

create or replace function public.library_access_for(p_user uuid)
returns table (allowed boolean, account_key text, via text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_type     text;
  v_kind     text;
  v_key      text;
  v_override boolean;
  v_expires  timestamptz;
  v_with_sub boolean;
  v_map      jsonb;
begin
  if p_user is null then
    raise exception 'library_access_for: p_user is required' using errcode = '22023';
  end if;

  select pr.user_type into v_type from public.profiles pr where pr.id = p_user;
  if v_type is null then
    return query select false, null::text, 'no_profile'::text;
    return;
  end if;
  -- 20261231_10 (marketing role unlock): the admin account is platform staff only. A
  -- marketing admin gets no account key, so only an exception opens the library to it.
  if v_type = 'admin' and public.acts_as_platform_staff(p_user) then
    return query select true, 'admin'::text, 'admin'::text;
    return;
  end if;

  if v_type = 'lawyer' then
    select lp.practice_kind into v_kind from public.lawyer_profiles lp where lp.user_id = p_user;
  end if;
  v_key := case
    when v_type = 'lawyer' then case when v_kind = 'consultant' then 'consultant' else 'lawyer' end
    when v_type in ('firm', 'individual', 'provider') then v_type
    when v_type in ('corporate', 'micro', 'government', 'ngo') then 'business'
    else null end;

  select o.allowed, o.expires_at, o.ends_with_subscription
    into v_override, v_expires, v_with_sub
    from public.library_access_user_overrides o where o.user_id = p_user;
  -- l12_rules (Q94a): an exception with an end is in force only while its
  -- date is ahead or, when it ends with the subscription, while a library
  -- grant covers now. Out of force it is ignored (the type's switch answers).
  if v_override is not null and (
       (v_expires is null and not coalesce(v_with_sub, false))
       or (v_expires is not null and v_expires > now())
       or (coalesce(v_with_sub, false) and exists (
             select 1 from public.library_access_grants g
              where g.user_id = p_user and g.starts_at <= now() and g.ends_at > now()))) then
    return query select v_override, v_key, 'override'::text;
    return;
  end if;

  if v_key is null then
    return query select false, null::text, 'type'::text;
    return;
  end if;

  select ps.value into v_map from public.platform_settings ps where ps.key = 'library_access_by_account_type';
  return query select
    case when jsonb_typeof(v_map -> v_key) = 'boolean' then (v_map ->> v_key)::boolean
         else v_key = 'lawyer' end,
    v_key, 'type'::text;
end;
$$;

create or replace function public.library_monitor_notify_admins(p_title text, p_body text, p_href text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if to_regclass('public.notifications') is null then
    return;
  end if;
  begin
    if exists (select 1 from information_schema.columns c
                where c.table_schema = 'public' and c.table_name = 'notifications' and c.column_name = 'href') then
      execute 'insert into public.notifications (user_id, title, body, href)
               select p.id, $1, $2, $3 from public.profiles p where p.user_type = ''admin'' and public.acts_as_platform_staff(p.id)'
        using p_title, p_body, p_href;
    else
      execute 'insert into public.notifications (user_id, title, body)
               select p.id, $1, $2 from public.profiles p where p.user_type = ''admin'' and public.acts_as_platform_staff(p.id)'
        using p_title, p_body;
    end if;
  exception when others then
    raise warning 'library_monitor_notify_admins: % %', sqlstate, sqlerrm;
  end;
end;
$$;

create or replace function public.request_attachment_hold_lift(p_id bigint, p_reason text)
returns bigint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_doc    record;
  v_sr     record;
  v_id     bigint;
  v_reason text := left(btrim(coalesce(p_reason, '')), 500);
  v_name   text;
  v_title  text;
  v_body   text;
  v_href   boolean;
begin
  if v_uid is null then
    raise exception 'request_attachment_hold_lift: sign in' using errcode = '42501';
  end if;
  select a.id, a.request_id, a.owner_user_id, a.file_name, coalesce(a.legal_hold, false) as legal_hold
    into v_doc
    from public.attachments a where a.id = p_id;
  if not found or v_doc.request_id is null then
    raise exception 'request_attachment_hold_lift: no such file' using errcode = 'P0002';
  end if;
  select sr.id, sr.title, sr.requester_user_id, sr.assigned_to
    into v_sr
    from public.service_requests sr where sr.id = v_doc.request_id;
  -- coalesce: on a request with no assignee `assigned_to = v_uid` is NULL and
  -- NOT (false OR NULL) is NULL, which would let a stranger through. A
  -- non-party gets exactly the answer a missing file gets, before any other check.
  if not found or not coalesce(v_sr.requester_user_id = v_uid or v_sr.assigned_to = v_uid, false) then
    -- not a party: answered as "no such file", never "exists but not yours"
    raise exception 'request_attachment_hold_lift: no such file' using errcode = 'P0002';
  end if;
  if v_doc.owner_user_id = v_uid then
    raise exception 'request_attachment_hold_lift: the owner lifts his own hold' using errcode = '22023';
  end if;
  if not v_doc.legal_hold then
    raise exception 'request_attachment_hold_lift: the file is not on hold' using errcode = '22023';
  end if;

  select r.id into v_id
    from public.attachment_hold_lift_requests r
   where r.attachment_id = p_id and r.requested_by = v_uid
     and r.created_at > pg_catalog.now() - interval '24 hours'
   order by r.created_at desc
   limit 1;
  if v_id is not null then
    return v_id;
  end if;

  insert into public.attachment_hold_lift_requests (attachment_id, request_id, file_owner, requested_by, reason)
  values (p_id, v_doc.request_id, v_doc.owner_user_id, v_uid, v_reason)
  returning id into v_id;

  insert into public.admin_audit_events (actor_id, action, target_type, target_id, metadata)
  values (v_uid, 'attachment_hold_lift_requested', 'attachment', p_id::text,
          pg_catalog.jsonb_build_object('request_id', v_doc.request_id, 'lift_request_id', v_id,
                                        'file_owner', v_doc.owner_user_id, 'reason', v_reason));

  -- The notices are a courtesy: the request row and the audit row above stand
  -- even if a notice cannot be written.
  begin
    select nullif(btrim(p.display_name), '') into v_name from public.profiles p where p.id = v_uid;
    v_title := 'طلب رفع الحجز عن ملف';
    v_body  := pg_catalog.format('%s يطلب رفع الحجز القانوني عن الملف «%s» في الطلب «%s».%s',
                 coalesce(v_name, 'الطرف الآخر'),
                 coalesce(nullif(btrim(v_doc.file_name), ''), 'بلا اسم'),
                 coalesce(nullif(btrim(v_sr.title), ''), 'بلا عنوان'),
                 case when v_reason <> '' then ' السبب: ' || v_reason else '' end);
    v_href := exists (select 1 from information_schema.columns c
                       where c.table_schema = 'public' and c.table_name = 'notifications' and c.column_name = 'href');
    -- the owner may be a client or a lawyer (different pages): no link
    if v_doc.owner_user_id is not null then
      execute 'insert into public.notifications (user_id, title, body) values ($1, $2, $3)'
        using v_doc.owner_user_id, v_title, v_body || ' رفع الحجز إليك وحدك أو إلى الإدارة.';
    end if;
    if v_href then
      execute 'insert into public.notifications (user_id, title, body, href)
               select p.id, $1, $2, $3 from public.profiles p where p.user_type = ''admin'' and public.acts_as_platform_staff(p.id)'
        using v_title, v_body, '/dashboard/admin/audit-log';
    else
      execute 'insert into public.notifications (user_id, title, body)
               select p.id, $1, $2 from public.profiles p where p.user_type = ''admin'' and public.acts_as_platform_staff(p.id)'
        using v_title, v_body;
    end if;
  exception when others then
    raise warning 'request_attachment_hold_lift: notice not written (%): %', sqlstate, sqlerrm;
  end;

  return v_id;
end
$$;

create or replace function public.library_device_check(
  p_user        uuid,
  p_device_hash text,
  p_label       text)
returns table (
  status       text,
  device_limit int,
  device_id    uuid,
  devices      jsonb)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_enabled boolean;
  v_limit   int;
  v_type    text;
  v_label   text;
  v_row     public.user_devices;
  v_active  int;
  v_id      uuid;
begin
  if p_user is null or p_device_hash is null or p_device_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'library_device_check: invalid arguments' using errcode = '22023';
  end if;
  v_label := left(coalesce(nullif(btrim(p_label), ''), 'جهاز'), 120);

  select s.device_limit_enabled, s.device_limit
    into v_enabled, v_limit
    from public.library_monitor_settings s
   where s.id;
  v_limit := coalesce(v_limit, 2);
  if not coalesce(v_enabled, false) then
    return query select 'disabled'::text, v_limit, null::uuid, '[]'::jsonb;
    return;
  end if;

  -- Platform staff is exempt (20261231_10: every admin but a marketing account, which
  -- holds outreach.manage alone).
  select pr.user_type into v_type from public.profiles pr where pr.id = p_user;
  if v_type = 'admin' and public.acts_as_platform_staff(p_user) then
    return query select 'exempt'::text, v_limit, null::uuid, '[]'::jsonb;
    return;
  end if;

  -- One device decision per user at a time: two new devices arriving together
  -- cannot both see a free slot.
  perform pg_advisory_xact_lock(hashtextextended('library_device:' || p_user::text, 0));

  select d.* into v_row
    from public.user_devices d
   where d.user_id = p_user and d.device_hash = p_device_hash;

  if found and v_row.revoked_at is null then
    if v_row.last_seen < now() - interval '5 minutes' or v_row.label is distinct from v_label then
      update public.user_devices d
         set last_seen = now(), label = v_label
       where d.id = v_row.id;
    end if;
    return query select 'ok'::text, v_limit, v_row.id, '[]'::jsonb;
    return;
  end if;

  select count(*)::int into v_active
    from public.user_devices d
   where d.user_id = p_user and d.revoked_at is null;

  if v_active < v_limit then
    insert into public.user_devices as d (user_id, device_hash, label)
    values (p_user, p_device_hash, v_label)
    on conflict on constraint user_devices_user_hash_key do update
       set revoked_at = null, revoked_by = null, revoke_reason = null,
           label = excluded.label, first_seen = now(), last_seen = now()
    returning d.id into v_id;
    return query select 'registered'::text, v_limit, v_id, '[]'::jsonb;
    return;
  end if;

  return query
    select 'refused'::text, v_limit, null::uuid,
           coalesce((select jsonb_agg(jsonb_build_object(
                               'id', d.id, 'label', d.label,
                               'first_seen', d.first_seen, 'last_seen', d.last_seen)
                             order by d.last_seen desc)
                       from public.user_devices d
                      where d.user_id = p_user and d.revoked_at is null), '[]'::jsonb);
end;
$$;

create or replace function public.library_security_lock_create(
  p_user  uuid,
  p_admin uuid,
  p_note  text,
  p_until timestamptz default null)
returns setof public.library_security_locks
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_lock public.library_security_locks;
begin
  if p_user is null or p_admin is null or p_note is null or length(btrim(p_note)) = 0 or length(p_note) > 1000
     or (p_until is not null and p_until <= now()) then
    raise exception 'library_security_lock_create: invalid arguments' using errcode = '22023';
  end if;
  -- 20261231_10: platform staff cannot be locked; a marketing account's library can.
  if public.acts_as_platform_staff(p_user) then
    raise exception 'admin_target' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('library_read_quota:' || p_user::text, 0));

  update public.library_security_locks l
     set lifted_at = now(), lift_note = coalesce(l.lift_note, 'expired')
   where l.user_id = p_user and l.lifted_at is null
     and l.locked_until is not null and l.locked_until <= now();

  select * into v_lock from public.library_security_locks l
   where l.user_id = p_user and l.lifted_at is null;
  if found then
    -- 20261103_10: an open AUTOMATIC lock now ends by itself, so the staff
    -- decision replaces it (same row, same SEC reference) instead of being lost.
    if v_lock.reason <> 'admin' then
      update public.library_security_locks l
         set reason       = 'admin',
             note         = btrim(p_note),
             locked_by    = p_admin,
             locked_until = p_until,
             details      = coalesce(l.details, '{}'::jsonb) || jsonb_build_object(
                              'converted_from', l.reason,
                              'converted_at', now(),
                              'converted_locked_until', l.locked_until)
       where l.id = v_lock.id
       returning * into v_lock;
    end if;
    return next v_lock;
    return;
  end if;

  insert into public.library_security_locks (user_id, reason, note, locked_until, locked_by)
    values (p_user, 'admin', btrim(p_note), p_until, p_admin)
    returning * into v_lock;
  return next v_lock;
end;
$$;

create or replace function public.community_review_on_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  -- The service role (no JWT subject) and staff publish at once.
  if v_uid is null then
    return new;
  end if;
  -- 20261231_10: platform staff publishes at once; a marketing account's text is reviewed.
  if public.acts_as_platform_staff(v_uid) then
    return new;
  end if;
  if not public.community_prepublish_review_on() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.status = 'active' then
      new.status := 'pending_review';
      new.review_note := null;
      new.reviewed_at := null;
    end if;
  elsif tg_op = 'UPDATE' then
    -- A member's edit of a published or rejected text goes back to review.
    if old.status in ('active', 'closed', 'rejected') and new.status = old.status then
      new.status := 'pending_review';
      new.review_note := null;
      new.reviewed_at := null;
    end if;
  end if;
  return new;
end;
$$;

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
  -- 20261231_10: platform staff is exempt; a marketing account is limited like anyone.
  if v_type = 'admin' and public.acts_as_platform_staff(v_uid) then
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

create or replace function public.library_grant_points_topup(p_grant uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_grant   record;
  v_set     jsonb;
  v_raw     numeric;
  v_min     int := 50;
  v_bal     bigint := 0;
  v_credits bigint := 0;
  v_need    int;
  v_lot     uuid;
  v_done    record;
  v_from    timestamptz;
begin
  if p_grant is null then
    raise exception 'library_grant_points_topup: p_grant is required' using errcode = '22023';
  end if;

  select g.id, g.user_id, g.source, g.starts_at, g.ends_at
    into v_grant
    from public.library_access_grants g
   where g.id = p_grant
     for update;
  if not found then
    raise exception 'library_grant_points_topup: no such grant' using errcode = '22023';
  end if;

  select t.points, t.balance_before, t.min_points, t.lot_id into v_done
    from public.library_grant_points_topups t where t.grant_id = p_grant;
  if found then
    return jsonb_build_object('status', 'already', 'points', v_done.points,
      'balance_before', v_done.balance_before, 'min_points', v_done.min_points, 'lot_id', v_done.lot_id);
  end if;

  if v_grant.source not in ('admin', 'request') then
    return jsonb_build_object('status', 'not_admin_grant', 'points', 0);
  end if;
  if v_grant.ends_at <= now() then
    return jsonb_build_object('status', 'ended', 'points', 0);
  end if;
  -- a platform admin is outside the gate (pointsGate.ts libraryPointsGateDecision)
  -- 20261231_10: isAdmin there is isPlatformAdmin, so a marketing account is gated and topped up.
  if public.acts_as_platform_staff(v_grant.user_id) then
    return jsonb_build_object('status', 'not_gated', 'points', 0);
  end if;

  -- the gate's minimum: {"points": n}, an integer 0..100000; anything else → 50
  -- (pointsGate.ts parseLibraryMinPoints)
  select ps.value into v_set from public.platform_settings ps where ps.key = 'library_min_points_to_browse';
  if v_set is not null and jsonb_typeof(v_set) = 'object' and jsonb_typeof(v_set -> 'points') = 'number' then
    v_raw := (v_set ->> 'points')::numeric;
    if v_raw = trunc(v_raw) and v_raw between 0 and 100000 then
      v_min := v_raw::int;
    end if;
  end if;
  if v_min <= 0 then
    return jsonb_build_object('status', 'gate_off', 'points', 0, 'min_points', 0);
  end if;

  -- one top-up at a time per user (two grants at once), then the user's
  -- spendable lots in debit_points' lock order, so a concurrent question waits
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('library_grant_points_topup:' || v_grant.user_id::text, 0));
  perform 1
     from public.points_lots pl
    where pl.user_id = v_grant.user_id and pl.expires_at > now() and pl.points_left > 0
    order by pl.expires_at, pl.created_at, pl.id
      for update;

  -- l19 review (access S1): only what is still spendable when THIS grant
  -- starts counts. A renewal is stacked after the running grant
  -- (library_grant_access starts it at the latest active end), and the
  -- running grant's own top-up lot expires exactly then — counting it would
  -- answer «not_needed» and leave the renewal locked at 0 points.
  v_from := greatest(now(), v_grant.starts_at);
  select coalesce(sum(pl.points_left), 0) into v_bal
    from public.points_lots pl
   where pl.user_id = v_grant.user_id and pl.expires_at > v_from;
  if to_regclass('public.membership_credits') is not null then
    select coalesce(sum(mc.remaining), 0) * 5 into v_credits
      from public.membership_credits mc
     where mc.user_id = v_grant.user_id and mc.kind = 'library_question'
       and mc.remaining > 0 and mc.ends_at > v_from;
  end if;
  v_bal := v_bal + coalesce(v_credits, 0);

  v_need := greatest(0, v_min - v_bal)::int;
  if v_need > 0 then
    v_lot := public.credit_wallet_points(v_grant.user_id, v_need, 'grant', v_grant.ends_at, null,
                                         'library_grant:' || p_grant::text, 'library_agent');
  end if;

  insert into public.library_grant_points_topups (grant_id, user_id, lot_id, points, balance_before, min_points)
    values (p_grant, v_grant.user_id, v_lot, v_need, least(v_bal, 2147483647)::int, v_min);

  return jsonb_build_object('status', case when v_need > 0 then 'credited' else 'not_needed' end,
    'points', v_need, 'balance_before', v_bal, 'min_points', v_min, 'lot_id', v_lot);
end;
$$;

-- ── 3. EXECUTE for whoever owns them (and postgres) ──────────────────────────
do $$
declare
  r record;
begin
  for r in
    select distinct pg_catalog.pg_get_userbyid(p.proowner) as owner
      from pg_catalog.pg_proc p
     where p.oid in (to_regprocedure('public.library_access_for(uuid)'),
                     to_regprocedure('public.library_monitor_notify_admins(text, text, text)'),
                     to_regprocedure('public.request_attachment_hold_lift(bigint, text)'),
                     to_regprocedure('public.library_device_check(uuid, text, text)'),
                     to_regprocedure('public.library_security_lock_create(uuid, uuid, text, timestamp with time zone)'),
                     to_regprocedure('public.community_review_on_write()'),
                     to_regprocedure('public.service_requests_request_limit()'),
                     to_regprocedure('public.library_grant_points_topup(uuid)'))
  loop
    execute pg_catalog.format('grant execute on function public.acts_as_platform_staff(uuid) to %I', r.owner);
  end loop;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'postgres') then
    grant execute on function public.acts_as_platform_staff(uuid) to postgres;
  end if;
end
$$;

-- ── 4. Self-check (raises) ───────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  fn      text;
  helper  oid := to_regprocedure('public.acts_as_platform_staff(uuid)');
  r       record;
begin
  if helper is null then
    raise exception '20261231_10 self-check: acts_as_platform_staff(uuid) is missing';
  end if;
  if not (select p.prosecdef from pg_catalog.pg_proc p where p.oid = helper) then
    missing := missing || ' the helper is not SECURITY DEFINER;';
  end if;
  if not coalesce((select 'search_path=""' = any (p.proconfig) from pg_catalog.pg_proc p where p.oid = helper), false) then
    missing := missing || ' the helper''s search_path is not empty;';
  end if;
  if pg_catalog.has_function_privilege('anon', helper, 'EXECUTE')
     or pg_catalog.has_function_privilege('authenticated', helper, 'EXECUTE') then
    missing := missing || ' anon / authenticated may execute the helper;';
  end if;
  if not pg_catalog.has_function_privilege('service_role', helper, 'EXECUTE') then
    missing := missing || ' service_role may not execute the helper;';
  end if;
  if public.acts_as_platform_staff(null) then
    missing := missing || ' the helper answers true for null;';
  end if;
  foreach fn in array array[
    'public.library_access_for(uuid)',
    'public.library_monitor_notify_admins(text, text, text)',
    'public.request_attachment_hold_lift(bigint, text)',
    'public.library_device_check(uuid, text, text)',
    'public.library_security_lock_create(uuid, uuid, text, timestamp with time zone)',
    'public.community_review_on_write()',
    'public.service_requests_request_limit()',
    'public.library_grant_points_topup(uuid)'
  ] loop
    if pg_catalog.strpos(pg_catalog.pg_get_functiondef(to_regprocedure(fn)), 'acts_as_platform_staff(') = 0 then
      missing := missing || pg_catalog.format(' %s does not ask acts_as_platform_staff;', fn);
    end if;
    select pg_catalog.pg_get_userbyid(p.proowner) as owner into r from pg_catalog.pg_proc p where p.oid = to_regprocedure(fn);
    if not pg_catalog.has_function_privilege(r.owner, helper, 'EXECUTE') then
      missing := missing || pg_catalog.format(' %s''s owner %s may not execute the helper;', fn, r.owner);
    end if;
  end loop;
  if missing <> '' then
    raise exception '20261231_10 self-check failed:%', missing;
  end if;
end
$verify$;

commit;
