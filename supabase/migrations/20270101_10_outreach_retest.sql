-- =============================================================================
-- Migration: 20270101_10_outreach_retest.sql   (verify id: outreach_retest)
-- =============================================================================
-- PURPOSE (owner's reply of 8 Dec 2026, section ٢ note ٤): a super admin may
-- deliberately send a template AGAIN to a chosen TEST number (a re-test),
-- while every real contact still gets a template once only.
--
--   1. outreach_settings.test_phones text[] (default '{}'): the test numbers,
--      at most 5, each +9665XXXXXXXX (CHECK). Only a super admin may change it
--      (the settings PUT refuses anyone else). No number is seeded.
--   2. outreach_campaigns.retest boolean (default false): set only by the
--      create route, only for a super admin whose every picked contact is in
--      test_phones and not opted out.
--   3. outreach_claim_next: its "already sent this template" skip is waived
--      only when the campaign is a re-test AND the contact's number is in
--      test_phones at the moment of the claim. An opt-out is never waived.
--      Every other line is prod's body (read-only md5 check 2026-12-09:
--      identical to 20261230_10's).
--
-- So the re-test cannot reach a real contact: the list is capped at 5 numbers,
-- only a super admin edits it or creates a re-test, the server checks every
-- picked number against it, and the claim checks it again per message (a
-- number removed from the list after the create is skipped as already_sent).
--
-- CREATE OR REPLACE keeps the owner, the grants (service role only) and the
-- signature. Idempotent; safe to run twice.
--
-- ORDER: after 20261230_10. Independent of 20270101_20. The code is safe
-- before this runs: the settings route reads select("*") (no new column named) and a
-- re-test create answers 503 «… تحتاج تشغيل ترحيلة قاعدة البيانات 20270101_10» (nothing else
-- changes); the old claim body never reads the new columns.
--
-- ROLLBACK: re-run section 3.4 of 20261230_10 (outreach_claim_next), then
--   alter table public.outreach_campaigns drop column if exists retest;
--   alter table public.outreach_settings drop constraint if exists outreach_settings_test_phones_check;
--   alter table public.outreach_settings drop column if exists test_phones;
--
-- Docker: supabase/tests/rls/outreach_retest.test.sql
-- =============================================================================

do $pre$
begin
  if to_regclass('public.outreach_settings') is null or to_regclass('public.outreach_campaigns') is null
     or to_regprocedure('public.outreach_claim_next(uuid, uuid)') is null then
    raise exception '20270101_10: the outreach tables / outreach_claim_next are missing — run 20261230_10 first';
  end if;
end
$pre$;

-- ── 1. columns ──────────────────────────────────────────────────────────────
alter table public.outreach_settings add column if not exists test_phones text[] not null default '{}'::text[];
do $c$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.outreach_settings'::regclass and conname = 'outreach_settings_test_phones_check') then
    alter table public.outreach_settings add constraint outreach_settings_test_phones_check
      check (cardinality(test_phones) <= 5
             and array_position(test_phones, null) is null
             -- each element exactly one number: the joined text is n numbers
             -- and n - 1 separators, so no element can hide two
             and array_to_string(test_phones, '|') ~ '^(\+9665[0-9]{8}(\|\+9665[0-9]{8})*)?$'
             and length(array_to_string(test_phones, '|')) = greatest(cardinality(test_phones) * 14 - 1, 0));
  end if;
end
$c$;
comment on column public.outreach_settings.test_phones is
  'Outreach (20270101_10, owner note 4): up to 5 TEST numbers (+9665XXXXXXXX). A super admin''s re-test campaign may send a template again only to these. Edited by a super admin only (settings PUT).';

alter table public.outreach_campaigns add column if not exists retest boolean not null default false;
comment on column public.outreach_campaigns.retest is
  'Outreach (20270101_10, owner note 4): a super admin''s deliberate re-test to test numbers. outreach_claim_next waives the once-per-template rule only for a contact whose number is in outreach_settings.test_phones at the claim.';

-- ── 2. outreach_claim_next ──────────────────────────────────────────────────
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
  v_tests    text[];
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

  select s.send_interval_ms, s.daily_limit, s.test_phones into v_interval, v_limit, v_tests
    from public.outreach_settings s where s.id = 1;
  v_interval := coalesce(v_interval, 2500);
  v_limit := coalesce(v_limit, 200);
  -- 20270101_10 (owner note 4): a deliberate re-test campaign may send a
  -- template again — only to a number that is in the test list NOW.
  v_tests := case when coalesce(v_camp.retest, false) then coalesce(v_tests, '{}'::text[]) else '{}'::text[] end;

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
  -- No resend — except (20270101_10, owner note 4) a re-test campaign
  -- (outreach_campaigns.retest, made by a super admin) to a contact whose
  -- number is in outreach_settings.test_phones at THIS claim. An opt-out is
  -- never bypassed. src/lib/outreach/campaignCore.ts mayHaveGoneOut and
  -- partitionForCampaign are the same rule.
  update public.outreach_messages m
     set status = 'skipped',
         error = case when c.opted_out_at is not null then 'opted_out' else 'already_sent' end
    from public.outreach_contacts c
   where m.campaign_id = p_campaign and m.status = 'queued'
     and c.id = m.contact_id
     and (c.opted_out_at is not null
          or (not (c.phone_e164 = any (v_tests))
              and (m.template_name = any (c.templates_sent)
                   or exists (select 1 from public.outreach_messages o
                               where o.contact_id = m.contact_id and o.template_name = m.template_name
                                 and o.id <> m.id
                                 and (o.status in ('sending', 'sent', 'delivered', 'read')
                                      -- review M3: an unknown-outcome failure may have reached them
                                      or (o.status = 'failed'
                                          and (o.error in ('timeout_unknown', 'interrupted') or o.error like 'network_unknown%')))))));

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


-- ── 3. Self-check (raises) ──────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  src     text;
  fid     oid := to_regprocedure('public.outreach_claim_next(uuid, uuid)');
begin
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = 'public.outreach_settings'::regclass and attname = 'test_phones' and not attisdropped) then
    missing := missing || ' outreach_settings.test_phones is missing;';
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.outreach_settings'::regclass and conname = 'outreach_settings_test_phones_check') then
    missing := missing || ' outreach_settings_test_phones_check is missing;';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = 'public.outreach_campaigns'::regclass and attname = 'retest' and not attisdropped) then
    missing := missing || ' outreach_campaigns.retest is missing;';
  end if;
  src := coalesce((select p.prosrc from pg_catalog.pg_proc p where p.oid = fid), '');
  if pg_catalog.strpos(src, 'or (not (c.phone_e164 = any (v_tests))') = 0
     or pg_catalog.strpos(src, 'when coalesce(v_camp.retest, false)') = 0 then
    missing := missing || ' outreach_claim_next does not carry the re-test rule;';
  end if;
  if pg_catalog.strpos(src, 'c.opted_out_at is not null') = 0 then
    missing := missing || ' outreach_claim_next lost the opt-out skip;';
  end if;
  if (select p.prosecdef from pg_catalog.pg_proc p where p.oid = fid)
     or pg_catalog.has_function_privilege('anon', fid, 'EXECUTE')
     or pg_catalog.has_function_privilege('authenticated', fid, 'EXECUTE')
     or not pg_catalog.has_function_privilege('service_role', fid, 'EXECUTE') then
    missing := missing || ' outreach_claim_next must stay service role only and not security definer;';
  end if;
  if missing <> '' then
    raise exception '20270101_10 self-check failed:%', missing;
  end if;
end
$verify$;
