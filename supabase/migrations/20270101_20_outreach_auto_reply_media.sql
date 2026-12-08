-- =============================================================================
-- Migration: 20270101_20_outreach_auto_reply_media.sql   (verify id: outreach_auto_reply_media)
-- =============================================================================
-- PURPOSE (owner's emergency package 2026-12-07, Section 3 item 2 / Q80, and
-- his reply of 8 Dec): the WhatsApp auto-reply sends a REAL video and a REAL
-- PDF brochure plus the campaign's link, with a separate set per campaign
-- kind, and the buttons that trigger it are editable in «الإعدادات».
--
--   1. outreach_settings.trigger_keywords text[]: «كلمات/أزرار تشغيل الرد
--      الآلي». A reply that is exactly one of them (Arabic-folded, the whole
--      message) is a material request (kind video_brochure). Default: the four
--      button titles of the approved templates. CHECK: 1..30 entries, no null.
--      A stop word always wins over a trigger (the settings PUT also refuses a
--      trigger equal to a stop word).
--   2. outreach_settings.auto_replies jsonb: per campaign kind ("founder" —
--      باقة المحامي المؤسس, "library" — عرض المكتبة LAWYER30): video_url (an
--      MP4), document_url (a PDF), document_name (its Arabic name in
--      WhatsApp), link_url (the campaign page) and text ({name}, {link}).
--      Seeded ONCE with the owner's links (only while the column is still
--      '{}', so a re-run never overwrites an admin's edits). CHECK: an object.
--      The brochures are served from public/media (same deploy). The values
--      equal src/lib/outreach/autoReplyMedia.ts DEFAULT_AUTO_REPLIES (a test
--      compares them).
--   3. outreach_campaigns.auto_reply_track text (null | 'founder' | 'library'):
--      the campaign's own choice at create. Null → the kind is read from the
--      template's name (founder → founder; lib30 / lawyer30 / library →
--      library); no kind → the old text reply (video_url / brochure_url).
--
-- No function, policy or grant changes: the tables stay service role only.
-- Idempotent; safe to run twice.
--
-- ORDER: after 20261230_10. Independent of 20270101_10 (either order). The
-- code is safe before this runs: the webhook and the settings route read
-- outreach_settings with select("*") and fall back to the old text reply and
-- the built-in four triggers; a campaign create that names auto_reply_track
-- retries without it; the settings PUT of the new fields answers 503
-- «تحتاج تشغيل ترحيلة».
--
-- ROLLBACK:
--   alter table public.outreach_campaigns drop column if exists auto_reply_track;
--   alter table public.outreach_settings drop column if exists auto_replies;
--   alter table public.outreach_settings drop column if exists trigger_keywords;
--
-- Docker: supabase/tests/rls/outreach_auto_reply_media.test.sql (and the
-- re-run proof outreach_auto_reply_media_rerun.test.sql).
-- =============================================================================

do $pre$
begin
  if to_regclass('public.outreach_settings') is null or to_regclass('public.outreach_campaigns') is null then
    raise exception '20270101_20: the outreach tables are missing — run 20261230_10 first';
  end if;
end
$pre$;

-- ── 1. trigger keywords ─────────────────────────────────────────────────────
alter table public.outreach_settings add column if not exists trigger_keywords text[] not null
  default array['الفيديو والبروشور', 'الفيديو ورابط التفعيل', 'بروشور الترقية', 'تفاصيل وشروط العرض']::text[];
do $c$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.outreach_settings'::regclass and conname = 'outreach_settings_trigger_keywords_check') then
    alter table public.outreach_settings add constraint outreach_settings_trigger_keywords_check
      check (cardinality(trigger_keywords) between 1 and 30
             and array_position(trigger_keywords, null) is null
             and length(array_to_string(trigger_keywords, '')) <= 3000);
  end if;
end
$c$;
comment on column public.outreach_settings.trigger_keywords is
  'Outreach (20270101_20): the auto-reply triggers — a reply that is exactly one of them (Arabic-folded) is a material request (video_brochure). A stop word always wins.';

-- ── 2. the per-campaign auto-replies ────────────────────────────────────────
alter table public.outreach_settings add column if not exists auto_replies jsonb not null default '{}'::jsonb;
do $c$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.outreach_settings'::regclass and conname = 'outreach_settings_auto_replies_check') then
    alter table public.outreach_settings add constraint outreach_settings_auto_replies_check
      check (jsonb_typeof(auto_replies) = 'object' and pg_column_size(auto_replies) <= 32768);
  end if;
end
$c$;
comment on column public.outreach_settings.auto_replies is
  'Outreach (20270101_20): per campaign kind (founder, library) the auto-reply: video_url (MP4), document_url (PDF), document_name (shown in WhatsApp), link_url, text ({name}, {link}). Edited in «الإعدادات».';

-- Seed once: only while still empty (a re-run keeps an admin's edits).
update public.outreach_settings
   set auto_replies = $json${
  "founder": {
    "video_url": "https://nezamy.sa/media/founder/founder-promo-v6-16x9-720p.mp4",
    "document_url": "https://nezamy.sa/media/founder/founder-brochure.pdf",
    "document_name": "بروشور باقة المحامي المؤسس - نظامي.pdf",
    "link_url": "https://nezamy.sa/founder",
    "text": "شكراً لاهتمامك أ. {name}.\nأرسلنا لك فيديو المنصة وبروشور باقة المحامي المؤسس.\nتفاصيل الباقة والاشتراك: {link}\nلأي استفسار يسعدنا تواصلك."
  },
  "library": {
    "video_url": "https://nezamy.sa/media/laws-offer/library-researcher-v2-16x9-720p.mp4",
    "document_url": "https://nezamy.sa/media/laws-offer/library-offer-brochure.pdf",
    "document_name": "بروشور عرض المكتبة والمذكرة المجانية - نظامي.pdf",
    "link_url": "https://nezamy.sa/laws-offer?via=wa",
    "text": "شكراً لاهتمامك أ. {name}.\nأرسلنا لك فيديو المكتبة القانونية وبروشور العرض.\nتفعيل العرض: {link}\nلأي استفسار يسعدنا تواصلك."
  }
}$json$::jsonb
 where id = 1
   and auto_replies = '{}'::jsonb;

-- ── 3. the campaign's own choice ────────────────────────────────────────────
alter table public.outreach_campaigns add column if not exists auto_reply_track text;
do $c$
begin
  if not exists (select 1 from pg_catalog.pg_constraint
                  where conrelid = 'public.outreach_campaigns'::regclass and conname = 'outreach_campaigns_auto_reply_track_check') then
    alter table public.outreach_campaigns add constraint outreach_campaigns_auto_reply_track_check
      check (auto_reply_track is null or auto_reply_track in ('founder', 'library'));
  end if;
end
$c$;
comment on column public.outreach_campaigns.auto_reply_track is
  'Outreach (20270101_20): which auto-reply (outreach_settings.auto_replies) a material request to this campaign gets. Null → read from the template name.';

-- ── self-check ──────────────────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
begin
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = 'public.outreach_settings'::regclass and attname = 'trigger_keywords' and not attisdropped) then
    missing := missing || ' outreach_settings.trigger_keywords is missing;';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = 'public.outreach_settings'::regclass and attname = 'auto_replies' and not attisdropped) then
    missing := missing || ' outreach_settings.auto_replies is missing;';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = 'public.outreach_campaigns'::regclass and attname = 'auto_reply_track' and not attisdropped) then
    missing := missing || ' outreach_campaigns.auto_reply_track is missing;';
  end if;
  if (select count(*) from pg_catalog.pg_constraint
       where conname in ('outreach_settings_trigger_keywords_check', 'outreach_settings_auto_replies_check',
                         'outreach_campaigns_auto_reply_track_check')) <> 3 then
    missing := missing || ' a CHECK constraint is missing;';
  end if;
  -- seeded (or edited by an admin since: a re-run keeps any edit, so only "not empty")
  if exists (select 1 from public.outreach_settings where id = 1)
     and not exists (select 1 from public.outreach_settings
                      where id = 1 and auto_replies <> '{}'::jsonb and cardinality(trigger_keywords) >= 1) then
    missing := missing || ' the settings row has no auto-replies or no triggers;';
  end if;
  if missing <> '' then
    raise exception '20270101_20 self-check failed:%', missing;
  end if;
end
$verify$;
