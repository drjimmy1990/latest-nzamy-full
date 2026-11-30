-- ════════════════════════════════════════════════════════════════════════════
-- 20261215_70_live29_delete_test_accounts.sql   (batch l20, live29 — LIVE-29-04)
-- ════════════════════════════════════════════════════════════════════════════
-- The owner's order (decisions file of 29 Nov 2026, LIVE-29-04): delete for
-- good the six frozen test accounts the admin screen could not delete (HTTP
-- 409: test rows still pointing at them) — and NEVER touch admin@nezamy.sa
-- (nor the two kept non-admin accounts, which are not in the list).
--
-- A ONE-TIME OPERATION run by hand with psql (it uses psql variables — the
-- SQL Editor cannot run it). It sits in supabase/migrations for the batch's
-- run order only; nothing applies this folder automatically (deploy.sh runs
-- no SQL). Run WITHOUT variables it is a DRY RUN: it changes nothing.
--
-- THE SIX (exact addresses, never a domain pattern — staff mail lives on the
-- same domain). They are the platform's own test accounts:
--   lawyer1@nezamy.sa · lawyer3@nezamy.sa · lawyer5@nezamy.sa ·
--   lawyer6@nezamy.sa · lawyer-solo@nezamy.sa · firm-owner@nezamy.sa
--
-- REFUSES (raises, nothing changed), in dry run and apply alike:
--   - admin@nezamy.sa in the list (it is not; the guard stays);
--   - a found account that is staff: profiles.user_type 'admin', a
--     platform_staff row (super_admin / operations / auditor), or
--     auth.users.is_super_admin;
--   - a found account that is not a test account (no test_accounts row and
--     not profiles.is_demo);
--   - a found account that owns a firm / business / government / NGO entity
--     with a member who is NOT one of the six (the kept account's firm is
--     never cascaded away).
--
-- WHAT IT REMOVES — worked out from the live schema (pg_constraint), not a
-- fixed list, starting at auth.users for the found ids:
--   ON DELETE CASCADE      the database deletes the rows with the account;
--   ON DELETE SET NULL     the rows stay, the reference is cleared by the FK;
--   NO ACTION / RESTRICT   (what made the admin delete answer 409) the test
--                          rows are deleted first, deepest first;
--   and the same again below every deleted row.
-- PROTECTED ROWS ARE NEVER DELETED: payment / receipt / invoice / tax /
-- refund / credit-note / escrow / ledger / transaction / audit tables (by
-- name; payment_methods and points_ledger are the test account's own card
-- token and points accounting, not records) and storage.*. A protected row
-- in the way is DETACHED (its reference set to NULL); when that column is
-- NOT NULL the run ABORTS and says which table. A row that also points at a
-- kept account is detached, never deleted (or the run aborts) — for NO
-- ACTION / RESTRICT and for ON DELETE CASCADE references alike (l20 fixer,
-- review M-1: a cascade never takes a row shared with a kept account). Every
-- protected table is counted before and after, inside the transaction: if
-- any count dropped, everything rolls back. A removal outside the backup of
-- step 1 (schemas auth, public, academy, library.smart_folders /
-- smart_folder_items) also aborts.
-- The keep-rules trigger on auth.users (20261026_70) still runs: firm rows
-- move to the firm owner, paid invoices keep a buyer snapshot.
-- Storage FILES are not deleted by SQL (the file rows only lose their owner).
--
-- ── RUN (server; container supabase-db) ────────────────────────────────────
-- STEP 1 — BACKUP FIRST (data only, every table this script can remove rows
--   from; keep it on the server, never in git):
--   TWO dumps: pg_dump IGNORES every --schema when any --table is given (one
--   combined command saves only the two library tables, ~2 KB - seen on prod
--   2026-11-30). The main dump must be several MB.
--     docker exec supabase-db pg_dump -U supabase_admin -d postgres --data-only -Fc \
--       --schema=auth --schema=public --schema=storage -f /tmp/live29-main.dump
--     docker exec supabase-db pg_dump -U supabase_admin -d postgres --data-only -Fc \
--       --table=library.smart_folders --table=library.smart_folder_items \
--       -f /tmp/live29-library.dump
--     docker cp supabase-db:/tmp/live29-main.dump /root/backups/
--     docker cp supabase-db:/tmp/live29-library.dump /root/backups/
--   (check `df -h` first; the dumps are compressed. A restore of a data-only
--   dump needs --disable-triggers.)
--   If the dry run says «WOULD FAIL — demo_account:open_request»: a test
--   account's request still pending and assigned to one of the six would
--   become an open request when its assignee is removed (20261127_80 forbids
--   it). Cancel those test requests first (status 'cancelled', only rows whose
--   requester is_test_account), then dry-run again - done on prod 2026-11-30.
-- STEP 2 — DRY RUN (changes nothing; prints the six with their ids, every
--   table that would lose / change rows with its count, and a full rehearsal
--   — the whole delete run and rolled back — saying OK or the exact error):
--     docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
--       < supabase/migrations/20261215_70_live29_delete_test_accounts.sql
--   Expect: NOTICE  live29 delete: DRY RUN — N of 6 found … rehearsal: OK
--   If the plan shows ABORT or the rehearsal fails: STOP, send the output.
-- STEP 3 — APPLY (typed confirmation + the number found in step 2):
--     docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
--       -v confirm=DELETE-6-TEST-ACCOUNTS-LIVE29 -v expected=<N> \
--       < supabase/migrations/20261215_70_live29_delete_test_accounts.sql
--   Expect: NOTICE  live29 delete: APPLIED — N deleted …  then
--           NOTICE  live29_delete verify: OK …  and a final row with `t`.
-- STEP 4 — CHECK: run step 2 again → «0 of 6 found», nothing to do.
--   The read-only duplicate-phones report (LIVE-29-01, for the owner):
--     docker exec -i supabase-db psql -U supabase_admin -d postgres \
--       < supabase/migrations/20261208_51_duplicate_phones_report.sql
-- Safe to re-run: once the six are gone it finds nothing and changes nothing.
-- ════════════════════════════════════════════════════════════════════════════

\if :{?confirm}
\else
  \set confirm ''
\endif
\if :{?expected}
\else
  \set expected ''
\endif

begin;
set local lock_timeout = '10s';
set local statement_timeout = '10min';
select set_config('nzamy.live29_confirm', :'confirm', true) as confirm_set,
       set_config('nzamy.live29_expected', :'expected', true) as expected_set;

create temp table _l29_targets (email text primary key) on commit drop;
insert into _l29_targets (email) values
  ('lawyer1@nezamy.sa'), ('lawyer3@nezamy.sa'), ('lawyer5@nezamy.sa'),
  ('lawyer6@nezamy.sa'), ('lawyer-solo@nezamy.sa'), ('firm-owner@nezamy.sa');

create temp table _l29_users (
  email text primary key, user_id uuid, user_type text,
  is_staff boolean, is_test boolean, owns_entity boolean, outcome text
) on commit drop;

create temp table _l29_plan (
  ord      serial primary key,
  depth    int,
  action   text,          -- cascade | set_null | delete | detach | ABORT
  rel      regclass,
  con      text,
  cols     text[],        -- the referencing columns
  pcols    text[],        -- the referenced columns
  parent_q text,          -- the parent rows (SQL)
  q        text,          -- these rows (SQL)
  n        bigint,
  note     text,
  filt     text           -- detach only: extra predicate on alias u (rows shared with a kept account)
) on commit drop;

create temp table _l29_counts (rel regclass primary key, before_n bigint, after_n bigint) on commit drop;

-- ── helpers (session-only) ──────────────────────────────────────────────────
create or replace function pg_temp.l29_name(r regclass) returns text language sql stable as $f$
  select pg_catalog.format('%I.%I', n.nspname, c.relname)
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where c.oid = r
$f$;

create or replace function pg_temp.l29_protected(r regclass) returns boolean language sql stable as $f$
  select n.nspname = 'storage'
      or (c.relname ~ '(payment|receipt|invoice|tax|zatca|refund|credit_note|escrow|ledger|transaction|audit)'
          and c.relname not in ('payment_methods', 'points_ledger'))
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where c.oid = r
$f$;

-- removals must stay inside the step-1 backup
create or replace function pg_temp.l29_in_backup(r regclass) returns boolean language sql stable as $f$
  select n.nspname in ('auth', 'public', 'academy', 'storage')
      or (n.nspname = 'library' and c.relname in ('smart_folders', 'smart_folder_items'))
    from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace where c.oid = r
$f$;

create or replace function pg_temp.l29_cols(r regclass, k int2[]) returns text[] language sql stable as $f$
  select pg_catalog.array_agg(a.attname::text order by x.ord)
    from pg_catalog.unnest(k) with ordinality as x(attnum, ord)
    join pg_catalog.pg_attribute a on a.attrelid = r and a.attnum = x.attnum
$f$;

create or replace function pg_temp.l29_list(alias text, cols text[]) returns text language sql immutable as $f$
  select pg_catalog.string_agg(pg_catalog.format('%s.%I', alias, c), ', ' order by o)
    from pg_catalog.unnest(cols) with ordinality as u(c, o)
$f$;

-- The walk: every FK into p_rel, for the rows p_q selects.
create or replace function pg_temp.l29_walk(p_rel regclass, p_q text, p_depth int) returns void
language plpgsql as $f$
declare
  c        record;
  v_cols   text[];
  v_pcols  text[];
  v_q      text;
  v_n      bigint;
  v_nn     boolean;
  v_prot   boolean;
  v_action text;
  v_note   text;
  v_shared bigint;
  v_spred  text;          -- "also points at a kept account", as a predicate on alias %1$s
  o        record;
  a        text := 'c' || p_depth;
  b        text := 'p' || p_depth;
begin
  if p_depth > 8 then
    insert into _l29_plan (depth, action, rel, q, n, note)
      values (p_depth, 'ABORT', p_rel, p_q, null, 'the chain of references is deeper than 8 — check by hand');
    return;
  end if;
  for c in
    select con.oid, con.conname::text as conname, con.conrelid::regclass as child, con.confdeltype, con.conkey, con.confkey
      from pg_catalog.pg_constraint con
     where con.contype = 'f' and con.confrelid = p_rel
     order by con.conrelid::regclass::text, con.conname
  loop
    v_cols  := pg_temp.l29_cols(c.child, c.conkey);
    v_pcols := pg_temp.l29_cols(p_rel, c.confkey);
    v_q := pg_catalog.format('select %1$s.* from %2$s %1$s where (%3$s) in (select %4$s from (%5$s) %6$s)',
                             a, pg_temp.l29_name(c.child), pg_temp.l29_list(a, v_cols), pg_temp.l29_list(b, v_pcols), p_q, b);
    execute pg_catalog.format('select count(*) from (%s) z', v_q) into v_n;
    if v_n = 0 then
      continue;
    end if;
    v_nn := exists (select 1 from pg_catalog.pg_attribute at
                     where at.attrelid = c.child and at.attnum = any (c.conkey) and at.attnotnull);
    v_prot := pg_temp.l29_protected(c.child);
    v_note := null;

    -- rows that ALSO point at an account that is not one of the six
    v_shared := 0;
    v_spred := null;
    for o in
      select con2.conkey
        from pg_catalog.pg_constraint con2
       where con2.contype = 'f' and con2.conrelid = c.child and con2.oid <> c.oid
         and con2.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
         and pg_catalog.array_length(con2.conkey, 1) = 1
    loop
      execute pg_catalog.format('select count(*) from (%s) z where z.%I is not null and z.%I <> all (select u.user_id from _l29_users u where u.user_id is not null)',
                                v_q, (pg_temp.l29_cols(c.child, o.conkey))[1], (pg_temp.l29_cols(c.child, o.conkey))[1])
        into v_n;
      v_shared := v_shared + v_n;
      -- the same test as a predicate on alias %1$s (the cascade branch uses it)
      v_spred := coalesce(v_spred || ' or ', '')
        || pg_catalog.format('(%%1$s.%1$I is not null and %%1$s.%1$I <> all (select u.user_id from _l29_users u where u.user_id is not null))',
                             (pg_temp.l29_cols(c.child, o.conkey))[1]);
    end loop;
    execute pg_catalog.format('select count(*) from (%s) z', v_q) into v_n;

    if c.confdeltype in ('n', 'd') then
      v_action := case when v_nn and c.confdeltype = 'n' then 'ABORT' else 'set_null' end;
      if v_action = 'ABORT' then v_note := 'ON DELETE SET NULL on a NOT NULL column'; end if;
    elsif v_prot then
      if v_nn then
        v_action := 'ABORT';
        v_note := 'a protected row would be removed and its reference is NOT NULL — it cannot be detached';
      else
        v_action := 'detach';
        v_note := 'protected: kept, its reference set to NULL';
      end if;
    elsif c.confdeltype = 'c' then
      -- l20 fixer (review M-1): a row that also points at a kept account is
      -- never taken by the cascade. Nullable reference → those rows are
      -- detached first (kept, the reference set to NULL) and only the rest
      -- cascade; NOT NULL → the run aborts, as the no-action branch does.
      v_action := 'cascade';
      if v_shared > 0 then
        if v_nn then
          v_action := 'ABORT';
          v_note := pg_catalog.format('%s rows also point at a kept account and the reference is NOT NULL — the cascade would delete them', v_shared);
        else
          insert into _l29_plan (depth, action, rel, con, cols, pcols, parent_q, q, n, note, filt)
            values (p_depth, 'detach', c.child, c.conname, v_cols, v_pcols, p_q,
                    v_q || ' and (' || pg_catalog.format(v_spred, a) || ')', v_shared,
                    pg_catalog.format('%s rows also point at a kept account: kept, the reference set to NULL (not cascaded)', v_shared),
                    pg_catalog.format(v_spred, 'u'));
          v_q := v_q || ' and not (' || pg_catalog.format(v_spred, a) || ')';
          execute pg_catalog.format('select count(*) from (%s) z', v_q) into v_n;
          if v_n = 0 then
            continue;
          end if;
        end if;
      end if;
    else -- 'a' no action / 'r' restrict
      if v_shared > 0 then
        if v_nn then
          v_action := 'ABORT';
          v_note := pg_catalog.format('%s rows also point at a kept account and the reference is NOT NULL', v_shared);
        else
          v_action := 'detach';
          v_note := pg_catalog.format('%s rows also point at a kept account: kept, the reference set to NULL', v_shared);
        end if;
      else
        v_action := 'delete';
      end if;
    end if;

    if v_action in ('cascade', 'delete') and not pg_temp.l29_in_backup(c.child) then
      v_action := 'ABORT';
      v_note := 'rows would be removed outside the step-1 backup';
    end if;

    insert into _l29_plan (depth, action, rel, con, cols, pcols, parent_q, q, n, note)
      values (p_depth, v_action, c.child, c.conname, v_cols, v_pcols, p_q, v_q, v_n, v_note);

    if v_action in ('cascade', 'delete') then
      perform pg_temp.l29_walk(c.child, v_q, p_depth + 1);
    end if;
  end loop;
end
$f$;

-- The delete itself (the rehearsal runs it too, then rolls it back).
create or replace function pg_temp.l29_apply() returns int
language plpgsql as $f$
declare
  p     record;
  r     record;
  u     record;
  v_n   bigint;
  v_del int := 0;
begin
  -- every protected table, counted before
  delete from _l29_counts;
  for r in
    select c.oid::regclass as rel
      from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
     where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname !~ '^pg_'
       and pg_temp.l29_protected(c.oid::regclass)
  loop
    execute pg_catalog.format('select count(*) from %s', pg_temp.l29_name(r.rel)) into v_n;
    insert into _l29_counts (rel, before_n) values (r.rel, v_n);
  end loop;

  -- 1. detach (protected / shared rows stay)
  for p in select * from _l29_plan where action = 'detach' order by ord loop
    execute pg_catalog.format('update %s u set %s where (%s) in (select %s from (%s) pp)%s',
      pg_temp.l29_name(p.rel),
      (select pg_catalog.string_agg(pg_catalog.format('%I = null', x), ', ') from pg_catalog.unnest(p.cols) x),
      pg_temp.l29_list('u', p.cols), pg_temp.l29_list('pp', p.pcols), p.parent_q,
      coalesce(' and (' || p.filt || ')', ''));
  end loop;

  -- 2. the blocking test rows, deepest first
  for p in select * from _l29_plan where action = 'delete' order by depth desc, ord desc loop
    execute pg_catalog.format('delete from %s d where (%s) in (select %s from (%s) pp)',
      pg_temp.l29_name(p.rel), pg_temp.l29_list('d', p.cols), pg_temp.l29_list('pp', p.pcols), p.parent_q);
  end loop;

  -- 2b. the entities the six own (every other member is one of the six —
  -- checked above) go first, as the cascade would take them with their
  -- owner: their member rows cascade and their records' firm reference is
  -- cleared (ON DELETE SET NULL; the walk listed those children). Without
  -- this, the keep-rules trigger moves a member's firm rows to the owner
  -- inside this transaction, and the owner's own delete then trips over the
  -- firm reference of those freshly moved rows (found by the Docker run on
  -- the real 20261026_70 trigger).
  for r in
    select * from (values ('firm_profiles'), ('business_profiles'), ('government_profiles'), ('ngo_profiles')) s(ent)
  loop
    if to_regclass('public.' || r.ent) is not null then
      execute pg_catalog.format('delete from public.%I e where e.owner_user_id in (select u.user_id from _l29_users u where u.user_id is not null)', r.ent);
    end if;
  end loop;

  -- 3. the accounts: members before owners (the entity-owner rule)
  for u in select * from _l29_users where user_id is not null order by owns_entity, email loop
    delete from auth.users where id = u.user_id;
    get diagnostics v_n = row_count;
    v_del := v_del + v_n::int;
  end loop;

  -- 4. no protected row was removed
  for r in select * from _l29_counts loop
    execute pg_catalog.format('select count(*) from %s', pg_temp.l29_name(r.rel)) into v_n;
    update _l29_counts set after_n = v_n where rel = r.rel;
    if v_n < r.before_n then
      raise exception 'live29 delete: protected table % lost % row(s) — rolled back, nothing changed',
        pg_temp.l29_name(r.rel), r.before_n - v_n;
    end if;
  end loop;

  if exists (select 1 from auth.users au join _l29_users t on t.user_id = au.id) then
    raise exception 'live29 delete: an account survived the delete — rolled back, nothing changed';
  end if;
  return v_del;
end
$f$;

-- ── the six, as they stand ──────────────────────────────────────────────────
insert into _l29_users (email, user_id, user_type, is_staff, is_test, owns_entity, outcome)
select t.email, u.id, p.user_type,
       coalesce(p.user_type = 'admin', false)
         or (u.id is not null and to_regclass('public.platform_staff') is not null
             and exists (select 1 from public.platform_staff ps where ps.user_id = u.id))
         or coalesce((pg_catalog.to_jsonb(u) ->> 'is_super_admin')::boolean, false),
       (u.id is not null and to_regclass('public.test_accounts') is not null
          and exists (select 1 from public.test_accounts ta where ta.user_id = u.id))
         or coalesce((pg_catalog.to_jsonb(p) ->> 'is_demo')::boolean, false),
       false,
       case when u.id is null then 'not found' else 'found' end
  from _l29_targets t
  left join auth.users u on pg_catalog.lower(u.email) = t.email
  left join public.profiles p on p.id = u.id;

do $main$
declare
  v_confirm  text := coalesce(current_setting('nzamy.live29_confirm', true), '');
  v_expected text := coalesce(current_setting('nzamy.live29_expected', true), '');
  v_found    int;
  v_ids      uuid[];
  v_bad      text;
  spec       record;
  r          record;
  v_msg      text;
  v_del      int;
begin
  -- the list itself
  if (select count(*) from _l29_targets) <> 6
     or exists (select 1 from _l29_targets where email = 'admin@nezamy.sa' or email !~ '^[a-z0-9-]+@nezamy\.sa$') then
    raise exception 'live29 delete: the list must be exactly the six addresses, never admin@nezamy.sa';
  end if;

  select count(*), pg_catalog.array_agg(user_id) filter (where user_id is not null)
    into v_found, v_ids from _l29_users where user_id is not null;

  -- staff / not a test account: refused, nothing changed
  select pg_catalog.string_agg(email, ', ') into v_bad from _l29_users where user_id is not null and is_staff;
  if v_bad is not null then
    raise exception 'live29 delete: REFUSED — staff account(s) in the list: % — nothing changed', v_bad;
  end if;
  select pg_catalog.string_agg(email, ', ') into v_bad from _l29_users where user_id is not null and not is_test;
  if v_bad is not null then
    raise exception 'live29 delete: REFUSED — not registered as a test account (test_accounts / is_demo): % — nothing changed', v_bad;
  end if;

  -- entities with a member outside the six (the 20261026_70 owner rule)
  for spec in
    select * from (values
      ('firm_profiles', 'firm_members', 'firm_id'),
      ('business_profiles', 'business_members', 'business_id'),
      ('government_profiles', 'government_members', 'gov_id'),
      ('ngo_profiles', 'ngo_members', 'ngo_id')
    ) s(ent, mem, fk)
  loop
    if to_regclass('public.' || spec.ent) is null or to_regclass('public.' || spec.mem) is null then
      continue;
    end if;
    execute pg_catalog.format(
      'update _l29_users t set owns_entity = true
        where t.user_id is not null and exists (select 1 from public.%1$I e where e.owner_user_id = t.user_id)', spec.ent);
    execute pg_catalog.format(
      'select pg_catalog.string_agg(pg_catalog.format(''%%s (member %%s, type %%s)'', t.email, ''…'' || pg_catalog.right(m.user_id::text, 4), coalesce(pr.user_type, ''?'')), ''; '')
         from public.%1$I e
         join _l29_users t on t.user_id = e.owner_user_id
         join public.%2$I m on m.%3$I = e.id
         left join public.profiles pr on pr.id = m.user_id
        where m.user_id <> e.owner_user_id and m.status <> ''removed''
          and m.user_id <> all ($1)', spec.ent, spec.mem, spec.fk)
      into v_bad using coalesce(v_ids, '{}'::uuid[]);
    if v_bad is not null then
      raise exception 'live29 delete: REFUSED — % has a member who is not one of the six: % — nothing changed', spec.ent, v_bad;
    end if;
  end loop;

  raise notice 'live29 delete: % of 6 found: %', v_found,
    coalesce((select pg_catalog.string_agg(email || ' = ' || user_id::text, '; ' order by email) from _l29_users where user_id is not null), '—');

  if v_found = 0 then
    raise notice 'live29 delete: nothing to do — none of the six exists (already deleted). Nothing changed.';
    return;
  end if;

  -- the plan
  perform pg_temp.l29_walk('auth.users'::regclass,
    pg_catalog.format('select t.* from auth.users t where t.id = any (%L::uuid[])', v_ids::text), 1);

  for r in select * from _l29_plan order by ord loop
    raise notice 'live29 plan: %  %  % rows  (via %)%', pg_catalog.rpad(r.action, 8), pg_temp.l29_name(r.rel), r.n,
      coalesce(r.con, '-'), coalesce(' — ' || r.note, '');
  end loop;

  if v_confirm = '' then
    -- the rehearsal: the whole delete, then rolled back
    begin
      v_del := pg_temp.l29_apply();
      raise exception using errcode = 'P0001', message = 'L29_REHEARSAL_OK';
    exception when others then
      get stacked diagnostics v_msg = message_text;
      if v_msg = 'L29_REHEARSAL_OK' then
        v_msg := 'OK — the delete would succeed';
      else
        v_msg := 'WOULD FAIL — ' || v_msg;
      end if;
    end;
    raise notice 'live29 delete: DRY RUN — % of 6 found, % plan rows (% ABORT) — rehearsal: % — nothing changed. To apply: -v confirm=DELETE-6-TEST-ACCOUNTS-LIVE29 -v expected=%',
      v_found, (select count(*) from _l29_plan), (select count(*) from _l29_plan where action = 'ABORT'), v_msg, v_found;
    return;
  end if;

  -- apply
  if v_confirm <> 'DELETE-6-TEST-ACCOUNTS-LIVE29' then
    raise exception 'live29 delete: the confirm text is not exact — nothing changed';
  end if;
  if v_expected !~ '^[0-9]+$' or v_expected::int <> v_found then
    raise exception 'live29 delete: found % account(s), expected «%» — nothing changed (run the dry run again)', v_found, v_expected;
  end if;
  if exists (select 1 from _l29_plan where action = 'ABORT') then
    raise exception 'live29 delete: the plan has ABORT rows (see above) — nothing changed';
  end if;

  v_del := pg_temp.l29_apply();
  update _l29_users set outcome = 'deleted' where user_id is not null;
  raise notice 'live29 delete: APPLIED — % account(s) deleted, % row(s) detached, % row(s) deleted first; protected tables unchanged in count. Commit follows.',
    v_del,
    coalesce((select sum(n) from _l29_plan where action = 'detach'), 0),
    coalesce((select sum(n) from _l29_plan where action = 'delete'), 0);
end
$main$;

select email, coalesce(user_type, '—') as user_type, user_id, is_test as test_account, owns_entity, outcome
  from _l29_users order by email;

select ord, depth, action, pg_temp.l29_name(rel) as "table", con as via, n as rows, coalesce(note, '') as note
  from _l29_plan order by ord;

-- ── verify (runs every time; the dry run passes it too) ─────────────────────
do $verify$
begin
  if coalesce(current_setting('nzamy.live29_confirm', true), '') <> ''
     and not exists (select 1 from auth.users where pg_catalog.lower(email) = 'admin@nezamy.sa') then
    raise exception 'live29_delete verify: FAILED — admin@nezamy.sa is missing';
  end if;
  if coalesce(current_setting('nzamy.live29_confirm', true), '') <> ''
     and exists (select 1 from auth.users u join _l29_targets t on pg_catalog.lower(u.email) = t.email) then
    raise exception 'live29_delete verify: FAILED — one of the six is still there';
  end if;
  raise notice 'live29_delete verify: OK — %',
    case when coalesce(current_setting('nzamy.live29_confirm', true), '') = '' then 'dry run, nothing changed'
         else 'the six are gone, admin@nezamy.sa untouched' end;
end
$verify$;

commit;

select 'live29 delete six test accounts (20261215_70)' as migration, true;
