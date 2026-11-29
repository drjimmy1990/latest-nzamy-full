-- Fixture for live29_delete_test_accounts.test.sql (batch l20, LIVE-29-04).
-- Runs after stubs.sql, BEFORE 20261215_70 (which then runs once as a dry
-- run and must change nothing). Adds the columns the script reads and a few
-- tables that stand for every kind of reference it must handle:
--   l29_case_notes      NO ACTION, NOT NULL → the rows that made the admin delete answer 409 (deleted first)
--   l29_note_tags       NO ACTION below them → deleted deeper first
--   l29_shared_docs     NO ACTION, nullable, ALSO pointing at a kept account → detached, kept
--   payment_orders      SET NULL (protected) → kept, reference cleared by the FK
--   receipts            NO ACTION, nullable (protected) → detached, kept
--   wallet_transactions CASCADE, NOT NULL (protected) → only in a negative control: ABORT
--   l29_threads         CASCADE, nullable, some rows ALSO pointing at a kept account → those detached, kept; the rest cascade (review M-1)
--   l29_reviews_nn      CASCADE, NOT NULL, ALSO pointing at a kept account → only in a negative control: ABORT (review M-1)
alter table auth.users add column email text;
alter table auth.users add column is_super_admin boolean;
alter table public.profiles add column is_demo boolean not null default false;

create table public.platform_staff (user_id uuid primary key references auth.users(id) on delete cascade, role text not null);
create table public.test_accounts (user_id uuid primary key references auth.users(id) on delete cascade);

create table public.l29_case_notes (
  id serial primary key,
  user_id uuid not null references auth.users(id),
  body text not null default ''
);
create table public.l29_note_tags (
  id serial primary key,
  note_id int not null references public.l29_case_notes(id),
  tag text not null default ''
);
create table public.l29_shared_docs (
  id serial primary key,
  owner_id uuid references auth.users(id),
  reviewer_id uuid references auth.users(id) on delete set null
);
create table public.payment_orders (
  id serial primary key,
  user_id uuid null references auth.users(id) on delete set null,
  amount int not null
);
create table public.receipts (
  id serial primary key,
  issued_to uuid null references auth.users(id),
  amount int not null
);
create table public.wallet_transactions (
  id serial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount int not null
);

create table public.l29_threads (
  id serial primary key,
  lawyer_id uuid references auth.users(id) on delete cascade,
  client_id uuid references auth.users(id) on delete cascade
);
create table public.l29_reviews_nn (
  id serial primary key,
  author_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid references auth.users(id) on delete cascade
);
-- the accounts: the six, admin@, a kept test account, a look-alike, the two kept non-admin accounts
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'lawyer1@nezamy.sa'),
  ('00000000-0000-4000-8000-000000000003', 'Lawyer3@Nezamy.sa'),
  ('00000000-0000-4000-8000-000000000005', 'lawyer5@nezamy.sa'),
  ('00000000-0000-4000-8000-000000000006', 'lawyer6@nezamy.sa'),
  ('00000000-0000-4000-8000-0000000000a1', 'lawyer-solo@nezamy.sa'),
  ('00000000-0000-4000-8000-0000000000f1', 'firm-owner@nezamy.sa'),
  ('00000000-0000-4000-8000-0000000000ad', 'admin@nezamy.sa'),
  ('00000000-0000-4000-8000-000000000010', 'lawyer10@nezamy.sa'),
  ('00000000-0000-4000-8000-0000000000b1', 'xlawyer1@nezamy.sa'),
  ('00000000-0000-4000-8000-0000000000c1', 'kept-one@example.com'),
  ('00000000-0000-4000-8000-0000000000c2', 'kept-two@example.com');

insert into public.profiles (id, user_type, email) values
  ('00000000-0000-4000-8000-000000000001', 'lawyer', 'lawyer1@nezamy.sa'),
  ('00000000-0000-4000-8000-000000000003', 'lawyer', 'lawyer3@nezamy.sa'),
  ('00000000-0000-4000-8000-000000000005', 'lawyer', 'lawyer5@nezamy.sa'),
  ('00000000-0000-4000-8000-000000000006', 'lawyer', 'lawyer6@nezamy.sa'),
  ('00000000-0000-4000-8000-0000000000a1', 'lawyer', 'lawyer-solo@nezamy.sa'),
  ('00000000-0000-4000-8000-0000000000f1', 'firm', 'firm-owner@nezamy.sa'),
  ('00000000-0000-4000-8000-0000000000ad', 'admin', 'admin@nezamy.sa'),
  ('00000000-0000-4000-8000-000000000010', 'lawyer', 'lawyer10@nezamy.sa'),
  ('00000000-0000-4000-8000-0000000000b1', 'lawyer', 'xlawyer1@nezamy.sa'),
  ('00000000-0000-4000-8000-0000000000c1', 'individual', 'kept-one@example.com'),
  ('00000000-0000-4000-8000-0000000000c2', 'individual', 'kept-two@example.com');

insert into public.platform_staff (user_id, role) values ('00000000-0000-4000-8000-0000000000ad', 'super_admin');
insert into public.test_accounts (user_id) values
  ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000003'),
  ('00000000-0000-4000-8000-000000000005'), ('00000000-0000-4000-8000-0000000000a1'),
  ('00000000-0000-4000-8000-0000000000f1'), ('00000000-0000-4000-8000-000000000010');
-- lawyer6 is a test account by profiles.is_demo, not by a test_accounts row
update public.profiles set is_demo = true where id = '00000000-0000-4000-8000-000000000006';

-- firm-owner's firm: lawyer1 (one of the six) is its member
insert into public.firm_profiles (id, owner_user_id, name_ar) values
  ('00000000-0000-4000-8000-00000000f1f1', '00000000-0000-4000-8000-0000000000f1', 'مكتب اختبار');
insert into public.firm_members (firm_id, user_id, role, status) values
  ('00000000-0000-4000-8000-00000000f1f1', '00000000-0000-4000-8000-0000000000f1', 'managing_partner', 'active'),
  ('00000000-0000-4000-8000-00000000f1f1', '00000000-0000-4000-8000-000000000001', 'lawyer', 'active');

-- the test rows that blocked the admin delete, and a deeper one
insert into public.l29_case_notes (id, user_id, body) values
  (1, '00000000-0000-4000-8000-000000000001', 'note of lawyer1'),
  (2, '00000000-0000-4000-8000-0000000000a1', 'note of lawyer-solo'),
  (3, '00000000-0000-4000-8000-000000000010', 'note of lawyer10 (kept)');
insert into public.l29_note_tags (note_id, tag) values (1, 'a'), (2, 'b'), (3, 'kept');

-- a document of lawyer5 that a kept account reviewed: kept, detached
insert into public.l29_shared_docs (owner_id, reviewer_id) values
  ('00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-0000000000c1'),
  ('00000000-0000-4000-8000-0000000000c2', null);

-- money: protected, never deleted
insert into public.payment_orders (user_id, amount) values ('00000000-0000-4000-8000-000000000003', 100), ('00000000-0000-4000-8000-0000000000c1', 50);
insert into public.receipts (issued_to, amount) values ('00000000-0000-4000-8000-000000000006', 100), ('00000000-0000-4000-8000-0000000000c2', 70);

-- cascaded test rows
insert into library.smart_folders (user_id, name) values ('00000000-0000-4000-8000-000000000001', 'folder');
insert into public.notifications (user_id, title, body) values ('00000000-0000-4000-8000-0000000000f1', 't', 'b'), ('00000000-0000-4000-8000-0000000000c1', 'kept', 'b');
-- cascading threads (review M-1): a thread with a kept account stays, detached from the
-- deleted one; threads only between the six (or with nobody else) cascade away
insert into public.l29_threads (id, lawyer_id, client_id) values
  (1, '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000c1'),
  (2, '00000000-0000-4000-8000-000000000003', null),
  (3, '00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000006'),
  (4, '00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-000000000003');
