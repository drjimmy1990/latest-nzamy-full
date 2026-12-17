-- r30c_people.fixture.sql — the people, the firm and the cases every
-- r30c_*.test.sql reads. Loaded on the FULL migration chain (not on stubs).
--
-- Firm F, owner O (the firm account). Active members: PM managing_partner,
-- PA partner, SL senior_lawyer, L and M lawyers, T trainee, S legal_secretary,
-- OA office_admin, HR hr_manager, FM finance_manager, CM compliance_manager.
-- C is a client with no firm; X is a lawyer with no firm.
\set ON_ERROR_STOP 1
set session_replication_role = replica;

create schema if not exists t;
grant usage on schema t to public;
create or replace function t.u(p text) returns uuid language sql immutable as $$
  select ('00000000-0000-4000-8000-' || lpad(to_hex(position('|' || p || '|' in '|O|PM|PA|SL|L|M|T|S|OA|HR|FM|CM|C|X|B|BM|BL|BE|A|')), 12, '0'))::uuid
$$;
create or replace function t.f() returns uuid language sql immutable as $$ select 'ffffffff-0000-4000-8000-0000000000f1'::uuid $$;

insert into auth.users (id, email)
  select t.u(p), lower(p) || '@r30c.test' from unnest(array['O','PM','PA','SL','L','M','T','S','OA','HR','FM','CM','C','X','B','BM','BL','BE','A']) p;
insert into public.profiles (id, user_type, display_name, email)
  select t.u(p), case p when 'O' then 'firm' when 'C' then 'individual' when 'B' then 'corporate' when 'A' then 'admin'
                        when 'BM' then 'individual' when 'BL' then 'individual' when 'BE' then 'individual' else 'lawyer' end,
         p, lower(p) || '@r30c.test'
    from unnest(array['O','PM','PA','SL','L','M','T','S','OA','HR','FM','CM','C','X','B','BM','BL','BE','A']) p
  on conflict (id) do update set user_type = excluded.user_type;
insert into public.firm_profiles (id, owner_user_id, name_ar) values (t.f(), t.u('O'), 'مكتب الاختبار');
insert into public.firm_members (firm_id, user_id, role, status, accepted_at)
  select t.f(), t.u(p), r, 'active', now()
    from (values ('O','managing_partner'),('PM','managing_partner'),('PA','partner'),('SL','senior_lawyer'),('L','lawyer'),('M','lawyer'),
                 ('T','trainee'),('S','legal_secretary'),('OA','office_admin'),('HR','hr_manager'),
                 ('FM','finance_manager'),('CM','compliance_manager')) v(p, r)
  on conflict do nothing;

-- consult-l: L's walk-in consultation; consult-c: C's consultation with L inside
-- the firm; consult-mkt: a market consultation (no firm) C booked with M.
-- case-l: L's firm case; case-t: L's firm case with the trainee on its team;
-- case-m: M's firm case; case-own: L's own private case (no firm).
insert into public.service_requests (id, requester_user_id, assigned_to, type, title, description, requester, receiver, status, payment, firm_id, metadata) values
  ('consult-l',   t.u('L'), t.u('L'), 'consultation',  'استشارة ل', '', '{}', 'lawyer', 'assigned', '{}', t.f(), '{}'),
  ('consult-c',   t.u('C'), t.u('L'), 'consultation',  'استشارة ع', '', '{}', 'lawyer', 'assigned', '{}', t.f(), '{}'),
  ('consult-mkt', t.u('C'), t.u('M'), 'consultation',  'استشارة سوق', '', '{}', 'lawyer', 'assigned', '{}', null, '{}'),
  ('case-l',      t.u('L'), t.u('L'), 'business_case', 'قضية ل', '', '{}', 'lawyer', 'assigned', '{}', t.f(), '{}'),
  ('case-t',      t.u('L'), t.u('L'), 'business_case', 'قضية المتدرب', '', '{}', 'lawyer', 'assigned', '{}', t.f(), '{}'),
  ('case-m',      t.u('M'), t.u('M'), 'business_case', 'قضية م', '', '{}', 'lawyer', 'assigned', '{}', t.f(), '{}'),
  ('case-own',    t.u('L'), t.u('L'), 'business_case', 'قضية خاصة', '', '{}', 'lawyer', 'assigned', '{}', null, '{}');
insert into public.consultations (id, request_id, requester_user_id, lawyer_user_id, firm_id, status, mode)
  select 'c-' || id, id, requester_user_id, assigned_to, firm_id, 'requested', 'in-person'
    from public.service_requests where type = 'consultation';
insert into public.case_team_members (request_id, user_id, firm_id, added_by) values ('case-t', t.u('T'), t.f(), t.u('L'));

set session_replication_role = origin;

-- Run a statement as one person (role authenticated) and give back its one value.
create or replace function t.one(p_who text, p_sql text) returns text language plpgsql as $$
declare out text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', t.u(p_who), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
  begin
    execute p_sql into out;
  exception when others then
    out := 'ERR ' || sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return out;
end $$;
-- A change: how many rows it touched (or its error), always undone.
create or replace function t.rows(p_who text, p_sql text) returns text language plpgsql as $$
declare n integer; out text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', t.u(p_who), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  begin
    set local role authenticated;
    execute p_sql; get diagnostics n = row_count;
    raise exception using errcode = 'R30CC', message = n::text;
  exception when sqlstate 'R30CC' then out := sqlerrm;
            when others then out := 'ERR ' || sqlstate;
  end;
  reset role;
  perform set_config('request.jwt.claims', '', true);
  return out;
end $$;
create or replace function t.eq(p_label text, p_got text, p_want text) returns void language plpgsql as $$
begin
  if p_got is distinct from p_want then raise exception 'FAIL %: got %, want %', p_label, p_got, p_want; end if;
  raise notice 'ok   %', p_label;
end $$;
