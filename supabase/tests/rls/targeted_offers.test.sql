-- targeted_offers.test.sql — proves 20270119_30 (owner v9 OWN16-04): an offer
-- for chosen accounts, read and claimed by them alone, granted once.
--
-- CHAIN (run.sh; stubs.sql loads first by itself). The migration runs TWICE.
-- From the repo root, in Git Bash (AUDIT = the live columns of admin_audit_events,
-- cut out of the existing prelude with sed):
--   R=supabase/tests/rls; M=supabase/migrations; AUDIT=$(mktemp -d)/audit.sql
--   sed -n '/^alter table public.admin_audit_events/,/alter column target_type drop default;/p' $R/prelude_admin_audit_events_live.sql > $AUDIT
--   bash $R/run.sh $M/20260603_phase1_003_subscriptions_billing.sql $M/20260627_platform_settings.sql \
--     $M/20261019_10_library_access_grants.sql $M/20261022_10_payments_core.sql \
--     $R/prelude_points_lots_fixture.sql $M/20261022_20_points_lots.sql $M/20261022_33_admin_points.sql \
--     $M/20261022_34_points_admin_adjustment_reason.sql $M/20261030_65_library_grant_admin.sql $AUDIT \
--     $M/20261128_50_offers.sql $M/20261201_20_pay_guest_offers_founder_renewal.sql \
--     $M/20270119_30_targeted_offers.sql $M/20270119_30_targeted_offers.sql \
--     $M/_verify_parts/20270119_30_targeted_offers.sql $R/targeted_offers.test.sql
-- NEGATIVE CONTROL: the chain without the two 20270119_30 files fails at T0.
-- Every assertion RAISES on failure.

do $$
begin
  if to_regprocedure('public.offer_target_claim(uuid, uuid, timestamptz)') is null then
    raise exception 'T0 FAIL: offer_target_claim does not exist (20270119_30 not applied)';
  end if;
end $$;

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000030a1'), ('00000000-0000-0000-0000-0000000030a2'),
  ('00000000-0000-0000-0000-0000000030b1'), ('00000000-0000-0000-0000-0000000030b2'), ('00000000-0000-0000-0000-0000000030b3');
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-0000000030a1', 'admin', 'Super'), ('00000000-0000-0000-0000-0000000030a2', 'admin', 'Staff'),
  ('00000000-0000-0000-0000-0000000030b1', 'individual', 'One'), ('00000000-0000-0000-0000-0000000030b2', 'provider', 'Two'),
  ('00000000-0000-0000-0000-0000000030b3', 'lawyer', 'Other');

-- T1 no session reads or writes the list of accounts, and no session runs the functions
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if has_table_privilege(r, 'public.offer_targets', 'SELECT') or has_table_privilege(r, 'public.offer_targets', 'INSERT')
       or has_table_privilege(r, 'public.offer_targets', 'UPDATE') or has_table_privilege(r, 'public.offer_targets', 'DELETE')
       or has_function_privilege(r, 'public.offer_target_claim(uuid, uuid, timestamptz)', 'EXECUTE')
       or has_function_privilege(r, 'public.offer_targeted_create(uuid, uuid[], jsonb, text, integer, uuid, text, uuid)', 'EXECUTE')
       or has_table_privilege(r, 'public.offer_target_requests', 'SELECT') or has_table_privilege(r, 'public.offer_target_requests', 'INSERT') then
      raise exception 'T1 FAIL: % can reach offer_targets or its functions', r;
    end if;
  end loop;
  if not (select relrowsecurity from pg_class where oid = 'public.offer_targets'::regclass) then
    raise exception 'T1 FAIL: RLS is off on offer_targets';
  end if;
  raise notice 'T1 PASS';
end $$;

-- T1b even with a stray grant, RLS shows a session nothing (no policy)
do $$
declare o uuid; n int;
begin
  o := public.offer_targeted_create('00000000-0000-0000-0000-0000000030a1', array['00000000-0000-0000-0000-0000000030b1']::uuid[],
    jsonb_build_object('title', 'x', 'cta_label', 'y', 'cta_href', '/laws', 'ends_at', now() + interval '5 days'), 'none', null, null, 'اختبار القراءة', gen_random_uuid()) ->> 'id';
  grant select on public.offer_targets to authenticated;
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000030b1', true);
  set local role authenticated;
  select count(*) into n from public.offer_targets;
  reset role;
  revoke select on public.offer_targets from authenticated;
  if n <> 0 then raise exception 'T1b FAIL: a session read % target rows', n; end if;
  delete from public.offers where id = o;
  raise notice 'T1b PASS';
end $$;

-- T2 days: one transaction per offer, two accounts, two audit rows; the claim grants once
do $$
declare o uuid; a jsonb; b jsonb; n int; g record;
begin
  o := public.offer_targeted_create('00000000-0000-0000-0000-0000000030a1',
    array['00000000-0000-0000-0000-0000000030b1', '00000000-0000-0000-0000-0000000030b2', '00000000-0000-0000-0000-0000000030b1']::uuid[],
    jsonb_build_object('title', 'أيام مكتبة', 'body', 'هدية', 'cta_label', 'استلم', 'cta_href', '/laws', 'ends_at', now() + interval '10 days'),
    'library_days', 15, null, 'تعويض عن توقف', gen_random_uuid()) ->> 'id';
  select count(*) into n from public.offer_targets where offer_id = o;
  if n <> 2 then raise exception 'T2 FAIL: % targets (want 2, the repeated one once)', n; end if;
  if not exists (select 1 from public.offers where id = o and audience_account_types = array['accounts']::text[] and status = 'active') then
    raise exception 'T2 FAIL: the offer is not an accounts offer';
  end if;
  select count(*) into n from public.admin_audit_events where action = 'targeted_offer_created' and metadata ->> 'reason' = 'تعويض عن توقف';
  if n <> 2 then raise exception 'T2 FAIL: % audit rows (want one per account)', n; end if;

  a := public.offer_target_claim(o, '00000000-0000-0000-0000-0000000030b1', null);
  b := public.offer_target_claim(o, '00000000-0000-0000-0000-0000000030b1', null);
  if a ->> 'status' <> 'granted' or b ->> 'status' <> 'already' then raise exception 'T2 FAIL: % then %', a, b; end if;
  select count(*) into n from public.library_access_grants where user_id = '00000000-0000-0000-0000-0000000030b1';
  if n <> 1 then raise exception 'T2 FAIL: % library grants after two claims (want 1)', n; end if;
  select * into g from public.library_access_grants where user_id = '00000000-0000-0000-0000-0000000030b1';
  if g.source <> 'admin' or g.granted_by <> '00000000-0000-0000-0000-0000000030a1' or g.ends_at - g.starts_at <> interval '15 days' then
    raise exception 'T2 FAIL: the grant is not the admin''s 15 days';
  end if;
  if (select reason from public.library_access_grant_admin where grant_id = g.id) <> 'تعويض عن توقف' then raise exception 'T2 FAIL: the reason is lost'; end if;
  select count(*) into n from public.admin_audit_events where action = 'targeted_offer_claimed' and target_id = '00000000-0000-0000-0000-0000000030b1';
  if n <> 1 then raise exception 'T2 FAIL: % claim audit rows (want 1)', n; end if;
  -- the holder may read audit rows he is the actor of: they never carry the admin's reason or name
  if exists (select 1 from public.admin_audit_events e where e.actor_id = '00000000-0000-0000-0000-0000000030b1'
              and (e.metadata::text || coalesce(e.after_state::text, '')) ~ 'تعويض|30a1') then
    raise exception 'T2 FAIL: the claim row shows the admin''s reason';
  end if;

  -- an account outside the list gets nothing
  a := public.offer_target_claim(o, '00000000-0000-0000-0000-0000000030b3', null);
  if a ->> 'status' <> 'not_target' then raise exception 'T2 FAIL: another account answered %', a; end if;
  if exists (select 1 from public.library_access_grants where user_id = '00000000-0000-0000-0000-0000000030b3') then raise exception 'T2 FAIL: another account was granted'; end if;

  -- stopped, then ended: the second account gets nothing until it is open again
  update public.offers set status = 'paused' where id = o;
  a := public.offer_target_claim(o, '00000000-0000-0000-0000-0000000030b2', null);
  if a ->> 'status' <> 'closed' then raise exception 'T2 FAIL: a stopped offer answered %', a; end if;
  update public.offers set status = 'active', ends_at = now() - interval '1 second' where id = o;
  a := public.offer_target_claim(o, '00000000-0000-0000-0000-0000000030b2', null);
  if a ->> 'status' <> 'closed' then raise exception 'T2 FAIL: an ended offer answered %', a; end if;
  if exists (select 1 from public.library_access_grants where user_id = '00000000-0000-0000-0000-0000000030b2') then raise exception 'T2 FAIL: a closed offer granted'; end if;
  raise notice 'T2 PASS';
end $$;

-- T3 points: granted once from the stored amount, with the given end
do $$
declare o uuid; a jsonb; b jsonb; n int;
begin
  o := public.offer_targeted_create('00000000-0000-0000-0000-0000000030a1', array['00000000-0000-0000-0000-0000000030b3']::uuid[],
    jsonb_build_object('title', 'نقاط', 'cta_label', 'استلم', 'cta_href', '/dashboard/billing', 'ends_at', now() + interval '3 days'),
    'points', 40, null, 'شكر على الملاحظات', gen_random_uuid()) ->> 'id';
  begin
    perform public.offer_target_claim(o, '00000000-0000-0000-0000-0000000030b3', null);
    raise exception 'T3 FAIL: points were granted without an end';
  exception when sqlstate '22023' then null;
  end;
  a := public.offer_target_claim(o, '00000000-0000-0000-0000-0000000030b3', now() + interval '90 days');
  b := public.offer_target_claim(o, '00000000-0000-0000-0000-0000000030b3', now() + interval '90 days');
  if a ->> 'status' <> 'granted' or b ->> 'status' <> 'already' then raise exception 'T3 FAIL: % then %', a, b; end if;
  n := public.points_balance('00000000-0000-0000-0000-0000000030b3');
  if n <> 40 then raise exception 'T3 FAIL: balance % (want 40)', n; end if;
  raise notice 'T3 PASS';
end $$;

-- T4 what must be refused
do $$
declare
  ok jsonb := jsonb_build_object('title', 't', 'cta_label', 'c', 'cta_href', '/laws', 'ends_at', now() + interval '3 days');
  u uuid[] := array['00000000-0000-0000-0000-0000000030b1']::uuid[];
  s uuid := '00000000-0000-0000-0000-0000000030a1';
  before_offers int; after_offers int; i int := 0; q text;
  bad text[] := array[
    $q$select public.offer_targeted_create($1, array['00000000-0000-0000-0000-0000000030a2']::uuid[], $3, 'points', 5, null, 'سبب كافٍ', gen_random_uuid())$q$,       -- a staff account
    $q$select public.offer_targeted_create($1, array['00000000-0000-0000-0000-00000000dead']::uuid[], $3, 'points', 5, null, 'سبب كافٍ', gen_random_uuid())$q$,       -- no such account
    $q$select public.offer_targeted_create($1, array[]::uuid[], $3, 'points', 5, null, 'سبب كافٍ', gen_random_uuid())$q$,                                              -- nobody
    $q$select public.offer_targeted_create($1, $2, $3, 'points', 100001, null, 'سبب كافٍ', gen_random_uuid())$q$,
    $q$select public.offer_targeted_create($1, $2, $3, 'library_days', 0, null, 'سبب كافٍ', gen_random_uuid())$q$,
    $q$select public.offer_targeted_create($1, $2, $3, 'wallet', 5, null, 'سبب كافٍ', gen_random_uuid())$q$,
    $q$select public.offer_targeted_create($1, $2, $3, 'coupon', null, null, 'سبب كافٍ', gen_random_uuid())$q$,
    $q$select public.offer_targeted_create($1, $2, $3, 'points', 5, null, '  ', gen_random_uuid())$q$,                                                                  -- no reason
    $q$select public.offer_targeted_create($1, $2, $3 || '{"ends_at": null}'::jsonb, 'points', 5, null, 'سبب كافٍ', gen_random_uuid())$q$,
    $q$select public.offer_targeted_create($1, $2, $3 || '{"ends_at": "2020-01-01"}'::jsonb, 'points', 5, null, 'سبب كافٍ', gen_random_uuid())$q$,
    $q$select public.offer_targeted_create($1, $2, $3 || '{"cta_href": "//evil.example"}'::jsonb, 'points', 5, null, 'سبب كافٍ', gen_random_uuid())$q$,
    $q$select public.offer_targeted_create(null, $2, $3, 'points', 5, null, 'سبب كافٍ', gen_random_uuid()) where $1 is not null$q$,
    $q$select public.offer_targeted_create($1, $2, $3, 'points', 5, null, 'سبب كافٍ', null)$q$                                                      -- no request id
  ];
begin
  select count(*) into before_offers from public.offers;
  foreach q in array bad loop
    i := i + 1;
    begin
      execute q using s, u, ok;
      raise exception 'T4 FAIL: case % was accepted', i;
    exception
      when raise_exception then raise;
      when others then null;
    end;
  end loop;
  select count(*) into after_offers from public.offers;
  if after_offers <> before_offers then raise exception 'T4 FAIL: a refused creation left % offers behind', after_offers - before_offers; end if;
  raise notice 'T4 PASS (% refusals)', i;
end $$;

-- T5 an accounts offer stays alone in its audience; the founder and guest rules still hold; the new types pass
do $$
declare q text; i int := 0;
  bad text[] := array[
    $q$insert into public.offers (title, cta_label, cta_href, audience_account_types, ends_at) values ('x', 'y', '/z', array['accounts', 'individual'], now() + interval '1 day')$q$,
    $q$insert into public.offers (title, cta_label, cta_href, audience_account_types) values ('x', 'y', '/z', array['accounts'])$q$,
    $q$insert into public.offers (title, cta_label, cta_href, audience_account_types, ends_at, seats_total) values ('x', 'y', '/z', array['accounts'], now() + interval '1 day', 3)$q$,
    $q$insert into public.offers (title, cta_label, cta_href, audience_account_types, audience_verification) values ('x', 'y', '/z', array['guest'], 'verified')$q$,
    $q$insert into public.offers (title, cta_label, cta_href, audience_account_types) values ('x', 'y', '/z', array['admin'])$q$,
    $q$update public.offers set audience_account_types = array['lawyer', 'provider'] where slug = 'founder-2026'$q$
  ];
begin
  foreach q in array bad loop
    i := i + 1;
    begin
      execute q;
      raise exception 'T5 FAIL: case % was accepted', i;
    exception when check_violation then null;
    end;
  end loop;
  insert into public.offers (title, cta_label, cta_href, audience_account_types) values ('x', 'y', '/z', array['provider', 'micro', 'government', 'ngo']);
  raise notice 'T5 PASS';
end $$;

-- T6 the form's request id: the same request again returns the first offer and creates nothing
do $$
declare
  rq uuid := gen_random_uuid();
  ok jsonb := jsonb_build_object('title', 'مكرر', 'cta_label', 'استلم', 'cta_href', '/laws', 'ends_at', now() + interval '3 days');
  a jsonb; b jsonb; n_offers int; n_targets int; n_audit int;
begin
  a := public.offer_targeted_create('00000000-0000-0000-0000-0000000030a1', array['00000000-0000-0000-0000-0000000030b2']::uuid[], ok, 'points', 7, null, 'طلب مكرر', rq);
  select count(*) into n_offers from public.offers;
  select count(*) into n_targets from public.offer_targets;
  select count(*) into n_audit from public.admin_audit_events where action = 'targeted_offer_created';
  b := public.offer_targeted_create('00000000-0000-0000-0000-0000000030a1', array['00000000-0000-0000-0000-0000000030b2']::uuid[], ok, 'points', 7, null, 'طلب مكرر', rq);
  if (a ->> 'repeat')::boolean or not (b ->> 'repeat')::boolean or a ->> 'id' <> b ->> 'id' then
    raise exception 'T6 FAIL: % then %', a, b;
  end if;
  if (select count(*) from public.offers) <> n_offers or (select count(*) from public.offer_targets) <> n_targets
     or (select count(*) from public.admin_audit_events where action = 'targeted_offer_created') <> n_audit then
    raise exception 'T6 FAIL: the repeat wrote something';
  end if;
  if (select offer_id from public.offer_target_requests where request_id = rq) <> (a ->> 'id')::uuid then
    raise exception 'T6 FAIL: the request does not name its offer';
  end if;
  -- another admin cannot take over the request
  begin
    perform public.offer_targeted_create('00000000-0000-0000-0000-0000000030a2', array['00000000-0000-0000-0000-0000000030b2']::uuid[], ok, 'points', 7, null, 'طلب مكرر', rq);
    raise exception 'T6 FAIL: another actor reused the request';
  exception when sqlstate '22023' then null;
  end;
  -- a refused creation leaves no request behind: the same id may be sent again
  rq := gen_random_uuid();
  begin
    perform public.offer_targeted_create('00000000-0000-0000-0000-0000000030a1', array['00000000-0000-0000-0000-0000000030a2']::uuid[], ok, 'points', 7, null, 'طلب مكرر', rq);
    raise exception 'T6 FAIL: a staff account was accepted';
  exception when sqlstate 'P0002' then null;
  end;
  if exists (select 1 from public.offer_target_requests where request_id = rq) then raise exception 'T6 FAIL: a refused request was kept'; end if;
  raise notice 'T6 PASS';
end $$;

-- T7 an account that joined the staff after the grant takes nothing
do $$
declare o uuid; a jsonb;
begin
  insert into auth.users (id) values ('00000000-0000-0000-0000-0000000030b4');
  insert into public.profiles (id, user_type, display_name) values ('00000000-0000-0000-0000-0000000030b4', 'individual', 'Later staff');
  o := public.offer_targeted_create('00000000-0000-0000-0000-0000000030a1', array['00000000-0000-0000-0000-0000000030b4']::uuid[],
    jsonb_build_object('title', 'أيام', 'cta_label', 'استلم', 'cta_href', '/laws', 'ends_at', now() + interval '3 days'),
    'library_days', 5, null, 'قبل الانضمام', gen_random_uuid()) ->> 'id';
  update public.profiles set user_type = 'admin' where id = '00000000-0000-0000-0000-0000000030b4';
  a := public.offer_target_claim(o, '00000000-0000-0000-0000-0000000030b4', null);
  if a ->> 'status' <> 'not_target' then raise exception 'T7 FAIL: a staff account answered %', a; end if;
  if exists (select 1 from public.library_access_grants where user_id = '00000000-0000-0000-0000-0000000030b4') then raise exception 'T7 FAIL: a staff account was granted'; end if;
  if (select claimed_at from public.offer_targets where offer_id = o) is not null then raise exception 'T7 FAIL: marked as claimed'; end if;
  raise notice 'T7 PASS';
end $$;
