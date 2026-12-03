-- l23_reviews_auto_moderation.test.sql — proves 20261223_40 (owner replies of
-- 1 Dec 2026 §٧ «س٢٦م»: the automatic check of verified platform reviews):
--   A0  objects; the 4 new columns unreadable by authenticated; the 2 new
--       functions definer, service role only;
--   A1  submit answers the row's updated_at; auto_approve with it publishes:
--       approved, moderated_by NULL, moderated_at set, moderation_source auto,
--       auto_verdict approved, reason kept — and the public list shows it;
--   A2  bound to the text checked: a resubmission since → 'changed', the new
--       text stays pending and unpublished;
--   A3  only a PENDING row: after a moderator's reject, auto_approve with the
--       row's CURRENT updated_at → 'changed', still rejected;
--   A4  the switch: feature_flags.reviews_auto_moderation = false →
--       'switched_off', nothing written; true / missing → works again;
--   A5  an author who is no longer a verified lawyer → 'changed';
--   A6  auto_hold: 'held', stays pending, updated_at untouched, reason kept;
--       the moderator's approve on the same token still works and marks manual;
--   A7  hide in one decision: reject on an auto-approved row → 'rejected',
--       gone from the public list, moderation_source manual;
--   A8  a resubmission clears moderation_source / auto_verdict / auto_reason /
--       auto_checked_at;
--   A9  auto_hold never touches a non-pending row; unknown ids → not_found;
--       a NULL token raises;
--   A10 RLS: the author reads neither auto_reason nor moderation_source and
--       cannot call the new functions.
-- Every assertion RAISES.
--
-- CHAIN (run.sh, postgres:16; stubs.sql loads first by itself). From the repo
-- root, in Git Bash (D:\nzwt\reports\l23-reviews-docker.sh is this chain):
--   T=supabase/tests/rls; M=supabase/migrations; B=$(mktemp -d)/verify_l23.sql
--   { sed -n '/^-- >>> verify:l21_platform_reviews/,/^-- <<< verify:l21_platform_reviews/p' $M/_verify.sql
--     sed -n '/^-- >>> verify:l23_reviews/,/^-- <<< verify:l23_reviews/p' $M/_verify.sql; } > "$B"
--   bash $T/run.sh $T/prelude_l21_counter.sql \
--     $T/prelude_lawyer_profiles_live.sql $T/prelude_signup_metadata_live.sql \
--     $M/20260921_04_profiles_phone_e164_check.sql $M/20261016_10_lawyer_profiles_select_column_lock.sql \
--     $M/20260627_platform_settings.sql $M/20261019_10_library_access_grants.sql \
--     $M/20261019_20_lawyer_practice_kind.sql $M/20261021_50_founder_campaign.sql \
--     $M/20261026_01_founder_no_signup_grant.sql $M/20260603_phase1_003_subscriptions_billing.sql \
--     $M/20261022_10_payments_core.sql $T/prelude_points_lots_fixture.sql $M/20261022_20_points_lots.sql \
--     $M/20261022_30_claim_payment_order.sql $M/20261027_10_ai_runs.sql $M/20261030_65_library_grant_admin.sql \
--     $M/20261101_10_founder_membership.sql $M/20261107_60_founder_rejoinder_410.sql \
--     $M/20261122_10_founder_campaign_nov18.sql $M/20261124_10_founder_hold_15min_and_library_points.sql \
--     $M/20261017_44_test_accounts_never_listed.sql $M/20261125_50_demo_accounts.sql \
--     $M/20261127_80_test_account_mode.sql $T/prelude_account_deletion_requests_stub.sql \
--     $M/20261220_41_platform_reviews.sql $M/20261220_41_platform_reviews.sql \
--     $T/prelude_prod_search_path.sql \
--     $M/20261223_40_l23_reviews_auto_moderation.sql $M/20261223_40_l23_reviews_auto_moderation.sql \
--     "$B" $T/l23_reviews_auto_moderation.test.sql
--
-- NEGATIVE CONTROL (must FAIL): a copy of 20261223_40 whose auto_approve
--   predicate «and r.status = 'pending'» is removed (and the two verify
--   strpos checks on «r.status = ''pending''» dropped from that copy) →
--   "A3 FAIL: auto_approve published a row a moderator had rejected".

\set ON_ERROR_STOP on

do $$
declare
  c text;
begin
  if to_regprocedure('public.platform_review_auto_approve(uuid, timestamptz, text)') is null
     or to_regprocedure('public.platform_review_auto_hold(uuid, timestamptz, text)') is null then
    raise exception 'A0 FAIL: platform_review_auto_approve / _auto_hold do not exist (20261223_40 not applied)';
  end if;
  if has_function_privilege('anon', 'public.platform_review_auto_approve(uuid, timestamptz, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.platform_review_auto_approve(uuid, timestamptz, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.platform_review_auto_hold(uuid, timestamptz, text)', 'EXECUTE') then
    raise exception 'A0 FAIL: an automatic-check function is callable by anon / authenticated';
  end if;
  if not has_function_privilege('service_role', 'public.platform_review_auto_approve(uuid, timestamptz, text)', 'EXECUTE')
     or not has_function_privilege('service_role', 'public.platform_review_auto_hold(uuid, timestamptz, text)', 'EXECUTE') then
    raise exception 'A0 FAIL: service_role cannot call the automatic-check functions';
  end if;
  foreach c in array array['moderation_source', 'auto_verdict', 'auto_reason', 'auto_checked_at'] loop
    if has_column_privilege('authenticated', 'public.platform_reviews', c, 'SELECT') then
      raise exception 'A0 FAIL: authenticated can read platform_reviews.%', c;
    end if;
  end loop;
  raise notice 'A0 ok';
end
$$;

-- ── fixtures ────────────────────────────────────────────────────────────────
insert into auth.users (id, created_at) values
  ('00000000-0000-4023-8040-0000000000a1', now() - interval '3 hours'),  -- V1 verified lawyer
  ('00000000-0000-4023-8040-0000000000a2', now() - interval '3 hours'),  -- V2 verified lawyer
  ('00000000-0000-4023-8040-0000000000a3', now() - interval '3 hours'),  -- V3 verified lawyer, later not verified
  ('00000000-0000-4023-8040-0000000000a4', now() - interval '3 hours'),  -- V4 verified lawyer
  ('00000000-0000-4023-8040-0000000000c1', now() - interval '3 hours');  -- A1 admin
insert into public.profiles (id, user_type, created_at) values
  ('00000000-0000-4023-8040-0000000000a1', 'lawyer', now() - interval '3 hours'),
  ('00000000-0000-4023-8040-0000000000a2', 'lawyer', now() - interval '3 hours'),
  ('00000000-0000-4023-8040-0000000000a3', 'lawyer', now() - interval '3 hours'),
  ('00000000-0000-4023-8040-0000000000a4', 'lawyer', now() - interval '3 hours'),
  ('00000000-0000-4023-8040-0000000000c1', 'admin', now() - interval '3 hours');
insert into public.lawyer_profiles (user_id, verification_status) values
  ('00000000-0000-4023-8040-0000000000a1', 'verified'),
  ('00000000-0000-4023-8040-0000000000a2', 'verified'),
  ('00000000-0000-4023-8040-0000000000a3', 'verified'),
  ('00000000-0000-4023-8040-0000000000a4', 'verified')
on conflict (user_id) do update set verification_status = excluded.verification_status;

do $$
declare
  r jsonb;
  rid uuid;
  t1 timestamptz;
  t2 timestamptz;
  v public.platform_reviews;
  ans text;
begin
  -- A1 ── submit answers the token; auto_approve publishes
  r := public.platform_review_submit('00000000-0000-4023-8040-0000000000a1', 5, 'المكتبة مرتبة والبحث فيها سريع ومفيد في عملي اليومي', null);
  if r ->> 'status' <> 'submitted' or r ->> 'updated_at' is null then
    raise exception 'A1 FAIL: submit did not answer submitted + updated_at: %', r;
  end if;
  rid := (r ->> 'id')::uuid;
  t1 := (r ->> 'updated_at')::timestamptz;
  if t1 is distinct from (select x.updated_at from public.platform_reviews x where x.id = rid) then
    raise exception 'A1 FAIL: the answered updated_at % is not the row''s', t1;
  end if;
  ans := public.platform_review_auto_approve(rid, t1, 'ai_clean');
  if ans <> 'approved' then raise exception 'A1 FAIL: auto_approve answered %', ans; end if;
  select * into v from public.platform_reviews where id = rid;
  if v.status <> 'approved' or v.moderated_by is not null or v.moderated_at is null
     or v.moderation_source is distinct from 'auto' or v.auto_verdict is distinct from 'approved'
     or v.auto_reason is distinct from 'ai_clean' or v.auto_checked_at is null then
    raise exception 'A1 FAIL: the auto-approved row is %', to_jsonb(v);
  end if;
  if not exists (select 1 from public.platform_reviews_published(12) p where p.id = rid) then
    raise exception 'A1 FAIL: the auto-approved review is not published';
  end if;
  raise notice 'A1 ok';

  -- A7 ── hide in one decision (reject on the approved row, its current token)
  ans := public.platform_review_moderate(rid, '00000000-0000-4023-8040-0000000000c1', 'reject', 'أُخفي بعد النشر الآلي',
                                         (select x.updated_at from public.platform_reviews x where x.id = rid));
  if ans <> 'rejected' then raise exception 'A7 FAIL: hiding an auto-approved review answered %', ans; end if;
  if exists (select 1 from public.platform_reviews_published(12) p where p.id = rid)
     or (select moderation_source from public.platform_reviews where id = rid) is distinct from 'manual' then
    raise exception 'A7 FAIL: the hidden review is still public or not marked manual';
  end if;
  raise notice 'A7 ok';

  -- A3 ── only a pending row: the CURRENT token of a rejected row is refused
  ans := public.platform_review_auto_approve(rid, (select x.updated_at from public.platform_reviews x where x.id = rid), 'ai_clean');
  if ans <> 'changed' or (select status from public.platform_reviews where id = rid) <> 'rejected' then
    raise exception 'A3 FAIL: auto_approve published a row a moderator had rejected (answer %)', ans;
  end if;
  raise notice 'A3 ok';

  -- A8 ── a resubmission clears the check
  r := public.platform_review_submit('00000000-0000-4023-8040-0000000000a1', 4, 'عدّلت رأيي: المكتبة ممتازة والإحالات بين المواد مفيدة', 'أ. سالم');
  select * into v from public.platform_reviews where id = rid;
  if v.status <> 'pending' or v.moderation_source is not null or v.auto_verdict is not null
     or v.auto_reason is not null or v.auto_checked_at is not null or v.moderated_at is not null then
    raise exception 'A8 FAIL: a resubmission kept the old decision: %', to_jsonb(v);
  end if;
  raise notice 'A8 ok';

  -- A2 ── bound to the text checked
  t1 := (r ->> 'updated_at')::timestamptz;
  r := public.platform_review_submit('00000000-0000-4023-8040-0000000000a1', 1, 'نص جديد لم يمر بالفحص الآلي بعد إطلاقاً هنا', null);
  ans := public.platform_review_auto_approve(rid, t1, 'ai_clean');
  if ans <> 'changed' or (select status from public.platform_reviews where id = rid) <> 'pending'
     or exists (select 1 from public.platform_reviews_published(12) p where p.id = rid) then
    raise exception 'A2 FAIL: a text resubmitted after the check was published (answer %)', ans;
  end if;
  raise notice 'A2 ok';

  -- A4 ── the switch
  insert into public.platform_settings (key, value) values ('feature_flags', '{"reviews_auto_moderation": false}'::jsonb)
  on conflict (key) do update set value = public.platform_settings.value || excluded.value;
  r := public.platform_review_submit('00000000-0000-4023-8040-0000000000a2', 5, 'تجربة ممتازة مع أدوات الصياغة والمكتبة في نظامي', null);
  t2 := (r ->> 'updated_at')::timestamptz;
  ans := public.platform_review_auto_approve((r ->> 'id')::uuid, t2, 'ai_clean');
  if ans <> 'switched_off' or (select status from public.platform_reviews where id = (r ->> 'id')::uuid) <> 'pending'
     or (select auto_verdict from public.platform_reviews where id = (r ->> 'id')::uuid) is not null then
    raise exception 'A4 FAIL: the switch off still published or wrote (answer %)', ans;
  end if;
  update public.platform_settings set value = value || '{"reviews_auto_moderation": true}'::jsonb where key = 'feature_flags';
  ans := public.platform_review_auto_approve((r ->> 'id')::uuid, t2, 'ai_clean');
  if ans <> 'approved' then raise exception 'A4 FAIL: switched on again, auto_approve answered %', ans; end if;
  update public.platform_settings set value = value - 'reviews_auto_moderation' where key = 'feature_flags';
  raise notice 'A4 ok';

  -- A5 ── the author is no longer a verified lawyer
  r := public.platform_review_submit('00000000-0000-4023-8040-0000000000a3', 5, 'المنصة سهلت علي متابعة الأنظمة الجديدة بوضوح', null);
  update public.lawyer_profiles set verification_status = 'suspended' where user_id = '00000000-0000-4023-8040-0000000000a3';
  ans := public.platform_review_auto_approve((r ->> 'id')::uuid, (r ->> 'updated_at')::timestamptz, 'ai_clean');
  if ans <> 'changed' or (select status from public.platform_reviews where id = (r ->> 'id')::uuid) <> 'pending' then
    raise exception 'A5 FAIL: a review of an author who is no longer verified was published (answer %)', ans;
  end if;
  raise notice 'A5 ok';

  -- A6 ── auto_hold
  r := public.platform_review_submit('00000000-0000-4023-8040-0000000000a4', 5, 'رائع جداً تواصلوا معي على 0551234567 للمزيد هنا', null);
  t2 := (r ->> 'updated_at')::timestamptz;
  ans := public.platform_review_auto_hold((r ->> 'id')::uuid, t2, 'phone');
  select * into v from public.platform_reviews where id = (r ->> 'id')::uuid;
  if ans <> 'held' or v.status <> 'pending' or v.updated_at <> t2 or v.auto_verdict is distinct from 'held'
     or v.auto_reason is distinct from 'phone' or v.moderation_source is not null then
    raise exception 'A6 FAIL: hold answered % and left %', ans, to_jsonb(v);
  end if;
  if exists (select 1 from public.platform_reviews_published(12) p where p.id = v.id) then
    raise exception 'A6 FAIL: a held review is published';
  end if;
  ans := public.platform_review_moderate(v.id, '00000000-0000-4023-8040-0000000000c1', 'approve', null, t2);
  select * into v from public.platform_reviews where id = v.id;
  if ans <> 'approved' or v.moderation_source is distinct from 'manual' or v.auto_verdict is distinct from 'held'
     or v.moderated_by is distinct from '00000000-0000-4023-8040-0000000000c1'::uuid then
    raise exception 'A6 FAIL: the moderator''s approve after a hold answered % and left %', ans, to_jsonb(v);
  end if;
  raise notice 'A6 ok';

  -- A9 ── hold never touches a non-pending row; unknown ids; a NULL token
  ans := public.platform_review_auto_hold(v.id, v.updated_at, 'ai_spam');
  if ans <> 'changed' or (select status from public.platform_reviews where id = v.id) <> 'approved' then
    raise exception 'A9 FAIL: auto_hold touched an approved row (answer %)', ans;
  end if;
  if public.platform_review_auto_approve(gen_random_uuid(), now(), 'ai_clean') <> 'not_found'
     or public.platform_review_auto_hold(gen_random_uuid(), now(), 'phone') <> 'not_found' then
    raise exception 'A9 FAIL: an unknown id is not not_found';
  end if;
  begin
    perform public.platform_review_auto_approve(v.id, null, 'ai_clean');
    raise exception 'A9 FAIL: a NULL token was accepted';
  exception when invalid_parameter_value then null;
  end;
  raise notice 'A9 ok';
end
$$;

-- ── A10 RLS ─────────────────────────────────────────────────────────────────
set role authenticated;
select set_config('test.uid', '00000000-0000-4023-8040-0000000000a1', false);
do $$
begin
  if (select count(*) from public.platform_reviews) <> 1 then
    raise exception 'A10 FAIL: a lawyer sees % platform_reviews rows (expected only his own)', (select count(*) from public.platform_reviews);
  end if;
  begin
    perform r.auto_reason from public.platform_reviews r;
    raise exception 'A10 FAIL: the author read auto_reason';
  exception when insufficient_privilege then null;
  end;
  begin
    perform r.moderation_source from public.platform_reviews r;
    raise exception 'A10 FAIL: the author read moderation_source';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.platform_review_auto_approve(gen_random_uuid(), now(), 'ai_clean');
    raise exception 'A10 FAIL: authenticated called platform_review_auto_approve';
  exception when insufficient_privilege then null;
  end;
  raise notice 'A10 ok';
end
$$;
reset role;

select 'l23_reviews_auto_moderation: ALL PASSED' as result;
