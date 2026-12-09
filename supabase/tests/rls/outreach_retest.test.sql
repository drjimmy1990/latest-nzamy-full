-- outreach_retest.test.sql — proves 20270101_10 (owner's reply 2026-12-08,
-- note ٤): a super admin's re-test campaign may send a template AGAIN only to
-- a number in outreach_settings.test_phones (≤ 5, +9665…), checked at every
-- claim; every other contact keeps «once per template»; an opt-out is never
-- waived.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). From the
-- worktree root, in Git Bash:
--   bash /d/nzwt/reports/2026-12-08-patch4-docker/run.sh   (all stages, logs there)
-- which runs the outreach proof's production chain, prod's search_path,
-- 20261230_10, then 20270101_10 TWICE, the _verify block, then this file.
--
-- NEGATIVE CONTROL (must FAIL): the same chain without 20270101_10 →
-- «T0 FAIL: test_phones / retest are missing».
-- Every assertion RAISES on failure; the last line is «outreach_retest: ALL PASS».
-- All rows are invented (no owner data).
\set ON_ERROR_STOP on

do $$
begin
  if not exists (select 1 from pg_catalog.pg_attribute where attrelid = 'public.outreach_settings'::regclass and attname = 'test_phones')
     or not exists (select 1 from pg_catalog.pg_attribute where attrelid = 'public.outreach_campaigns'::regclass and attname = 'retest') then
    raise exception 'T0 FAIL: test_phones / retest are missing';
  end if;
  raise notice 'T0 PASS: the columns exist';
end $$;

-- ── Fixtures (as postgres) ──────────────────────────────────────────────────
-- T1 / T2 test numbers, R1 a real contact, T3 a test number that opted out.
-- All four already got template promo_r (templates_sent).
do $$
begin
  perform public.outreach_merge_contacts(
    '[{"phone_e164":"+966500000901","full_name":"رقم اختبار واحد","source":"generic"},
      {"phone_e164":"+966500000902","full_name":"رقم اختبار اثنان","source":"generic"},
      {"phone_e164":"+966500000903","full_name":"محامٍ حقيقي","source":"generic"},
      {"phone_e164":"+966500000904","full_name":"رقم اختبار أوقف","source":"generic"}]'::jsonb, null);
end $$;
update public.outreach_contacts set templates_sent = '{promo_r}' where phone_e164 like '+96650000090%';
update public.outreach_contacts set opted_out_at = now() - interval '1 day', opt_out_source = 'button' where phone_e164 = '+966500000904';
update public.outreach_settings set daily_limit = 1000, send_interval_ms = 2000 where id = 1;

-- ── T1: the test list CHECK ─────────────────────────────────────────────────
do $$
begin
  if (select test_phones from public.outreach_settings where id = 1) <> '{}'::text[] then
    raise exception 'T1 FAIL: no number may be seeded';
  end if;
  begin
    update public.outreach_settings set test_phones = '{+966500000901,+966500000902,+966500000903,+966500000904,+966500000905,+966500000906}' where id = 1;
    raise exception 'T1 FAIL: six numbers were accepted';
  exception when check_violation then null;
  end;
  begin
    update public.outreach_settings set test_phones = '{0500000901}' where id = 1;
    raise exception 'T1 FAIL: a number not in +9665 form was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.outreach_settings set test_phones = array['+966500000901', null]::text[] where id = 1;
    raise exception 'T1 FAIL: a null in the list was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.outreach_settings set test_phones = '{"+966500000901,+966500000902"}' where id = 1;
    raise exception 'T1 FAIL: one element holding two numbers was accepted';
  exception when check_violation then null;
  end;
  update public.outreach_settings set test_phones = '{+966500000901,+966500000902,+966500000904}' where id = 1;
  raise notice 'T1 PASS: at most 5, +9665 form, no null, nothing seeded';
end $$;

create or replace function pg_temp.queue(p_campaign uuid) returns text language sql as $$
  select coalesce(string_agg(oc.phone_e164 || '=' || m.status || '/' || coalesce(m.error, ''), ',' order by oc.phone_e164), '')
    from public.outreach_messages m join public.outreach_contacts oc on oc.id = m.contact_id
   where m.campaign_id = p_campaign
$$;
create or replace function pg_temp.enqueue(p_campaign uuid, p_phones text[]) returns void language sql as $$
  insert into public.outreach_messages (campaign_id, contact_id, phone_e164, template_name, queued_at)
  select p_campaign, c.id, c.phone_e164, 'promo_r', now() - interval '1 minute' * (10 - array_position(p_phones, c.phone_e164))
    from public.outreach_contacts c where c.phone_e164 = any (p_phones)
$$;

-- ── T2: a NORMAL campaign never resends, test number or not ─────────────────
insert into public.outreach_campaigns (id, name, template_name, template_language, total) values
  ('33333333-0000-0000-0000-000000000001', 'حملة عادية', 'promo_r', 'ar', 3);
select pg_temp.enqueue('33333333-0000-0000-0000-000000000001', '{+966500000901,+966500000902,+966500000903}');
do $$
declare r jsonb;
begin
  r := public.outreach_claim_next('33333333-0000-0000-0000-000000000001', null);
  if r <> '{"done":true}'::jsonb then
    raise exception 'T2 FAIL: a normal campaign claimed an already-sent contact: %', r;
  end if;
  if pg_temp.queue('33333333-0000-0000-0000-000000000001')
     <> '+966500000901=skipped/already_sent,+966500000902=skipped/already_sent,+966500000903=skipped/already_sent' then
    raise exception 'T2 FAIL: %', pg_temp.queue('33333333-0000-0000-0000-000000000001');
  end if;
  raise notice 'T2 PASS: retest = false → the test numbers are skipped like anyone (already_sent)';
end $$;

-- ── T3: a re-test reaches the test numbers only; the real contact and the opted-out are skipped ─
insert into public.outreach_campaigns (id, name, template_name, template_language, total, retest) values
  ('33333333-0000-0000-0000-000000000002', 'إعادة اختبار', 'promo_r', 'ar', 4, true);
select pg_temp.enqueue('33333333-0000-0000-0000-000000000002', '{+966500000901,+966500000902,+966500000903,+966500000904}');
do $$
declare r jsonb;
begin
  r := public.outreach_claim_next('33333333-0000-0000-0000-000000000002', null);
  if r -> 'message' ->> 'phone_e164' is distinct from '+966500000901' then
    raise exception 'T3 FAIL: the re-test must claim the first test number: %', r;
  end if;
  if pg_temp.queue('33333333-0000-0000-0000-000000000002')
     <> '+966500000901=sending/,+966500000902=queued/,+966500000903=skipped/already_sent,+966500000904=skipped/opted_out' then
    raise exception 'T3 FAIL: %', pg_temp.queue('33333333-0000-0000-0000-000000000002');
  end if;
  perform public.outreach_mark_sent((r -> 'message' ->> 'id')::uuid, true, 'wamid.RT1', 'conv-rt1', null);
  raise notice 'T3 PASS: retest = true → test numbers claimed again; the real contact already_sent; the opted-out test number opted_out';
end $$;

-- ── T4: a number taken off the list after the create is skipped at its claim ─
update public.outreach_messages set claimed_at = claimed_at - interval '1 hour' where claimed_at is not null;
update public.outreach_settings set test_phones = '{+966500000901}' where id = 1;
do $$
declare r jsonb;
begin
  r := public.outreach_claim_next('33333333-0000-0000-0000-000000000002', null);
  if r <> '{"done":true}'::jsonb then
    raise exception 'T4 FAIL: a number no longer in the test list was claimed: %', r;
  end if;
  if pg_temp.queue('33333333-0000-0000-0000-000000000002')
     <> '+966500000901=sent/,+966500000902=skipped/already_sent,+966500000903=skipped/already_sent,+966500000904=skipped/opted_out' then
    raise exception 'T4 FAIL: %', pg_temp.queue('33333333-0000-0000-0000-000000000002');
  end if;
  raise notice 'T4 PASS: the list is read at every claim, not only at the create';
end $$;

-- ── T5: a re-test to a number that never had the template is an ordinary send ─
update public.outreach_messages set claimed_at = claimed_at - interval '1 hour' where claimed_at is not null;
update public.outreach_contacts set templates_sent = '{}' where phone_e164 = '+966500000902';
insert into public.outreach_campaigns (id, name, template_name, template_language, total, retest) values
  ('33333333-0000-0000-0000-000000000003', 'إعادة اختبار ٢', 'promo_r', 'ar', 1, true);
select pg_temp.enqueue('33333333-0000-0000-0000-000000000003', '{+966500000902}');
do $$
declare r jsonb;
begin
  -- 902 is NOT in the list now, but it never got promo_r except a skipped row: claimed as usual
  r := public.outreach_claim_next('33333333-0000-0000-0000-000000000003', null);
  if r -> 'message' ->> 'phone_e164' is distinct from '+966500000902' then
    raise exception 'T5 FAIL: %', r;
  end if;
  raise notice 'T5 PASS: the waiver only widens; a contact who never got the template is claimed as before';
end $$;

do $$ begin raise notice 'outreach_retest: ALL PASS'; end $$;
