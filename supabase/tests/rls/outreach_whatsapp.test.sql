-- outreach_whatsapp.test.sql — proves 20261230_10 (feature 2026-12-07 «حملات
-- واتساب للمحامين», builder A): the outreach tables, the merge, the search, the
-- facets, the one-at-a-time claim, the send outcome / status / requeue
-- functions, the marketing staff role and is_admin() without it.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). The production
-- chain, then prod's search_path, then 20261230_10 TWICE (idempotent), then the
-- _verify block, then this file. From the worktree root, in Git Bash:
--   bash /d/nzwt/reports/outreach-docker/run.sh        (all stages, logs there)
-- which runs:
--   T=supabase/tests/rls; M=supabase/migrations; bash $T/run.sh \
--     $T/prelude_admin_policies_live.sql $M/20261016_09_admin_policies_is_admin.sql \
--     $T/prelude_admin_audit_events_live.sql $M/20261019_30_platform_staff_roles.sql \
--     $M/20261220_30_partner_ops_role.sql \
--     $T/prelude_admin_mfa.sql $M/20261127_50_admin_mfa.sql \
--     $T/prelude_outreach.sql $T/prelude_l22_storage_buckets.sql \
--     $T/prelude_prod_search_path.sql \
--     $M/20261230_10_outreach_whatsapp.sql $M/20261230_10_outreach_whatsapp.sql \
--     <the verify:outreach block of _verify.sql> \
--     $T/outreach_whatsapp.test.sql
-- Why each link: prelude_admin_policies_live + 20261016_09 give the live admin
-- policies (profiles «admins read all profiles» USING is_admin()) and the rows
-- a1 admin / c1 client / b1 lawyer; prelude_admin_audit_events_live gives
-- Supabase's default EXECUTE on new functions to anon / authenticated (so
-- "anon cannot execute" means something) and a2; 20261019_30 platform_staff
-- (a1, a2 backfilled super_admin); 20261220_30 the four-role check;
-- prelude_admin_mfa + 20261127_50 the MFA body of is_admin() and
-- admin_only_notes (USING is_admin()); prelude_outreach profiles.phone;
-- prelude_l22_storage_buckets storage.buckets; prelude_prod_search_path prod's
-- path (auth on it — the trap of l21 / ENH-15).
--
-- NEGATIVE CONTROL (must FAIL): the same chain without the two 20261230_10
-- lines → «T0 FAIL: the outreach tables / functions do not exist».
-- Every assertion RAISES on failure; the last line is «outreach_whatsapp: ALL PASS».
-- All rows are invented (no owner data).
-- Final-review fix pass (2026-12-07): T3 C1 (a template with no mode = not
-- sent it); T5 the 2000 ms floor (M10); T10 C3 (already sent → skipped) and
-- outreach_sent_24h(); T11 / T11b C2 + M4 (webhook_begin, record_reply, two
-- concurrent replies both counted); T9 I2 / M10 (seed 200, under 2000 refused).
\set ON_ERROR_STOP on

-- ── T0: the objects exist ───────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.outreach_contacts') is null or to_regclass('public.outreach_messages') is null
     or to_regprocedure('public.outreach_claim_next(uuid, uuid)') is null
     or to_regprocedure('public.outreach_merge_contacts(jsonb, uuid, integer)') is null then
    raise exception 'T0 FAIL: the outreach tables / functions do not exist';
  end if;
  raise notice 'T0 PASS: outreach tables and functions exist';
end $$;

-- ── Fixtures (as postgres) ──────────────────────────────────────────────────
-- aa01 marketing · aa02 operations · aa03 auditor · aa04 partner_ops ·
-- aa05 admin with no staff row · aa06 enrolled super_admin (verified factor) ·
-- aa07 a client whose phone is +966500000002 (registered) · aa08 marketing, enrolled
insert into auth.users (id) values
  ('00000000-0000-0000-0000-00000000aa01'), ('00000000-0000-0000-0000-00000000aa02'),
  ('00000000-0000-0000-0000-00000000aa03'), ('00000000-0000-0000-0000-00000000aa04'),
  ('00000000-0000-0000-0000-00000000aa05'), ('00000000-0000-0000-0000-00000000aa06'),
  ('00000000-0000-0000-0000-00000000aa07'), ('00000000-0000-0000-0000-00000000aa08');
insert into public.profiles (id, user_type, display_name, phone) values
  ('00000000-0000-0000-0000-00000000aa01', 'admin', 'تسويق', null),
  ('00000000-0000-0000-0000-00000000aa02', 'admin', 'عمليات', null),
  ('00000000-0000-0000-0000-00000000aa03', 'admin', 'مراجع', null),
  ('00000000-0000-0000-0000-00000000aa04', 'admin', 'شريك', null),
  ('00000000-0000-0000-0000-00000000aa05', 'admin', 'بلا دور', null),
  ('00000000-0000-0000-0000-00000000aa06', 'admin', 'مشرف مفعّل', null),
  ('00000000-0000-0000-0000-00000000aa07', 'client', 'عميل مسجل', '+966500000002'),
  ('00000000-0000-0000-0000-00000000aa08', 'admin', 'تسويق مفعّل', null);
insert into public.platform_staff (user_id, staff_role) values
  ('00000000-0000-0000-0000-00000000aa01', 'marketing'),
  ('00000000-0000-0000-0000-00000000aa02', 'operations'),
  ('00000000-0000-0000-0000-00000000aa03', 'auditor'),
  ('00000000-0000-0000-0000-00000000aa04', 'partner_ops'),
  ('00000000-0000-0000-0000-00000000aa06', 'super_admin'),
  ('00000000-0000-0000-0000-00000000aa08', 'marketing');
insert into auth.mfa_factors (user_id, status) values
  ('00000000-0000-0000-0000-00000000aa06', 'verified'),
  ('00000000-0000-0000-0000-00000000aa08', 'verified');
create extension if not exists dblink;

-- ── T1: anon / authenticated reach nothing; service_role everything ──────────
do $$
declare
  t text; fn text; r text;
begin
  foreach t in array array['outreach_contacts', 'outreach_imports', 'outreach_campaigns', 'outreach_messages',
                           'outreach_replies', 'outreach_webhook_events', 'outreach_settings'] loop
    foreach r in array array['anon', 'authenticated'] loop
      if has_table_privilege(r, 'public.' || t, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') then
        raise exception 'T1 FAIL: % holds a privilege on %', r, t;
      end if;
    end loop;
    if not has_table_privilege('service_role', 'public.' || t, 'SELECT') then
      raise exception 'T1 FAIL: service_role cannot read %', t;
    end if;
    if not (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass)
       or exists (select 1 from pg_policy where polrelid = ('public.' || t)::regclass) then
      raise exception 'T1 FAIL: % must have RLS on and no policy', t;
    end if;
  end loop;
  foreach fn in array array['public.outreach_merge_contacts(jsonb, uuid, integer)', 'public.outreach_search(jsonb, integer, integer, boolean)',
                            'public.outreach_facets()', 'public.outreach_claim_next(uuid, uuid)',
                            'public.outreach_mark_sent(uuid, boolean, text, text, text)',
                            'public.outreach_apply_status(text, text, timestamptz, text)', 'public.outreach_requeue(uuid, text)',
                            'public.outreach_sent_24h(timestamptz)', 'public.outreach_webhook_begin(text, text)',
                            'public.outreach_record_reply(jsonb, text)'] loop
    foreach r in array array['public', 'anon', 'authenticated'] loop
      if has_function_privilege(r, fn, 'EXECUTE') then
        raise exception 'T1 FAIL: % can execute %', r, fn;
      end if;
    end loop;
    if not has_function_privilege('service_role', fn, 'EXECUTE') then
      raise exception 'T1 FAIL: service_role cannot execute %', fn;
    end if;
  end loop;
end $$;

-- the same, tried for real by a signed-in session and a guest
set role authenticated;
select set_config('test.uid', '00000000-0000-0000-0000-0000000000a1', false);
do $$
begin
  begin perform 1 from public.outreach_contacts limit 1; raise exception 'T1 FAIL: authenticated read outreach_contacts';
  exception when insufficient_privilege then null; end;
  begin insert into public.outreach_contacts (phone_e164) values ('+966599999999'); raise exception 'T1 FAIL: authenticated inserted a contact';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.outreach_settings; raise exception 'T1 FAIL: authenticated read the settings';
  exception when insufficient_privilege then null; end;
  begin perform public.outreach_facets(); raise exception 'T1 FAIL: authenticated ran outreach_facets';
  exception when insufficient_privilege then null; end;
  begin perform public.outreach_claim_next(gen_random_uuid(), null); raise exception 'T1 FAIL: authenticated ran outreach_claim_next';
  exception when insufficient_privilege then null; end;
  begin perform * from public.outreach_search('{}'::jsonb, 10, 0, false); raise exception 'T1 FAIL: authenticated ran outreach_search';
  exception when insufficient_privilege then null; end;
  begin perform public.outreach_merge_contacts('[]'::jsonb, null); raise exception 'T1 FAIL: authenticated ran outreach_merge_contacts';
  exception when insufficient_privilege then null; end;
  begin perform public.outreach_webhook_begin('e', null); raise exception 'T1 FAIL: authenticated ran outreach_webhook_begin';
  exception when insufficient_privilege then null; end;
  begin perform public.outreach_record_reply('{}'::jsonb, null); raise exception 'T1 FAIL: authenticated ran outreach_record_reply';
  exception when insufficient_privilege then null; end;
  begin perform public.outreach_sent_24h(); raise exception 'T1 FAIL: authenticated ran outreach_sent_24h';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role anon;
do $$
begin
  begin perform 1 from public.outreach_messages limit 1; raise exception 'T1 FAIL: anon read outreach_messages';
  exception when insufficient_privilege then null; end;
  begin perform public.outreach_apply_status('w', 'read', null, null); raise exception 'T1 FAIL: anon ran outreach_apply_status';
  exception when insufficient_privilege then null; end;
  raise notice 'T1 PASS: anon / authenticated can neither read the outreach tables nor run a function; service_role can';
end $$;
reset role;

-- ── T2: the merge (as service_role) ─────────────────────────────────────────
set role service_role;
create temp table t_batch (k text primary key, v jsonb);
insert into t_batch values
  ('gold1', $j$[
    {"phone_e164":"+966500000001","full_name":"أحمد التجريبي","is_lawyer":true,"is_firm":false,"city":"جدة","city_raw":"جده","region":"makkah",
     "licence_no":"L-1","membership":"عضو","verification":"مطابق","source":"gold","extra":{"specialty":"تجاري"}},
    {"phone_e164":"+966500000002","full_name":"سارة التجريبية","is_lawyer":true,"email":"sara@example.test","source":"gold","extra":{}},
    {"phone_e164":"+966500000002","full_name":"اسم مكرر لا يُكتب","office_name":"مكتب سارة","source":"gold","extra":{"college":"كلية"}},
    {"phone_e164":"0500000003","full_name":"رقم غير صالح","source":"gold"},
    {"phone_e164":"+966500000004","full_name":null,"is_lawyer":true,"city":"الرياض","city_raw":"الرياض","region":"riyadh","source":"gold"}
  ]$j$::jsonb);
insert into public.outreach_imports (id, file_name, format, rows_total) values
  ('11111111-0000-0000-0000-000000000001', 'gold-test.csv', 'gold', 5),
  ('11111111-0000-0000-0000-000000000002', 'gold-test.csv', 'gold', 5),
  ('11111111-0000-0000-0000-000000000003', 'firms-test.csv', 'firms', 3);

do $$
declare
  res jsonb; c record; i record;
begin
  -- T2a first merge: 3 new, 1 invalid phone, 1 duplicate inside the batch (first wins, later fills blanks)
  res := public.outreach_merge_contacts((select v from t_batch where k = 'gold1'), '11111111-0000-0000-0000-000000000001', 2);
  if res <> '{"inserted":3,"updated":0,"invalid":1,"duplicates":1}'::jsonb then
    raise exception 'T2a FAIL: first merge returned %', res;
  end if;
  select * into c from public.outreach_contacts where phone_e164 = '+966500000002';
  if c.full_name <> 'سارة التجريبية' or c.office_name is distinct from 'مكتب سارة' or c.extra <> '{"college":"كلية"}'::jsonb
     or not c.is_lawyer or c.sources <> '{gold}' or c.import_count <> 1 then
    raise exception 'T2a FAIL: the in-batch duplicate did not merge as first-wins / fill-blanks: % % % %', c.full_name, c.office_name, c.extra, c.sources;
  end if;
  select * into c from public.outreach_contacts where phone_e164 = '+966500000001';
  if c.city <> 'جدة' or c.city_raw <> 'جده' or c.region <> 'makkah' or c.licence_no <> 'L-1' then
    raise exception 'T2a FAIL: P1 columns wrong';
  end if;
  select * into i from public.outreach_imports where id = '11111111-0000-0000-0000-000000000001';
  if i.inserted <> 3 or i.updated <> 0 or i.rows_valid <> 3 or i.rows_invalid <> 3 or i.dup_in_file <> 1 then
    raise exception 'T2a FAIL: import counts % % % % %', i.inserted, i.updated, i.rows_valid, i.rows_invalid, i.dup_in_file;
  end if;
  raise notice 'T2a PASS: first merge — 3 inserted, invalid phone and in-batch duplicate counted, first row wins and later rows fill its blanks';
end $$;

-- history that a re-upload must never touch
update public.outreach_contacts
   set opted_out_at = now() - interval '1 day', opt_out_source = 'manual', opt_out_note = 'طلب',
       send_count = 2, last_sent_at = now() - interval '3 days', last_template = 'promo_a', last_status = 'read',
       templates_sent = '{promo_a}', reply_count = 1, last_reply_at = now() - interval '2 days', last_reply_kind = 'text',
       zernio_conversation_id = 'conv-p1'
 where phone_e164 = '+966500000001';

do $$
declare
  res jsonb; c record; n bigint;
begin
  -- T2b re-merging the same rows: 0 inserted, all updated, history and opt-out kept
  res := public.outreach_merge_contacts((select v from t_batch where k = 'gold1'), '11111111-0000-0000-0000-000000000002');
  if (res ->> 'inserted')::int <> 0 or (res ->> 'updated')::int <> 3 then
    raise exception 'T2b FAIL: re-merge returned %', res;
  end if;
  select count(*) into n from public.outreach_contacts;
  if n <> 3 then raise exception 'T2b FAIL: % contacts after the re-merge (expected 3 — nothing duplicated)', n; end if;
  select * into c from public.outreach_contacts where phone_e164 = '+966500000001';
  if c.opted_out_at is null or c.opt_out_source <> 'manual' or c.send_count <> 2 or c.templates_sent <> '{promo_a}'
     or c.reply_count <> 1 or c.last_status <> 'read' or c.zernio_conversation_id <> 'conv-p1' or c.last_template <> 'promo_a' then
    raise exception 'T2b FAIL: the re-merge touched opt-out / send / reply history';
  end if;
  if c.import_count <> 2 or c.last_imported_at is null then
    raise exception 'T2b FAIL: import_count % (expected 2)', c.import_count;
  end if;
  if (select inserted from public.outreach_imports where id = '11111111-0000-0000-0000-000000000002') <> 0
     or (select updated from public.outreach_imports where id = '11111111-0000-0000-0000-000000000002') <> 3 then
    raise exception 'T2b FAIL: the second import row counts are wrong';
  end if;
  raise notice 'T2b PASS: the same file again — 0 new, 3 updated, nothing duplicated, opt-out and send / reply history kept';

  -- T2c a blank never overwrites; a non-blank does
  res := public.outreach_merge_contacts($j$[{"phone_e164":"+966500000001","full_name":"","licence_no":"   ","email":null,
                                            "licence_status":"سارية","source":"gold","extra":{"specialty":"","college":"كلية ب"}}]$j$::jsonb, null);
  select * into c from public.outreach_contacts where phone_e164 = '+966500000001';
  if c.full_name <> 'أحمد التجريبي' or c.licence_no <> 'L-1' or c.city <> 'جدة' or c.region <> 'makkah' then
    raise exception 'T2c FAIL: a blank overwrote a stored value';
  end if;
  if c.licence_status is distinct from 'سارية' then
    raise exception 'T2c FAIL: a non-blank value did not overwrite';
  end if;
  if c.extra <> '{"specialty":"تجاري","college":"كلية ب"}'::jsonb then
    raise exception 'T2c FAIL: extra merge wrong: %', c.extra;
  end if;
  raise notice 'T2c PASS: blank / whitespace / null never overwrite; a non-blank value does; extra = old || new non-blank keys';
end $$;

do $$
declare
  res jsonb; c record;
begin
  -- T2d the firms exception: a firms row never replaces a full_name already there
  res := public.outreach_merge_contacts($j$[
    {"phone_e164":"+966500000001","full_name":"مالك المنشأة","office_name":"منشأة أولى","is_firm":true,"source":"firms","extra":{"firm_id":"F1"}},
    {"phone_e164":"+966500000004","full_name":"مالك رابع","is_firm":true,"source":"firms"},
    {"phone_e164":"+966500000005","full_name":"مالك خامس","is_firm":true,"office_name":"منشأة خامسة","city":"الدمام","city_raw":"الدمام","region":"eastern","source":"firms"}
  ]$j$::jsonb, '11111111-0000-0000-0000-000000000003');
  if res ->> 'inserted' <> '1' or res ->> 'updated' <> '2' then
    raise exception 'T2d FAIL: firms merge returned %', res;
  end if;
  select * into c from public.outreach_contacts where phone_e164 = '+966500000001';
  if c.full_name <> 'أحمد التجريبي' then
    raise exception 'T2d FAIL: a firms owner name replaced the gold name (%)', c.full_name;
  end if;
  if c.office_name <> 'منشأة أولى' or not c.is_firm or not c.is_lawyer or c.sources <> '{firms,gold}' or c.extra ->> 'firm_id' <> 'F1' then
    raise exception 'T2d FAIL: the firms row did not merge its other fields (% % % %)', c.office_name, c.is_firm, c.sources, c.extra;
  end if;
  if (select full_name from public.outreach_contacts where phone_e164 = '+966500000004') <> 'مالك رابع' then
    raise exception 'T2d FAIL: a firms name did not fill an empty full_name';
  end if;
  if (select full_name from public.outreach_contacts where phone_e164 = '+966500000005') <> 'مالك خامس' then
    raise exception 'T2d FAIL: a new firms contact lost its name';
  end if;
  -- the gold name later beats the firm's (a non-firms non-blank overwrites)
  perform public.outreach_merge_contacts('[{"phone_e164":"+966500000004","full_name":"محمد الرابع","source":"gold"}]'::jsonb, null);
  if (select full_name from public.outreach_contacts where phone_e164 = '+966500000004') <> 'محمد الرابع' then
    raise exception 'T2d FAIL: a gold name did not replace a firms name';
  end if;
  -- inside one batch a gold name beats a firms name whatever the order
  perform public.outreach_merge_contacts($j$[{"phone_e164":"+966500000006","full_name":"مالك سادس","source":"firms","is_firm":true},
                                           {"phone_e164":"+966500000006","full_name":"محامٍ سادس","source":"gold","is_lawyer":true}]$j$::jsonb, null);
  select * into c from public.outreach_contacts where phone_e164 = '+966500000006';
  if c.full_name <> 'محامٍ سادس' or not c.is_firm or not c.is_lawyer or c.sources <> '{firms,gold}' then
    raise exception 'T2d FAIL: in-batch firms / gold merge wrong (% %)', c.full_name, c.sources;
  end if;
  raise notice 'T2d PASS: a firms full_name never replaces one already there; it fills an empty one; flags OR-ed; sources unioned';

  -- T2e city / city_raw / region travel together
  perform public.outreach_merge_contacts('[{"phone_e164":"+966500000004","city":"قرية مجهولة","city_raw":"قرية مجهولة","region":null,"source":"generic"}]'::jsonb, null);
  select * into c from public.outreach_contacts where phone_e164 = '+966500000004';
  if c.city <> 'قرية مجهولة' or c.region is not null then
    raise exception 'T2e FAIL: a new city did not take its (empty) region with it: % %', c.city, c.region;
  end if;
  perform public.outreach_merge_contacts('[{"phone_e164":"+966500000004","city":"الرياض","city_raw":"الرياض","region":"riyadh","source":"gold"}]'::jsonb, null);
  if (select region from public.outreach_contacts where phone_e164 = '+966500000004') <> 'riyadh' then
    raise exception 'T2e FAIL: the region did not come back';
  end if;
  -- an unknown region code is dropped, not a check violation
  perform public.outreach_merge_contacts('[{"phone_e164":"+966500000006","city":"مدينة","city_raw":"مدينة","region":"atlantis","source":"gold"}]'::jsonb, null);
  if (select region from public.outreach_contacts where phone_e164 = '+966500000006') is not null then
    raise exception 'T2e FAIL: a bogus region code was stored';
  end if;
  raise notice 'T2e PASS: city, city_raw and region move together (ruling A-3); a bogus region code is dropped';
end $$;

do $$
begin
  -- T2f a finished import takes no more rows; an oversized batch is refused
  update public.outreach_imports set status = 'done', finished_at = now() where id = '11111111-0000-0000-0000-000000000003';
  begin
    perform public.outreach_merge_contacts('[{"phone_e164":"+966500000007","source":"firms"}]'::jsonb, '11111111-0000-0000-0000-000000000003');
    raise exception 'T2f FAIL: a finished import accepted a chunk';
  exception when no_data_found then null;
  end;
  begin
    perform public.outreach_merge_contacts(
      (select jsonb_agg(jsonb_build_object('phone_e164', '+9665' || lpad(g::text, 8, '0'), 'source', 'generic')) from generate_series(1, 2001) g), null);
    raise exception 'T2f FAIL: 2001 rows were accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.outreach_merge_contacts('{"not":"an array"}'::jsonb, null);
    raise exception 'T2f FAIL: a non-array was accepted';
  exception when invalid_parameter_value then null;
  end;
  if exists (select 1 from public.outreach_contacts where phone_e164 = '+966500000007') then
    raise exception 'T2f FAIL: the refused chunk wrote a contact';
  end if;
  raise notice 'T2f PASS: a finished import refuses chunks (P0002); > 2000 rows and a non-array refused (22023)';
end $$;

-- ── T3: search (the one filter) ─────────────────────────────────────────────
-- now: P1 opted out (Jeddah / makkah, gold+firms, sent promo_a, replied); P2 no city, registered;
-- P4 Riyadh, gold+firms+generic, lawyer and firm; P5 Dammam / eastern, firms; P6 unknown city, gold+firms
insert into public.outreach_replies (contact_id, kind, text)
  select id, 'call_request', 'أريد موعد مكالمة' from public.outreach_contacts where phone_e164 = '+966500000005';
update public.outreach_contacts set reply_count = 1, last_reply_kind = 'call_request' where phone_e164 = '+966500000005';
update public.outreach_contacts set send_count = 1, last_sent_at = '2026-11-15 12:00+03', templates_sent = '{promo_b}'
 where phone_e164 = '+966500000004';
update public.outreach_contacts set created_at = now() - interval '10 days' where phone_e164 = '+966500000002';

create or replace function pg_temp.phones(p jsonb, p_random boolean default false, p_limit int default 100, p_offset int default 0)
returns text language sql as $$
  select coalesce(string_agg(s.phone_e164, ',' order by s.phone_e164), '') from public.outreach_search(p, p_limit, p_offset, p_random) s
$$;

do $$
declare
  tot bigint; ids text; seen text[] := '{}'; one text; i int; reg boolean;
begin
  if pg_temp.phones('{}') <> '+966500000002,+966500000004,+966500000005,+966500000006' then
    raise exception 'T3 FAIL: default excludes the opted-out P1: %', pg_temp.phones('{}');
  end if;
  if pg_temp.phones('{"includeOptedOut":true}') <> '+966500000001,+966500000002,+966500000004,+966500000005,+966500000006' then
    raise exception 'T3 FAIL: includeOptedOut';
  end if;
  if pg_temp.phones('{"regions":["riyadh","eastern"]}') <> '+966500000004,+966500000005' then raise exception 'T3 FAIL: regions'; end if;
  if pg_temp.phones('{"regions":[]}') <> pg_temp.phones('{}') then raise exception 'T3 FAIL: an empty list must be no filter'; end if;
  if pg_temp.phones('{"cities":["الدمام"]}') <> '+966500000005' then raise exception 'T3 FAIL: cities'; end if;
  if pg_temp.phones('{"kind":"firm"}') <> '+966500000004,+966500000005,+966500000006' then raise exception 'T3 FAIL: kind firm %', pg_temp.phones('{"kind":"firm"}'); end if;
  if pg_temp.phones('{"kind":"lawyer"}') <> '+966500000002,+966500000004,+966500000006' then raise exception 'T3 FAIL: kind lawyer'; end if;
  if pg_temp.phones('{"sources":["firms"]}') <> '+966500000004,+966500000005,+966500000006' then raise exception 'T3 FAIL: sources'; end if;
  if pg_temp.phones('{"registered":"yes"}') <> '+966500000002' then raise exception 'T3 FAIL: registered yes'; end if;
  if pg_temp.phones('{"registered":"no"}') <> '+966500000004,+966500000005,+966500000006' then raise exception 'T3 FAIL: registered no'; end if;
  select s.registered into reg from public.outreach_search('{}', 100, 0, false) s where s.phone_e164 = '+966500000002';
  if not reg then raise exception 'T3 FAIL: the registered column'; end if;
  if pg_temp.phones('{"sent":"ever"}') <> '+966500000004' then raise exception 'T3 FAIL: sent ever'; end if;
  if pg_temp.phones('{"sent":"never"}') <> '+966500000002,+966500000005,+966500000006' then raise exception 'T3 FAIL: sent never'; end if;
  if pg_temp.phones('{"sentCountMin":1,"sentCountMax":1}') <> '+966500000004' then raise exception 'T3 FAIL: sent count range'; end if;
  -- review C1: a template with no mode means not_sent (the page's default) — it excludes contacts already sent it
  if pg_temp.phones('{"template":"promo_b"}') <> '+966500000002,+966500000005,+966500000006' then
    raise exception 'T3 FAIL: template, no mode must exclude contacts already sent it (C1): %', pg_temp.phones('{"template":"promo_b"}');
  end if;
  if pg_temp.phones('{"template":"promo_b","templateMode":"sent"}') <> '+966500000004' then raise exception 'T3 FAIL: template sent'; end if;
  if pg_temp.phones('{"template":"promo_b","templateMode":"not_sent"}') <> '+966500000002,+966500000005,+966500000006' then raise exception 'T3 FAIL: template not_sent'; end if;
  if pg_temp.phones('{"template":"promo_b","templateMode":"bogus"}') <> '+966500000002,+966500000005,+966500000006' then
    raise exception 'T3 FAIL: only an exact "sent" means sent (C1)';
  end if;
  if pg_temp.phones('{"lastSentBefore":"2026-11-16"}') <> '+966500000004' then raise exception 'T3 FAIL: lastSentBefore'; end if;
  if pg_temp.phones('{"lastSentBefore":"2026-11-15"}') <> '' then raise exception 'T3 FAIL: lastSentBefore is exclusive of the day'; end if;
  if pg_temp.phones('{"lastSentAfter":"2026-11-15"}') <> '+966500000004' then raise exception 'T3 FAIL: lastSentAfter (Riyadh day)'; end if;
  if pg_temp.phones('{"lastSentAfter":"2026-02-31"}') <> pg_temp.phones('{}') then raise exception 'T3 FAIL: an impossible date must be ignored'; end if;
  if pg_temp.phones('{"replied":"call_request"}') <> '+966500000005' then raise exception 'T3 FAIL: replied call_request'; end if;
  if pg_temp.phones('{"replied":"any_reply"}') <> '+966500000005' then raise exception 'T3 FAIL: replied any'; end if;
  if pg_temp.phones('{"replied":"none"}') <> '+966500000002,+966500000004,+966500000006' then raise exception 'T3 FAIL: replied none'; end if;
  if pg_temp.phones('{"q":"سارة"}') <> '+966500000002' then raise exception 'T3 FAIL: q name'; end if;
  if pg_temp.phones('{"q":"0500000005"}') <> '+966500000005' then raise exception 'T3 FAIL: q local phone'; end if;
  if pg_temp.phones('{"q":"٠٥٠٠٠٠٠٠٠٤"}') <> '+966500000004' then raise exception 'T3 FAIL: q Arabic-Indic digits'; end if;
  if pg_temp.phones('{"q":"%"}') <> '' or pg_temp.phones('{"q":"_"}') <> '' then raise exception 'T3 FAIL: %% / _ must be literal'; end if;
  if pg_temp.phones('{"q":"منشأة","includeOptedOut":true}') <> '+966500000001,+966500000005' then raise exception 'T3 FAIL: q office'; end if;
  -- order, paging, total
  select string_agg(s.full_name, '|' order by ord), max(s.total) into ids, tot
    from (select x.*, row_number() over () as ord from public.outreach_search('{"order":"name"}', 2, 0, false) x) s;
  if tot <> 4 or ids is null or (select count(*) from public.outreach_search('{"order":"name"}', 2, 0, false)) <> 2 then
    raise exception 'T3 FAIL: paging / total (% %)', tot, ids;
  end if;
  if (select count(*) from public.outreach_search('{}', 2, 2, false)) <> 2
     or (select count(*) from public.outreach_search('{}', 2, 4, false)) <> 0 then
    raise exception 'T3 FAIL: offset';
  end if;
  if (select string_agg(s.phone_e164, ',' order by ord) from (select x.phone_e164, row_number() over () as ord
        from public.outreach_search('{"order":"last_sent_desc"}', 1, 0, false) x) s) <> '+966500000004' then
    raise exception 'T3 FAIL: last_sent_desc puts the last sent first';
  end if;
  -- random: the same set, the full total, and the order varies
  if pg_temp.phones('{}', true) <> pg_temp.phones('{}') then raise exception 'T3 FAIL: random changes the set'; end if;
  for i in 1 .. 40 loop
    select s.phone_e164 into one from public.outreach_search('{}', 1, 0, true) s;
    if not one = any (seen) then seen := seen || one; end if;
  end loop;
  if cardinality(seen) < 2 then raise exception 'T3 FAIL: random never varied in 40 picks'; end if;
  if (select max(s.total) from public.outreach_search('{}', 1, 0, true) s) <> 4 then raise exception 'T3 FAIL: random total'; end if;
  raise notice 'T3 PASS: search — opted-out hidden unless asked, regions / cities / kind / sources / registered / sent / count / template / dates (Riyadh) / replies / q (name, local and Arabic-Indic phone, literal %% _), order, paging, total, random';
end $$;

-- limit capped at 1000
insert into public.outreach_contacts (phone_e164, sources)
  select '+96651' || lpad(g::text, 7, '0'), '{bulk}' from generate_series(1, 1100) g;
do $$
begin
  if (select count(*) from public.outreach_search('{"sources":["bulk"]}', 5000, 0, false)) <> 1000 then
    raise exception 'T3 FAIL: p_limit is not capped at 1000';
  end if;
  if (select max(total) from public.outreach_search('{"sources":["bulk"]}', 5000, 0, false)) <> 1100 then
    raise exception 'T3 FAIL: total under the cap';
  end if;
  raise notice 'T3b PASS: p_limit capped at 1000, total still counts all 1100';
end $$;
delete from public.outreach_contacts where 'bulk' = any (sources);

-- ── T4: facets ──────────────────────────────────────────────────────────────
do $$
declare
  f jsonb;
begin
  f := public.outreach_facets();
  if (f ->> 'total')::int <> 5 or (f ->> 'optedOut')::int <> 1 then
    raise exception 'T4 FAIL: totals %', f;
  end if;
  if not (f -> 'regions' @> '[{"code":"riyadh","count":1}]' and f -> 'regions' @> '[{"code":"makkah","count":1}]'
          and f -> 'regions' @> '[{"code":"eastern","count":1}]') then
    raise exception 'T4 FAIL: regions %', f -> 'regions';
  end if;
  if not (f -> 'cities' @> '[{"city":"الدمام","count":1}]') or not (f -> 'templates' @> '[{"name":"promo_a","count":1}]')
     or not (f -> 'memberships' @> '[{"value":"عضو","count":1}]') or not (f -> 'verifications' @> '[{"value":"مطابق","count":1}]')
     or not (f -> 'sources' @> '[{"value":"gold","count":4}]') then
    raise exception 'T4 FAIL: facet lists %', f;
  end if;
  raise notice 'T4 PASS: facets — total, opted out, regions, cities, memberships, verifications, sources, templates';
end $$;

-- ── T5: claim_next ──────────────────────────────────────────────────────────
-- review M10: the interval floor is 2000 ms (1000 is refused now — T9)
update public.outreach_settings set send_interval_ms = 2000, daily_limit = 3 where id = 1;
insert into public.outreach_campaigns (id, name, template_name, template_language, header_media_url, total) values
  ('22222222-0000-0000-0000-000000000001', 'حملة ١', 'promo_c', 'ar', 'https://example.test/h.jpg', 4),
  ('22222222-0000-0000-0000-000000000002', 'حملة موقوفة', 'promo_c', 'ar', null, 0),
  ('22222222-0000-0000-0000-000000000003', 'حملة ملغاة', 'promo_c', 'ar', null, 0);
update public.outreach_campaigns set status = 'paused' where id = '22222222-0000-0000-0000-000000000002';
update public.outreach_campaigns set status = 'cancelled' where id = '22222222-0000-0000-0000-000000000003';
-- queue order: P1 (opted out) first, then P2, P4, P5
insert into public.outreach_messages (campaign_id, contact_id, phone_e164, template_name, params, queued_at)
  select '22222222-0000-0000-0000-000000000001', c.id, c.phone_e164, 'promo_c', '["أ. سارة"]'::jsonb,
         now() - (interval '1 minute' * (10 - x.n))
    from (values ('+966500000001', 1), ('+966500000002', 2), ('+966500000004', 3), ('+966500000005', 4)) as x(p, n)
    join public.outreach_contacts c on c.phone_e164 = x.p;

do $$
declare
  r jsonb; m1 uuid; m2 uuid; m3 uuid; c record;
begin
  if public.outreach_claim_next('22222222-0000-0000-0000-000000000002', null) <> '{"stopped":"paused"}'::jsonb
     or public.outreach_claim_next('22222222-0000-0000-0000-000000000003', null) <> '{"stopped":"cancelled"}'::jsonb then
    raise exception 'T5 FAIL: a paused / cancelled campaign was not stopped';
  end if;
  begin
    perform public.outreach_claim_next(gen_random_uuid(), null);
    raise exception 'T5 FAIL: an unknown campaign was claimed';
  exception when no_data_found then null;
  end;

  r := public.outreach_claim_next('22222222-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000aa01');
  if r -> 'message' ->> 'phone_e164' <> '+966500000002' or r -> 'campaign' ->> 'template_language' <> 'ar'
     or r -> 'campaign' ->> 'header_media_url' <> 'https://example.test/h.jpg' or r -> 'message' -> 'params' <> '["أ. سارة"]' then
    raise exception 'T5 FAIL: first claim %', r;
  end if;
  m1 := (r -> 'message' ->> 'id')::uuid;
  if (select m.status || '/' || m.error from public.outreach_messages m join public.outreach_contacts oc on oc.id = m.contact_id
       where oc.phone_e164 = '+966500000001' and m.campaign_id = '22222222-0000-0000-0000-000000000001') <> 'skipped/opted_out' then
    raise exception 'T5 FAIL: the opted-out contact''s queued row was not skipped';
  end if;
  select * into c from public.outreach_messages where id = m1;
  if c.status <> 'sending' or c.claimed_at is null or c.sent_by <> '00000000-0000-0000-0000-00000000aa01' then
    raise exception 'T5 FAIL: the claimed row %', c.status;
  end if;
  if (select status from public.outreach_campaigns where id = '22222222-0000-0000-0000-000000000001') <> 'sending'
     or (select started_at from public.outreach_campaigns where id = '22222222-0000-0000-0000-000000000001') is null then
    raise exception 'T5 FAIL: a ready campaign did not become sending';
  end if;

  -- the interval holds
  r := public.outreach_claim_next('22222222-0000-0000-0000-000000000001', null);
  if not (r ? 'wait_ms') or (r ->> 'wait_ms')::int not between 1 and 2000 then
    raise exception 'T5 FAIL: no interval wait right after a claim: %', r;
  end if;
  raise notice 'T5a PASS: paused / cancelled stopped, unknown campaign refused, opted-out queued row skipped, oldest claimed, ready → sending, interval wait %', r;

  -- send outcome: ok → the contact's counters
  perform public.outreach_mark_sent(m1, true, 'wamid.T1', 'conv-p2', null);
  select * into c from public.outreach_messages where id = m1;
  if c.status <> 'sent' or c.zernio_message_id <> 'wamid.T1' or c.sent_at is null or c.zernio_conversation_id <> 'conv-p2' then
    raise exception 'T5 FAIL: mark_sent ok did not record the send';
  end if;
  select * into c from public.outreach_contacts where phone_e164 = '+966500000002';
  if c.send_count <> 1 or c.last_template <> 'promo_c' or c.last_status <> 'sent' or c.templates_sent <> '{promo_c}'
     or c.zernio_conversation_id <> 'conv-p2' or c.last_sent_at is null then
    raise exception 'T5 FAIL: mark_sent did not update the contact';
  end if;
  -- mark_sent on a row that is no longer sending is a no-op
  perform public.outreach_mark_sent(m1, false, null, null, 'late');
  if (select status from public.outreach_messages where id = m1) <> 'sent' then
    raise exception 'T5 FAIL: mark_sent changed a sent row';
  end if;

  update public.outreach_messages set claimed_at = claimed_at - interval '5 seconds' where claimed_at is not null;
  r := public.outreach_claim_next('22222222-0000-0000-0000-000000000001', null);
  m2 := (r -> 'message' ->> 'id')::uuid;
  if r -> 'message' ->> 'phone_e164' <> '+966500000004' then raise exception 'T5 FAIL: second claim %', r; end if;
  perform public.outreach_mark_sent(m2, false, null, null, 'رقم غير صالح على واتساب');
  select * into c from public.outreach_messages where id = m2;
  if c.status <> 'failed' or c.failed_at is null or c.error <> 'رقم غير صالح على واتساب' then
    raise exception 'T5 FAIL: mark_sent failure';
  end if;
  if (select send_count from public.outreach_contacts where phone_e164 = '+966500000004') <> 1 then
    raise exception 'T5 FAIL: a failed send counted as a send';
  end if;

  -- the daily limit (unique phones sent in 24 h, in-flight included)
  update public.outreach_messages set claimed_at = claimed_at - interval '5 seconds' where claimed_at is not null;
  update public.outreach_settings set daily_limit = 1 where id = 1;
  r := public.outreach_claim_next('22222222-0000-0000-0000-000000000001', null);
  if r <> '{"daily_limit":true,"sent_24h":1,"limit":1}'::jsonb then
    raise exception 'T5 FAIL: the daily limit did not hold: %', r;
  end if;
  update public.outreach_settings set daily_limit = 3 where id = 1;

  -- a row stuck in sending for > 2 minutes is failed 'interrupted', never re-queued
  r := public.outreach_claim_next('22222222-0000-0000-0000-000000000001', null);
  m3 := (r -> 'message' ->> 'id')::uuid;
  if r -> 'message' ->> 'phone_e164' <> '+966500000005' then raise exception 'T5 FAIL: third claim %', r; end if;
  update public.outreach_messages set claimed_at = claimed_at - interval '3 minutes' where id = m3;
  update public.outreach_messages set claimed_at = claimed_at - interval '5 seconds' where claimed_at is not null and id <> m3;
  r := public.outreach_claim_next('22222222-0000-0000-0000-000000000001', null);
  select * into c from public.outreach_messages where id = m3;
  if c.status <> 'failed' or c.error <> 'interrupted' or c.failed_at is null then
    raise exception 'T5 FAIL: the stuck row is % / %', c.status, c.error;
  end if;
  -- nothing queued or sending left → done
  if r <> '{"done":true}'::jsonb or (select status from public.outreach_campaigns where id = '22222222-0000-0000-0000-000000000001') <> 'done'
     or (select finished_at from public.outreach_campaigns where id = '22222222-0000-0000-0000-000000000001') is null then
    raise exception 'T5 FAIL: the campaign did not finish: %', r;
  end if;
  if public.outreach_claim_next('22222222-0000-0000-0000-000000000001', null) <> '{"done":true}'::jsonb then
    raise exception 'T5 FAIL: a done campaign claimed again';
  end if;
  -- an interrupted row that did go out can still be recorded as sent (truth wins)
  perform public.outreach_mark_sent(m3, true, 'wamid.T3', 'conv-p5', null);
  if (select status from public.outreach_messages where id = m3) <> 'sent' then
    raise exception 'T5 FAIL: a late success on an interrupted row was lost';
  end if;
  raise notice 'T5b PASS: mark_sent ok / failed / late no-op, daily limit across unique phones, stuck row → failed interrupted (never re-queued), campaign done';
end $$;

-- ── T5c: two concurrent claims never take the same row (dblink, two sessions) ─
reset role;
-- a 5 s interval, so session 2's wait cannot run out on a slow machine
update public.outreach_settings set daily_limit = 100, send_interval_ms = 5000 where id = 1;
insert into public.outreach_campaigns (id, name, template_name, template_language, total) values
  ('22222222-0000-0000-0000-000000000004', 'حملة متزامنة', 'promo_d', 'ar', 2);
insert into public.outreach_messages (campaign_id, contact_id, phone_e164, template_name, queued_at)
  select '22222222-0000-0000-0000-000000000004', c.id, c.phone_e164, 'promo_d', now() - (interval '1 minute' * x.n)
    from (values ('+966500000006', 2), ('+966500000004', 1)) as x(p, n)
    join public.outreach_contacts c on c.phone_e164 = x.p;
update public.outreach_messages set claimed_at = claimed_at - interval '1 hour' where claimed_at is not null;
do $$
declare
  r1 text; r2 text; busy int; a uuid; b uuid; r jsonb;
begin
  perform dblink_connect('c1', 'dbname=postgres user=postgres');
  perform dblink_connect('c2', 'dbname=postgres user=postgres');
  perform dblink_exec('c1', 'begin');
  select x.r into r1 from dblink('c1', $q$select public.outreach_claim_next('22222222-0000-0000-0000-000000000004', null)::text$q$) as x(r text);
  a := (r1::jsonb -> 'message' ->> 'id')::uuid;
  if a is null then raise exception 'T5c FAIL: session 1 claimed nothing: %', r1; end if;
  -- session 2 asks while session 1 still holds the lock (its transaction is open)
  perform dblink_send_query('c2', $q$select public.outreach_claim_next('22222222-0000-0000-0000-000000000004', null)::text$q$);
  perform pg_sleep(0.7);
  busy := dblink_is_busy('c2');
  if busy <> 1 then raise exception 'T5c FAIL: session 2 was not blocked by the advisory lock (busy=%)', busy; end if;
  perform dblink_exec('c1', 'commit');
  select x.r into r2 from dblink_get_result('c2') as x(r text);
  perform * from dblink_get_result('c2') as x(r text);   -- drain
  if r2::jsonb -> 'message' ->> 'id' = a::text then
    raise exception 'T5c FAIL: both sessions claimed the same row %', a;
  end if;
  if not (r2::jsonb ? 'wait_ms') then
    raise exception 'T5c FAIL: session 2 did not see session 1''s claim after the lock (expected the interval wait): %', r2;
  end if;
  perform dblink_disconnect('c1');
  perform dblink_disconnect('c2');
  perform public.outreach_mark_sent(a, true, 'wamid.T5A', null, null);
  -- time passes: the next claim takes the OTHER row
  update public.outreach_messages set claimed_at = claimed_at - interval '10 seconds' where claimed_at is not null;
  r := public.outreach_claim_next('22222222-0000-0000-0000-000000000004', null);
  b := (r -> 'message' ->> 'id')::uuid;
  if b is null or b = a then raise exception 'T5c FAIL: the next claim was % (first %)', b, a; end if;
  raise notice 'T5c PASS: session 2 blocked on the lock while session 1 held it, then saw its claim (wait %); the next claim took a different row', r2;
end $$;

-- ── T6: requeue (R3) ────────────────────────────────────────────────────────
set role service_role;
do $$
declare
  b uuid; r jsonb; c record; i int;
begin
  select id into b from public.outreach_messages where campaign_id = '22222222-0000-0000-0000-000000000004' and status = 'sending';
  for i in 1 .. 3 loop
    perform public.outreach_requeue(b, 'zernio 503');
    select * into c from public.outreach_messages where id = b;
    if c.attempts <> i then raise exception 'T6 FAIL: attempts % after % requeues', c.attempts, i; end if;
    if i < 3 then
      if c.status <> 'queued' or c.claimed_at is null then
        raise exception 'T6 FAIL: requeue % left % (claimed_at kept: %)', i, c.status, c.claimed_at is not null;
      end if;
      update public.outreach_messages set claimed_at = claimed_at - interval '10 seconds' where claimed_at is not null;
      r := public.outreach_claim_next('22222222-0000-0000-0000-000000000004', null);
      if (r -> 'message' ->> 'id')::uuid is distinct from b or (r -> 'message' ->> 'attempts')::int <> i then
        raise exception 'T6 FAIL: the requeued row was not claimed again: %', r;
      end if;
    elsif c.status <> 'failed' or c.error <> 'zernio 503' or c.failed_at is null then
      raise exception 'T6 FAIL: after 3 attempts the row is % (expected failed)', c.status;
    end if;
  end loop;
  -- requeue only touches an in-flight row
  perform public.outreach_requeue(b, 'again');
  if (select attempts from public.outreach_messages where id = b) <> 3 then
    raise exception 'T6 FAIL: requeue changed a failed row';
  end if;
  raise notice 'T6 PASS: requeue — queued again with attempts 1, 2 (claimed_at kept for the interval), failed at 3; a non-sending row untouched';
end $$;

-- ── T7: apply_status (monotonic) ───────────────────────────────────────────
do $$
declare
  c record; ok boolean; p2 uuid; mo uuid; mn uuid;
begin
  ok := public.outreach_apply_status('wamid.T1', 'delivered', '2026-12-07 10:00+03', null);
  select * into c from public.outreach_messages where zernio_message_id = 'wamid.T1';
  if not ok or c.status <> 'delivered' or c.delivered_at <> '2026-12-07 10:00+03' then raise exception 'T7 FAIL: delivered'; end if;
  if (select last_status from public.outreach_contacts where phone_e164 = '+966500000002') <> 'delivered' then
    raise exception 'T7 FAIL: last_status not mirrored';
  end if;
  ok := public.outreach_apply_status('wamid.T1', 'sent', now(), null);
  ok := ok and public.outreach_apply_status('wamid.T1', 'failed', now(), 'late failure');
  select * into c from public.outreach_messages where zernio_message_id = 'wamid.T1';
  if not ok or c.status <> 'delivered' or c.failed_at is not null then raise exception 'T7 FAIL: sent / failed after delivered moved it back'; end if;
  ok := public.outreach_apply_status('wamid.T1', 'read', '2026-12-07 10:05+03', null);
  select * into c from public.outreach_messages where zernio_message_id = 'wamid.T1';
  if c.status <> 'read' or c.read_at <> '2026-12-07 10:05+03' or c.delivered_at <> '2026-12-07 10:00+03' then raise exception 'T7 FAIL: read'; end if;
  perform public.outreach_apply_status('wamid.T1', 'delivered', now(), null);
  if (select status from public.outreach_messages where zernio_message_id = 'wamid.T1') <> 'read' then raise exception 'T7 FAIL: delivered after read'; end if;
  if public.outreach_apply_status('wamid.unknown', 'read', now(), null) then raise exception 'T7 FAIL: an unknown wamid matched'; end if;
  if public.outreach_apply_status(null, 'read', now(), null) or public.outreach_apply_status('  ', 'read', now(), null) then
    raise exception 'T7 FAIL: a blank wamid matched';
  end if;
  if not public.outreach_apply_status('wamid.T1', 'deleted', now(), null)
     or (select status from public.outreach_messages where zernio_message_id = 'wamid.T1') <> 'read' then
    raise exception 'T7 FAIL: an unknown status changed the row';
  end if;

  -- sent → failed applies (rank < 3); failed → delivered applies (proof of delivery)
  perform public.outreach_apply_status('wamid.T3', 'failed', now(), '131026 undeliverable');
  select * into c from public.outreach_messages where zernio_message_id = 'wamid.T3';
  if c.status <> 'failed' or c.error <> '131026 undeliverable' then raise exception 'T7 FAIL: sent → failed'; end if;
  perform public.outreach_apply_status('wamid.T3', 'played', '2026-12-07 11:00+03', null);
  select * into c from public.outreach_messages where zernio_message_id = 'wamid.T3';
  if c.status <> 'read' or c.delivered_at is null or c.read_at is null then raise exception 'T7 FAIL: played → read (delivered_at filled)'; end if;

  -- an older campaign's receipt never overwrites the contact's newer status
  select id into p2 from public.outreach_contacts where phone_e164 = '+966500000002';
  insert into public.outreach_campaigns (id, name, template_name, template_language) values
    ('22222222-0000-0000-0000-000000000005', 'قديمة', 'promo_old', 'ar');
  insert into public.outreach_messages (campaign_id, contact_id, phone_e164, template_name, status, zernio_message_id, sent_at)
    values ('22222222-0000-0000-0000-000000000005', p2, '+966500000002', 'promo_old', 'sent', 'wamid.OLD', now() - interval '30 days')
    returning id into mo;
  perform public.outreach_apply_status('wamid.OLD', 'delivered', now(), null);
  if (select status from public.outreach_messages where id = mo) <> 'delivered' then raise exception 'T7 FAIL: the old message status'; end if;
  if (select last_status from public.outreach_contacts where id = p2) <> 'read' then
    raise exception 'T7 FAIL: an old campaign''s receipt overwrote the contact''s newer last_status';
  end if;
  raise notice 'T7 PASS: apply_status — sent < delivered < read, failed only below delivered, read fills delivered_at, played = read, unknown / blank wamid false, unknown status no-op, latest-send mirror only';
end $$;
reset role;

-- ── T8: the marketing role and is_admin() (R1) ──────────────────────────────
do $$
begin
  begin
    update public.platform_staff set staff_role = 'Marketing' where user_id = '00000000-0000-0000-0000-00000000aa01';
    raise exception 'T8 FAIL: Marketing (wrong case) was accepted';
  exception when check_violation then null;
  end;
  begin
    update public.platform_staff set staff_role = 'sales' where user_id = '00000000-0000-0000-0000-00000000aa01';
    raise exception 'T8 FAIL: sales was accepted';
  exception when check_violation then null;
  end;
end $$;

set role authenticated;
create or replace function pg_temp.as_user(p_uid text, p_aal text default 'aal1') returns boolean language sql as $$
  select set_config('test.uid', p_uid, false) is not null and set_config('test.jwt', json_build_object('aal', p_aal)::text, false) is not null
$$;
do $$
declare
  u text; n bigint;
begin
  -- every admin role but marketing is still an admin; an admin with no staff row too
  foreach u in array array['00000000-0000-0000-0000-0000000000a1',   -- super_admin (backfill)
                           '00000000-0000-0000-0000-00000000aa02',   -- operations
                           '00000000-0000-0000-0000-00000000aa03',   -- auditor
                           '00000000-0000-0000-0000-00000000aa04',   -- partner_ops
                           '00000000-0000-0000-0000-00000000aa05'] loop -- no row
    perform pg_temp.as_user(u);
    if not public.is_admin() then raise exception 'T8 FAIL: % is no longer an admin', u; end if;
    select count(*) into n from public.admin_only_notes;
    if n <> 1 then raise exception 'T8 FAIL: % lost the admin RLS read', u; end if;
  end loop;
  -- marketing is not an admin at the database, on aal1 or aal2, enrolled or not
  perform pg_temp.as_user('00000000-0000-0000-0000-00000000aa01');
  if public.is_admin() then raise exception 'T8 FAIL: a marketing account is an admin'; end if;
  if (select count(*) from public.admin_only_notes) <> 0 then raise exception 'T8 FAIL: marketing read an is_admin() table'; end if;
  if (select count(*) from public.platform_staff) <> 0 then raise exception 'T8 FAIL: marketing read the staff list'; end if;
  if (select count(*) from public.profiles) <> 1 then raise exception 'T8 FAIL: marketing read other profiles'; end if;
  -- the nav still learns the role (staff_role() is its own definer read)
  if public.staff_role() is distinct from 'marketing' then raise exception 'T8 FAIL: staff_role() for marketing is %', public.staff_role(); end if;
  perform pg_temp.as_user('00000000-0000-0000-0000-00000000aa08', 'aal2');
  if public.is_admin() then raise exception 'T8 FAIL: an enrolled marketing account on aal2 is an admin'; end if;
  -- the MFA clause is unchanged: an enrolled super_admin needs aal2
  perform pg_temp.as_user('00000000-0000-0000-0000-00000000aa06', 'aal1');
  if public.is_admin() then raise exception 'T8 FAIL: an enrolled admin on aal1 is an admin'; end if;
  perform pg_temp.as_user('00000000-0000-0000-0000-00000000aa06', 'aal2');
  if not public.is_admin() then raise exception 'T8 FAIL: an enrolled admin on aal2 is not an admin'; end if;
  -- a lawyer never
  perform pg_temp.as_user('00000000-0000-0000-0000-0000000000b1', 'aal2');
  if public.is_admin() then raise exception 'T8 FAIL: a lawyer is an admin'; end if;
  raise notice 'T8 PASS: marketing is not an admin (no admin RLS read, no staff list, no other profiles) while staff_role() still says marketing; super_admin / operations / auditor / partner_ops / no-row admins unchanged; the aal2 rule unchanged';
end $$;
reset role;

-- ── T10: review C3 — a contact that already has the template is never claimed for it ─
reset role;
update public.outreach_settings set daily_limit = 1000, send_interval_ms = 2000 where id = 1;
update public.outreach_messages set claimed_at = claimed_at - interval '1 hour' where claimed_at is not null;
insert into public.outreach_campaigns (id, name, template_name, template_language, total) values
  ('22222222-0000-0000-0000-0000000000c3', 'حملة سابقة', 'promo_e', 'ar', 2),
  ('22222222-0000-0000-0000-0000000000c4', 'حملة جديدة', 'promo_e', 'ar', 4);
-- P2 was sent promo_e before (templates_sent); the earlier campaign still has
-- P4 in flight (sending) and only a FAILED try for P5
update public.outreach_contacts set templates_sent = templates_sent || '{promo_e}' where phone_e164 = '+966500000002';
insert into public.outreach_messages (campaign_id, contact_id, phone_e164, template_name, status, claimed_at, failed_at)
  select '22222222-0000-0000-0000-0000000000c3', c.id, c.phone_e164, 'promo_e', x.st,
         now() - interval '30 seconds', case when x.st = 'failed' then now() end
    from (values ('+966500000004', 'sending'), ('+966500000005', 'failed')) as x(p, st)
    join public.outreach_contacts c on c.phone_e164 = x.p;
-- review M3: P6's earlier try timed out — it may have reached P6, so it counts as sent
insert into public.outreach_messages (campaign_id, contact_id, phone_e164, template_name, status, claimed_at, failed_at, error)
  select '22222222-0000-0000-0000-0000000000c3', c.id, c.phone_e164, 'promo_e', 'failed',
         now() - interval '20 seconds', now(), 'timeout_unknown'
    from public.outreach_contacts c where c.phone_e164 = '+966500000006';
insert into public.outreach_messages (campaign_id, contact_id, phone_e164, template_name, queued_at)
  select '22222222-0000-0000-0000-0000000000c4', c.id, c.phone_e164, 'promo_e', now() - (interval '1 minute' * (10 - x.n))
    from (values ('+966500000002', 1), ('+966500000004', 2), ('+966500000005', 3), ('+966500000006', 4)) as x(p, n)
    join public.outreach_contacts c on c.phone_e164 = x.p;
do $$
declare
  r jsonb; rows text; manual integer;
begin
  r := public.outreach_claim_next('22222222-0000-0000-0000-0000000000c4', null);
  if r -> 'message' ->> 'phone_e164' is distinct from '+966500000005' then
    raise exception 'T10 FAIL: the claim must pass over P2 (templates_sent) and P4 (in flight elsewhere) and take P5 (only a failed try): %', r;
  end if;
  select string_agg(oc.phone_e164 || '=' || m.status || '/' || coalesce(m.error, ''), ',' order by oc.phone_e164) into rows
    from public.outreach_messages m join public.outreach_contacts oc on oc.id = m.contact_id
   where m.campaign_id = '22222222-0000-0000-0000-0000000000c4';
  if rows <> '+966500000002=skipped/already_sent,+966500000004=skipped/already_sent,+966500000005=sending/,+966500000006=skipped/already_sent' then
    raise exception 'T10 FAIL: the queue after the claim: %', rows;
  end if;
  perform public.outreach_mark_sent((r -> 'message' ->> 'id')::uuid, true, 'wamid.T10', null, null);

  -- builder C's gap: outreach_sent_24h() is the claim's own daily-limit count
  manual := (select count(distinct m.phone_e164) from public.outreach_messages m
              where m.sent_at > now() - interval '24 hours' or m.status = 'sending'
                 or (m.status = 'failed' and m.claimed_at > now() - interval '24 hours'
                     and (m.error in ('timeout_unknown', 'interrupted') or m.error like 'network_unknown%')));
  -- review M3: P6's timed-out try is in the count
  if not exists (select 1 from public.outreach_messages where phone_e164 = '+966500000006' and error = 'timeout_unknown')
     or public.outreach_sent_24h() <> manual or manual < 3 then
    raise exception 'T10 FAIL: outreach_sent_24h() % vs the rule %', public.outreach_sent_24h(), manual;
  end if;
  -- P6 is now skipped, so the daily-limit check needs a queued row of its own:
  -- a throwaway contact P7, removed at the end of T10.
  insert into public.outreach_contacts (phone_e164, full_name) values ('+966500000007', 'جهة مؤقتة T10');
  insert into public.outreach_messages (campaign_id, contact_id, phone_e164, template_name)
    select '22222222-0000-0000-0000-0000000000c4', c.id, c.phone_e164, 'promo_e'
      from public.outreach_contacts c where c.phone_e164 = '+966500000007';
  update public.outreach_messages set claimed_at = claimed_at - interval '10 seconds' where claimed_at is not null;
  update public.outreach_settings set daily_limit = public.outreach_sent_24h() where id = 1;
  r := public.outreach_claim_next('22222222-0000-0000-0000-0000000000c4', null);
  if r is distinct from jsonb_build_object('daily_limit', true, 'sent_24h', public.outreach_sent_24h(), 'limit', public.outreach_sent_24h()) then
    raise exception 'T10 FAIL: the claim''s count is not outreach_sent_24h(): %', r;
  end if;
  update public.outreach_settings set daily_limit = 1000 where id = 1;
  r := public.outreach_claim_next('22222222-0000-0000-0000-0000000000c4', null);
  -- P6 was skipped (its timed-out try may have reached it), so the next is P7
  if r -> 'message' ->> 'phone_e164' is distinct from '+966500000007' then
    raise exception 'T10 FAIL: with P6 skipped the next claim must be P7: %', r;
  end if;
  delete from public.outreach_contacts where phone_e164 = '+966500000007';
  raise notice 'T10 PASS: claim skips a contact whose templates_sent has the template, with another message of it sending, or (M3) with a timed-out / interrupted try (already_sent); a definite failure does not block; outreach_sent_24h() = the claim''s daily-limit count, unknown-outcome failures included (%)', manual;
end $$;

-- ── T11: review C2 / M4 — the webhook's event row and reply row ──────────────
do $$
declare
  r jsonb; r2 jsonb; c record; p6 uuid;
begin
  if public.outreach_webhook_begin('evt_A', 'message.received') <> 'new'
     or (select state from public.outreach_webhook_events where event_id = 'evt_A') <> 'processing' then
    raise exception 'T11 FAIL: begin must open the event as processing';
  end if;
  if public.outreach_webhook_begin('evt_A', 'message.received') <> 'busy' then
    raise exception 'T11 FAIL: a second delivery while the first is processing must be busy';
  end if;
  update public.outreach_webhook_events set state = 'done' where event_id = 'evt_A';
  if public.outreach_webhook_begin('evt_A', null) <> 'duplicate' then raise exception 'T11 FAIL: a done event must be a duplicate'; end if;
  perform public.outreach_webhook_begin('evt_B', null);
  update public.outreach_webhook_events set received_at = now() - interval '2 minutes' where event_id = 'evt_B';
  if public.outreach_webhook_begin('evt_B', null) <> 'new' then
    raise exception 'T11 FAIL: a row left processing for 2 minutes must be taken over';
  end if;
  delete from public.outreach_webhook_events where event_id = 'evt_B' and state = 'processing';   -- the release
  if public.outreach_webhook_begin('evt_B', null) <> 'new' then raise exception 'T11 FAIL: a released event must re-enter'; end if;
  begin
    perform public.outreach_webhook_begin('  ', null);
    raise exception 'T11 FAIL: a blank event id was accepted';
  exception when null_value_not_allowed then null;
  end;
  begin
    insert into public.outreach_webhook_events (event_id, state) values ('evt_C', 'seen');
    raise exception 'T11 FAIL: a state other than processing / done was stored';
  exception when check_violation then null;
  end;

  select id into p6 from public.outreach_contacts where phone_e164 = '+966500000006';
  update public.outreach_contacts set zernio_conversation_id = null, reply_count = 0, last_reply_at = null, last_reply_kind = null where id = p6;
  r := public.outreach_record_reply(jsonb_build_object('contact_id', p6, 'kind', 'stop', 'text', 'إيقاف', 'event_id', 'evt_R1',
         'received_at', '2026-12-07T10:00:00Z', 'raw', jsonb_build_object('id', 'evt_R1')), 'conv_R');
  if (r ->> 'created')::boolean is not true or r ->> 'id' is null or r ->> 'auto_reply_status' is not null then
    raise exception 'T11 FAIL: the first record_reply %', r;
  end if;
  select * into c from public.outreach_contacts where id = p6;
  if c.reply_count <> 1 or c.last_reply_kind <> 'stop' or c.last_reply_at <> '2026-12-07T10:00:00Z' or c.zernio_conversation_id <> 'conv_R' then
    raise exception 'T11 FAIL: the contact after the first reply: % % % %', c.reply_count, c.last_reply_kind, c.last_reply_at, c.zernio_conversation_id;
  end if;
  -- Zernio's retry of the same event: the same row, nothing counted twice
  r2 := public.outreach_record_reply(jsonb_build_object('contact_id', p6, 'kind', 'stop', 'event_id', 'evt_R1',
          'received_at', '2026-12-07T10:00:00Z'), 'conv_other');
  if (r2 ->> 'created')::boolean or r2 ->> 'id' <> r ->> 'id' then raise exception 'T11 FAIL: a retry made a second row: %', r2; end if;
  if (select reply_count from public.outreach_contacts where id = p6) <> 1
     or (select count(*) from public.outreach_replies where event_id = 'evt_R1') <> 1 then
    raise exception 'T11 FAIL: a retry counted twice';
  end if;
  -- the auto-reply status an earlier attempt set is what the retry sees (no second send)
  update public.outreach_replies set auto_reply_status = 'sent' where id = (r ->> 'id')::uuid;
  r2 := public.outreach_record_reply(jsonb_build_object('contact_id', p6, 'kind', 'stop', 'event_id', 'evt_R1'), null);
  if r2 ->> 'auto_reply_status' is distinct from 'sent' then raise exception 'T11 FAIL: the retry did not see the status: %', r2; end if;
  -- an older reply arriving late: counted, last_reply_* never moved back, a known conversation kept
  perform public.outreach_record_reply(jsonb_build_object('contact_id', p6, 'kind', 'text', 'event_id', 'evt_R0',
            'received_at', '2026-12-07T09:00:00Z', 'auto_reply_status', null), 'conv_new');
  select * into c from public.outreach_contacts where id = p6;
  if c.reply_count <> 2 or c.last_reply_kind <> 'stop' or c.last_reply_at <> '2026-12-07T10:00:00Z' or c.zernio_conversation_id <> 'conv_R' then
    raise exception 'T11 FAIL: a late older reply moved the contact back: % % % %', c.reply_count, c.last_reply_kind, c.last_reply_at, c.zernio_conversation_id;
  end if;
  begin
    perform public.outreach_record_reply(jsonb_build_object('contact_id', p6, 'kind', 'text'), null);
    raise exception 'T11 FAIL: a reply with no event id was recorded';
  exception when null_value_not_allowed then null;
  end;
  begin
    perform public.outreach_record_reply('[]'::jsonb, null);
    raise exception 'T11 FAIL: a non-object reply was recorded';
  exception when invalid_parameter_value then null;
  end;
  raise notice 'T11 PASS: webhook_begin new → busy → duplicate, a 2-minute processing row taken over, a released row re-enters; record_reply inserts once per event_id (a retry gets the same row and its auto_reply_status), reply_count + 1 only on insert, last_reply_* never moved back';
end $$;

-- review M4: two replies of one contact at once both count (the increment is one statement)
do $$
declare
  p6 uuid; n integer; busy int;
begin
  select id, reply_count into p6, n from public.outreach_contacts where phone_e164 = '+966500000006';
  perform dblink_connect('w1', 'dbname=postgres user=postgres');
  perform dblink_connect('w2', 'dbname=postgres user=postgres');
  perform dblink_exec('w1', 'begin');
  perform x.r from dblink('w1', format($q$select public.outreach_record_reply(jsonb_build_object('contact_id', %L::uuid, 'kind', 'text', 'event_id', 'evt_M4a'), null)::text$q$, p6)) as x(r text);
  perform dblink_send_query('w2', format($q$select public.outreach_record_reply(jsonb_build_object('contact_id', %L::uuid, 'kind', 'text', 'event_id', 'evt_M4b'), null)::text$q$, p6));
  perform pg_sleep(0.7);
  busy := dblink_is_busy('w2');
  perform dblink_exec('w1', 'commit');
  perform * from dblink_get_result('w2') as x(r text);
  perform * from dblink_get_result('w2') as x(r text);   -- drain
  perform dblink_disconnect('w1');
  perform dblink_disconnect('w2');
  if busy <> 1 then raise exception 'T11b FAIL: session 2 did not wait for session 1''s contact row (busy=%)', busy; end if;
  if (select reply_count from public.outreach_contacts where id = p6) <> n + 2 then
    raise exception 'T11b FAIL: a concurrent reply was lost: % → %', n, (select reply_count from public.outreach_contacts where id = p6);
  end if;
  raise notice 'T11b PASS: two concurrent replies of one contact: session 2 waited on the row, both counted (% → %)', n, n + 2;
end $$;

-- ── T9: settings seed and bucket ────────────────────────────────────────────
do $$
declare
  s record;
begin
  -- review I2 / M10: a fresh seed row — the daily limit 200, the interval 2500; under 2000 ms refused
  delete from public.outreach_settings where id = 1;
  insert into public.outreach_settings (id) values (1);
  select * into s from public.outreach_settings where id = 1;
  if s.daily_limit <> 200 or s.send_interval_ms <> 2500 then
    raise exception 'T9 FAIL: the seed must be daily_limit 200 / interval 2500 (review I2): % / %', s.daily_limit, s.send_interval_ms;
  end if;
  begin
    update public.outreach_settings set send_interval_ms = 1999 where id = 1;
    raise exception 'T9 FAIL: an interval under 2000 ms was stored (review M10)';
  exception when check_violation then null;
  end;
  update public.outreach_settings set send_interval_ms = 2000 where id = 1;   -- the floor itself is allowed
  select * into s from public.outreach_settings where id = 1;
  if position(E'\n' in s.auto_reply_text) = 0 or position('{name}' in s.auto_reply_text) = 0
     or not ('إيقاف العرض' = any (s.stop_keywords)) or s.video_url is not null then
    raise exception 'T9 FAIL: the settings seed';
  end if;
  begin
    insert into public.outreach_settings (id) values (2);
    raise exception 'T9 FAIL: a second settings row';
  exception when check_violation then null;
  end;
  begin
    update public.outreach_settings set video_url = 'http://insecure.test/v' where id = 1;
    raise exception 'T9 FAIL: an http link was stored';
  exception when check_violation then null;
  end;
  if not exists (select 1 from storage.buckets where id = 'outreach-media' and public and file_size_limit = 5242880) then
    raise exception 'T9 FAIL: the bucket';
  end if;
  raise notice 'T9 PASS: one settings row with real newlines and the stop keywords, seeded daily_limit 200 / interval 2500, under 2000 ms refused; https links only; public 5 MB bucket';
end $$;

do $$ begin raise notice 'outreach_whatsapp: ALL PASS'; end $$;
