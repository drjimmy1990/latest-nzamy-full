-- r30c_licence_change_review.test.sql — proves 20270119_24 (owner v9, rule ح٥).
-- CHAIN: every migration in name order (the r30c files twice), r30c_people.fixture.sql, this file.
-- NEGATIVE CONTROL (must FAIL): without 20270119_24 → «FAIL his own change: back to review».
\set ON_ERROR_STOP 1
begin;
set local session_replication_role = replica;
insert into public.lawyer_profiles (user_id) values (t.u('L')) on conflict (user_id) do nothing;
update public.lawyer_profiles set license_number = '38/123', license_expiry = '2027-05-01', verification_status = 'verified', metadata = '{"x":1}' where user_id = t.u('L');
set local session_replication_role = origin;
create function t.lp() returns text language sql as $$
  select verification_status || '|' || coalesce(license_number, '-') || '|' || coalesce(jsonb_array_length(metadata->'licence_history'), 0) || '|' || coalesce(metadata->>'x', '-')
    from public.lawyer_profiles where user_id = t.u('L') $$;
select t.one('L', 'with u as (update public.lawyer_profiles set license_number = ''٣٨-١٢٣'' where user_id = auth.uid() returning user_id) select count(*)::text from u');
select t.eq('the same number written another way: nothing changes', t.lp(), 'verified|٣٨-١٢٣|0|1');
select t.one('L', 'with u as (update public.lawyer_profiles set bio_ar = ''نبذة'' where user_id = auth.uid() returning user_id) select count(*)::text from u');
select t.eq('another field: nothing changes', t.lp(), 'verified|٣٨-١٢٣|0|1');
select t.one('L', 'with u as (update public.lawyer_profiles set license_number = ''40/777'' where user_id = auth.uid() returning user_id) select count(*)::text from u');
select t.eq('his own change: back to review', t.lp(), 'pending|40/777|1|1');
select t.eq('the approved number and its date are kept', (select (metadata#>>'{licence_history,0,license_number}') || '|' || (metadata#>>'{licence_history,0,license_expiry}') from public.lawyer_profiles where user_id = t.u('L')), '٣٨-١٢٣|2027-05-01');
select t.one('L', 'with u as (update public.lawyer_profiles set license_number = ''40/778'' where user_id = auth.uid() returning user_id) select count(*)::text from u');
select t.eq('a second change while waiting: still waiting, nothing added', t.lp(), 'pending|40/778|1|1');
update public.lawyer_profiles set verification_status = 'verified' where user_id = t.u('L');
update public.lawyer_profiles set license_number = '41/1', verification_status = 'pending',
  metadata = metadata || jsonb_build_object('licence_history', (metadata->'licence_history') || '[{"license_number":"40/778"}]'::jsonb) where user_id = t.u('L');
select t.eq('the route''s own history is not written twice', t.lp(), 'pending|41/1|2|1');
rollback;
