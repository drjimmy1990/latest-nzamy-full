-- =============================================================================
-- Migration: 20261231_20_outreach_filter_stop.sql   (verify id: outreach_filter_stop)
-- =============================================================================
-- PURPOSE (owner package of 7 Dec 2026, section ٢-٤-٤): the «جهات الاتصال»
-- filters gain what the «الردود والمتابعة» tab already has.
--
--   1. replied = 'stop' — contacts who replied «إيقاف العرض». They are opted
--      out, so the page sends includeOptedOut with it in the LIST view.
--   2. optedOutOnly = true — only the opted-out (by reply or by hand). The page
--      sends it together with includeOptedOut.
--
-- public.outreach_search is re-created from its 20261230_10 body (identical to
-- prod's prosrc, read-only check 2026-12-08). The only changes: the v_only
-- variable, one AND, 'stop' in the reply-kind list, and the comment.
--
-- SAFETY: the pick (contacts/pick → parsePick) drops includeOptedOut and KEEPS
-- optedOutOnly, so a pick never returns an opted-out contact, and a pick under
-- «هم فقط» matches no row at all: the new AND is separate from
-- «(v_opted or opted_out_at is null)». Dropping optedOutOnly in the pick would
-- instead pick everyone who is not opted out.
--
-- CREATE OR REPLACE keeps the owner, the grants (service role only) and the
-- signature. Idempotent; safe to run twice.
--
-- ORDER: after 20261230_10. Run BEFORE deploying the code that sends the new
-- keys (the old body ignores them, so the old code is unaffected by this SQL).
--
-- ROLLBACK: re-run section 3.2 of 20261230_10 (outreach_search + its comment).
--
-- Docker: supabase/tests/rls/outreach_filter_stop.test.sql
-- =============================================================================

create or replace function public.outreach_search(p jsonb, p_limit integer, p_offset integer, p_random boolean)
returns table (
  id uuid, phone_e164 text, full_name text, is_lawyer boolean, is_firm boolean,
  city text, city_raw text, region text, office_name text, office_city text, district text,
  licence_no text, licence_status text, licence_expiry text, membership text, verification text,
  entity_type text, email text, sources text[], extra jsonb, import_count integer,
  first_imported_at timestamptz, last_imported_at timestamptz, opted_out_at timestamptz,
  opt_out_source text, opt_out_note text, send_count integer, last_sent_at timestamptz,
  last_template text, last_status text, templates_sent text[], reply_count integer,
  last_reply_at timestamptz, last_reply_kind text, zernio_conversation_id text,
  created_at timestamptz, updated_at timestamptz, registered boolean, total bigint
)
language plpgsql
set search_path = public, pg_temp
as $fn$
#variable_conflict use_column
declare
  f            jsonb := case when jsonb_typeof(p) = 'object' then p else '{}'::jsonb end;
  v_limit      integer := least(greatest(coalesce(p_limit, 50), 1), 1000);
  v_offset     integer := greatest(coalesce(p_offset, 0), 0);
  v_q          text := nullif(btrim(translate(coalesce(f ->> 'q', ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789')), '');
  v_like       text;
  v_digits     text;
  v_regions    text[];
  v_cities     text[];
  v_membership text[];
  v_verif      text[];
  v_sources    text[];
  v_kind       text := f ->> 'kind';
  v_sent       text := f ->> 'sent';
  v_min        integer;
  v_max        integer;
  v_before     timestamptz;
  v_after      timestamptz;
  v_template   text := nullif(btrim(coalesce(f ->> 'template', '')), '');
  -- review C1: no mode means not_sent (the page's default); only an exact 'sent' means sent
  v_tmode      text := coalesce(f ->> 'templateMode', 'not_sent');
  v_replied    text := f ->> 'replied';
  v_registered text := f ->> 'registered';
  v_opted      boolean := (f -> 'includeOptedOut') = 'true'::jsonb;
  -- 20261231_20: only the opted-out. Its own AND below, never inside the clause above:
  -- without includeOptedOut (the pick always drops it) the two cancel to no row.
  -- coalesce: an absent key compares to NULL, and «not NULL» would drop every row
  v_only       boolean := coalesce((f -> 'optedOutOnly') = 'true'::jsonb, false);
  v_order      text := coalesce(f ->> 'order', 'created_desc');
begin
  if v_q is not null then
    v_q := left(v_q, 100);
    v_like := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    v_digits := regexp_replace(regexp_replace(v_q, '[^0-9]', '', 'g'), '^(00966|966|0)', '');
    if length(v_digits) < 3 then v_digits := null; end if;
  end if;

  if jsonb_typeof(f -> 'regions') = 'array' then v_regions := array(select jsonb_array_elements_text(f -> 'regions')); end if;
  if jsonb_typeof(f -> 'cities') = 'array' then v_cities := array(select jsonb_array_elements_text(f -> 'cities')); end if;
  if jsonb_typeof(f -> 'membership') = 'array' then v_membership := array(select jsonb_array_elements_text(f -> 'membership')); end if;
  if jsonb_typeof(f -> 'verification') = 'array' then v_verif := array(select jsonb_array_elements_text(f -> 'verification')); end if;
  if jsonb_typeof(f -> 'sources') = 'array' then v_sources := array(select jsonb_array_elements_text(f -> 'sources')); end if;
  -- an empty list is no filter
  if cardinality(v_regions) = 0 then v_regions := null; end if;
  if cardinality(v_cities) = 0 then v_cities := null; end if;
  if cardinality(v_membership) = 0 then v_membership := null; end if;
  if cardinality(v_verif) = 0 then v_verif := null; end if;
  if cardinality(v_sources) = 0 then v_sources := null; end if;

  if jsonb_typeof(f -> 'sentCountMin') = 'number' then v_min := floor((f ->> 'sentCountMin')::numeric)::integer; end if;
  if jsonb_typeof(f -> 'sentCountMax') = 'number' then v_max := floor((f ->> 'sentCountMax')::numeric)::integer; end if;

  -- YYYY-MM-DD, read on the Riyadh calendar (ruling A-4)
  begin
    if f ->> 'lastSentBefore' ~ '^\d{4}-\d{2}-\d{2}$' then
      v_before := ((f ->> 'lastSentBefore')::date)::timestamp at time zone 'Asia/Riyadh';
    end if;
    if f ->> 'lastSentAfter' ~ '^\d{4}-\d{2}-\d{2}$' then
      v_after := ((f ->> 'lastSentAfter')::date)::timestamp at time zone 'Asia/Riyadh';
    end if;
  exception when others then
    v_before := null;
    v_after := null;
  end;

  return query
  select c.id, c.phone_e164, c.full_name, c.is_lawyer, c.is_firm,
         c.city, c.city_raw, c.region, c.office_name, c.office_city, c.district,
         c.licence_no, c.licence_status, c.licence_expiry, c.membership, c.verification,
         c.entity_type, c.email, c.sources, c.extra, c.import_count,
         c.first_imported_at, c.last_imported_at, c.opted_out_at,
         c.opt_out_source, c.opt_out_note, c.send_count, c.last_sent_at,
         c.last_template, c.last_status, c.templates_sent, c.reply_count,
         c.last_reply_at, c.last_reply_kind, c.zernio_conversation_id,
         c.created_at, c.updated_at,
         exists (select 1 from public.profiles pr where pr.phone = c.phone_e164) as registered,
         count(*) over () as total
    from public.outreach_contacts c
   where (v_opted or c.opted_out_at is null)
     and (not v_only or c.opted_out_at is not null)
     and (v_q is null
          or c.full_name ilike v_like escape '\'
          or c.office_name ilike v_like escape '\'
          or c.licence_no ilike v_like escape '\'
          or c.email ilike v_like escape '\'
          or c.city ilike v_like escape '\'
          or (v_digits is not null and c.phone_e164 like '%' || v_digits || '%'))
     and (v_regions is null or c.region = any (v_regions))
     and (v_cities is null or c.city = any (v_cities))
     and (v_kind is distinct from 'lawyer' or c.is_lawyer)
     and (v_kind is distinct from 'firm' or c.is_firm)
     and (v_membership is null or c.membership = any (v_membership))
     and (v_verif is null or c.verification = any (v_verif))
     and (v_sources is null or c.sources && v_sources)
     and (v_sent is distinct from 'never' or c.send_count = 0)
     and (v_sent is distinct from 'ever' or c.send_count > 0)
     and (v_min is null or c.send_count >= v_min)
     and (v_max is null or c.send_count <= v_max)
     and (v_before is null or c.last_sent_at < v_before)
     and (v_after is null or c.last_sent_at >= v_after)
     and (v_template is null
          or (v_tmode = 'sent' and c.templates_sent @> array[v_template])
          or (v_tmode is distinct from 'sent' and not (c.templates_sent @> array[v_template])))
     and (v_replied is distinct from 'none' or c.reply_count = 0)
     and (v_replied is distinct from 'any_reply' or c.reply_count > 0)
     and (v_replied is null or v_replied not in ('stop', 'video_brochure', 'call_request', 'text')
          or exists (select 1 from public.outreach_replies r where r.contact_id = c.id and r.kind = v_replied))
     and (v_registered is distinct from 'yes' or exists (select 1 from public.profiles pr where pr.phone = c.phone_e164))
     and (v_registered is distinct from 'no' or not exists (select 1 from public.profiles pr where pr.phone = c.phone_e164))
   order by case when coalesce(p_random, false) then random() end,
            case when v_order = 'name' then c.full_name end asc nulls last,
            case when v_order = 'last_sent_desc' then c.last_sent_at end desc nulls last,
            c.created_at desc,
            c.id
   limit v_limit offset v_offset;
end
$fn$;

comment on function public.outreach_search(jsonb, integer, integer, boolean) is
  'Outreach (20261230_10, 20261231_20): THE contact filter (src/lib/outreach/filters.ts OutreachFilters) for the list and the pick. Opted-out contacts only with includeOptedOut; optedOutOnly keeps only them; replied may be stop. Service role only.';

