-- outreach_auto_reply_media_edit.sql — a fixture, not a test: an admin's edit
-- of the auto-reply settings, run between two runs of 20270101_20 (see
-- outreach_auto_reply_media_rerun.test.sql).
\set ON_ERROR_STOP on
update public.outreach_settings
   set trigger_keywords = array['أرسل العرض'],
       auto_replies = '{"founder": {"video_url": "https://example.test/edited.mp4", "text": "معدّل"}}'::jsonb
 where id = 1;
