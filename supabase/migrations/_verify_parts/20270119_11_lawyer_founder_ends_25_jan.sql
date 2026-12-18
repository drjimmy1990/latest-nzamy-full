-- verify r30_lawyer_founder_end (20270119_11, optional file): read-only. Must be t once it ran.
select '20270119_11 the lawyer founder sale no longer ends on 31 Jan 2027' as check,
       (select s.value ->> 'ends_on' is distinct from '2027-01-31' from public.platform_settings s where s.key = 'founder_campaign') as ok;
