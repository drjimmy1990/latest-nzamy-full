-- Fixture for live29_delete_keep_rules.test.sql (batch l20, LIVE-29-04): the
-- six on the REAL account-deletion chain (20261026_70's BEFORE DELETE trigger:
-- entity-owner block, keep rules, firm assets left), loaded by the chain in
-- the test file's header. firm-owner@ owns a firm; lawyer1@ is its member and
-- holds a firm case (moved to the owner by the trigger, then deleted with him).
alter table auth.users add column if not exists email text;
alter table auth.users add column if not exists is_super_admin boolean;
alter table public.profiles add column if not exists is_demo boolean not null default false;
create table if not exists public.platform_staff (user_id uuid primary key references auth.users(id) on delete cascade, role text not null);
create table if not exists public.test_accounts (user_id uuid primary key references auth.users(id) on delete cascade);

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'lawyer1@nezamy.sa'),
  ('00000000-0000-4000-8000-000000000003', 'lawyer3@nezamy.sa'),
  ('00000000-0000-4000-8000-000000000005', 'lawyer5@nezamy.sa'),
  ('00000000-0000-4000-8000-000000000006', 'lawyer6@nezamy.sa'),
  ('00000000-0000-4000-8000-0000000000a1', 'lawyer-solo@nezamy.sa'),
  ('00000000-0000-4000-8000-0000000000f1', 'firm-owner@nezamy.sa'),
  ('00000000-0000-4000-8000-0000000000ad', 'admin@nezamy.sa'),
  ('00000000-0000-4000-8000-0000000000c1', 'kept-one@example.com');

insert into public.profiles (id, user_type, email) values
  ('00000000-0000-4000-8000-000000000001', 'lawyer', 'lawyer1@nezamy.sa'),
  ('00000000-0000-4000-8000-000000000003', 'lawyer', 'lawyer3@nezamy.sa'),
  ('00000000-0000-4000-8000-000000000005', 'lawyer', 'lawyer5@nezamy.sa'),
  ('00000000-0000-4000-8000-000000000006', 'lawyer', 'lawyer6@nezamy.sa'),
  ('00000000-0000-4000-8000-0000000000a1', 'lawyer', 'lawyer-solo@nezamy.sa'),
  ('00000000-0000-4000-8000-0000000000f1', 'firm', 'firm-owner@nezamy.sa'),
  ('00000000-0000-4000-8000-0000000000ad', 'admin', 'admin@nezamy.sa'),
  ('00000000-0000-4000-8000-0000000000c1', 'individual', 'kept-one@example.com');

insert into public.test_accounts (user_id)
select id from auth.users where email like '%@nezamy.sa' and email <> 'admin@nezamy.sa';

insert into public.firm_profiles (id, owner_user_id, name_ar) values
  ('00000000-0000-4000-8000-00000000f1f1', '00000000-0000-4000-8000-0000000000f1', 'مكتب اختبار');
-- (the chain adds the owner's own member row when the firm is created)
insert into public.firm_members (firm_id, user_id, role, status) values
  ('00000000-0000-4000-8000-00000000f1f1', '00000000-0000-4000-8000-000000000001', 'lawyer', 'active')
on conflict do nothing;

-- a firm case led by lawyer1 for a kept client
insert into public.service_requests (id, requester_user_id, assigned_to, title, firm_id)
values ('l29-case-1', '00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-000000000001', 'قضية اختبار', '00000000-0000-4000-8000-00000000f1f1');
