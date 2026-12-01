-- l21 regs — 20261220_75 (library delivery 30-Nov §2.3).
-- Inputs: the library chain, prelude_l21_regulation_sections_fixture.sql, then 20261220_75 TWICE.
-- Negative control: run without 20261220_75 → fails at T1 (column link_basis does not exist).
\set ON_ERROR_STOP on

do $t1$
begin
  if exists (
    (select id, article_id, system_article_number, ref, reg_num, sort_key, md5(text), status, is_secondary_display from library.article_regulations
      where id in ('00000000-0000-4000-8000-000000000751', '00000000-0000-4000-8000-000000000752'))
    except
    (select id, article_id, system_article_number, ref, reg_num, sort_key, text_md5, status, is_secondary_display from public.l21_regs_snapshot)
  ) or (select count(*) from library.article_regulations) <> (select count(*) from public.l21_regs_snapshot) then
    raise exception 'T1 FAIL: existing rows changed';
  end if;
  if exists (select 1 from library.article_regulations where link_basis is not null or implements_article is not null) then
    raise exception 'T1 FAIL: existing rows got a link_basis / implements_article';
  end if;
  raise notice 'T1 PASS: the existing rows are unchanged, with NULL in both new columns';
end
$t1$;

do $t2$
begin
  insert into library.article_regulations (id, article_id, law_slug, system_article_number, ref, reg_num, sort_key, text, status)
  values ('00000000-0000-4000-8000-000000000753', null, 'l21-regs-law', null, 'آلية اختبارية', '1', 'b-00001', 'بند عام', 'active');
  raise notice 'T2 PASS: a «لائحة عامة» row (article_id NULL) is accepted';
end
$t2$;

do $t3$
begin
  begin
    insert into library.article_regulations (id, article_id, law_slug, system_article_number, ref, text)
    values ('00000000-0000-4000-8000-000000000754', null, 'l21-regs-law', '3', 'آلية اختبارية', 'بند');
    raise exception 'T3 FAIL: a general row with a system_article_number was accepted';
  exception when check_violation then
    raise notice 'T3 PASS: a general row cannot name a system article';
  end;
end
$t3$;

do $t4$
begin
  begin
    insert into library.article_regulations (id, article_id, law_slug, system_article_number, ref, text, link_basis)
    values ('00000000-0000-4000-8000-000000000755', 'l21-regs-law__art-1', 'l21-regs-law', '1', 'ل', 'بند', 'guessed');
    raise exception 'T4 FAIL: link_basis «guessed» was accepted';
  exception when check_violation then
    raise notice 'T4 PASS: link_basis outside the three values is refused';
  end;
  begin
    insert into library.article_regulations (id, article_id, law_slug, system_article_number, ref, text, implements_article)
    values ('00000000-0000-4000-8000-000000000756', 'l21-regs-law__art-1', 'l21-regs-law', '1', 'ل', 'بند', '');
    raise exception 'T4 FAIL: an empty implements_article was accepted';
  exception when check_violation then
    raise notice 'T4 PASS: an empty implements_article is refused';
  end;
  insert into library.article_regulations (id, article_id, law_slug, system_article_number, ref, text, link_basis, implements_article)
  values ('00000000-0000-4000-8000-000000000757', 'l21-regs-law__art-2', 'l21-regs-law', '2', 'ل', 'بند', 'explicit_numbering', '2');
  raise notice 'T4 PASS: a valid link_basis + implements_article row is accepted';
end
$t4$;

do $t5$
begin
  if (select count(*) from library.article_regulations where law_slug = 'l21-regs-law' and article_id is null) <> 1 then
    raise exception 'T5 FAIL: the general read does not return the one general row';
  end if;
  -- The article embed (article_id = …) never returns a general row.
  if exists (select 1 from library.article_regulations where article_id = any (array['l21-regs-law__art-1', 'l21-regs-law__art-2']) and ref = 'آلية اختبارية') then
    raise exception 'T5 FAIL: a general row reached an article';
  end if;
  if has_any_column_privilege('anon', 'library.article_regulations', 'SELECT')
     or has_any_column_privilege('authenticated', 'library.article_regulations', 'SELECT') then
    raise exception 'T5 FAIL: article_regulations readable by an API role';
  end if;
  -- Deleting the law still cascades to its general rows.
  delete from library.laws where slug = 'l21-regs-law';
  if exists (select 1 from library.article_regulations where law_slug = 'l21-regs-law') then
    raise exception 'T5 FAIL: general rows outlived their law';
  end if;
  raise notice 'T5 PASS: general rows read by law only, never by an article; server-only; cascade with the law';
end
$t5$;
