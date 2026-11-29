-- prelude_seo2_author_unify_fixture.sql — rows for seo2_author_unify.test.sql,
-- inserted before 20261211_10 runs. Slugs w-* are his (every spelling the
-- migration must unify); o-* are rows it must leave alone.
insert into public.articles (slug, title, body, status, author_name, author_credentials, author_url, reviewer, date_modified, updated_at)
select v.slug, 'عنوان ' || v.slug, 'نص ' || v.slug, 'published', v.author_name, v.author_credentials, v.author_url,
       'فريق [نظامي (nezamy.sa)](https://nezamy.sa) القانوني', date '2026-01-02', timestamptz '2026-01-03 00:00:00+00'
  from (values
    ('w-main',      'أ.د/ أشرف عبدالرازق إبراهيم ويح',  'أستاذ دكتور بكلية الحقوق، محامي بدرجة نقض لما يفوق 20 سنة', 'https://nezamy.sa/team/ashraf-abdelrazek'),
    ('w-licence',   'أ.د/ أشرف عبدالرازق إبراهيم ويح',  'محامٍ مرخص ومستشار قانوني', null),
    ('w-typo',      'أ.د/ أشرف عبدالرازق إبراهيم ويدح', null, null),
    ('w-spaces',    '  أ.د/   أشرف  عبدالرازق إبراهيم   ويح ', null, null),
    ('w-dot',       'أ.د. أشرف ويح', null, null),
    ('w-short',     'أشرف ويح', 'محامٍ مرخص', null),
    ('w-prof',      'الأستاذ الدكتور / أشرف ويح', null, null),
    ('w-latin',     'Ashraf Wih', null, null),
    ('w-done',      'أ.د. أشرف ويح', 'محامٍ مصري بدرجة نقض وأستاذ جامعي', 'https://nezamy.sa/team/ashraf-weeh'),
    ('o-other',     'د. سارة القحطاني', 'محامية', 'https://nezamy.sa/team/sara'),
    ('o-team',      'فريق نظامي القانوني', null, null),
    ('o-null',      null, null, null),
    ('o-blank',     '', null, null),
    ('o-ashraf-other', 'أشرف محمود', 'كاتب', null),
    ('o-weeh-word', 'محمد ويحيى', null, null)
  ) as v(slug, author_name, author_credentials, author_url);

-- The updated_at trigger (if any) must not have touched the fixture's date.
update public.articles set updated_at = timestamptz '2026-01-03 00:00:00+00';
