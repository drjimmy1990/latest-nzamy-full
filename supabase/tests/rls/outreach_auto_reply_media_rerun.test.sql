-- outreach_auto_reply_media_rerun.test.sql — 20270101_20 run again after an
-- admin edited the settings keeps the edits (the seed applies only while
-- auto_replies is still '{}'; the triggers' default only on a new column).
--
-- CHAIN (run.sh stage pos_media_rerun): the production chain, 20270101_20,
-- outreach_auto_reply_media_edit.sql (the admin's edit), 20270101_20 AGAIN,
-- then this file. Last line «outreach_auto_reply_media_rerun: ALL PASS».
\set ON_ERROR_STOP on

do $$
declare s record;
begin
  select trigger_keywords, auto_replies into s from public.outreach_settings where id = 1;
  if s.trigger_keywords is distinct from array['أرسل العرض']::text[] then
    raise exception 'R1 FAIL: the re-run changed the edited triggers: %', s.trigger_keywords;
  end if;
  if s.auto_replies #>> '{founder,video_url}' is distinct from 'https://example.test/edited.mp4'
     or s.auto_replies ? 'library' then
    raise exception 'R1 FAIL: the re-run changed the edited replies: %', s.auto_replies;
  end if;
  raise notice 'R1 PASS: a re-run keeps the admin''s edits';
end $$;

do $$ begin raise notice 'outreach_auto_reply_media_rerun: ALL PASS'; end $$;
