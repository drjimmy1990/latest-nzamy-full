-- l21 regs (library §2.3): rows that exist BEFORE 20261220_75 — the migration must leave them as they are.
insert into library.laws (slug, title, type) values ('l21-regs-law', 'نظام اختباري', 'نظام') on conflict do nothing;
insert into library.articles (id, law_slug, number, text) values
  ('l21-regs-law__art-1', 'l21-regs-law', '1', 'متن المادة الأولى'),
  ('l21-regs-law__art-2', 'l21-regs-law', '2', 'متن المادة الثانية')
on conflict do nothing;
insert into library.article_regulations (id, article_id, law_slug, system_article_number, ref, reg_num, sort_key, text, status)
values ('00000000-0000-4000-8000-000000000751', 'l21-regs-law__art-1', 'l21-regs-law', '1', 'لائحة اختبارية', '1', 'a-00001', 'بند قديم', 'active'),
       ('00000000-0000-4000-8000-000000000752', 'l21-regs-law__art-2', 'l21-regs-law', '2', 'لائحة اختبارية', '2', 'a-00002', 'بند قديم ثانٍ', 'active')
on conflict do nothing;
create table if not exists public.l21_regs_snapshot as
select id, article_id, system_article_number, ref, reg_num, sort_key, md5(text) as text_md5, status, is_secondary_display
  from library.article_regulations;
