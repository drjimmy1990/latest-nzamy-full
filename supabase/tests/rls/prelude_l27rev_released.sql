-- prelude_l27rev_released.sql — chain step (NOT a migration) for
-- l27rev_freeze_keeps_identity.test.sql: the live state AFTER 20270105_10 (its
-- trigger releases an admin freeze's mobile and licence) and BEFORE
-- 20270107_40. Six admin freezes are released here through the real path
-- (account_deletion_request_for), one of them then ends `blocked` the way the
-- six production rows did; then the new accounts of the morning take some of
-- the released values:
--   G  blocked admin freeze, nothing taken            → given back
--   H  a new account CONFIRMED H's mobile             → skipped (phone)
--   K  a new lawyer was VERIFIED on K's licence       → skipped (licence), atomically
--   L  a client with no mobile and no licence ('{}')  → json nulled
--   M  a new sign-up holds M's mobile, NOT confirmed  → given back (N then cannot confirm)
--   P  the admin gave the frozen account another mobile meanwhile → skipped (slot refilled)
-- Synthetic fixtures only (0500028… numbers, invented names and licences).
\set ON_ERROR_STOP on

insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000028ad'),
  ('00000000-0000-0000-0000-0000000028a1'),
  ('00000000-0000-0000-0000-0000000028b1'), ('00000000-0000-0000-0000-0000000028b2'),
  ('00000000-0000-0000-0000-0000000028c1'), ('00000000-0000-0000-0000-0000000028c2'),
  ('00000000-0000-0000-0000-0000000028d1'),
  ('00000000-0000-0000-0000-0000000028e1'), ('00000000-0000-0000-0000-0000000028e2'),
  ('00000000-0000-0000-0000-0000000028f1');
insert into public.profiles (id, user_type, display_name, phone) values
  ('00000000-0000-0000-0000-0000000028ad', 'admin',      'مشرف ٢',  null),
  ('00000000-0000-0000-0000-0000000028a1', 'lawyer',     'ز',        '+966500028001'),
  ('00000000-0000-0000-0000-0000000028b1', 'lawyer',     'ح',        '+966500028101'),
  ('00000000-0000-0000-0000-0000000028b2', 'individual', 'ح جديد',   null),
  ('00000000-0000-0000-0000-0000000028c1', 'lawyer',     'ك',        '+966500028201'),
  ('00000000-0000-0000-0000-0000000028c2', 'lawyer',     'ك جديد',   '+966500028299'),
  ('00000000-0000-0000-0000-0000000028d1', 'individual', 'ل',        null),
  ('00000000-0000-0000-0000-0000000028e1', 'lawyer',     'م',        '+966500028401'),
  ('00000000-0000-0000-0000-0000000028e2', 'individual', 'ن',        null),
  ('00000000-0000-0000-0000-0000000028f1', 'lawyer',     'ف',        '+966500028501');
update public.profiles set phone_verified_at = '2026-11-02 10:00:00+00'
 where id in ('00000000-0000-0000-0000-0000000028a1', '00000000-0000-0000-0000-0000000028b1',
              '00000000-0000-0000-0000-0000000028c1', '00000000-0000-0000-0000-0000000028e1',
              '00000000-0000-0000-0000-0000000028f1');
insert into public.lawyer_profiles (user_id, license_number, verification_status) values
  ('00000000-0000-0000-0000-0000000028a1', '280010',  'verified'),
  ('00000000-0000-0000-0000-0000000028b1', '281010',  'verified'),
  ('00000000-0000-0000-0000-0000000028c1', '٢٨٢٠١٠',  'verified'),
  ('00000000-0000-0000-0000-0000000028c2', '282010',  'pending'),
  ('00000000-0000-0000-0000-0000000028e1', '284010',  'verified'),
  ('00000000-0000-0000-0000-0000000028f1', '285010',  'verified');

-- the admin freezes: 20270105_10's trigger releases each one
select public.account_deletion_request_for(u::uuid, '00000000-0000-0000-0000-0000000028ad', 'تجميد إداري')
  from unnest(array['00000000-0000-0000-0000-0000000028a1', '00000000-0000-0000-0000-0000000028b1',
                    '00000000-0000-0000-0000-0000000028c1', '00000000-0000-0000-0000-0000000028d1',
                    '00000000-0000-0000-0000-0000000028e1', '00000000-0000-0000-0000-0000000028f1']) u;
-- G: «حذف نهائي الآن» that ended blocked (an entity owner), as on production
select public.account_purge_finish(
  public.account_purge_claim_user('00000000-0000-0000-0000-0000000028a1', '00000000-0000-0000-0000-0000000028ad'),
  'blocked', '{}'::jsonb, 'entity_owner');
-- H: a new account confirmed H's released mobile
update public.profiles set phone = '+966500028101' where id = '00000000-0000-0000-0000-0000000028b2';
update public.profiles set phone_verified_at = now() where id = '00000000-0000-0000-0000-0000000028b2';
-- K: a new lawyer was verified on K's released licence (written in western digits)
update public.lawyer_profiles set verification_status = 'verified' where user_id = '00000000-0000-0000-0000-0000000028c2';
-- N: a new sign-up holds M's released mobile, not confirmed yet
update public.profiles set phone = '+966500028401' where id = '00000000-0000-0000-0000-0000000028e2';
-- P: the admin gave the frozen account another mobile meanwhile
update public.profiles set phone = '+966500028599' where id = '00000000-0000-0000-0000-0000000028f1';

-- the scenario is what it claims to be
do $chk$
begin
  if (select count(*) from public.account_deletion_requests
       where user_id::text like '00000000-0000-0000-0000-0000000028%'
         and status in ('requested', 'purging', 'blocked') and released_identity is not null) <> 6 then
    raise exception 'prelude_l27rev_released: expected 6 released admin freezes before 20270107_40';
  end if;
  if (select status from public.account_deletion_requests
       where user_id = '00000000-0000-0000-0000-0000000028a1' and status in ('requested', 'purging', 'blocked')) <> 'blocked' then
    raise exception 'prelude_l27rev_released: G should be blocked';
  end if;
  if exists (select 1 from public.profiles
              where id in ('00000000-0000-0000-0000-0000000028a1', '00000000-0000-0000-0000-0000000028b1',
                           '00000000-0000-0000-0000-0000000028c1', '00000000-0000-0000-0000-0000000028e1')
                and phone is not null) then
    raise exception 'prelude_l27rev_released: a released account still holds its mobile';
  end if;
  raise notice 'prelude_l27rev_released: 6 admin freezes released (1 blocked), H / K / N / P set up';
end
$chk$;
