-- RLS acceptance test for 20270119_50_member_consent_all_entities.sql
-- (release 30, G1: a person becomes an active member only by his own acceptance).
--
-- CHAIN (run.sh, in this order):
--   supabase/tests/rls/prelude_entity_rls_chain.sql
--   supabase/migrations/20260616_entities_setup_and_rls_fix.sql
--   supabase/migrations/20260617_fix_remaining_rls.sql
--   supabase/migrations/20260903_phase2_clients_and_firm_membership.sql
--   supabase/migrations/20260914_entity_memberships_and_business_requests.sql
--   supabase/migrations/20260921_03_entity_rls_recursion_fix.sql
--   supabase/migrations/20260922_02_members_accept_own_invitation.sql
--   supabase/migrations/20270119_50_member_consent_all_entities.sql   (twice: idempotent)
--   supabase/tests/rls/r30_member_consent.test.sql
--
-- For firm, business, government and ngo alike:
--   C1  a manager's INSERT of another person lands as an unanswered invitation,
--       whatever status / accepted_at he sends (and when he sends neither)
--   C2  he cannot switch that row to active, also through suspended or removed,
--       also with accepted_at in the same statement
--   C3  he cannot move any row (an accepted one, a pending one, his own) to
--       another person or another entity
--   C4  the invited person accepts once: active, accepted_at stamped by the
--       server, role as offered; a second answer changes nothing
--   C5  roles, suspending and re-activating an accepted member, removing him and
--       inviting him again keep working; a removed member never returns to
--       active by the manager's hand, only by a new acceptance
--   C6  an administrator's session writes no membership row
--   C7  the service role still may (after the person's acceptance)
--   C8  the owner's own row is untouched by all of this
--   C9  members who were active before this file stay, and their role is editable
\pset format unaligned
\pset tuples_only on

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000030a1'),   -- O owner
  ('00000000-0000-0000-0000-0000000030a2'),   -- P the invited person
  ('00000000-0000-0000-0000-0000000030a3'),   -- V a person nobody asked
  ('00000000-0000-0000-0000-0000000030a4'),   -- D administrator
  ('00000000-0000-0000-0000-0000000030a5'),   -- L an active member from before
  ('00000000-0000-0000-0000-0000000030a6');   -- Q owner of the second entities
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-0000000030a1','individual','O'),
  ('00000000-0000-0000-0000-0000000030a2','individual','P'),
  ('00000000-0000-0000-0000-0000000030a3','individual','V'),
  ('00000000-0000-0000-0000-0000000030a4','admin','D'),
  ('00000000-0000-0000-0000-0000000030a5','individual','L'),
  ('00000000-0000-0000-0000-0000000030a6','individual','Q')
on conflict (id) do update set user_type = excluded.user_type, display_name = excluded.display_name;

insert into public.firm_profiles (id, owner_user_id, name_ar) values
  ('30000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000030a1','مكتب'),
  ('30000000-0000-0000-0000-0000000000f2','00000000-0000-0000-0000-0000000030a6','مكتب آخر');
insert into public.business_profiles (id, owner_user_id, company_name_ar) values
  ('30000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000030a1','شركة'),
  ('30000000-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-0000000030a6','شركة أخرى');
insert into public.government_profiles (id, owner_user_id, entity_name_ar, entity_type) values
  ('30000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000030a1','جهة','ministry'),
  ('30000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-0000000030a6','جهة أخرى','ministry');
insert into public.ngo_profiles (id, owner_user_id, org_name_ar, org_type) values
  ('30000000-0000-0000-0000-0000000000d1','00000000-0000-0000-0000-0000000030a1','جمعية','charity'),
  ('30000000-0000-0000-0000-0000000000d2','00000000-0000-0000-0000-0000000030a6','جمعية أخرى','charity');

-- Release 33 (20270122_52): a government body invites within the number of users in
-- its plan. On the full chain its owners hold a plan with room; consent is what is
-- tested here. (On the short chain above there is no cap, so nothing is added.)
do $$
begin
  if to_regprocedure('public.government_users_cap(uuid)') is not null then
    insert into public.subscriptions (user_id, plan_id, tier, billing_cycle, status, current_period_end) values
      ('00000000-0000-0000-0000-0000000030a1', 'government-pro', 'pro', 'yearly', 'active', now() + interval '1 year'),
      ('00000000-0000-0000-0000-0000000030a6', 'government-pro', 'pro', 'yearly', 'active', now() + interval '1 year');
  end if;
end $$;

create temp table r30_e(mtbl text, fk text, e1 text, e2 text, role_a text, role_b text);
insert into r30_e values
  ('firm_members','firm_id','30000000-0000-0000-0000-0000000000f1','30000000-0000-0000-0000-0000000000f2','lawyer','trainee'),
  ('business_members','business_id','30000000-0000-0000-0000-0000000000b1','30000000-0000-0000-0000-0000000000b2','employee','legal_staff'),
  ('government_members','gov_id','30000000-0000-0000-0000-0000000000c1','30000000-0000-0000-0000-0000000000c2','officer','legal_advisor'),
  ('ngo_members','ngo_id','30000000-0000-0000-0000-0000000000d1','30000000-0000-0000-0000-0000000000d2','volunteer','coordinator');
grant select on r30_e to public;

-- role_b must be a value each table accepts; take any other allowed role.
do $$
declare e record; def text; r text;
begin
  for e in select * from r30_e loop
    select pg_get_constraintdef(c.oid) into def from pg_constraint c
     where c.conrelid = ('public.'||e.mtbl)::regclass and c.contype = 'c' and pg_get_constraintdef(c.oid) like '%role%' limit 1;
    select m[1] into r from regexp_matches(def, '''([a-z_]+)''', 'g') m
     where m[1] not in (e.role_a, 'owner', 'managing_partner', 'partner', 'finance_manager', 'hr_manager') limit 1;
    update r30_e set role_b = r where mtbl = e.mtbl;
    if position(quote_literal(e.role_a) in def) = 0 then
      select m[1] into r from regexp_matches(def, '''([a-z_]+)''', 'g') m
       where m[1] not in (r, 'owner', 'managing_partner', 'partner', 'finance_manager', 'hr_manager') order by m[1] desc limit 1;
      update r30_e set role_a = r where mtbl = e.mtbl;
    end if;
  end loop;
end $$;

-- C9 fixture: a member who was already active (written by the service side).
do $$
declare e record;
begin
  for e in select * from r30_e loop
    execute format('insert into public.%I (%I, user_id, role, status) values (%L, %L, %L, ''active'')',
                   e.mtbl, e.fk, e.e1, '00000000-0000-0000-0000-0000000030a5', e.role_a);
  end loop;
end $$;

set role app_user;

do $$
declare
  o constant text := '00000000-0000-0000-0000-0000000030a1';
  p constant text := '00000000-0000-0000-0000-0000000030a2';
  v constant text := '00000000-0000-0000-0000-0000000030a3';
  d constant text := '00000000-0000-0000-0000-0000000030a4';
  l constant text := '00000000-0000-0000-0000-0000000030a5';
  e record;
  s text;
  n int;
  sets text;
begin
  for e in select * from r30_e loop
    -- C1 -------------------------------------------------------------------
    perform set_config('test.uid', o, false);
    execute format('insert into public.%I (%I, user_id, role) values (%L, %L, %L)', e.mtbl, e.fk, e.e1, v, e.role_a);
    execute format('select status || ''/'' || coalesce(accepted_at::text, ''-'') from public.%I where %I = %L and user_id = %L',
                   e.mtbl, e.fk, e.e1, v) into s;
    if s is distinct from 'invited/-' then
      raise exception 'C1 FAIL [%]: an insert without a status landed as %', e.mtbl, s;
    end if;
    execute format('insert into public.%I (%I, user_id, role, status, accepted_at) values (%L, %L, %L, ''active'', now())',
                   e.mtbl, e.fk, e.e1, p, e.role_a);
    execute format('select status || ''/'' || coalesce(accepted_at::text, ''-'') from public.%I where %I = %L and user_id = %L',
                   e.mtbl, e.fk, e.e1, p) into s;
    if s is distinct from 'invited/-' then
      raise exception 'C1 FAIL [%]: a manager inserted a member as %', e.mtbl, s;
    end if;

    -- C2 -------------------------------------------------------------------
    foreach sets in array array['status = ''active''', 'status = ''active'', accepted_at = now()'] loop
      begin
        execute format('update public.%I set %s where %I = %L and user_id = %L', e.mtbl, sets, e.fk, e.e1, v);
        raise exception 'C2 FAIL [%]: the manager activated a pending member (%)', e.mtbl, sets;
      exception when insufficient_privilege then null;
      end;
    end loop;
    execute format('update public.%I set status = ''suspended'' where %I = %L and user_id = %L', e.mtbl, e.fk, e.e1, v);
    begin
      execute format('update public.%I set status = ''active'' where %I = %L and user_id = %L', e.mtbl, e.fk, e.e1, v);
      raise exception 'C2 FAIL [%]: invited -> suspended -> active', e.mtbl;
    exception when insufficient_privilege then null;
    end;
    execute format('update public.%I set status = ''removed'' where %I = %L and user_id = %L', e.mtbl, e.fk, e.e1, v);
    begin
      execute format('update public.%I set status = ''active'' where %I = %L and user_id = %L', e.mtbl, e.fk, e.e1, v);
      raise exception 'C2 FAIL [%]: removed -> active', e.mtbl;
    exception when insufficient_privilege then null;
    end;

    -- C4 -------------------------------------------------------------------
    perform set_config('test.uid', p, false);
    execute format('update public.%I set status = ''active'', role = %L, %I = %L where user_id = %L',
                   e.mtbl, e.role_b, e.fk, e.e2, p);
    get diagnostics n = row_count;
    if n <> 1 then raise exception 'C4 FAIL [%]: the acceptance touched % rows', e.mtbl, n; end if;
    execute format('select status || ''/'' || role || ''/'' || (accepted_at is not null) || ''/'' || %I from public.%I where user_id = %L',
                   e.fk, e.mtbl, p) into s;
    if s is distinct from 'active/' || e.role_a || '/true/' || e.e1 then
      raise exception 'C4 FAIL [%]: after the acceptance the row is %', e.mtbl, s;
    end if;
    execute format('update public.%I set status = ''removed'' where user_id = %L', e.mtbl, p);
    get diagnostics n = row_count;
    if n <> 0 then raise exception 'C4 FAIL [%]: answered twice', e.mtbl; end if;

    -- C3 -------------------------------------------------------------------
    perform set_config('test.uid', o, false);
    execute format('insert into public.%I (%I, user_id, role) values (%L, %L, %L) on conflict do nothing', e.mtbl, e.fk, e.e1, v, e.role_a);
    foreach sets in array array[
      format('user_id = %L where user_id = %L', d, p),
      format('user_id = %L where user_id = %L', d, v),
      format('%I = %L where user_id = %L', e.fk, e.e2, p),
      format('id = gen_random_uuid() where user_id = %L', p)
    ] loop
      begin
        execute format('update public.%I set %s', e.mtbl, sets);
        raise exception 'C3 FAIL [%]: a membership moved (%)', e.mtbl, sets;
      exception when insufficient_privilege then null;
      end;
    end loop;

    -- C5 -------------------------------------------------------------------
    execute format('update public.%I set role = %L where %I = %L and user_id = %L', e.mtbl, e.role_b, e.fk, e.e1, p);
    execute format('update public.%I set status = ''suspended'' where %I = %L and user_id = %L', e.mtbl, e.fk, e.e1, p);
    execute format('update public.%I set status = ''active'' where %I = %L and user_id = %L', e.mtbl, e.fk, e.e1, p);
    execute format('select status || ''/'' || role || ''/'' || (accepted_at is not null) from public.%I where user_id = %L', e.mtbl, p) into s;
    if s is distinct from 'active/' || e.role_b || '/true' then
      raise exception 'C5 FAIL [%]: role / suspend / re-activate left %', e.mtbl, s;
    end if;
    execute format('update public.%I set status = ''removed'' where %I = %L and user_id = %L', e.mtbl, e.fk, e.e1, p);
    foreach sets in array array['active', 'suspended'] loop
      begin
        execute format('update public.%I set status = %L where %I = %L and user_id = %L', e.mtbl, sets, e.fk, e.e1, p);
        raise exception 'C5 FAIL [%]: a removed member was brought back as % without his acceptance', e.mtbl, sets;
      exception when insufficient_privilege then null;
      end;
    end loop;
    execute format('update public.%I set status = ''invited'' where %I = %L and user_id = %L', e.mtbl, e.fk, e.e1, p);
    execute format('select status || ''/'' || coalesce(accepted_at::text, ''-'') from public.%I where user_id = %L', e.mtbl, p) into s;
    if s is distinct from 'invited/-' then
      raise exception 'C5 FAIL [%]: the new invitation kept the old acceptance (%)', e.mtbl, s;
    end if;
    perform set_config('test.uid', p, false);
    execute format('update public.%I set status = ''active'' where user_id = %L', e.mtbl, p);
    execute format('select status from public.%I where user_id = %L', e.mtbl, p) into s;
    if s is distinct from 'active' then raise exception 'C5 FAIL [%]: the second acceptance left %', e.mtbl, s; end if;

    -- C6 -------------------------------------------------------------------
    perform set_config('test.uid', d, false);
    begin
      execute format('insert into public.%I (%I, user_id, role) values (%L, %L, %L)', e.mtbl, e.fk, e.e2, v, e.role_a);
      raise exception 'C6 FAIL [%]: an administrator''s session inserted a member', e.mtbl;
    exception when insufficient_privilege then null;
    end;
    execute format('update public.%I set role = %L where %I = %L and user_id = %L', e.mtbl, e.role_a, e.fk, e.e1, p);
    get diagnostics n = row_count;
    if n <> 0 then raise exception 'C6 FAIL [%]: an administrator''s session changed % member rows', e.mtbl, n; end if;
    execute format('select count(*) from public.%I where %I = %L', e.mtbl, e.fk, e.e1) into n;
    if n < 2 then raise exception 'C6 FAIL [%]: an administrator no longer reads the roster (% rows)', e.mtbl, n; end if;

    -- C9 -------------------------------------------------------------------
    perform set_config('test.uid', o, false);
    execute format('update public.%I set role = %L where %I = %L and user_id = %L', e.mtbl, e.role_b, e.fk, e.e1, l);
    get diagnostics n = row_count;
    execute format('select status || ''/'' || role from public.%I where user_id = %L', e.mtbl, l) into s;
    if n <> 1 or s is distinct from 'active/' || e.role_b then
      raise exception 'C9 FAIL [%]: a member from before is % after a role edit (% rows)', e.mtbl, s, n;
    end if;
    raise notice 'C1-C6, C9 PASS [%]', e.mtbl;
  end loop;
end $$;

-- C8: the owner's own row (firm and business get one by trigger).
do $$
declare s text;
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000030a1', false);
  select string_agg(status, ',') into s from (
    select status from public.firm_members where firm_id = '30000000-0000-0000-0000-0000000000f1' and user_id = '00000000-0000-0000-0000-0000000030a1'
    union all
    select status from public.business_members where business_id = '30000000-0000-0000-0000-0000000000b1' and user_id = '00000000-0000-0000-0000-0000000030a1') q;
  if s is distinct from 'active,active' then raise exception 'C8 FAIL: the owner rows are %', s; end if;
  -- and it cannot be handed to somebody else
  begin
    update public.firm_members set user_id = '00000000-0000-0000-0000-0000000030a4'
     where firm_id = '30000000-0000-0000-0000-0000000000f1' and user_id = '00000000-0000-0000-0000-0000000030a1';
    raise exception 'C8 FAIL: the owner''s active row was handed to another person';
  exception when insufficient_privilege then null;
  end;
  raise notice 'C8 PASS';
end $$;

-- C7: the service side (no session) still writes what it must.
reset role;
select set_config('test.uid', '', false);
do $$
declare s text;
begin
  update public.ngo_members set status = 'active', accepted_at = now()
   where user_id = '00000000-0000-0000-0000-0000000030a3' and ngo_id = '30000000-0000-0000-0000-0000000000d1';
  select status into s from public.ngo_members where user_id = '00000000-0000-0000-0000-0000000030a3' and ngo_id = '30000000-0000-0000-0000-0000000000d1';
  if s <> 'active' then raise exception 'C7 FAIL: %', s; end if;
  raise notice 'C7 PASS';
end $$;
select 'ALL PASS r30 member consent';
