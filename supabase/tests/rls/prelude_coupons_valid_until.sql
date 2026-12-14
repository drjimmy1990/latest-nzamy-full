-- prelude_coupons_valid_until.sql — the minimum of public.coupons that
-- 20270112_20 (seeded codes end at 23:59:59 Riyadh time) touches, with the rows
-- as production holds them on 14 Dec 2026: the two codes seeded in UTC, one
-- code saved from the admin (already Riyadh time) and one with no end.
create table if not exists public.coupons (
  code        text primary key,
  active      boolean not null default true,
  valid_from  timestamptz,
  valid_until timestamptz
);
insert into public.coupons (code, active, valid_until) values
  ('NEWCLIENT',  true,  '2027-12-31 23:59:59+00'),
  ('NZAMY50',    false, '2027-12-31 23:59:59+00'),
  ('DRASHRAF99', true,  '2026-12-31 20:59:59+00'),
  ('OPENENDED',  true,  null)
on conflict (code) do nothing;
