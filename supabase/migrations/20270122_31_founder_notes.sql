-- =============================================================================
-- Migration: 20270122_31_founder_notes.sql   (verify id: founder_notes)
-- =============================================================================
-- PURPOSE (owner v10, 19 Dec 2026, A 2.16 + 2.27 / R30 Q7, file 10: «قناة
-- ملاحظات المؤسسين» for the client founder and the company founder).
--
--   public.founder_notes         — a note a founder wrote to the team: plain
--     text of 5 to 2000 characters, no files. replied_at is the last reply.
--   public.founder_note_replies  — the team's replies to it. No staff id here:
--     the founder reads the row; who replied is in the audit log.
--
--   public.founder_note_add(user, body)   — the only way a note is written. It
--     asks the seat itself: an ACTIVE seat of «client-founder-2026» or
--     «business-founder-2026» whose year plus founder_grace_days() has not
--     passed (the same rule as founderPlanSeatRuns). At most 10 notes in one
--     Riyadh day. Answers {"result": added | not_founder | daily_limit}.
--   public.founder_note_reply(note, body) — the only way a reply is written, by
--     the admin route after its staff check. At most 50 replies to one note.
--     Answers {"result": added | not_found | reply_limit, "user_id": …}.
--
--   A founder whose seat ended keeps reading his notes and the replies; he
--   writes no new one. The lawyer founder (founder-2026) is not in this channel.
--
-- WHO: an account reads its own notes and the replies to them (RLS). No session
--   writes either table. The two functions: service role only.
--
-- RUN ORDER: any time after 20270119_10. Before it runs the founder's page and
--   the admin page say the channel is not ready. Idempotent.
--
-- ROLLBACK (loses the notes and the replies):
--   drop function if exists public.founder_note_reply(uuid, text);
--   drop function if exists public.founder_note_add(uuid, text);
--   drop table if exists public.founder_note_replies;
--   drop table if exists public.founder_notes;
--   notify pgrst, 'reload schema';
-- =============================================================================

begin;
set local lock_timeout = '5s';

do $pre$
begin
  if to_regprocedure('public.founder_grace_days()') is null
     or not exists (select 1 from pg_attribute a where a.attrelid = to_regclass('public.founder_seats') and a.attname = 'ends_at' and not a.attisdropped) then
    raise exception '20270122_31: run 20270119_10_client_business_founder_plans.sql first';
  end if;
end
$pre$;

create table if not exists public.founder_notes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  campaign_id text not null check (campaign_id in ('client-founder-2026', 'business-founder-2026')),
  body        text not null check (length(btrim(body, E' \t\r\n')) between 5 and 2000 and length(body) <= 2000),
  created_at  timestamptz not null default now(),
  replied_at  timestamptz
);
create index if not exists founder_notes_user_idx on public.founder_notes (user_id, created_at desc);
create index if not exists founder_notes_waiting_idx on public.founder_notes (created_at desc) where replied_at is null;

create table if not exists public.founder_note_replies (
  id         uuid primary key default gen_random_uuid(),
  note_id    uuid not null references public.founder_notes(id) on delete cascade,
  body       text not null check (length(btrim(body, E' \t\r\n')) between 2 and 4000 and length(body) <= 4000),
  created_at timestamptz not null default now()
);
create index if not exists founder_note_replies_note_idx on public.founder_note_replies (note_id, created_at);

comment on table public.founder_notes is
  'Owner v10 A 2.16 / 2.27 (20270122_31): «قناة ملاحظات المؤسسين», notes of the client and company founders to the team. Written by founder_note_add only; its owner reads it.';
comment on table public.founder_note_replies is
  'Owner v10 A 2.16 / 2.27 (20270122_31): the team''s replies to a founder note. Written by founder_note_reply only; the note''s owner reads them. No staff id: the audit log has it.';

alter table public.founder_notes enable row level security;
alter table public.founder_note_replies enable row level security;
revoke all on public.founder_notes, public.founder_note_replies from public, anon, authenticated;
grant select on public.founder_notes, public.founder_note_replies to authenticated;
grant all on public.founder_notes, public.founder_note_replies to service_role;

drop policy if exists "founder notes: owner reads own" on public.founder_notes;
create policy "founder notes: owner reads own" on public.founder_notes
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "founder note replies: the note's owner reads" on public.founder_note_replies;
create policy "founder note replies: the note's owner reads" on public.founder_note_replies
  for select to authenticated using (
    exists (select 1 from public.founder_notes n where n.id = founder_note_replies.note_id and n.user_id = (select auth.uid())));

create or replace function public.founder_note_add(p_user uuid, p_body text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  c_daily    constant integer := 10;
  v_body     text := pg_catalog.btrim(coalesce(p_body, ''), E' \t\r\n');
  v_campaign text;
  v_today    timestamptz := pg_catalog.date_trunc('day', pg_catalog.now() at time zone 'Asia/Riyadh') at time zone 'Asia/Riyadh';
  v_note     record;
begin
  if p_user is null or pg_catalog.length(v_body) not between 5 and 2000 then
    raise exception 'founder_note_add: invalid arguments' using errcode = '22023';
  end if;

  -- one writer per account at a time, so the daily number holds
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('founder_notes:' || p_user::text, 0));

  select s.campaign_id into v_campaign
    from public.founder_seats s
   where s.user_id = p_user
     and s.status = 'active'
     and s.campaign_id in ('client-founder-2026', 'business-founder-2026')
     and s.ends_at + pg_catalog.make_interval(days => public.founder_grace_days()) > pg_catalog.now()
   order by s.ends_at desc
   limit 1;
  if v_campaign is null then
    return pg_catalog.jsonb_build_object('result', 'not_founder');
  end if;

  if (select pg_catalog.count(*) from public.founder_notes n where n.user_id = p_user and n.created_at >= v_today) >= c_daily then
    return pg_catalog.jsonb_build_object('result', 'daily_limit', 'limit', c_daily);
  end if;

  insert into public.founder_notes (user_id, campaign_id, body)
  values (p_user, v_campaign, v_body)
  returning id, created_at into v_note;
  return pg_catalog.jsonb_build_object('result', 'added', 'id', v_note.id, 'created_at', v_note.created_at);
end
$fn$;

create or replace function public.founder_note_reply(p_note uuid, p_body text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $fn$
declare
  c_replies constant integer := 50;
  v_body    text := pg_catalog.btrim(coalesce(p_body, ''), E' \t\r\n');
  v_user    uuid;
  v_reply   record;
begin
  if p_note is null or pg_catalog.length(v_body) not between 2 and 4000 then
    raise exception 'founder_note_reply: invalid arguments' using errcode = '22023';
  end if;

  select n.user_id into v_user from public.founder_notes n where n.id = p_note for update;
  if v_user is null then
    return pg_catalog.jsonb_build_object('result', 'not_found');
  end if;
  if (select pg_catalog.count(*) from public.founder_note_replies r where r.note_id = p_note) >= c_replies then
    return pg_catalog.jsonb_build_object('result', 'reply_limit', 'limit', c_replies);
  end if;

  insert into public.founder_note_replies (note_id, body)
  values (p_note, v_body)
  returning id, created_at into v_reply;
  update public.founder_notes set replied_at = v_reply.created_at where id = p_note;
  return pg_catalog.jsonb_build_object('result', 'added', 'id', v_reply.id, 'created_at', v_reply.created_at, 'user_id', v_user);
end
$fn$;

comment on function public.founder_note_add(uuid, text) is
  'Owner v10 A 2.16 / 2.27 (20270122_31): writes a founder''s note after asking his seat (active client / company founder, grace included), at most 10 a Riyadh day. Service role only.';
comment on function public.founder_note_reply(uuid, text) is
  'Owner v10 A 2.16 / 2.27 (20270122_31): writes the team''s reply to a founder note and returns whose note it is. The route checks the staff permission first. Service role only.';

revoke all on function public.founder_note_add(uuid, text), public.founder_note_reply(uuid, text) from public, anon, authenticated;
grant execute on function public.founder_note_add(uuid, text), public.founder_note_reply(uuid, text) to service_role;

do $verify$
declare t text; f text;
begin
  foreach t in array array['public.founder_notes', 'public.founder_note_replies'] loop
    if has_table_privilege('anon', t, 'SELECT') or has_table_privilege('authenticated', t, 'INSERT') or has_table_privilege('authenticated', t, 'UPDATE')
       or has_table_privilege('authenticated', t, 'DELETE') or not (select c.relrowsecurity from pg_class c where c.oid = t::regclass) then
      raise exception '20270122_31 verify: % is open beyond its owner''s reading', t;
    end if;
  end loop;
  foreach f in array array['public.founder_note_add(uuid,text)', 'public.founder_note_reply(uuid,text)'] loop
    if has_function_privilege('authenticated', f, 'EXECUTE') or has_function_privilege('anon', f, 'EXECUTE')
       or not has_function_privilege('service_role', f, 'EXECUTE') then
      raise exception '20270122_31 verify: % has the wrong privileges', f;
    end if;
  end loop;
  raise notice '20270122_31 verify: OK';
end
$verify$;

commit;

notify pgrst, 'reload schema';
