-- =============================================================================
-- Migration: 20270121_33_client_card_space.sql   (verify id: client_card_space)
-- =============================================================================
-- PURPOSE (owner v10, 19 Dec 2026, R30 Q17): a client card is filed in one of
-- two spaces, the office's (firm_id) or its lawyer's own (no firm_id), and it
-- belongs to one lawyer (owner_user_id). Both are set when the card is made and
-- changed afterwards by the server only, as the firm of a request
-- (20261018_04) and of a consultation (20270121_31) are. A signed-in account
-- edits everything else on a card exactly as before.
--
--   public.guard_client_card_space() + trg_00_client_card_space
--     BEFORE UPDATE OF firm_id, owner_user_id on public.lawyer_clients. A write
--     that repeats the values the card has passes.
--
-- WHO STILL CHANGES THEM: postgres, service_role and supabase_admin, so:
--   * public.transfer_firm_assets() (20261026_70; SECURITY DEFINER), called
--     when a member leaves and when an account is deleted. It is the only
--     function in the database that writes either column (owner_user_id; its
--     list is public.firm_asset_specs(), 20261030_12). It writes as its owner,
--     and it records a refused move and goes on, so the check of this file asks
--     that its owner is one of the roles above.
--   * the two foreign keys, which act as the table's owner: a removed firm
--     leaves its cards in no firm (on delete set null), a deleted account takes
--     its own cards with it (on delete cascade: a delete, not an update).
--   * the server with the service key.
--   No route of the app and no screen changes either column of an existing card.
--
-- The function is NOT security definer on purpose: current_user must be the
-- role that writes. Its trigger sorts first, so it answers before the plan's
-- limit (trg_solo_lawyer_client_cap, 20270121_30), which still counts a card the
-- server moves.
--
-- RUN ORDER: any time after 20260903_phase2_clients_and_firm_membership.sql;
-- with release 32, after 20270121_30 and 20270121_31. The code before and after
-- release 32 works with it and without it. Idempotent.
-- No older file undoes it when run again: none of them drops this trigger or
-- names this function (the demo and test files recreate their own trigger only).
--
-- ROLLBACK:
--   drop trigger if exists trg_00_client_card_space on public.lawyer_clients;
--   drop function if exists public.guard_client_card_space();
-- =============================================================================

set lock_timeout = '5s';

begin;

create or replace function public.guard_client_card_space()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if current_user in ('postgres', 'service_role', 'supabase_admin') then
    return new;
  end if;
  if new.firm_id is distinct from old.firm_id then
    raise exception using errcode = '42501',
      message = 'lawyer_clients: the firm of a client card is set by the server';
  end if;
  if new.owner_user_id is distinct from old.owner_user_id then
    raise exception using errcode = '42501',
      message = 'lawyer_clients: the lawyer a client card belongs to is set by the server';
  end if;
  return new;
end
$$;
revoke all on function public.guard_client_card_space() from public, anon, authenticated;
grant execute on function public.guard_client_card_space() to service_role;

drop trigger if exists trg_00_client_card_space on public.lawyer_clients;
create trigger trg_00_client_card_space
  before update of firm_id, owner_user_id on public.lawyer_clients
  for each row execute function public.guard_client_card_space();

commit;
