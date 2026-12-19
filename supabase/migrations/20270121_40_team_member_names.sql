-- 20270121_40_team_member_names.sql  (release 32, owner v10, 19 Dec 2026)
--
-- The accounts of the platform team were created without `full_name`, so
-- handle_new_user() left «مستخدم جديد» as the name on the profile. The route now
-- sends the name (src/app/api/v1/admin/team-controls/route.ts); this file names the
-- accounts created before it, from the fixed member list of
-- src/lib/admin/teamControl.ts (`members`, public.team_controls.member).
--
-- Only an ENABLED member whose profile still carries exactly the placeholder. A
-- name a person typed is kept; no other profile is touched. Idempotent: a second
-- run changes nothing. Safe before or after the deploy. Run after 20270116_10.
--
-- ROLLBACK
--   none needed: a member changes the name from the account settings.

set lock_timeout = '5s';

begin;

do $fix$
declare
  v_n integer;
begin
  with member_names(member, name_ar) as (
    values ('ashraf', 'أشرف'),
           ('rami', 'رامي'),
           ('fawzan', 'فوزان'),
           ('bassam', 'بسام'),
           ('majed', 'ماجد')
  )
  update public.profiles p
     set display_name = n.name_ar
    from public.team_controls tc
    join member_names n on n.member = tc.member
   where tc.user_id = p.id
     and tc.enabled
     and p.display_name = 'مستخدم جديد';
  get diagnostics v_n = row_count;
  raise notice '20270121_40 team member names: % profile(s) named', v_n;
end
$fix$;

commit;
