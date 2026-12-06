-- =============================================================================
-- Migration: 20261227_10_enh15_thinking_spaces.sql
-- =============================================================================
-- PURPOSE (owner q٦٢ — ENH-15 «مساحة التفكير الحر»)
--   The office map page gets a second view beside «خريطة المكتب»: the
--   lawyer's own free-thinking space — free cards (title, text, one of the
--   seven case-map colours, a position), case cards that hold a case id ONLY
--   (never its title or notes), and the links between them. One space per
--   lawyer, deleted with his account.
--
--   public.thinking_spaces: one row per lawyer, primary-keyed on his user id.
--
-- WHO SEES / EDITS A SPACE
--   * RLS is OWNER-ONLY: only the owner selects, creates, edits and deletes
--     his row. There is NO member policy on purpose — RLS cannot filter
--     inside jsonb, and a readable row would hand a colleague every free card,
--     including notes linked to a restricted case he may not see.
--   * A firm account may share its space with its office (shared_with_firm,
--     firm_id): colleagues then read it READ-ONLY, and only through the app's
--     server, which checks that the owner is still in that firm and removes
--     every case card the colleague cannot open, every free card linked to
--     one, and every link touching them. The raw row never reaches a member.
--   * public.thinking_space_firm_ok(firm) — the caller owns that firm or is an
--     active member of it. Sharing needs it (the policies' WITH CHECK and the
--     trigger below): nobody shares with a firm he is not in.
--   * trigger thinking_spaces_share_guard keeps sharing honest without ever
--     locking the owner out:
--       - turning sharing on, or moving it to another firm, needs
--         thinking_space_firm_ok — else refused (42501);
--       - a space shared with a firm its owner no longer belongs to is
--         unshared on his next save (his save goes through: he is never
--         locked out of his own space);
--       - a firm that is DELETED unshares its members' spaces (firm_id is set
--         null by the foreign key; without this the check below would refuse
--         the delete — and with it the deletion of the firm owner's account).
--   * trigger thinking_spaces_unshare_on_leave (on firm_members): an ACTIVE
--     membership that ends — status leaves 'active', or the row is moved or
--     deleted — unshares that member's space for that firm AT ONCE. Rejoining
--     never shares it again by itself: he switches it on again if he wants.
--     (The firm's owner is not touched: he is in the firm while he owns it.)
--   updated_by is the session user (WITH CHECK); owner_user_id cannot be
--   updated (column privileges).
--
-- LIMITS: at most 300 cards and 600 links, 1 MB for both together (the API
--   checks the shape first and refuses earlier, with a clear message).
--
-- HOW TO RUN (BEFORE the deploy that ships «مساحة التفكير الحر» — the old
--   code never reads this table, so any time before is safe):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261227_10_enh15_thinking_spaces.sql
--   Expect: NOTICE  20261227_10 verify: OK  and a `migration | bool` row with `t`.
--   Idempotent: safe to run twice.
--
-- PREREQUISITES (all already on prod): auth.users, public.firm_profiles,
--   public.firm_members, public.handle_updated_at().
--
-- ROLLBACK (drops every thinking space; nothing else reads them):
--   drop trigger if exists trg_thinking_spaces_unshare_on_leave on public.firm_members;
--   drop function if exists public.thinking_spaces_unshare_on_leave();
--   drop table if exists public.thinking_spaces cascade;
--   drop function if exists public.thinking_spaces_share_guard();
--   drop function if exists public.thinking_space_firm_ok(uuid);
-- =============================================================================

begin;
set local lock_timeout = '10s';

do $pre$
begin
  if to_regclass('public.firm_profiles') is null then
    raise exception '20261227_10: public.firm_profiles is missing';
  end if;
  if to_regclass('public.firm_members') is null then
    raise exception '20261227_10: public.firm_members is missing';
  end if;
  if to_regprocedure('public.handle_updated_at()') is null then
    raise exception '20261227_10: public.handle_updated_at() is missing';
  end if;
end
$pre$;

-- ── 1. the share rule ────────────────────────────────────────────────────────
-- SECURITY DEFINER: a member cannot read firm_profiles of a firm he does not
-- own; the answer is only about the caller himself (auth.uid()).
create or replace function public.thinking_space_firm_ok(p_firm uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select p_firm is not null
     and auth.uid() is not null
     and (exists (select 1 from public.firm_profiles fp
                   where fp.id = p_firm and fp.owner_user_id = auth.uid())
          or exists (select 1 from public.firm_members fm
                      where fm.firm_id = p_firm and fm.user_id = auth.uid() and fm.status = 'active'));
$fn$;

comment on function public.thinking_space_firm_ok(uuid) is
  '20261227_10 (ENH-15): the caller owns firm p_firm or is an active member of it — the condition to share a thinking space with that firm.';

revoke all on function public.thinking_space_firm_ok(uuid) from public;
do $g$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.thinking_space_firm_ok(uuid) from anon';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    execute 'grant execute on function public.thinking_space_firm_ok(uuid) to authenticated';
  end if;
end
$g$;

-- ── 2. the table ─────────────────────────────────────────────────────────────
create table if not exists public.thinking_spaces (
  owner_user_id    uuid primary key references auth.users(id) on delete cascade,
  firm_id          uuid null references public.firm_profiles(id) on delete set null,
  shared_with_firm boolean not null default false,
  cards            jsonb not null default '[]'::jsonb,
  links            jsonb not null default '[]'::jsonb,
  updated_by       uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint thinking_spaces_cards_array check (jsonb_typeof(cards) = 'array' and jsonb_array_length(cards) <= 300),
  constraint thinking_spaces_links_array check (jsonb_typeof(links) = 'array' and jsonb_array_length(links) <= 600),
  constraint thinking_spaces_size check (pg_column_size(cards) + pg_column_size(links) <= 1048576),
  constraint thinking_spaces_shared_has_firm check ((not shared_with_firm) or firm_id is not null)
);

comment on table public.thinking_spaces is
  '20261227_10 (ENH-15): «مساحة التفكير الحر» — one per lawyer. RLS owner-only; a shared space reaches colleagues only through the app server, redacted per viewer.';

drop trigger if exists trg_thinking_spaces_updated_at on public.thinking_spaces;
create trigger trg_thinking_spaces_updated_at before update on public.thinking_spaces
  for each row execute function public.handle_updated_at();

-- ── 3. the share guard (see the header) ──────────────────────────────────────
create or replace function public.thinking_spaces_share_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $fn$
begin
  if not new.shared_with_firm then
    return new;
  end if;
  if new.firm_id is null then
    -- the firm was deleted (the foreign key set firm_id null): unshare.
    if tg_op = 'UPDATE' and old.firm_id is not null then
      new.shared_with_firm := false;
    end if;
    -- (an INSERT shared with no firm meets thinking_spaces_shared_has_firm)
    return new;
  end if;
  if tg_op = 'INSERT' or not old.shared_with_firm or old.firm_id is distinct from new.firm_id then
    if not public.thinking_space_firm_ok(new.firm_id) then
      raise exception 'thinking space: sharing needs membership of that firm'
        using errcode = '42501';
    end if;
    return new;
  end if;
  -- an unchanged share whose owner has left the firm: his save goes through, unshared
  if not public.thinking_space_firm_ok(new.firm_id) then
    new.shared_with_firm := false;
  end if;
  return new;
end
$fn$;

revoke all on function public.thinking_spaces_share_guard() from public;

drop trigger if exists trg_thinking_spaces_share_guard on public.thinking_spaces;
create trigger trg_thinking_spaces_share_guard before insert or update on public.thinking_spaces
  for each row execute function public.thinking_spaces_share_guard();

-- ── 3b. leaving the firm unshares at once (see the header) ───────────────────
-- SECURITY DEFINER: it writes the leaving member's row, which RLS keeps to
-- its owner. It only ever turns sharing OFF, for that member and that firm.
create or replace function public.thinking_spaces_unshare_on_leave()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  -- still the same active membership (a role change, active written again): nothing to do
  if tg_op = 'UPDATE' and new.status = 'active'
     and new.firm_id = old.firm_id and new.user_id = old.user_id then
    return null;
  end if;
  -- the firm's owner stays in his firm while he owns it
  if exists (select 1 from public.firm_profiles fp
              where fp.id = old.firm_id and fp.owner_user_id = old.user_id) then
    return null;
  end if;
  update public.thinking_spaces
     set shared_with_firm = false
   where owner_user_id = old.user_id
     and firm_id = old.firm_id
     and shared_with_firm;
  return null;
end
$fn$;

comment on function public.thinking_spaces_unshare_on_leave() is
  '20261227_10 (ENH-15): an active firm membership that ends unshares that member''s thinking space for that firm; rejoining never re-shares it.';

revoke all on function public.thinking_spaces_unshare_on_leave() from public;
do $g$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.thinking_spaces_unshare_on_leave() from anon';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function public.thinking_spaces_unshare_on_leave() from authenticated';
  end if;
end
$g$;

drop trigger if exists trg_thinking_spaces_unshare_on_leave on public.firm_members;
create trigger trg_thinking_spaces_unshare_on_leave
  after update of status, firm_id, user_id or delete on public.firm_members
  for each row
  when (old.status = 'active')
  execute function public.thinking_spaces_unshare_on_leave();

-- ── 4. privileges: the owner's own columns only ──────────────────────────────
alter table public.thinking_spaces enable row level security;

do $g$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon') then
    execute 'revoke all on table public.thinking_spaces from anon';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated') then
    execute 'revoke all on table public.thinking_spaces from authenticated';
    execute 'grant select, delete on table public.thinking_spaces to authenticated';
    execute 'grant insert (owner_user_id, cards, links, firm_id, shared_with_firm, updated_by) on table public.thinking_spaces to authenticated';
    execute 'grant update (cards, links, firm_id, shared_with_firm, updated_by) on table public.thinking_spaces to authenticated';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'grant all on table public.thinking_spaces to service_role';
  end if;
end
$g$;

-- ── 5. policies: the owner, and only the owner ───────────────────────────────
drop policy if exists "thinking space: owner reads" on public.thinking_spaces;
create policy "thinking space: owner reads" on public.thinking_spaces
  for select to authenticated
  using (owner_user_id = auth.uid());

drop policy if exists "thinking space: owner creates" on public.thinking_spaces;
create policy "thinking space: owner creates" on public.thinking_spaces
  for insert to authenticated
  with check (owner_user_id = auth.uid()
              and updated_by = auth.uid()
              and (not shared_with_firm or public.thinking_space_firm_ok(firm_id)));

drop policy if exists "thinking space: owner edits" on public.thinking_spaces;
create policy "thinking space: owner edits" on public.thinking_spaces
  for update to authenticated
  using (owner_user_id = auth.uid())
  with check (owner_user_id = auth.uid()
              and updated_by = auth.uid()
              and (not shared_with_firm or public.thinking_space_firm_ok(firm_id)));

drop policy if exists "thinking space: owner deletes" on public.thinking_spaces;
create policy "thinking space: owner deletes" on public.thinking_spaces
  for delete to authenticated
  using (owner_user_id = auth.uid());

-- ── 6. verify ────────────────────────────────────────────────────────────────
do $verify$
declare
  missing text := '';
  pname text;
begin
  if to_regclass('public.thinking_spaces') is null then
    raise exception '20261227_10 verify: table missing';
  end if;
  if not coalesce((select relrowsecurity from pg_catalog.pg_class where oid = 'public.thinking_spaces'::regclass), false) then
    missing := missing || ' RLS off;';
  end if;
  foreach pname in array array[
    'thinking space: owner reads', 'thinking space: owner creates',
    'thinking space: owner edits', 'thinking space: owner deletes'
  ] loop
    if not exists (select 1 from pg_catalog.pg_policy where polrelid = 'public.thinking_spaces'::regclass and polname = pname) then
      missing := missing || pg_catalog.format(' policy «%s» missing;', pname);
    end if;
  end loop;
  if (select pg_catalog.count(*) from pg_catalog.pg_policy where polrelid = 'public.thinking_spaces'::regclass) <> 4 then
    missing := missing || ' unexpected policy count (a member policy would leak free cards);';
  end if;
  if exists (select 1 from pg_catalog.pg_policy p
              where p.polrelid = 'public.thinking_spaces'::regclass
                and coalesce(pg_catalog.pg_get_expr(p.polqual, p.polrelid), pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid)) !~ 'owner_user_id = (auth\.)?uid\(\)') then
    missing := missing || ' a policy is not owner-scoped;';
  end if;
  if not coalesce((select p.prosecdef from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.thinking_space_firm_ok(uuid)')), false) then
    missing := missing || ' thinking_space_firm_ok missing or not security definer;';
  end if;
  if not exists (select 1 from pg_catalog.pg_trigger t
                  where t.tgrelid = 'public.thinking_spaces'::regclass and t.tgname = 'trg_thinking_spaces_share_guard'
                    and t.tgfoid = to_regprocedure('public.thinking_spaces_share_guard()')) then
    missing := missing || ' share guard trigger missing;';
  end if;
  if not exists (select 1 from pg_catalog.pg_trigger t
                  where t.tgrelid = 'public.firm_members'::regclass and t.tgname = 'trg_thinking_spaces_unshare_on_leave'
                    and t.tgfoid = to_regprocedure('public.thinking_spaces_unshare_on_leave()') and t.tgenabled <> 'D') then
    missing := missing || ' unshare-on-leave trigger missing;';
  end if;
  if not coalesce((select p.prosecdef from pg_catalog.pg_proc p where p.oid = to_regprocedure('public.thinking_spaces_unshare_on_leave()')), false) then
    missing := missing || ' thinking_spaces_unshare_on_leave missing or not security definer;';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'anon')
     and (pg_catalog.has_table_privilege('anon', 'public.thinking_spaces', 'select')
          or pg_catalog.has_table_privilege('anon', 'public.thinking_spaces', 'insert')
          or pg_catalog.has_function_privilege('anon', 'public.thinking_space_firm_ok(uuid)', 'execute')) then
    missing := missing || ' anon has a grant;';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'authenticated')
     and pg_catalog.has_column_privilege('authenticated', 'public.thinking_spaces', 'owner_user_id', 'update') then
    missing := missing || ' authenticated can hand a space to someone else;';
  end if;
  if missing <> '' then
    raise exception '20261227_10 verify:%', missing;
  end if;
  raise notice '20261227_10 verify: OK';
end
$verify$;

commit;

notify pgrst, 'reload schema';

select '20261227_10 thinking_spaces: «مساحة التفكير الحر», owner-only RLS, shared spaces reach colleagues only through the server' as migration, true;
