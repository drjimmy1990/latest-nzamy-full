-- prelude_marketing_platform_staff_before.sql — the state 20261231_10 lands on,
-- for supabase/tests/rls/marketing_platform_staff.test.sql.
--
-- 1. The smallest tables the eight functions touch (only the columns they use).
-- 2. The eight functions as they are on production today: their LATEST
--    create-or-replace blocks, copied verbatim from the files 20261231_10
--    names (equal to production's pg_get_functiondef, read 2026-12-07).
-- 3. Their owner set to nz_fn_owner: a NON-superuser with BYPASSRLS, as
--    production's postgres owns three of them. A superuser owner would hide a
--    missing EXECUTE grant on the new helper (the notices would then fail and
--    be swallowed as a warning).
-- Needs platform_staff with the marketing role (20261019_30 → 20261230_10)
-- and stubs.sql's profiles / service_requests / attachments / notifications.

-- ── 1. tables ────────────────────────────────────────────────────────────────
alter table public.lawyer_profiles add column if not exists practice_kind text;
alter table public.attachments add column if not exists legal_hold boolean not null default false;
alter table public.notifications add column if not exists href text;

create table if not exists public.platform_settings (
  key text primary key,
  value jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.library_access_user_overrides (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  allowed boolean not null,
  expires_at timestamptz,
  ends_with_subscription boolean not null default false
);
create table if not exists public.library_access_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  source text not null,
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null
);
create table if not exists public.library_monitor_settings (
  id boolean primary key default true,
  device_limit_enabled boolean not null default false,
  device_limit int not null default 2
);
create table if not exists public.user_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  device_hash text not null,
  label text,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid,
  revoke_reason text,
  constraint user_devices_user_hash_key unique (user_id, device_hash)
);
create table if not exists public.library_security_locks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  reason text not null,
  note text,
  locked_until timestamptz,
  locked_by uuid,
  lifted_at timestamptz,
  lift_note text,
  details jsonb,
  created_at timestamptz not null default now()
);
create table if not exists public.attachment_hold_lift_requests (
  id bigserial primary key,
  attachment_id bigint not null,
  request_id text not null,
  file_owner uuid,
  requested_by uuid not null,
  reason text,
  created_at timestamptz not null default now()
);
create table if not exists public.points_lots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  points_left int not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create table if not exists public.library_grant_points_topups (
  grant_id uuid primary key,
  user_id uuid not null,
  lot_id uuid,
  points int not null,
  balance_before int not null,
  min_points int not null
);
-- a stand-in for the wallet credit: one lot of the points asked
create or replace function public.credit_wallet_points(p_user uuid, p_points integer, p_kind text, p_expires timestamptz,
                                                       p_order uuid, p_ref text, p_source text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  insert into public.points_lots (user_id, points_left, expires_at) values (p_user, p_points, p_expires) returning id into v;
  return v;
end $$;
-- pre-publication review is on (20261127_60's switch)
create or replace function public.community_prepublish_review_on()
returns boolean language sql stable set search_path = '' as $$ select true $$;
-- a community table shaped like community_posts for the trigger
create table if not exists public.mkt_community_probe (
  id bigserial primary key,
  author uuid,
  body text not null default '',
  status text not null default 'active',
  review_note text,
  reviewed_at timestamptz
);
grant all on public.mkt_community_probe to authenticated;
grant usage, select on sequence public.mkt_community_probe_id_seq to authenticated;

-- ── 2. the eight functions as on production ──────────────────────────────────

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
  if v_type = 'admin' then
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
               select p.id, $1, $2, $3 from public.profiles p where p.user_type = ''admin'''
        using p_title, p_body, p_href;
    else
      execute 'insert into public.notifications (user_id, title, body)
               select p.id, $1, $2 from public.profiles p where p.user_type = ''admin'''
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
               select p.id, $1, $2, $3 from public.profiles p where p.user_type = ''admin'''
        using v_title, v_body, '/dashboard/admin/audit-log';
    else
      execute 'insert into public.notifications (user_id, title, body)
               select p.id, $1, $2 from public.profiles p where p.user_type = ''admin'''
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

  -- Staff (every admin account) is exempt, as in library_read_quota_hit.
  select pr.user_type into v_type from public.profiles pr where pr.id = p_user;
  if v_type = 'admin' then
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
  if exists (select 1 from public.profiles pr where pr.id = p_user and pr.user_type = 'admin') then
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
  if exists (select 1 from public.profiles p where p.id = v_uid and p.user_type = 'admin') then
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
  if exists (select 1 from public.profiles p where p.id = v_grant.user_id and p.user_type = 'admin') then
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

drop trigger if exists trg_03_service_requests_request_limit on public.service_requests;
create trigger trg_03_service_requests_request_limit
  before insert on public.service_requests
  for each row execute function public.service_requests_request_limit();
drop trigger if exists trg_mkt_community_probe_review on public.mkt_community_probe;
create trigger trg_mkt_community_probe_review
  before insert or update on public.mkt_community_probe
  for each row execute function public.community_review_on_write();

-- ── 3. a non-superuser owner, as production's postgres ───────────────────────
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'nz_fn_owner') then
    create role nz_fn_owner nologin bypassrls;
  end if;
end $$;
grant usage on schema public, auth to nz_fn_owner;
grant all on all tables in schema public to nz_fn_owner;
grant all on all sequences in schema public to nz_fn_owner;
grant execute on function auth.uid() to nz_fn_owner;
grant execute on function public.credit_wallet_points(uuid, integer, text, timestamptz, uuid, text, text) to nz_fn_owner;
grant execute on function public.community_prepublish_review_on() to nz_fn_owner;
alter function public.library_access_for(uuid) owner to nz_fn_owner;
alter function public.library_monitor_notify_admins(text, text, text) owner to nz_fn_owner;
alter function public.request_attachment_hold_lift(bigint, text) owner to nz_fn_owner;
alter function public.library_device_check(uuid, text, text) owner to nz_fn_owner;
alter function public.library_security_lock_create(uuid, uuid, text, timestamp with time zone) owner to nz_fn_owner;
alter function public.community_review_on_write() owner to nz_fn_owner;
alter function public.service_requests_request_limit() owner to nz_fn_owner;
alter function public.library_grant_points_topup(uuid) owner to nz_fn_owner;
-- the callers' grants, as production (service_role calls the RPCs; members write rows)
grant execute on function public.library_access_for(uuid) to service_role;
grant execute on function public.library_monitor_notify_admins(text, text, text) to service_role;
grant execute on function public.library_device_check(uuid, text, text) to service_role;
grant execute on function public.library_security_lock_create(uuid, uuid, text, timestamp with time zone) to service_role;
grant execute on function public.library_grant_points_topup(uuid) to service_role;
grant execute on function public.request_attachment_hold_lift(bigint, text) to authenticated;
