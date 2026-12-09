-- outreach_auto_reply_media.test.sql — proves 20270101_20 (owner's emergency
-- package 2026-12-07 §3 item 2): the auto-reply triggers default to the four
-- button titles, the per-campaign replies (founder / library) are seeded with
-- the owner's video, PDF, Arabic file name and campaign link, and the CHECKs
-- hold; a campaign may name its own track.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). From the
-- worktree root, in Git Bash:
--   bash /d/nzwt/reports/2026-12-08-patch4-docker/run.sh   (all stages, logs there)
-- which runs the outreach proof's production chain, prod's search_path,
-- 20261230_10, then 20270101_20 TWICE, the _verify block, then this file.
--
-- NEGATIVE CONTROL (must FAIL): the same chain without 20270101_20 →
-- «T0 FAIL: trigger_keywords / auto_replies / auto_reply_track are missing».
-- Every assertion RAISES on failure; the last line is «outreach_auto_reply_media: ALL PASS».
-- All rows are invented (no owner data).
\set ON_ERROR_STOP on

do $$
begin
  if not exists (select 1 from pg_catalog.pg_attribute where attrelid = 'public.outreach_settings'::regclass and attname = 'trigger_keywords')
     or not exists (select 1 from pg_catalog.pg_attribute where attrelid = 'public.outreach_settings'::regclass and attname = 'auto_replies')
     or not exists (select 1 from pg_catalog.pg_attribute where attrelid = 'public.outreach_campaigns'::regclass and attname = 'auto_reply_track') then
    raise exception 'T0 FAIL: trigger_keywords / auto_replies / auto_reply_track are missing';
  end if;
  raise notice 'T0 PASS: the columns exist';
end $$;

-- T1: the seed — the four triggers and the owner's two sets (run twice: seeded once).
do $$
declare s record;
begin
  select trigger_keywords, auto_replies into s from public.outreach_settings where id = 1;
  if s.trigger_keywords is distinct from array['الفيديو والبروشور', 'الفيديو ورابط التفعيل', 'بروشور الترقية', 'تفاصيل وشروط العرض']::text[] then
    raise exception 'T1 FAIL: trigger_keywords = %', s.trigger_keywords;
  end if;
  if s.auto_replies #>> '{founder,video_url}' is distinct from 'https://nezamy.sa/media/founder/founder-promo-v6-16x9-720p.mp4'
     or s.auto_replies #>> '{founder,document_url}' is distinct from 'https://nezamy.sa/media/founder/founder-brochure.pdf'
     or s.auto_replies #>> '{founder,document_name}' is distinct from 'بروشور باقة المحامي المؤسس - نظامي.pdf'
     or s.auto_replies #>> '{founder,link_url}' is distinct from 'https://nezamy.sa/founder'
     or s.auto_replies #>> '{library,video_url}' is distinct from 'https://nezamy.sa/media/laws-offer/library-researcher-v2-16x9-720p.mp4'
     or s.auto_replies #>> '{library,document_url}' is distinct from 'https://nezamy.sa/media/laws-offer/library-offer-brochure.pdf'
     or s.auto_replies #>> '{library,document_name}' is distinct from 'بروشور عرض المكتبة والمذكرة المجانية - نظامي.pdf'
     or s.auto_replies #>> '{library,link_url}' is distinct from 'https://nezamy.sa/laws-offer?via=wa' then
    raise exception 'T1 FAIL: auto_replies = %', s.auto_replies;
  end if;
  if strpos(s.auto_replies #>> '{founder,text}', '{link}') = 0 or strpos(s.auto_replies #>> '{library,text}', '{link}') = 0
     or strpos(s.auto_replies #>> '{library,text}', E'\n') = 0 then
    raise exception 'T1 FAIL: the texts lack {link} or their lines';
  end if;
  raise notice 'T1 PASS: four triggers; founder and library carry the owner''s video, PDF, Arabic name and link';
end $$;

-- T2: the triggers' CHECK — never empty, no null, at most 30.
do $$
begin
  begin
    update public.outreach_settings set trigger_keywords = '{}'::text[] where id = 1;
    raise exception 'T2 FAIL: an empty trigger list was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.outreach_settings set trigger_keywords = array['الفيديو', null]::text[] where id = 1;
    raise exception 'T2 FAIL: a null trigger was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.outreach_settings set trigger_keywords = (select array_agg('كلمة ' || g) from generate_series(1, 31) g) where id = 1;
    raise exception 'T2 FAIL: 31 triggers were accepted';
  exception when check_violation then null;
  end;
  update public.outreach_settings set trigger_keywords = array['أرسل العرض', 'الفيديو والبروشور'] where id = 1;
  raise notice 'T2 PASS: the trigger list is 1..30 entries, no null';
end $$;

-- T3: auto_replies is an object.
do $$
begin
  begin
    update public.outreach_settings set auto_replies = '[]'::jsonb where id = 1;
    raise exception 'T3 FAIL: an array was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.outreach_settings set auto_replies = '"x"'::jsonb where id = 1;
    raise exception 'T3 FAIL: a string was accepted';
  exception when check_violation then null;
  end;
  raise notice 'T3 PASS: auto_replies must be an object';
end $$;

-- T4: a campaign's own track — founder, library or none.
insert into public.outreach_campaigns (id, name, template_name, template_language, total) values
  ('44444444-0000-0000-0000-000000000001', 'بلا اختيار', 'lawyer_founder', 'ar', 0);
insert into public.outreach_campaigns (id, name, template_name, template_language, total, auto_reply_track) values
  ('44444444-0000-0000-0000-000000000002', 'المكتبة', 'nezamy_lib30_p2_bullets_v2', 'ar', 0, 'library'),
  ('44444444-0000-0000-0000-000000000003', 'المؤسس', 'lawyer_founder', 'ar', 0, 'founder');
do $$
begin
  if (select auto_reply_track from public.outreach_campaigns where id = '44444444-0000-0000-0000-000000000001') is not null then
    raise exception 'T4 FAIL: the default is not null';
  end if;
  begin
    insert into public.outreach_campaigns (id, name, template_name, template_language, total, auto_reply_track) values
      ('44444444-0000-0000-0000-000000000004', 'غير معروف', 'x', 'ar', 0, 'other');
    raise exception 'T4 FAIL: an unknown track was accepted';
  exception when check_violation then null;
  end;
  raise notice 'T4 PASS: auto_reply_track is null, founder or library';
end $$;

-- T5: still the service role's only (no grant to the API roles).
do $$
begin
  if pg_catalog.has_table_privilege('anon', 'public.outreach_settings', 'SELECT')
     or pg_catalog.has_table_privilege('authenticated', 'public.outreach_settings', 'SELECT')
     or pg_catalog.has_table_privilege('authenticated', 'public.outreach_campaigns', 'SELECT') then
    raise exception 'T5 FAIL: an API role can read the outreach tables';
  end if;
  raise notice 'T5 PASS: no API role reads them';
end $$;

do $$ begin raise notice 'outreach_auto_reply_media: ALL PASS'; end $$;
