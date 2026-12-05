-- l26_profile_booking.test.sql — l26 task 14 (owner 2026-12-04): a booking made
-- from a lawyer's own shared profile link reaches THAT lawyer's consultations
-- list. No migration of its own: it proves the path POST /api/v1/service-requests
-- takes with `lawyer=<id>` (src/lib/services/profileBooking.ts) against the
-- tables, triggers, guard and policies that are already live:
--   1. the client's session inserts the request unassigned (the route's insert,
--      unchanged), and may not assign it to a lawyer itself (N16 guard);
--   2. the service role — after the route's eligibility check — sets
--      assigned_to, only on the requester's still-unassigned row, status untouched;
--   3. the phase-3 trigger carries it into consultations.lawyer_user_id, so the
--      lawyer's session reads it (GET /api/v1/lawyer/consultations reads that
--      table under RLS), and the request row it hydrates from;
--   4. another lawyer reads neither; the client still reads his own.
-- Chain (run.sh, postgres:16):
--   R=supabase/tests/rls; M=supabase/migrations; bash $R/run.sh \
--     $M/20260903_phase2_clients_and_firm_membership.sql \
--     $M/20260904_phase5_deadline_radar.sql \
--     $M/20260905_phase3_consultations_and_contracts.sql \
--     $M/20261018_04_service_requests_session_write_guard.sql \
--     $R/l26_profile_booking.test.sql
-- NEGATIVE CONTROL: without the T2 update the T3 read fails (the lawyer reads 0).
-- Actors (synthetic): K a client, L the booked lawyer, B another lawyer.
-- Session assertions run as app_user (a member of authenticated); the
-- assignment runs as service_role, the role the route's service client has.
-- Every assertion RAISES on failure.

insert into auth.users values
  ('00000000-0000-0000-0000-0000000014c1'),
  ('00000000-0000-0000-0000-0000000014a1'),
  ('00000000-0000-0000-0000-0000000014b1');
insert into public.profiles (id, user_type, display_name) values
  ('00000000-0000-0000-0000-0000000014c1', 'individual', 'K'),
  ('00000000-0000-0000-0000-0000000014a1', 'lawyer', 'L'),
  ('00000000-0000-0000-0000-0000000014b1', 'lawyer', 'B');

-- T1 the client's session: the unassigned insert works, assigning a lawyer does not
set role app_user;
do $$
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000014c1', true);
  insert into public.service_requests (id, requester_user_id, type, title, receiver, status, metadata)
    values ('CON-L26-1', auth.uid(), 'consultation', 'حجز استشارة', 'ai_workspace', 'pending_assignment',
            '{"mode":"video","path":"lawyer"}'::jsonb);
  begin
    insert into public.service_requests (id, requester_user_id, type, title, receiver, status, assigned_to)
      values ('CON-L26-2', auth.uid(), 'consultation', 'حجز استشارة', 'ai_workspace', 'pending_assignment',
              '00000000-0000-0000-0000-0000000014a1');
    raise exception 'T1 FAIL: the client inserted a request assigned to a lawyer';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.service_requests set assigned_to = '00000000-0000-0000-0000-0000000014a1' where id = 'CON-L26-1';
    raise exception 'T1 FAIL: the client assigned his own request to a lawyer';
  exception when insufficient_privilege then null;
  end;
  if (select count(*) from public.consultations where request_id = 'CON-L26-1') <> 1 then
    raise exception 'T1 FAIL: the client does not read the consultation born with his request';
  end if;
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000014a1', true);
  if (select count(*) from public.consultations where request_id = 'CON-L26-1') <> 0 then
    raise exception 'T1 FAIL: the lawyer reads the consultation before it is assigned to him';
  end if;
  raise notice 'T1 PASS: the client files the booking unassigned; assigning a lawyer from his session raises 42501; the lawyer sees nothing yet';
end $$;
reset role;

-- T2 the server (service role) assigns it — the route's update, filters included
set role service_role;
do $$
declare
  n int;
begin
  update public.service_requests
     set assigned_to = '00000000-0000-0000-0000-0000000014a1', updated_at = now()
   where id = 'CON-L26-1'
     and requester_user_id = '00000000-0000-0000-0000-0000000014c1'
     and assigned_to is null;
  get diagnostics n = row_count;
  if n <> 1 then
    raise exception 'T2 FAIL: the service-role assignment updated % rows', n;
  end if;
  if (select status from public.service_requests where id = 'CON-L26-1') <> 'pending_assignment' then
    raise exception 'T2 FAIL: the assignment changed the status';
  end if;
  -- never over another lawyer: the same update for B finds no unassigned row
  update public.service_requests
     set assigned_to = '00000000-0000-0000-0000-0000000014b1', updated_at = now()
   where id = 'CON-L26-1'
     and requester_user_id = '00000000-0000-0000-0000-0000000014c1'
     and assigned_to is null;
  get diagnostics n = row_count;
  if n <> 0 or (select assigned_to from public.service_requests where id = 'CON-L26-1')
                 is distinct from '00000000-0000-0000-0000-0000000014a1' then
    raise exception 'T2 FAIL: a second assignment moved the booking';
  end if;
  raise notice 'T2 PASS: the service role assigns the requester''s unassigned booking once, status untouched';
end $$;
reset role;

-- T3 the booked lawyer's session reads it, as GET /api/v1/lawyer/consultations does
set role app_user;
do $$
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000014a1', true);
  if (select count(*) from public.consultations
       where request_id = 'CON-L26-1' and lawyer_user_id = auth.uid()) <> 1 then
    raise exception 'T3 FAIL: the booked lawyer does not read the consultation';
  end if;
  if (select count(*) from public.service_requests where id = 'CON-L26-1') <> 1 then
    raise exception 'T3 FAIL: the booked lawyer does not read the request row (title, description)';
  end if;
  raise notice 'T3 PASS: the booked lawyer reads the consultation (lawyer_user_id = him) and its request';
end $$;
reset role;

-- T4 another lawyer reads neither; the client still reads his own
set role app_user;
do $$
begin
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000014b1', true);
  if (select count(*) from public.consultations where request_id = 'CON-L26-1') <> 0
     or (select count(*) from public.service_requests where id = 'CON-L26-1') <> 0 then
    raise exception 'T4 FAIL: another lawyer reads the booking';
  end if;
  perform set_config('test.uid', '00000000-0000-0000-0000-0000000014c1', true);
  if (select count(*) from public.consultations where request_id = 'CON-L26-1') <> 1 then
    raise exception 'T4 FAIL: the client lost sight of his own consultation';
  end if;
  raise notice 'T4 PASS: another lawyer reads nothing; the client keeps his own';
end $$;
reset role;
