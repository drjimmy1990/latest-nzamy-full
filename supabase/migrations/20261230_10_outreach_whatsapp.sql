-- =============================================================================
-- Migration: 20261230_10_outreach_whatsapp.sql   (verify id: outreach)
-- =============================================================================
-- PURPOSE (feature 2026-12-07 «حملات واتساب للمحامين», branch
-- feat/2026-12-07-outreach-whatsapp; plan D:\nzwt\reports\outreach-PLAN.md)
--   An admin page where the owner uploads Saudi lawyer lists (CSV) and sends
--   them WhatsApp campaign templates through Zernio, one message at a time,
--   picked by filters. This file is the whole database side:
--
--   1. Tables (RLS ON, NO policy, nothing for anon / authenticated — the
--      admin API routes read and write them with the service role only):
--        outreach_contacts       one row per Saudi mobile (+9665XXXXXXXX,
--                                UNIQUE). Re-upload merges into it.
--        outreach_imports        one row per uploaded file (counts, masked
--                                invalid samples).
--        outreach_campaigns      a template + mapping + header image + the
--                                filters it was picked with.
--        outreach_messages       one row per (campaign, contact): the queue
--                                and the record of every send (who, when,
--                                params, status, wamid, attempts — R3).
--        outreach_replies        replies received through the webhook.
--        outreach_webhook_events Zernio event ids: 'processing' while handled,
--                                'done' after every side effect (review C2).
--        outreach_settings       the single settings row (id = 1, seeded).
--   2. Storage bucket outreach-media: PUBLIC (its link goes to WhatsApp as
--      the template's header image), 5 MB, image/jpeg + image/png. No policy:
--      only the service role uploads.
--   3. Functions (plpgsql, SECURITY INVOKER, search_path public, pg_temp;
--      EXECUTE for service_role only — revoked from PUBLIC, anon and
--      authenticated, which Supabase grants every new function by default):
--        outreach_merge_contacts(p_rows jsonb, p_import uuid,
--                                p_rejected int default 0) → jsonb
--          the import merge: de-dupe the batch by phone (first row wins,
--          later rows only fill its blanks), insert the new phones, update
--          the known ones — a non-blank value overwrites, a blank never does;
--          a firms row never replaces a full_name already there; is_lawyer /
--          is_firm OR-ed; sources unioned; extra = old || new; import_count+1.
--          Never touches the opt-out, send, reply or conversation columns.
--          {"inserted", "updated", "invalid", "duplicates"}; the counts are
--          added to the running outreach_imports row p_import (null = a
--          manual add). p_rejected = rows the route refused before the call.
--        outreach_search(p jsonb, p_limit, p_offset, p_random) → table
--          THE one filter implementation (list and pick both use it): every
--          contact column + registered (a profiles row has this phone) +
--          total (count(*) over ()).
--        outreach_facets() → jsonb   the filter panel's counts (ruling A-1:
--          PostgREST cannot GROUP BY and caps a read at 1000 rows).
--        outreach_claim_next(p_campaign, p_actor) → jsonb   under ONE
--          transaction advisory lock for every campaign: the global send
--          interval, the 24-hour unique-recipient limit, opted-out rows
--          skipped, rows whose contact already has the template skipped as
--          'already_sent' (review C3: in templates_sent, or another message
--          of it sending / sent / delivered / read), stuck rows (sending >
--          2 min) failed as 'interrupted' (R3 — never re-queued), then the
--          oldest queued row is claimed.
--        outreach_sent_24h(p_now default null) → integer   the distinct
--          numbers sent in the last 24 h plus in-flight 'sending' rows: the
--          claim's daily-limit count, also shown by GET campaigns.
--        outreach_mark_sent(p_message, p_ok, p_wamid, p_conversation, p_error)
--        outreach_apply_status(p_wamid, p_status, p_at, p_error) → boolean
--          monotonic: queued 0 < sending 1 < sent 2 (failed 2) < delivered 3
--          < read 4; failed applies only below delivered.
--        outreach_requeue(p_message, p_error)  attempts+1; queued again while
--          attempts < 3, else failed (R3).
--        outreach_webhook_begin(p_event_id, p_event) → text   review C2: opens
--          the event as 'processing' → 'new'; 'duplicate' when done; 'busy'
--          while another delivery handles it (taken over after 60 s).
--        outreach_record_reply(p_reply jsonb, p_conversation) → jsonb   review
--          C2 / M4: the reply row, unique on event_id (a retry finds the same
--          row); only when it inserts: reply_count + 1, last_reply_at /
--          last_reply_kind (never moved back) and the conversation id when the
--          contact had none, in the same transaction. {id, auto_reply_status,
--          auto_reply_error, created}.
--   4. platform_staff_role_check takes a fifth role, 'marketing' («تسويق»;
--      the app gives it ONLY outreach.manage — src/lib/auth/staffRoles.ts).
--   5. public.is_admin() (R1): re-created from its LATEST body
--      (20261127_50_admin_mfa.sql, the MFA / aal2 clause kept byte for byte)
--      plus one condition — a platform_staff row with staff_role 'marketing'
--      is NOT an admin at the database. Purely restricting: nobody holds the
--      role yet, and the outreach data is service-role only. The table is
--      read directly (not through staff_role()); is_admin() is SECURITY
--      DEFINER owned by a role that bypasses RLS (prod: postgres, rolbypassrls
--      = true, checked 2026-12-07; platform_staff owner postgres, no FORCE
--      RLS), so its read of platform_staff never re-enters the table's own
--      policy (USING is_admin()) — the self-check below raises otherwise.
--
-- RULES: idempotent (every object create-if-not-exists / create-or-replace,
-- the constraint dropped and re-added, the seed row on conflict do nothing,
-- the bucket upserted); one transaction; the self-check RAISES so a broken
-- run rolls back. Docker-tested: supabase/tests/rls/outreach_whatsapp.test.sql
-- (chain and negative control in its header).
--
-- RE-RUN NOTE: re-running 20261127_50 (admin MFA) or 20261220_30 (partner
-- role) puts back is_admin() without the marketing clause / the four-role
-- check: run THIS file again after either (the _verify block says f then).
--
-- HOW TO RUN — BEFORE the deploy (the routes answer 500 on a missing table;
-- nobody can hold 'marketing' until this runs):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261230_10_outreach_whatsapp.sql
--   Expect: NOTICE  outreach verify: OK …  and a row with ok = t.
--
-- ROLLBACK (only while no platform_staff row is 'marketing' and the outreach
-- data may be lost):
--   begin;
--   drop function if exists public.outreach_record_reply(jsonb, text);
--   drop function if exists public.outreach_webhook_begin(text, text);
--   drop function if exists public.outreach_sent_24h(timestamptz);
--   drop function if exists public.outreach_requeue(uuid, text);
--   drop function if exists public.outreach_apply_status(text, text, timestamptz, text);
--   drop function if exists public.outreach_mark_sent(uuid, boolean, text, text, text);
--   drop function if exists public.outreach_claim_next(uuid, uuid);
--   drop function if exists public.outreach_facets();
--   drop function if exists public.outreach_search(jsonb, integer, integer, boolean);
--   drop function if exists public.outreach_merge_contacts(jsonb, uuid, integer);
--   drop table if exists public.outreach_replies, public.outreach_messages,
--     public.outreach_campaigns, public.outreach_imports, public.outreach_webhook_events,
--     public.outreach_settings, public.outreach_contacts;
--   delete from storage.buckets where id = 'outreach-media';   -- only when empty
--   alter table public.platform_staff drop constraint platform_staff_role_check;
--   alter table public.platform_staff add constraint platform_staff_role_check
--     check (staff_role in ('super_admin', 'operations', 'auditor', 'partner_ops'));
--   create or replace function public.is_admin()
--   returns boolean language sql security definer set search_path = '' as $$
--     select exists (
--       select 1 from public.profiles
--       where id = auth.uid() and user_type = 'admin'
--     )
--     and (
--       coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
--       or not exists (
--         select 1 from auth.mfa_factors f
--         where f.user_id = auth.uid() and f.status::text = 'verified'
--       )
--     );
--   $$;
--   commit;
--   and remove the verify:outreach block from _verify.sql.
-- =============================================================================

set lock_timeout = '5s';

begin;

-- ── 0. Prerequisites ─────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.platform_staff') is null then
    raise exception '20261230_10: public.platform_staff does not exist — run 20261019_30 (and 20261220_30) first';
  end if;
  if to_regclass('public.profiles') is null then
    raise exception '20261230_10: public.profiles does not exist';
  end if;
  if to_regclass('auth.mfa_factors') is null or to_regprocedure('auth.jwt()') is null then
    raise exception '20261230_10: auth.mfa_factors / auth.jwt() missing — is_admin() keeps the 20261127_50 MFA clause, which reads them';
  end if;
  if to_regprocedure('public.is_admin()') is null
     or pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.is_admin()'::regprocedure), 'aal2') = 0
     or pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.is_admin()'::regprocedure), 'mfa_factors') = 0 then
    raise exception '20261230_10: public.is_admin() is not the 20261127_50 body (no aal2 / mfa_factors clause) — run 20261127_50 first';
  end if;
end $$;

-- ── 1. Tables ────────────────────────────────────────────────────────────────
create table if not exists public.outreach_contacts (
  id                     uuid primary key default gen_random_uuid(),
  phone_e164             text not null
                         constraint outreach_contacts_phone_key unique
                         constraint outreach_contacts_phone_check check (phone_e164 ~ '^\+9665[0-9]{8}$'),
  full_name              text,
  is_lawyer              boolean not null default false,
  is_firm                boolean not null default false,
  city                   text,
  city_raw               text,
  region                 text constraint outreach_contacts_region_check check (region is null or region in (
                           'riyadh', 'makkah', 'madinah', 'qassim', 'eastern', 'asir', 'tabuk',
                           'hail', 'northern_borders', 'jazan', 'najran', 'baha', 'jouf')),
  office_name            text,
  office_city            text,
  district               text,
  licence_no             text,
  licence_status         text,
  licence_expiry         text,
  membership             text,
  verification           text,
  entity_type            text,
  email                  text,
  sources                text[] not null default '{}',
  extra                  jsonb not null default '{}',
  import_count           integer not null default 0,
  first_imported_at      timestamptz not null default now(),
  last_imported_at       timestamptz,
  opted_out_at           timestamptz,
  opt_out_source         text constraint outreach_contacts_opt_out_source_check
                         check (opt_out_source is null or opt_out_source in ('button', 'reply', 'manual')),
  opt_out_note           text,
  send_count             integer not null default 0,
  last_sent_at           timestamptz,
  last_template          text,
  last_status            text,
  templates_sent         text[] not null default '{}',
  reply_count            integer not null default 0,
  last_reply_at          timestamptz,
  last_reply_kind        text,
  zernio_conversation_id text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
create index if not exists outreach_contacts_region_idx on public.outreach_contacts (region);
create index if not exists outreach_contacts_city_idx on public.outreach_contacts (city);
create index if not exists outreach_contacts_last_sent_idx on public.outreach_contacts (last_sent_at);
create index if not exists outreach_contacts_opted_out_idx on public.outreach_contacts (opted_out_at);
create index if not exists outreach_contacts_templates_sent_idx on public.outreach_contacts using gin (templates_sent);
comment on table public.outreach_contacts is
  'Outreach (20261230_10): one row per Saudi mobile from the owner''s lawyer lists. Personal data — service role only (RLS on, no policy). Written by outreach_merge_contacts (imports), the opt-out routes and the send functions.';

create table if not exists public.outreach_imports (
  id              uuid primary key default gen_random_uuid(),
  file_name       text check (file_name is null or length(file_name) <= 300),
  format          text not null constraint outreach_imports_format_check check (format in ('gold', 'firms', 'generic')),
  status          text not null default 'running' constraint outreach_imports_status_check check (status in ('running', 'done', 'failed')),
  rows_total      integer,
  rows_valid      integer not null default 0,
  rows_invalid    integer not null default 0,
  dup_in_file     integer not null default 0,
  inserted        integer not null default 0,
  updated         integer not null default 0,
  invalid_samples jsonb not null default '[]',
  started_by      uuid,
  started_at      timestamptz not null default now(),
  finished_at     timestamptz
);
create index if not exists outreach_imports_started_idx on public.outreach_imports (started_at desc);

create table if not exists public.outreach_campaigns (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (length(btrim(name)) between 1 and 200),
  template_name     text not null check (length(template_name) between 1 and 512),
  template_language text not null check (length(template_language) between 1 and 20),
  template_category text,
  header_format     text,
  header_media_url  text check (header_media_url is null or (header_media_url ~ '^https://' and length(header_media_url) <= 1000)),
  variable_mapping  jsonb not null default '[]',
  body_preview      text,
  filters           jsonb,
  status            text not null default 'ready'
                    constraint outreach_campaigns_status_check check (status in ('ready', 'sending', 'paused', 'done', 'cancelled')),
  total             integer not null default 0,
  created_by        uuid,
  created_at        timestamptz not null default now(),
  started_at        timestamptz,
  finished_at       timestamptz
);
create index if not exists outreach_campaigns_created_idx on public.outreach_campaigns (created_at desc);

create table if not exists public.outreach_messages (
  id                     uuid primary key default gen_random_uuid(),
  campaign_id            uuid not null references public.outreach_campaigns (id) on delete cascade,
  contact_id             uuid not null references public.outreach_contacts (id) on delete cascade,
  phone_e164             text not null,
  template_name          text not null,
  params                 jsonb not null default '[]',
  attempts               integer not null default 0,
  status                 text not null default 'queued'
                         constraint outreach_messages_status_check
                         check (status in ('queued', 'sending', 'sent', 'delivered', 'read', 'failed', 'skipped')),
  zernio_message_id      text constraint outreach_messages_zernio_message_id_key unique,
  zernio_conversation_id text,
  error                  text,
  queued_at              timestamptz not null default now(),
  claimed_at             timestamptz,
  sent_at                timestamptz,
  delivered_at           timestamptz,
  read_at                timestamptz,
  failed_at              timestamptz,
  sent_by                uuid,
  constraint outreach_messages_campaign_contact_key unique (campaign_id, contact_id)
);
-- R3: older drafts of this file had no attempts column
alter table public.outreach_messages add column if not exists attempts integer not null default 0;
create index if not exists outreach_messages_campaign_status_idx on public.outreach_messages (campaign_id, status);
create index if not exists outreach_messages_sent_idx on public.outreach_messages (sent_at);
create index if not exists outreach_messages_claimed_idx on public.outreach_messages (claimed_at);
create index if not exists outreach_messages_contact_idx on public.outreach_messages (contact_id);
create index if not exists outreach_messages_sending_idx on public.outreach_messages (claimed_at) where status = 'sending';

create table if not exists public.outreach_replies (
  id                uuid primary key default gen_random_uuid(),
  contact_id        uuid references public.outreach_contacts (id) on delete cascade,
  message_id        uuid references public.outreach_messages (id) on delete set null,
  kind              text not null constraint outreach_replies_kind_check
                    check (kind in ('stop', 'video_brochure', 'call_request', 'text')),
  text              text,
  interactive_id    text,
  received_at       timestamptz not null default now(),
  event_id          text,
  auto_reply_status text constraint outreach_replies_auto_reply_status_check
                    check (auto_reply_status is null or auto_reply_status in ('sent', 'failed', 'skipped')),
  auto_reply_error  text,
  handled_at        timestamptz,
  handled_by        uuid,
  note              text,
  raw               jsonb
);
create index if not exists outreach_replies_contact_idx on public.outreach_replies (contact_id, kind);
create index if not exists outreach_replies_open_idx on public.outreach_replies (received_at desc) where handled_at is null;
-- a replayed webhook event never makes a second reply row
create unique index if not exists outreach_replies_event_key on public.outreach_replies (event_id) where event_id is not null;

create table if not exists public.outreach_webhook_events (
  event_id    text primary key,
  event       text,
  received_at timestamptz not null default now(),
  -- review C2: the row means done, not seen ('processing' while the webhook
  -- handles it; deleted when a side effect fails, so Zernio's retry re-enters)
  state       text not null default 'processing'
              constraint outreach_webhook_events_state_check check (state in ('processing', 'done'))
);

create table if not exists public.outreach_settings (
  id               smallint primary key default 1 constraint outreach_settings_single_row check (id = 1),
  video_url        text check (video_url is null or (video_url ~ '^https://' and length(video_url) <= 1000)),
  brochure_url     text check (brochure_url is null or (brochure_url ~ '^https://' and length(brochure_url) <= 1000)),
  auto_reply_text  text not null
                   default E'شكراً لاهتمامك أ. {name}.\nفيديو منصة نظامي: {video}\nالبروشور: {brochure}\nلأي استفسار يسعدنا تواصلك.'
                   check (length(auto_reply_text) between 1 and 2000),
  stop_reply_text  text default 'تم إيقاف رسائل العرض، ولن تصلك منا رسائل تسويقية بعد الآن. شكراً لك.'
                   check (stop_reply_text is null or length(stop_reply_text) <= 1000),
  stop_keywords    text[] not null
                   default array['إيقاف', 'ايقاف', 'إيقاف العرض', 'ايقاف العرض', 'stop', 'الغاء', 'إلغاء']::text[]
                   check (cardinality(stop_keywords) <= 50),
  daily_limit      integer not null default 200 constraint outreach_settings_daily_limit_check check (daily_limit between 1 and 100000),
  send_interval_ms integer not null default 2500 constraint outreach_settings_interval_check check (send_interval_ms between 2000 and 60000),
  updated_at       timestamptz not null default now(),
  updated_by       uuid
);
insert into public.outreach_settings (id) values (1) on conflict (id) do nothing;

-- RLS on, no policy, nothing for the API roles — the service role only.
do $$
declare
  t text;
begin
  foreach t in array array['outreach_contacts', 'outreach_imports', 'outreach_campaigns', 'outreach_messages',
                           'outreach_replies', 'outreach_webhook_events', 'outreach_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on table public.%I to service_role', t);
  end loop;
end $$;

-- ── 2. Storage bucket outreach-media (public, 5 MB, jpeg / png) ──────────────
do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice '20261230_10: storage.buckets not found — this database has no Storage; no bucket created';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('outreach-media', 'outreach-media', true, 5242880, array['image/jpeg', 'image/png'])
  on conflict (id) do update
    set public = true,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;
end $$;

-- ── 3. Functions ─────────────────────────────────────────────────────────────

-- 3.1 the import merge ---------------------------------------------------------
create or replace function public.outreach_merge_contacts(p_rows jsonb, p_import uuid, p_rejected integer default 0)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_regions  constant text[] := array['riyadh', 'makkah', 'madinah', 'qassim', 'eastern', 'asir', 'tabuk',
                                      'hail', 'northern_borders', 'jazan', 'najran', 'baha', 'jouf'];
  v_grouped  jsonb;
  v_new      text[];
  v_total    integer;
  v_valid    integer;
  v_groups   integer;
  v_ins      integer := 0;
  v_upd      integer := 0;
  v_bad      integer := 0;
  v_dup      integer := 0;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'outreach_merge_contacts: p_rows must be a JSON array' using errcode = '22023';
  end if;
  v_total := jsonb_array_length(p_rows);
  if v_total > 2000 then
    raise exception 'outreach_merge_contacts: at most 2000 rows per call (got %)', v_total using errcode = '22023';
  end if;
  if p_import is not null then
    perform 1 from public.outreach_imports where id = p_import and status = 'running' for update;
    if not found then
      raise exception 'outreach_import_not_running' using errcode = 'P0002';
    end if;
  end if;

  -- The batch, de-duplicated by phone: per field the FIRST non-blank value in
  -- row order (so the first row wins and later rows only fill its blanks).
  -- full_name prefers a non-firms row (the gold name of a lawyer beats a
  -- firm's owner field); city / city_raw / region travel together, from the
  -- first row that has a city.
  with src as (
    select e.ord, e.r,
           btrim(coalesce(e.r ->> 'phone_e164', '')) as phone,
           case when e.r ->> 'source' in ('gold', 'firms', 'generic', 'manual') then e.r ->> 'source' end as source
      from jsonb_array_elements(p_rows) with ordinality as e(r, ord)
     where jsonb_typeof(e.r) = 'object'
  ),
  ok as (
    select * from src where phone ~ '^\+9665[0-9]{8}$'
  ),
  g as (
    select ok.phone,
           (array_agg(left(btrim(ok.r ->> 'full_name'), 500) order by coalesce(ok.source = 'firms', false), ok.ord)
              filter (where nullif(btrim(ok.r ->> 'full_name'), '') is not null))[1] as full_name,
           (array_agg(coalesce(ok.source = 'firms', false) order by coalesce(ok.source = 'firms', false), ok.ord)
              filter (where nullif(btrim(ok.r ->> 'full_name'), '') is not null))[1] as full_name_firm,
           bool_or(ok.r -> 'is_lawyer' = 'true'::jsonb) as is_lawyer,
           bool_or(ok.r -> 'is_firm' = 'true'::jsonb) as is_firm,
           (array_agg(ok.r order by ok.ord)
              filter (where coalesce(nullif(btrim(ok.r ->> 'city_raw'), ''), nullif(btrim(ok.r ->> 'city'), '')) is not null))[1] as city_row,
           (array_agg(left(btrim(ok.r ->> 'office_name'), 500) order by ok.ord) filter (where nullif(btrim(ok.r ->> 'office_name'), '') is not null))[1] as office_name,
           (array_agg(left(btrim(ok.r ->> 'office_city'), 500) order by ok.ord) filter (where nullif(btrim(ok.r ->> 'office_city'), '') is not null))[1] as office_city,
           (array_agg(left(btrim(ok.r ->> 'district'), 500) order by ok.ord) filter (where nullif(btrim(ok.r ->> 'district'), '') is not null))[1] as district,
           (array_agg(left(btrim(ok.r ->> 'licence_no'), 500) order by ok.ord) filter (where nullif(btrim(ok.r ->> 'licence_no'), '') is not null))[1] as licence_no,
           (array_agg(left(btrim(ok.r ->> 'licence_status'), 500) order by ok.ord) filter (where nullif(btrim(ok.r ->> 'licence_status'), '') is not null))[1] as licence_status,
           (array_agg(left(btrim(ok.r ->> 'licence_expiry'), 500) order by ok.ord) filter (where nullif(btrim(ok.r ->> 'licence_expiry'), '') is not null))[1] as licence_expiry,
           (array_agg(left(btrim(ok.r ->> 'membership'), 500) order by ok.ord) filter (where nullif(btrim(ok.r ->> 'membership'), '') is not null))[1] as membership,
           (array_agg(left(btrim(ok.r ->> 'verification'), 500) order by ok.ord) filter (where nullif(btrim(ok.r ->> 'verification'), '') is not null))[1] as verification,
           (array_agg(left(btrim(ok.r ->> 'entity_type'), 500) order by ok.ord) filter (where nullif(btrim(ok.r ->> 'entity_type'), '') is not null))[1] as entity_type,
           (array_agg(left(btrim(ok.r ->> 'email'), 500) order by ok.ord) filter (where nullif(btrim(ok.r ->> 'email'), '') is not null))[1] as email,
           coalesce(array_agg(distinct ok.source) filter (where ok.source is not null), '{}'::text[]) as sources
      from ok
     group by ok.phone
  ),
  ex as (
    select x.phone, jsonb_object_agg(x.k, x.v) as extra
      from (select distinct on (ok.phone, kv.key) ok.phone, kv.key as k, left(btrim(kv.value), 500) as v
              from ok
             cross join lateral jsonb_each_text(case when jsonb_typeof(ok.r -> 'extra') = 'object' then ok.r -> 'extra' else '{}'::jsonb end) as kv
             where nullif(btrim(kv.value), '') is not null
             order by ok.phone, kv.key, ok.ord) as x
     group by x.phone
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'phone', g.phone,
           'full_name', g.full_name,
           'full_name_firm', coalesce(g.full_name_firm, false),
           'is_lawyer', coalesce(g.is_lawyer, false),
           'is_firm', coalesce(g.is_firm, false),
           'has_city', g.city_row is not null,
           'city', left(nullif(btrim(g.city_row ->> 'city'), ''), 500),
           'city_raw', left(coalesce(nullif(btrim(g.city_row ->> 'city_raw'), ''), nullif(btrim(g.city_row ->> 'city'), '')), 500),
           'region', case when g.city_row ->> 'region' = any (v_regions) then g.city_row ->> 'region' end,
           'office_name', g.office_name, 'office_city', g.office_city, 'district', g.district,
           'licence_no', g.licence_no, 'licence_status', g.licence_status, 'licence_expiry', g.licence_expiry,
           'membership', g.membership, 'verification', g.verification, 'entity_type', g.entity_type, 'email', g.email,
           'sources', to_jsonb(g.sources),
           'extra', coalesce(ex.extra, '{}'::jsonb))), '[]'::jsonb),
         (select count(*) from ok),
         count(g.phone)
    into v_grouped, v_valid, v_groups
    from g left join ex on ex.phone = g.phone;

  v_bad := v_total - v_valid;
  v_dup := v_valid - v_groups;

  -- New phones.
  with ins as (
    insert into public.outreach_contacts as c
      (phone_e164, full_name, is_lawyer, is_firm, city, city_raw, region, office_name, office_city, district,
       licence_no, licence_status, licence_expiry, membership, verification, entity_type, email,
       sources, extra, import_count, first_imported_at, last_imported_at)
    select g.phone, g.full_name, g.is_lawyer, g.is_firm, g.city, g.city_raw, g.region, g.office_name, g.office_city, g.district,
           g.licence_no, g.licence_status, g.licence_expiry, g.membership, g.verification, g.entity_type, g.email,
           coalesce(g.sources, '{}'), coalesce(g.extra, '{}'), 1, now(), now()
      from jsonb_to_recordset(v_grouped) as g(
             phone text, full_name text, full_name_firm boolean, is_lawyer boolean, is_firm boolean, has_city boolean,
             city text, city_raw text, region text, office_name text, office_city text, district text,
             licence_no text, licence_status text, licence_expiry text, membership text, verification text,
             entity_type text, email text, sources text[], extra jsonb)
    on conflict (phone_e164) do nothing
    returning c.phone_e164
  )
  select coalesce(array_agg(ins.phone_e164), '{}'::text[]) into v_new from ins;
  v_ins := cardinality(v_new);

  -- Known phones: a non-blank value overwrites, a blank never does. Opt-out,
  -- send, reply and conversation columns are not in this list on purpose.
  update public.outreach_contacts as c set
         full_name       = case when g.full_name is null then c.full_name
                                when c.full_name is not null and g.full_name_firm then c.full_name
                                else g.full_name end,
         is_lawyer       = c.is_lawyer or coalesce(g.is_lawyer, false),
         is_firm         = c.is_firm or coalesce(g.is_firm, false),
         city            = case when g.has_city then g.city else c.city end,
         city_raw        = case when g.has_city then g.city_raw else c.city_raw end,
         region          = case when g.has_city then g.region else c.region end,
         office_name     = coalesce(g.office_name, c.office_name),
         office_city     = coalesce(g.office_city, c.office_city),
         district        = coalesce(g.district, c.district),
         licence_no      = coalesce(g.licence_no, c.licence_no),
         licence_status  = coalesce(g.licence_status, c.licence_status),
         licence_expiry  = coalesce(g.licence_expiry, c.licence_expiry),
         membership      = coalesce(g.membership, c.membership),
         verification    = coalesce(g.verification, c.verification),
         entity_type     = coalesce(g.entity_type, c.entity_type),
         email           = coalesce(g.email, c.email),
         sources         = (select coalesce(array_agg(distinct s order by s), '{}'::text[])
                              from unnest(c.sources || coalesce(g.sources, '{}'::text[])) as s),
         extra           = c.extra || coalesce(g.extra, '{}'::jsonb),
         import_count    = c.import_count + 1,
         last_imported_at = now(),
         updated_at      = now()
    from jsonb_to_recordset(v_grouped) as g(
           phone text, full_name text, full_name_firm boolean, is_lawyer boolean, is_firm boolean, has_city boolean,
           city text, city_raw text, region text, office_name text, office_city text, district text,
           licence_no text, licence_status text, licence_expiry text, membership text, verification text,
           entity_type text, email text, sources text[], extra jsonb)
   where c.phone_e164 = g.phone
     and not (g.phone = any (v_new));
  get diagnostics v_upd = row_count;

  if p_import is not null then
    update public.outreach_imports
       set inserted     = inserted + v_ins,
           updated      = updated + v_upd,
           rows_valid   = rows_valid + v_ins + v_upd,
           rows_invalid = rows_invalid + v_bad + greatest(least(coalesce(p_rejected, 0), 100000), 0),
           dup_in_file  = dup_in_file + v_dup
     where id = p_import;
  end if;

  return jsonb_build_object('inserted', v_ins, 'updated', v_upd, 'invalid', v_bad, 'duplicates', v_dup);
end
$fn$;

comment on function public.outreach_merge_contacts(jsonb, uuid, integer) is
  'Outreach (20261230_10): merge one import batch into outreach_contacts (de-dupe by phone; non-blank overwrites, blank never; a firms full_name never replaces one already there; never touches opt-out / send / reply columns). Service role only.';

-- 3.2 the one filter implementation -------------------------------------------
create or replace function public.outreach_search(p jsonb, p_limit integer, p_offset integer, p_random boolean)
returns table (
  id uuid, phone_e164 text, full_name text, is_lawyer boolean, is_firm boolean,
  city text, city_raw text, region text, office_name text, office_city text, district text,
  licence_no text, licence_status text, licence_expiry text, membership text, verification text,
  entity_type text, email text, sources text[], extra jsonb, import_count integer,
  first_imported_at timestamptz, last_imported_at timestamptz, opted_out_at timestamptz,
  opt_out_source text, opt_out_note text, send_count integer, last_sent_at timestamptz,
  last_template text, last_status text, templates_sent text[], reply_count integer,
  last_reply_at timestamptz, last_reply_kind text, zernio_conversation_id text,
  created_at timestamptz, updated_at timestamptz, registered boolean, total bigint
)
language plpgsql
set search_path = public, pg_temp
as $fn$
#variable_conflict use_column
declare
  f            jsonb := case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end;
  v_limit      integer := least(greatest(coalesce(p_limit, 50), 1), 1000);
  v_offset     integer := greatest(coalesce(p_offset, 0), 0);
  v_q          text := nullif(btrim(translate(coalesce(f ->> 'q', ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')), '');
  v_like       text;
  v_digits     text;
  v_regions    text[];
  v_cities     text[];
  v_membership text[];
  v_verif      text[];
  v_sources    text[];
  v_kind       text := f ->> 'kind';
  v_sent       text := f ->> 'sent';
  v_min        integer;
  v_max        integer;
  v_before     timestamptz;
  v_after      timestamptz;
  v_template   text := nullif(btrim(coalesce(f ->> 'template', '')), '');
  -- review C1: no mode means not_sent (the page's default); only an exact 'sent' means sent
  v_tmode      text := coalesce(f ->> 'templateMode', 'not_sent');
  v_replied    text := f ->> 'replied';
  v_registered text := f ->> 'registered';
  v_opted      boolean := (f -> 'includeOptedOut') = 'true'::jsonb;
  v_order      text := coalesce(f ->> 'order', 'created_desc');
begin
  if v_q is not null then
    v_q := left(v_q, 100);
    v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    v_digits := regexp_replace(regexp_replace(v_q, '[^0-9]', '', 'g'), '^(00966|966|0)', '');
    if length(v_digits) < 3 then v_digits := null; end if;
  end if;

  if jsonb_typeof(f -> 'regions') = 'array' then v_regions := array(select jsonb_array_elements_text(f -> 'regions')); end if;
  if jsonb_typeof(f -> 'cities') = 'array' then v_cities := array(select jsonb_array_elements_text(f -> 'cities')); end if;
  if jsonb_typeof(f -> 'membership') = 'array' then v_membership := array(select jsonb_array_elements_text(f -> 'membership')); end if;
  if jsonb_typeof(f -> 'verification') = 'array' then v_verif := array(select jsonb_array_elements_text(f -> 'verification')); end if;
  if jsonb_typeof(f -> 'sources') = 'array' then v_sources := array(select jsonb_array_elements_text(f -> 'sources')); end if;
  -- an empty list is no filter
  if cardinality(v_regions) = 0 then v_regions := null; end if;
  if cardinality(v_cities) = 0 then v_cities := null; end if;
  if cardinality(v_membership) = 0 then v_membership := null; end if;
  if cardinality(v_verif) = 0 then v_verif := null; end if;
  if cardinality(v_sources) = 0 then v_sources := null; end if;

  if jsonb_typeof(f -> 'sentCountMin') = 'number' then v_min := floor((f ->> 'sentCountMin')::numeric)::integer; end if;
  if jsonb_typeof(f -> 'sentCountMax') = 'number' then v_max := floor((f ->> 'sentCountMax')::numeric)::integer; end if;

  -- YYYY-MM-DD, read on the Riyadh calendar (ruling A-4)
  begin
    if f ->> 'lastSentBefore' ~ '^\d{4}-\d{2}-\d{2}$' then
      v_before := ((f ->> 'lastSentBefore')::date)::timestamp at time zone 'Asia/Riyadh';
    end if;
    if f ->> 'lastSentAfter' ~ '^\d{4}-\d{2}-\d{2}$' then
      v_after := ((f ->> 'lastSentAfter')::date)::timestamp at time zone 'Asia/Riyadh';
    end if;
  exception when others then
    v_before := null;
    v_after := null;
  end;

  return query
  select c.id, c.phone_e164, c.full_name, c.is_lawyer, c.is_firm,
         c.city, c.city_raw, c.region, c.office_name, c.office_city, c.district,
         c.licence_no, c.licence_status, c.licence_expiry, c.membership, c.verification,
         c.entity_type, c.email, c.sources, c.extra, c.import_count,
         c.first_imported_at, c.last_imported_at, c.opted_out_at,
         c.opt_out_source, c.opt_out_note, c.send_count, c.last_sent_at,
         c.last_template, c.last_status, c.templates_sent, c.reply_count,
         c.last_reply_at, c.last_reply_kind, c.zernio_conversation_id,
         c.created_at, c.updated_at,
         exists (select 1 from public.profiles pr where pr.phone = c.phone_e164) as registered,
         count(*) over () as total
    from public.outreach_contacts c
   where (v_opted or c.opted_out_at is null)
     and (v_q is null
          or c.full_name ilike v_like escape '\'
          or c.office_name ilike v_like escape '\'
          or c.licence_no ilike v_like escape '\'
          or c.email ilike v_like escape '\'
          or c.city ilike v_like escape '\'
          or (v_digits is not null and c.phone_e164 like '%' || v_digits || '%'))
     and (v_regions is null or c.region = any (v_regions))
     and (v_cities is null or c.city = any (v_cities))
     and (v_kind is distinct from 'lawyer' or c.is_lawyer)
     and (v_kind is distinct from 'firm' or c.is_firm)
     and (v_membership is null or c.membership = any (v_membership))
     and (v_verif is null or c.verification = any (v_verif))
     and (v_sources is null or c.sources && v_sources)
     and (v_sent is distinct from 'never' or c.send_count = 0)
     and (v_sent is distinct from 'ever' or c.send_count > 0)
     and (v_min is null or c.send_count >= v_min)
     and (v_max is null or c.send_count <= v_max)
     and (v_before is null or c.last_sent_at < v_before)
     and (v_after is null or c.last_sent_at >= v_after)
     and (v_template is null
          or (v_tmode = 'sent' and c.templates_sent @> array[v_template])
          or (v_tmode is distinct from 'sent' and not (c.templates_sent @> array[v_template])))
     and (v_replied is distinct from 'none' or c.reply_count = 0)
     and (v_replied is distinct from 'any_reply' or c.reply_count > 0)
     and (v_replied is null or v_replied not in ('video_brochure', 'call_request', 'text')
          or exists (select 1 from public.outreach_replies r where r.contact_id = c.id and r.kind = v_replied))
     and (v_registered is distinct from 'yes' or exists (select 1 from public.profiles pr where pr.phone = c.phone_e164))
     and (v_registered is distinct from 'no' or not exists (select 1 from public.profiles pr where pr.phone = c.phone_e164))
   order by case when coalesce(p_random, false) then random() end,
            case when v_order = 'name' then c.full_name end asc nulls last,
            case when v_order = 'last_sent_desc' then c.last_sent_at end desc nulls last,
            c.created_at desc,
            c.id
   limit v_limit offset v_offset;
end
$fn$;

comment on function public.outreach_search(jsonb, integer, integer, boolean) is
  'Outreach (20261230_10): THE contact filter (src/lib/outreach/filters.ts OutreachFilters) for the list and the pick. Opted-out contacts only with includeOptedOut. Service role only.';

-- 3.3 the filter panel's counts (ruling A-1) -----------------------------------
create or replace function public.outreach_facets()
returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $fn$
begin
  return jsonb_build_object(
    'total', (select count(*) from public.outreach_contacts),
    'optedOut', (select count(*) from public.outreach_contacts where opted_out_at is not null),
    'regions', coalesce((select jsonb_agg(jsonb_build_object('code', x.region, 'count', x.n) order by x.n desc, x.region)
                           from (select region, count(*) as n from public.outreach_contacts where region is not null group by region) x), '[]'::jsonb),
    'cities', coalesce((select jsonb_agg(jsonb_build_object('city', x.city, 'count', x.n) order by x.n desc, x.city)
                          from (select city, count(*) as n from public.outreach_contacts where city is not null
                                 group by city order by count(*) desc, city limit 300) x), '[]'::jsonb),
    'memberships', coalesce((select jsonb_agg(jsonb_build_object('value', x.v, 'count', x.n) order by x.n desc, x.v)
                               from (select membership as v, count(*) as n from public.outreach_contacts where membership is not null group by membership) x), '[]'::jsonb),
    'verifications', coalesce((select jsonb_agg(jsonb_build_object('value', x.v, 'count', x.n) order by x.n desc, x.v)
                                 from (select verification as v, count(*) as n from public.outreach_contacts where verification is not null group by verification) x), '[]'::jsonb),
    'sources', coalesce((select jsonb_agg(jsonb_build_object('value', x.v, 'count', x.n) order by x.n desc, x.v)
                           from (select s as v, count(*) as n from public.outreach_contacts, unnest(sources) as s group by s) x), '[]'::jsonb),
    'templates', coalesce((select jsonb_agg(jsonb_build_object('name', x.t, 'count', x.n) order by x.n desc, x.t)
                             from (select t, count(*) as n from public.outreach_contacts, unnest(templates_sent) as t group by t) x), '[]'::jsonb)
  );
end
$fn$;

-- 3.4a the 24-hour unique-recipient count (builder C's gap) ----------------------
-- The ONE rule for the daily limit: outreach_claim_next counts with it, and
-- GET campaigns shows it (with the limit) before a create.
create or replace function public.outreach_sent_24h(p_now timestamptz default null)
returns integer
language sql
volatile
set search_path = public, pg_temp
as $fn$
  select count(distinct m.phone_e164)::integer
    from public.outreach_messages m
   where m.sent_at > coalesce(p_now, clock_timestamp()) - interval '24 hours'
      or m.status = 'sending'
      -- review M3: a failure whose outcome is unknown may have reached the person
      or (m.status = 'failed' and m.claimed_at > coalesce(p_now, clock_timestamp()) - interval '24 hours'
          and (m.error in ('timeout_unknown', 'interrupted') or m.error like 'network_unknown%'));
$fn$;

-- 3.4 claim the next message (one at a time, every campaign, every tab) ---------
create or replace function public.outreach_claim_next(p_campaign uuid, p_actor uuid)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_now      timestamptz;
  v_camp     public.outreach_campaigns%rowtype;
  v_interval integer;
  v_limit    integer;
  v_last     timestamptz;
  v_wait     bigint;
  v_sent24   bigint;
  v_msg      public.outreach_messages%rowtype;
begin
  if p_campaign is null then
    raise exception 'outreach_claim_next: p_campaign is required' using errcode = '22004';
  end if;

  -- One sender at a time across every campaign: the Zernio rate limit and the
  -- Meta daily tier are per number, not per campaign.
  perform pg_advisory_xact_lock(hashtext('outreach_send'));
  -- now() is the transaction start; a caller that waited for the lock would
  -- read a stale clock — every time below is clock_timestamp() after the lock.
  v_now := clock_timestamp();

  select * into v_camp from public.outreach_campaigns where id = p_campaign for update;
  if not found then
    raise exception 'outreach_campaign_not_found' using errcode = 'P0002';
  end if;
  if v_camp.status in ('paused', 'cancelled') then
    return jsonb_build_object('stopped', v_camp.status);
  end if;
  if v_camp.status = 'done' then
    return jsonb_build_object('done', true);
  end if;

  select s.send_interval_ms, s.daily_limit into v_interval, v_limit from public.outreach_settings s where s.id = 1;
  v_interval := coalesce(v_interval, 2500);
  v_limit := coalesce(v_limit, 200);

  -- Crash safety (R3): a row left in 'sending' for over 2 minutes was cut off
  -- mid-send — it may or may not have gone out, so it is failed, never resent.
  update public.outreach_messages
     set status = 'failed', failed_at = v_now, error = 'interrupted'
   where status = 'sending' and claimed_at < v_now - interval '2 minutes' and zernio_message_id is null;

  -- Opted out after being queued, or (review C3) the contact already has
  -- this template — in templates_sent, or another message of it sending /
  -- sent / delivered / read (another campaign, or a second tab), or (review
  -- M3) failed with an unknown outcome (timeout_unknown / interrupted /
  -- network_unknown…, which may have reached them): skipped, never sent.
  -- No resend. src/lib/outreach/campaignCore.ts mayHaveGoneOut is the same rule.
  update public.outreach_messages m
     set status = 'skipped',
         error = case when c.opted_out_at is not null then 'opted_out' else 'already_sent' end
    from public.outreach_contacts c
   where m.campaign_id = p_campaign and m.status = 'queued'
     and c.id = m.contact_id
     and (c.opted_out_at is not null
          or m.template_name = any (c.templates_sent)
          or exists (select 1 from public.outreach_messages o
                      where o.contact_id = m.contact_id and o.template_name = m.template_name
                        and o.id <> m.id
                        and (o.status in ('sending', 'sent', 'delivered', 'read')
                             -- review M3: an unknown-outcome failure may have reached them
                             or (o.status = 'failed'
                                 and (o.error in ('timeout_unknown', 'interrupted') or o.error like 'network_unknown%')))));

  if not exists (select 1 from public.outreach_messages where campaign_id = p_campaign and status = 'queued') then
    if exists (select 1 from public.outreach_messages where campaign_id = p_campaign and status = 'sending') then
      -- another tab is still sending this campaign's last row
      return jsonb_build_object('wait_ms', v_interval);
    end if;
    update public.outreach_campaigns set status = 'done', finished_at = v_now where id = p_campaign;
    return jsonb_build_object('done', true);
  end if;

  -- The pace, across every campaign.
  select max(claimed_at) into v_last from public.outreach_messages;
  if v_last is not null and v_last > v_now - make_interval(secs => v_interval / 1000.0) then
    v_wait := ceil(v_interval - extract(epoch from (v_now - v_last)) * 1000);
    return jsonb_build_object('wait_ms', least(greatest(v_wait, 1), v_interval));
  end if;

  -- The 24-hour unique-recipient limit (in-flight rows count too) — the same
  -- count GET campaigns shows.
  v_sent24 := public.outreach_sent_24h(v_now);
  if v_sent24 >= v_limit then
    return jsonb_build_object('daily_limit', true, 'sent_24h', v_sent24, 'limit', v_limit);
  end if;

  select m.* into v_msg
    from public.outreach_messages m
    join public.outreach_contacts c on c.id = m.contact_id
   where m.campaign_id = p_campaign and m.status = 'queued' and c.opted_out_at is null
   order by m.queued_at, m.id
   limit 1
   for update of m skip locked;
  if not found then
    return jsonb_build_object('wait_ms', v_interval);
  end if;

  if v_camp.status = 'ready' then
    update public.outreach_campaigns set status = 'sending', started_at = coalesce(started_at, v_now) where id = p_campaign;
  end if;

  update public.outreach_messages
     set status = 'sending', claimed_at = v_now, sent_by = p_actor
   where id = v_msg.id;

  return jsonb_build_object(
    'message', jsonb_build_object(
      'id', v_msg.id, 'contact_id', v_msg.contact_id, 'phone_e164', v_msg.phone_e164,
      'template_name', v_msg.template_name, 'params', v_msg.params, 'attempts', v_msg.attempts),
    'campaign', jsonb_build_object(
      'id', v_camp.id, 'template_language', v_camp.template_language, 'header_media_url', v_camp.header_media_url));
end
$fn$;

-- 3.5 record the send's outcome -------------------------------------------------
create or replace function public.outreach_mark_sent(p_message uuid, p_ok boolean, p_wamid text, p_conversation text, p_error text)
returns void
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_msg  public.outreach_messages%rowtype;
  v_now  timestamptz := clock_timestamp();
  v_conv text := nullif(btrim(coalesce(p_conversation, '')), '');
begin
  select * into v_msg from public.outreach_messages where id = p_message for update;
  if not found then
    return;
  end if;
  -- Only an in-flight row (or one the crash sweep just called interrupted).
  if not (v_msg.status = 'sending' or (v_msg.status = 'failed' and v_msg.error = 'interrupted')) then
    return;
  end if;

  if coalesce(p_ok, false) then
    update public.outreach_messages
       set status = 'sent', sent_at = v_now, failed_at = null, error = null,
           zernio_message_id = nullif(btrim(coalesce(p_wamid, '')), ''),
           zernio_conversation_id = v_conv
     where id = p_message;
    update public.outreach_contacts c
       set send_count = c.send_count + 1,
           last_sent_at = v_now,
           last_template = v_msg.template_name,
           last_status = 'sent',
           templates_sent = case when v_msg.template_name = any (c.templates_sent) then c.templates_sent
                                 else c.templates_sent || v_msg.template_name end,
           zernio_conversation_id = coalesce(v_conv, c.zernio_conversation_id),
           updated_at = v_now
     where c.id = v_msg.contact_id;
  else
    update public.outreach_messages
       set status = 'failed', failed_at = v_now,
           error = left(coalesce(nullif(btrim(coalesce(p_error, '')), ''), 'send_failed'), 500)
     where id = p_message;
  end if;
end
$fn$;

-- 3.6 a status from the webhook or the pull (monotonic) --------------------------
create or replace function public.outreach_apply_status(p_wamid text, p_status text, p_at timestamptz, p_error text)
returns boolean
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_msg    public.outreach_messages%rowtype;
  v_status text := lower(btrim(coalesce(p_status, '')));
  v_at     timestamptz := coalesce(p_at, clock_timestamp());
  v_cur    integer;
  v_new    integer;
begin
  if nullif(btrim(coalesce(p_wamid, '')), '') is null then
    return false;
  end if;
  select * into v_msg from public.outreach_messages where zernio_message_id = btrim(p_wamid) for update;
  if not found then
    return false;   -- not ours (an OTP code, another sender): harmless
  end if;
  if v_status = 'played' then
    v_status := 'read';
  end if;
  if v_status not in ('sent', 'delivered', 'read', 'failed') then
    return true;    -- deleted / unknown: matched, nothing to apply
  end if;

  v_cur := case v_msg.status when 'queued' then 0 when 'skipped' then 0 when 'sending' then 1
                             when 'sent' then 2 when 'failed' then 2 when 'delivered' then 3 when 'read' then 4 else 0 end;

  if v_status = 'failed' then
    if v_cur >= 3 or v_msg.status = 'failed' then
      return true;
    end if;
    update public.outreach_messages
       set status = 'failed', failed_at = v_at,
           error = left(coalesce(nullif(btrim(coalesce(p_error, '')), ''), 'failed'), 500)
     where id = v_msg.id;
  else
    v_new := case v_status when 'sent' then 2 when 'delivered' then 3 else 4 end;
    if v_new <= v_cur then
      return true;
    end if;
    update public.outreach_messages
       set status = v_status,
           sent_at = coalesce(sent_at, v_at),
           delivered_at = case when v_new >= 3 then coalesce(delivered_at, v_at) else delivered_at end,
           read_at = case when v_new >= 4 then coalesce(read_at, v_at) else read_at end
     where id = v_msg.id;
  end if;

  -- Mirror on the contact only when this is the contact's latest send, so an
  -- old campaign's receipt never overwrites a newer one.
  update public.outreach_contacts c
     set last_status = v_status, updated_at = clock_timestamp()
   where c.id = v_msg.contact_id
     and not exists (select 1 from public.outreach_messages m2
                      where m2.contact_id = v_msg.contact_id and m2.id <> v_msg.id
                        and m2.sent_at > coalesce(v_msg.sent_at, v_at));
  return true;
end
$fn$;

-- 3.7 a retryable send error (R3) -------------------------------------------------
create or replace function public.outreach_requeue(p_message uuid, p_error text)
returns void
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_msg      public.outreach_messages%rowtype;
  v_attempts integer;
begin
  select * into v_msg from public.outreach_messages where id = p_message for update;
  if not found or v_msg.status <> 'sending' then
    return;
  end if;
  v_attempts := v_msg.attempts + 1;
  -- claimed_at is kept, so the global interval still counts this attempt.
  if v_attempts < 3 then
    update public.outreach_messages
       set status = 'queued', attempts = v_attempts, error = left(nullif(btrim(coalesce(p_error, '')), ''), 500)
     where id = p_message;
  else
    update public.outreach_messages
       set status = 'failed', attempts = v_attempts, failed_at = clock_timestamp(),
           error = left(coalesce(nullif(btrim(coalesce(p_error, '')), ''), 'retry_exhausted'), 500)
     where id = p_message;
  end if;
end
$fn$;

-- 3.8 open a webhook event (review C2) --------------------------------------------
-- 'new': this delivery handles it (the row is 'processing'); 'duplicate': done
-- before; 'busy': another delivery is handling it now. A row left 'processing'
-- for over 60 s (a process that died mid-way) is taken over.
create or replace function public.outreach_webhook_begin(p_event_id text, p_event text)
returns text
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_id    text := nullif(btrim(coalesce(p_event_id, '')), '');
  v_now   timestamptz := clock_timestamp();
  v_state text;
begin
  if v_id is null then
    raise exception 'outreach_webhook_begin: p_event_id is required' using errcode = '22004';
  end if;
  insert into public.outreach_webhook_events as e (event_id, event, received_at, state)
  values (v_id, nullif(btrim(coalesce(p_event, '')), ''), v_now, 'processing')
  on conflict (event_id) do update
     set received_at = excluded.received_at, event = coalesce(excluded.event, e.event), state = 'processing'
   where e.state = 'processing' and e.received_at < v_now - interval '60 seconds'
  returning e.state into v_state;
  if found then
    return 'new';
  end if;
  select e.state into v_state from public.outreach_webhook_events e where e.event_id = v_id;
  return case when v_state = 'done' then 'duplicate' else 'busy' end;
end
$fn$;

-- 3.9 record a reply (review C2 / M4) ---------------------------------------------
-- The reply row first, unique on event_id: a retry of the same event finds the
-- row an earlier attempt made (and its auto_reply_status, so the auto-reply is
-- sent only while that is null). Only when it inserts, the contact's reply
-- fields move in the same transaction: reply_count + 1 in one statement (no
-- read-then-write), last_reply_at / last_reply_kind never moved back, the
-- conversation id only when the contact had none.
create or replace function public.outreach_record_reply(p_reply jsonb, p_conversation text)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_row     public.outreach_replies%rowtype;
  v_contact uuid;
  v_event   text;
  v_at      timestamptz;
  v_conv    text := nullif(btrim(coalesce(p_conversation, '')), '');
  v_created boolean := false;
begin
  if p_reply is null or jsonb_typeof(p_reply) <> 'object' then
    raise exception 'outreach_record_reply: p_reply must be a JSON object' using errcode = '22023';
  end if;
  v_contact := nullif(p_reply ->> 'contact_id', '')::uuid;
  v_event := nullif(btrim(coalesce(p_reply ->> 'event_id', '')), '');
  if v_contact is null or v_event is null then
    raise exception 'outreach_record_reply: contact_id and event_id are required' using errcode = '22004';
  end if;
  v_at := coalesce(nullif(p_reply ->> 'received_at', '')::timestamptz, clock_timestamp());

  insert into public.outreach_replies
    (contact_id, message_id, kind, text, interactive_id, received_at, event_id, auto_reply_status, auto_reply_error, raw)
  values
    (v_contact, nullif(p_reply ->> 'message_id', '')::uuid, p_reply ->> 'kind', p_reply ->> 'text',
     p_reply ->> 'interactive_id', v_at, v_event, p_reply ->> 'auto_reply_status', p_reply ->> 'auto_reply_error',
     p_reply -> 'raw')
  on conflict (event_id) where event_id is not null do nothing
  returning * into v_row;

  if found then
    v_created := true;
    update public.outreach_contacts c
       set reply_count = c.reply_count + 1,
           last_reply_kind = case when c.last_reply_at is null or v_at >= c.last_reply_at then v_row.kind else c.last_reply_kind end,
           last_reply_at = greatest(c.last_reply_at, v_at),
           zernio_conversation_id = coalesce(c.zernio_conversation_id, v_conv),
           updated_at = clock_timestamp()
     where c.id = v_contact;
  else
    select * into v_row from public.outreach_replies r where r.event_id = v_event;
  end if;

  return jsonb_build_object(
    'id', v_row.id,
    'auto_reply_status', v_row.auto_reply_status,
    'auto_reply_error', v_row.auto_reply_error,
    'created', v_created);
end
$fn$;

-- EXECUTE: service_role only (Supabase grants every new function to anon and
-- authenticated directly, so PUBLIC alone is not enough).
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'public.outreach_merge_contacts(jsonb, uuid, integer)',
    'public.outreach_search(jsonb, integer, integer, boolean)',
    'public.outreach_facets()',
    'public.outreach_claim_next(uuid, uuid)',
    'public.outreach_mark_sent(uuid, boolean, text, text, text)',
    'public.outreach_apply_status(text, text, timestamptz, text)',
    'public.outreach_requeue(uuid, text)',
    'public.outreach_sent_24h(timestamptz)',
    'public.outreach_webhook_begin(text, text)',
    'public.outreach_record_reply(jsonb, text)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end $$;

-- ── 4. platform_staff_role_check: the fifth role ─────────────────────────────
do $$
declare
  bad bigint;
begin
  select count(*) into bad from public.platform_staff
   where staff_role not in ('super_admin', 'operations', 'auditor', 'partner_ops', 'marketing');
  if bad > 0 then
    raise exception '20261230_10: % platform_staff row(s) hold a role outside the five — fix them first', bad;
  end if;
end $$;

alter table public.platform_staff drop constraint if exists platform_staff_role_check;
alter table public.platform_staff add constraint platform_staff_role_check
  check (staff_role in ('super_admin', 'operations', 'auditor', 'partner_ops', 'marketing'));

comment on table public.platform_staff is
  'Owner ٢١٠ (20261019_30) + l21 (20261220_30) + outreach (20261230_10): the staff role of each Nezamy admin — super_admin / operations / auditor / partner_ops / marketing. profiles.user_type = ''admin'' says who is staff; this says which kind (marketing is NOT an admin for RLS: public.is_admin()). Read by admins (RLS, public.is_admin()); written by the service role only. See src/lib/auth/staffRoles.ts.';

-- ── 5. is_admin() (R1): a marketing account is not an admin at the database ──
-- The 20261127_50 body, byte for byte, plus the last `and not exists`.
create or replace function public.is_admin()
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and user_type = 'admin'
  )
  and (
    coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    or not exists (
      select 1 from auth.mfa_factors f
      where f.user_id = auth.uid() and f.status::text = 'verified'
    )
  )
  and not exists (
    select 1 from public.platform_staff s
    where s.user_id = auth.uid() and s.staff_role = 'marketing'
  );
$$;

comment on function public.is_admin() is
  'Bypasses RLS to check if the current user is an admin. Since 20261127_50: an admin with a verified MFA factor counts only on an aal2 session. Since 20261230_10: a platform_staff row with staff_role ''marketing'' is never an admin here (that role holds only outreach.manage, enforced by the app).';

-- ── 6. Self-check (raises; reads no policy text, so the server's search_path
--      does not matter) ──────────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  t       text;
  fn      text;
  r       text;
  def     text;
  b       record;
  guard   boolean;
begin
  foreach t in array array['outreach_contacts', 'outreach_imports', 'outreach_campaigns', 'outreach_messages',
                           'outreach_replies', 'outreach_webhook_events', 'outreach_settings'] loop
    if to_regclass('public.' || t) is null then
      missing := missing || format(' %s is missing;', t);
      continue;
    end if;
    if not (select c.relrowsecurity from pg_catalog.pg_class c where c.oid = to_regclass('public.' || t)) then
      missing := missing || format(' RLS is off on %s;', t);
    end if;
    if exists (select 1 from pg_catalog.pg_policy p where p.polrelid = to_regclass('public.' || t)) then
      missing := missing || format(' %s carries a policy (service role only);', t);
    end if;
    foreach r in array array['anon', 'authenticated'] loop
      if pg_catalog.has_table_privilege(r, 'public.' || t, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')
         or pg_catalog.has_any_column_privilege(r, 'public.' || t, 'SELECT, INSERT, UPDATE, REFERENCES') then
        missing := missing || format(' %s holds a privilege on %s;', r, t);
      end if;
    end loop;
    if not pg_catalog.has_table_privilege('service_role', 'public.' || t, 'SELECT, INSERT, UPDATE, DELETE') then
      missing := missing || format(' service_role lacks a privilege on %s;', t);
    end if;
  end loop;
  if not exists (select 1 from public.outreach_settings where id = 1) then
    missing := missing || ' the outreach_settings row is missing;';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = 'public.outreach_messages'::regclass and attname = 'attempts' and not attisdropped) then
    missing := missing || ' outreach_messages.attempts is missing (R3);';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = 'public.outreach_webhook_events'::regclass and attname = 'state' and not attisdropped) then
    missing := missing || ' outreach_webhook_events.state is missing (review C2);';
  end if;
  if to_regclass('public.outreach_replies_event_key') is null then
    missing := missing || ' the unique index outreach_replies_event_key is missing (review C2);';
  end if;
  -- review I2 / M10: the seed's daily limit and the interval floor
  if (select pg_catalog.pg_get_expr(d.adbin, d.adrelid) from pg_catalog.pg_attrdef d
        join pg_catalog.pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
       where d.adrelid = 'public.outreach_settings'::regclass and a.attname = 'daily_limit') is distinct from '200' then
    missing := missing || ' outreach_settings.daily_limit must default to 200 (review I2);';
  end if;
  if pg_catalog.strpos(coalesce((select pg_catalog.pg_get_constraintdef(c.oid) from pg_catalog.pg_constraint c
                                  where c.conrelid = 'public.outreach_settings'::regclass
                                    and c.conname = 'outreach_settings_interval_check'), ''), '2000') = 0 then
    missing := missing || ' outreach_settings_interval_check must floor send_interval_ms at 2000 (review M10);';
  end if;

  foreach fn in array array[
    'public.outreach_merge_contacts(jsonb, uuid, integer)',
    'public.outreach_search(jsonb, integer, integer, boolean)',
    'public.outreach_facets()',
    'public.outreach_claim_next(uuid, uuid)',
    'public.outreach_mark_sent(uuid, boolean, text, text, text)',
    'public.outreach_apply_status(text, text, timestamptz, text)',
    'public.outreach_requeue(uuid, text)',
    'public.outreach_sent_24h(timestamptz)',
    'public.outreach_webhook_begin(text, text)',
    'public.outreach_record_reply(jsonb, text)'] loop
    if to_regprocedure(fn) is null then
      missing := missing || format(' %s is missing;', fn);
      continue;
    end if;
    foreach r in array array['public', 'anon', 'authenticated'] loop
      if pg_catalog.has_function_privilege(r, fn, 'EXECUTE') then
        missing := missing || format(' %s can EXECUTE %s;', r, fn);
      end if;
    end loop;
    if not pg_catalog.has_function_privilege('service_role', fn, 'EXECUTE') then
      missing := missing || format(' service_role cannot EXECUTE %s;', fn);
    end if;
    if (select p.prosecdef from pg_catalog.pg_proc p where p.oid = to_regprocedure(fn)) then
      missing := missing || format(' %s is SECURITY DEFINER (it must run as the service role);', fn);
    end if;
  end loop;
  if (select p.provolatile from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.outreach_claim_next(uuid, uuid)')) <> 'v' then
    missing := missing || ' outreach_claim_next must be VOLATILE (a fresh snapshot after the lock);';
  end if;

  -- the role check
  select pg_catalog.pg_get_constraintdef(c.oid) into def from pg_catalog.pg_constraint c
   where c.conrelid = 'public.platform_staff'::regclass and c.conname = 'platform_staff_role_check';
  if def is null or pg_catalog.strpos(def, '''marketing''') = 0 or pg_catalog.strpos(def, '''partner_ops''') = 0
     or pg_catalog.strpos(def, '''super_admin''') = 0 or pg_catalog.strpos(def, '''operations''') = 0
     or pg_catalog.strpos(def, '''auditor''') = 0 then
    missing := missing || ' platform_staff_role_check does not list the five roles;';
  end if;

  -- is_admin(): the MFA clause kept, the marketing clause added, still definer
  def := pg_catalog.pg_get_functiondef('public.is_admin()'::regprocedure);
  if pg_catalog.strpos(def, 'aal2') = 0 or pg_catalog.strpos(def, 'mfa_factors') = 0
     or pg_catalog.strpos(def, 'staff_role = ''marketing''') = 0 then
    missing := missing || ' is_admin() lacks the aal2 / mfa_factors clause or the marketing clause;';
  end if;
  if not (select p.prosecdef and p.proconfig @> array['search_path=""']
            from pg_catalog.pg_proc p where p.oid = 'public.is_admin()'::regprocedure) then
    missing := missing || ' is_admin() is not SECURITY DEFINER with search_path '''';';
  end if;
  -- recursion guard: is_admin() reads platform_staff, whose policy calls
  -- is_admin(); the owner must read past RLS (superuser, BYPASSRLS or the
  -- table owner) and the table must not FORCE row security
  select (ro.rolsuper or ro.rolbypassrls or p.proowner = c.relowner) and not c.relforcerowsecurity into guard
    from pg_catalog.pg_proc p
    join pg_catalog.pg_roles ro on ro.oid = p.proowner
    cross join pg_catalog.pg_class c
   where p.oid = 'public.is_admin()'::regprocedure and c.oid = 'public.platform_staff'::regclass;
  if not coalesce(guard, false) then
    missing := missing || ' is_admin()''s owner would read platform_staff THROUGH its is_admin() policy (infinite recursion) — its owner needs BYPASSRLS or to own the table, and the table must not FORCE ROW LEVEL SECURITY;';
  end if;

  -- the bucket
  if to_regclass('storage.buckets') is not null then
    select x.public, x.file_size_limit, x.allowed_mime_types into b from storage.buckets x where x.id = 'outreach-media';
    if not found then
      missing := missing || ' the bucket outreach-media is missing;';
    elsif b.public is distinct from true or b.file_size_limit is distinct from 5242880
          or b.allowed_mime_types is null
          or not (b.allowed_mime_types @> array['image/jpeg', 'image/png']::text[]
                  and array['image/jpeg', 'image/png']::text[] @> b.allowed_mime_types) then
      missing := missing || ' outreach-media must be public, 5 MB, image/jpeg + image/png exactly;';
    end if;
  end if;

  if missing <> '' then
    raise exception 'outreach verify:%', missing;
  end if;
  raise notice 'outreach verify: OK — 7 outreach tables (RLS on, no policy, service role only), 10 functions (service role only, invoker), bucket outreach-media (public 5 MB jpeg/png, or no Storage here), platform_staff takes marketing, is_admin() keeps the MFA clause and leaves marketing out';
end
$verify$;

commit;

notify pgrst, 'reload schema';

-- The SQL editor hides NOTICEs — read this row: ok = t.
select '20261230_10 outreach WhatsApp (tables, bucket, functions, marketing role, is_admin)' as migration,
       to_regclass('public.outreach_contacts') is not null
       and to_regprocedure('public.outreach_claim_next(uuid, uuid)') is not null
       and pg_catalog.strpos(pg_catalog.pg_get_functiondef('public.is_admin()'::regprocedure), 'staff_role = ''marketing''') > 0 as ok;
