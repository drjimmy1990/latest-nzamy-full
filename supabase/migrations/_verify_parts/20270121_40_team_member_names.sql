-- read-only check for 20270121_40_team_member_names.sql (label, ok)
select 'r32 D1 (owner v10): no enabled member of the platform team is still named «مستخدم جديد» (run 20270121_40)' as check,
       not exists (select 1
                     from public.team_controls tc
                     join public.profiles p on p.id = tc.user_id
                    where tc.enabled and p.display_name = 'مستخدم جديد') as ok;
