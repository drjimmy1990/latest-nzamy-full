-- =============================================================================
-- Migration: 20270119_22_trainee_restricted_documents.sql (verify id: trainee_restricted_documents)
-- =============================================================================
-- PURPOSE (owner v9, 16 Dec 2026, rule ح٩): «متدرب أسندت له قضية: يفتح نطاق
-- القضية المسندة فقط … دون كشف مالية أو وثائق سرية».
--
-- The trainee already reads only his assigned cases (20261129_10), and, on a
-- case he is only a team member of, only the documents he uploaded himself. When
-- the case was assigned TO him he also reads its documents. The platform's one
-- mark of secrecy is «قضية مقيّدة» (service_requests.is_restricted): on such a
-- case a firm trainee now reads his own uploads only, whatever his place on it.
-- Nobody else's access changes.
--
-- RUN ORDER: after 20261125_40. Any time around the deploy. Idempotent.
--
-- ROLLBACK: drop policy "restricted case documents: not for a trainee" on
--   public.attachments; drop function public.trainee_on_restricted_case(text).
-- =============================================================================

set lock_timeout = '5s';

begin;

create or replace function public.trainee_on_restricted_case(p_request text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1
      from public.service_requests sr
      join public.firm_members m
        on m.firm_id = sr.firm_id and m.user_id = auth.uid() and m.status = 'active' and m.role = 'trainee'
     where sr.id = p_request
       and sr.is_restricted
  );
$$;
revoke all on function public.trainee_on_restricted_case(text) from public, anon;
grant execute on function public.trainee_on_restricted_case(text) to authenticated, service_role;

drop policy if exists "restricted case documents: not for a trainee" on public.attachments;
create policy "restricted case documents: not for a trainee" on public.attachments
  as restrictive for select to authenticated
  using (request_id is null or owner_user_id = auth.uid() or not public.trainee_on_restricted_case(request_id));

commit;
