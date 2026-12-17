-- =============================================================================
-- Migration: 20270119_24_licence_change_review.sql (verify id: licence_change_review)
-- =============================================================================
-- PURPOSE (owner v9, 16 Dec 2026, rule ح٥): «تغيير الرخصة بعد الاعتماد: يُسمح
-- بطلب التصحيح وتعود للمراجعة ويتوقف ما يشترط الرخصة حتى الاعتماد دون محو السجل
-- القديم».
--
-- When the licence number of a VERIFIED lawyer row changes (another way of
-- writing the same number is not a change), the row goes back to 'pending',
-- whoever writes it, and the number and expiry date it was approved with are
-- appended to metadata.licence_history (service role only: the session has no
-- SELECT on that column). Every right that asks for verification_status =
-- 'verified' stops with it. The team approves again as for a new account.
--
-- PATCH /api/v1/profile already writes the three values in one update; the
-- history is then not written twice.
--
-- RUN ORDER: after 20261122_40 (lawyer_registry_norm_licence). Idempotent.
--
-- ROLLBACK: drop trigger trg_lawyer_licence_change_review on
--   public.lawyer_profiles; drop function public.lawyer_licence_change_review();
-- =============================================================================

set lock_timeout = '5s';

begin;

create or replace function public.lawyer_licence_change_review()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if old.verification_status is distinct from 'verified'
     or public.lawyer_registry_norm_licence(new.license_number) is not distinct from public.lawyer_registry_norm_licence(old.license_number) then
    return new;
  end if;
  new.verification_status := 'pending';
  if (new.metadata -> 'licence_history') is not distinct from (old.metadata -> 'licence_history') then
    new.metadata := coalesce(new.metadata, '{}'::jsonb) || jsonb_build_object(
      'licence_history',
      case when jsonb_typeof(old.metadata -> 'licence_history') = 'array' then old.metadata -> 'licence_history' else '[]'::jsonb end
        || jsonb_build_array(jsonb_build_object(
             'license_number', old.license_number,
             'license_expiry', old.license_expiry,
             'changed_at', pg_catalog.now())));
  end if;
  return new;
end
$$;
revoke all on function public.lawyer_licence_change_review() from public, anon, authenticated;

drop trigger if exists trg_lawyer_licence_change_review on public.lawyer_profiles;
create trigger trg_lawyer_licence_change_review
  before update of license_number on public.lawyer_profiles
  for each row execute function public.lawyer_licence_change_review();

commit;
