-- =============================================================================
-- Migration: 20261220_61_journal_load_2026_11.sql
-- =============================================================================
-- PURPOSE (batch l21-journal; library/journal delivery of 30 Nov §1.2)
--   Loads the November 2026 issue of «المجلة التشريعية» — the 12 news
--   items the owner approved as the lawyer on 11-29 — as DRAFTS, with their
--   pictures, library links and sections, and the issue row (draft) with its
--   cover, banner and share card. Nothing is published by this file: an admin
--   approves each item in /dashboard/admin/journal, presses «بناء العدد» for
--   November, approves the issue, then turns the journal switch on.
--
--   Generated from the delivery's journal/load/journal_entries.jsonl +
--   journal_issues.jsonl after checking every row against 20261203_70 +
--   20261220_60 (title ≤ 300, ≤ 10 impact lines of ≤ 500, http(s) source,
--   known badge, section 00–29, picture hosted under public/journal/2026-11/)
--   and turning each https://nezamy.sa/laws/… link into the site path
--   /laws/… (so the links work on any host). The text is the delivery's,
--   unchanged except for collapsed whitespace. Three items are marked
--   is_featured («أبرز العدد») — the three the approved mock-up shows large
--   (commercial transactions, consumer protection, autonomous vehicles).
--
-- RULES (idempotent — safe to run any number of times)
--   * keyed by source_key ('2026-11/news_…');
--   * a new key → inserted as a draft;
--   * a key that is still a DRAFT → its fields are refreshed only where they
--     differ (an admin's edit to a draft IS overwritten — edit after loading);
--   * a key that was APPROVED → never touched (counted and printed);
--   * an entry typed in by hand (no source_key) with the same title and date
--     → the row is skipped and printed, so the news is not doubled;
--   * the issue of 2026-11: created as a draft when missing; while a draft its
--     cover / banner / card paths are refreshed; approved / sent → untouched.
--   Every inserted / updated / skipped key is printed as a NOTICE.
--
-- HOW TO RUN — AFTER 20261220_60, and after the deploy (the pictures are
-- files of the deploy: public/journal/2026-11/):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < supabase/migrations/20261220_61_journal_load_2026_11.sql
--   Expect (first run): NOTICE lines «inserted 2026-11/news_…» ×12, then
--   NOTICE  l21_journal_load verify: OK — inserted 12, updated 0, …  and a row
--   loaded = 12. A second run: inserted 0, updated 0, unchanged 12.
--
-- Docker: supabase/tests/rls/journal_media_load_l21.test.sql.
--
-- UNDO (only while everything is still a draft and in no approved issue):
--   begin;
--   delete from public.journal_issue_entries where entry_id in
--     (select id from public.journal_entries where source_key like '2026-11/%' and status = 'draft');
--   delete from public.journal_entries where source_key like '2026-11/%' and status = 'draft';
--   delete from public.journal_issues where period_month = '2026-11-01' and status = 'draft'
--     and not exists (select 1 from public.journal_issue_entries ie where ie.issue_id = journal_issues.id);
--   commit;
-- =============================================================================

begin;
set local lock_timeout = '10s';

-- ── 0. preconditions ─────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.journal_entries') is null or to_regclass('public.journal_issues') is null then
    raise exception '20261220_61: run 20261203_70_legislative_journal.sql first';
  end if;
  if not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = 'public.journal_entries'::regclass and attname = 'library_links' and not attisdropped)
     or not exists (select 1 from pg_catalog.pg_attribute
                  where attrelid = 'public.journal_issues'::regclass and attname = 'cover_path' and not attisdropped)
     or to_regclass('public.journal_entries_source_key_uq') is null then
    raise exception '20261220_61: run 20261220_60_journal_media_links.sql first';
  end if;
end $$;

-- ── 1. the rows (validated when this file was generated) ────────────────────
create temp table journal_load_rows on commit drop as
select r->>'source_key'                                       as source_key,
       r->>'title'                                            as title,
       (r->>'published_on')::date                             as published_on,
       r->>'issuing_body'                                     as issuing_body,
       r->>'source_url'                                       as source_url,
       array(select jsonb_array_elements_text(r->'impact_lines')) as impact_lines,
       r->>'badge'                                            as badge,
       (r->>'effective_on')::date                             as effective_on,
       r->>'section_code'                                     as section_code,
       r->>'image_path'                                       as image_path,
       r->'library_links'                                     as library_links,
       coalesce((r->>'is_featured')::boolean, false)          as is_featured
  from jsonb_array_elements($journal_2026_11$[{"source_key": "2026-11/news_commercial", "title": "نظام المعاملات التجارية الصادر بالمرسوم الملكي رقم (م/132)", "published_on": "2026-11-13", "issuing_body": "مرسوم ملكي", "source_url": "https://www.uqn.gov.sa/cdn/?url=uploads/pdf/2026/11/13/ummalqura_pdf-20261113-1.pdf&ts=042659", "impact_lines": ["وافق المرسوم الملكي رقم (م/132) وتاريخ 1448/05/21هـ على النظام، وتسري أحكامه على العمل التجاري أيًّا كانت صفة القائم به ووسيلة مزاولته، إلكترونية أم تقليدية، وعلى التاجر.", "يلغي النظام (المادة 269): نظام المحكمة التجارية (النظام التجاري) الصادر بالمرسوم الملكي رقم (32)، ونظام الأوراق التجارية الصادر بالمرسوم الملكي رقم (37)، ونظام الدفاتر التجارية الصادر بالمرسوم الملكي رقم (م/61).", "تحل عبارة «السجلات المحاسبية» محل عبارة «الدفاتر التجارية» أينما وردت في الأنظمة اعتبارًا من تاريخ نفاذ النظام (البند ثالثًا من المرسوم).", "على كل تاجر الاحتفاظ بنظام محاسبي يشتمل على سجلات محاسبية، ويجوز أن يكون ورقيًّا أو رقميًّا (المادة 37)، وتحدد لائحة السجلات المحاسبية الحد الأدنى من السجلات لفئات معينة من التجار وفئات التجار المستثنين منها مراعاةً لحجم المنشأة (المادة 40). وتنظَّم السجلات بالعربية ويجوز بلغة أخرى إضافة إليها، والعربية هي المعتمدة عند الاختلاف (المادة 38).", "دون إخلال بأي عقوبة أشد ينص عليها نظام آخر، يعاقب بغرامة لا تزيد على (50,000) ريال كل من خالف أحكام باب السجلات المحاسبية أو لائحتها، أو أدخل في السجلات بيانات غير صحيحة بإهمال جسيم ترتب عليه ضرر للغير؛ وللجنة إن كان المخالف تاجرًا إنذاره أو إلزامه بخطوات تصحيحية بالإضافة إلى الغرامة أو بدلًا عنها (المادة 46).", "يصدر وزير التجارة لائحة السجلات المحاسبية خلال (180) يومًا من تاريخ نشر النظام، ويُعمل بها من تاريخ العمل به (المادة 270)."], "badge": null, "effective_on": "2027-05-13", "section_code": "04", "image_path": "/journal/2026-11/news_commercial.webp", "library_links": [{"label": "نظام المعاملات التجارية", "url": "/laws/commercial-transactions-law-1448h"}, {"label": "المادة 37", "url": "/laws/commercial-transactions-law-1448h#commercial-transactions-law-1448h__art-37", "article": true}, {"label": "المادة 38", "url": "/laws/commercial-transactions-law-1448h#commercial-transactions-law-1448h__art-38", "article": true}, {"label": "المادة 46", "url": "/laws/commercial-transactions-law-1448h#commercial-transactions-law-1448h__art-46", "article": true}, {"label": "المادة 269", "url": "/laws/commercial-transactions-law-1448h#commercial-transactions-law-1448h__art-269", "article": true}, {"label": "المادة 270", "url": "/laws/commercial-transactions-law-1448h#commercial-transactions-law-1448h__art-270", "article": true}], "is_featured": true}, {"source_key": "2026-11/news_consumer", "title": "نظام حماية المستهلك الصادر بالمرسوم الملكي رقم (م/143)", "published_on": "2026-11-27", "issuing_body": "مرسوم ملكي", "source_url": "https://www.uqn.gov.sa/decisions-and-regulations/4002491", "impact_lines": ["يسري على كل تعامل بين المستهلك والمشغل الاقتصادي في شأن منتج أو خدمة يعرض في المملكة بما في ذلك التجارة الإلكترونية، في الحالات المبينة في المادة الثالثة.", "بموجب البند ثانيًا من المرسوم (م/143): يعدّل المشغلون الاقتصاديون أوضاعهم عند نفاذ النظام خلال مدة لا تزيد على سنة من نفاذه، وتحدد الجهة المختصة قبل النفاذ الأحكام التي يخضعون لها خلال تلك المدة.", "يلتزم المشغل الاقتصادي بتسليم المنتج أو تقديم الخدمة خلال مدة لا تتجاوز (15) يومًا من تاريخ العقد ما لم يُتفق على غير ذلك (المادة 32).", "للمستهلك فسخ العقد المبرم عن بعد أو خارج المحل خلال (7) أيام دون أسباب مع إبلاغ المشغل كتابة، وتبدأ المدة من تسلم المنتج، ومن إبرام العقد في عقود الخدمات (المادة 37)، مع استثناء عقود تعددها المادة 38. ويضمن المشغل المنتج سنتين على الأقل من تسليمه (ويجوز الاتفاق على سنة على الأقل للمستعمل)، والخدمة سنة على الأقل (المادة 47).", "من العقوبات الإدارية غرامة لا تزيد على (100) ألف ريال (المادة 70). ويعاقب مرتكب الجرائم المحددة في المادة 72 بالسجن مدة لا تزيد على سنتين وبغرامة لا تزيد على (8) ملايين ريال أو بإحداهما.", "يلغي النظام (المادة 76) المادة الثانية من نظام الوكالات التجارية، ونظام البيانات التجارية، ونظام مكافحة الغش التجاري، ونظام التجارة الإلكترونية، وكل ما يتعارض معه."], "badge": null, "effective_on": "2027-05-27", "section_code": "04", "image_path": "/journal/2026-11/news_consumer.webp", "library_links": [{"label": "نظام حماية المستهلك", "url": "/laws/consumer-protection-law-1448h"}, {"label": "المادة 32", "url": "/laws/consumer-protection-law-1448h#consumer-protection-law-1448h__art-32", "article": true}], "is_featured": true}, {"source_key": "2026-11/news_ip", "title": "أنظمة براءات الاختراع ونماذج المنفعة، والأصناف النباتية الجديدة، والتصميمات التخطيطية للدارات المتكاملة، والتصاميم (المرسوم الملكي م/124)", "published_on": "2026-11-27", "issuing_body": "مرسوم ملكي", "source_url": "https://www.uqn.gov.sa/decisions-and-regulations/4002498", "impact_lines": ["وافق المرسوم الملكي (م/124) على الأنظمة الأربعة، وتحل محل نظام براءات الاختراع والتصميمات التخطيطية للدارات المتكاملة والأصناف النباتية والنماذج الصناعية الصادر بالمرسوم الملكي (م/27) وتاريخ 1425/5/29هـ.", "تسري أحكام الأنظمة الأربعة على الطلبات ووثائق الحماية سارية المفعول من تاريخ نفاذ النظام، وتلغي كل ما يتعارض معها (البند سادسًا من المرسوم).", "البراءات: الحماية (20) سنة لبراءة الاختراع و(10) سنوات لنموذج المنفعة من تاريخ إيداع الطلب (المادة 30). ويعاقب بغرامة من مائة ألف إلى مليون ريال أو بالسجن مدة لا تزيد على سنتين أو بكليهما من وضع بيانات غير صحيحة توهم بالحصول على وثيقة الحماية أو ترخيص باستغلالها، أو خالف أحكام سرية الطلبات المتعلقة بالأمن الوطني، أو قدم مستندات مزورة أو معلومات غير صحيحة للهيئة، ويضاعف الحد الأعلى عند العود (المادة 42). أما التعدي على البراءة فطريقه الدعوى أمام المحكمة المختصة (المادة 39).", "الأصناف النباتية: الحماية (20) سنة، و(25) سنة للأشجار والأعناب، من تاريخ المنح (المادة 24). ويعاقب بغرامة من مائة ألف إلى مليون ريال أو بالسجن مدة لا تزيد على سنتين أو بكليهما من وضع على الصنف بيانات غير صحيحة توهم بالحصول على البراءة النباتية أو الترخيص باستغلالها، أو قدم مستندات مزورة أو معلومات غير صحيحة للهيئة، ويضاعف الحد الأعلى عند العود (المادة 36).", "الدارات المتكاملة: الحماية (10) سنوات من إيداع الطلب أو من بدء أول استغلال تجاري داخل المملكة أو خارجها أيهما أسبق (المادة 17). ويعاقب بغرامة من مائة ألف إلى مليون ريال أو بالسجن مدة لا تزيد على سنتين أو بكليهما من وضع بيانات غير صحيحة توهم بالحصول على شهادة التصميم التخطيطي أو الترخيص، أو قدم مستندات مزورة أو معلومات غير صحيحة للهيئة، أو خالف أحكام سرية الطلبات المتعلقة بالأمن الوطني، ويضاعف الحد الأعلى عند العود (المادة 28).", "التصاميم: الحماية خمس عشرة سنة من تاريخ إيداع الطلب (المادة 20). ويعاقب بغرامة من مائة ألف إلى مليون ريال أو بالسجن بما لا يزيد على سنتين أو بكليهما كل من وضع على المنتجات والتصاميم بيانات غير صحيحة توهم بالحصول على شهادة التصميم أو ترخيص باستغلالها، أو قدم مستندات مزورة أو معلومات غير صحيحة للهيئة، ويضاعف الحد الأعلى عند العود (المادة 30)."], "badge": null, "effective_on": "2027-05-27", "section_code": "05", "image_path": "/journal/2026-11/news_ip.webp", "library_links": [{"label": "نظام براءات الاختراع ونماذج المنفعة", "url": "/laws/patents-utility-models-law-1448h"}, {"label": "المادة 30", "url": "/laws/patents-utility-models-law-1448h#patents-utility-models-law-1448h__art-30", "article": true}, {"label": "المادة 42", "url": "/laws/patents-utility-models-law-1448h#patents-utility-models-law-1448h__art-42", "article": true}, {"label": "نظام الأصناف النباتية الجديدة", "url": "/laws/new-plant-varieties-law-1448h"}, {"label": "المادة 24", "url": "/laws/new-plant-varieties-law-1448h#new-plant-varieties-law-1448h__art-24", "article": true}, {"label": "المادة 36", "url": "/laws/new-plant-varieties-law-1448h#new-plant-varieties-law-1448h__art-36", "article": true}, {"label": "نظام التصميمات التخطيطية للدارات المتكاملة", "url": "/laws/integrated-circuit-layout-designs-law-1448h"}, {"label": "المادة 17", "url": "/laws/integrated-circuit-layout-designs-law-1448h#integrated-circuit-layout-designs-law-1448h__art-17", "article": true}, {"label": "المادة 28", "url": "/laws/integrated-circuit-layout-designs-law-1448h#integrated-circuit-layout-designs-law-1448h__art-28", "article": true}, {"label": "نظام التصاميم", "url": "/laws/designs-law-1448h"}, {"label": "المادة 20", "url": "/laws/designs-law-1448h#designs-law-1448h__art-20", "article": true}, {"label": "المادة 30", "url": "/laws/designs-law-1448h#designs-law-1448h__art-30", "article": true}, {"label": "مرسوم ملكي رقم (م/124) وتاريخ 1448/05/14هـ بالموافقة على أنظمة براءات الاختراع ونماذج المنفعة والأصناف النباتية الجديدة والتصميمات التخطيطية للدارات المتكاملة والتصاميم", "url": "/laws/orders/e72edb2b-475e-5396-b168-f80e8fe6536d"}], "is_featured": false}, {"source_key": "2026-11/news_judges", "title": "لائحة شؤون القضاة الوظيفية، المعتمدة بالبرقية التعميمية رقم (40725)", "published_on": "2026-11-27", "issuing_body": "الملك (برقية تعميمية)", "source_url": "https://www.uqn.gov.sa/decisions-and-regulations/4002507", "impact_lines": ["اعتمدت البرقية التعميمية رقم (40725) وتاريخ 1448/05/08هـ اللائحة، ويسري حكم المادة (25) منها على جميع القضاة العاملين أثناء نفاذها (البند خامسًا).", "على القاضي قبل مباشرة مهماته الإفصاح عن أمواله وممتلكاته الخاصة الثابتة والمنقولة وفق ضوابط الإقرار بالذمة المالية (المادة 25 من اللائحة).", "على القاضي المعين حديثًا مباشرة العمل خلال مدة لا تتجاوز (30) يومًا من التاريخ المحدد، وإلا صدر قرار بسحب تعيينه إذا لم يكن له عذر مشروع يقبله المجلس (المادة 8).", "للقضاة العاملين في المحاكم عطلة قضائية (45) يومًا، ولغيرهم إجازة سنوية (36) يومًا (المادة 51). ويصرف بدل سكن سنوي يعادل ثلاثة رواتب ما لم توفر جهة العمل سكنًا (المادة 47).", "استثناءً من أي نص نظامي آخر، يقتصر تطبيق البدلات والمكافآت والمزايا والحقوق المالية في اللائحة والرعاية الصحية الواردة في البند ثانيًا على شاغلي درجات سلم القضاة الوظيفي (البند ثالثًا من البرقية).", "يعوَّض القاضي عن رصيده من أيام الإجازة العادية المستحقة له قبل نفاذ اللائحة وفق الأحكام النظامية السارية قبل نفاذها (البند رابعًا من البرقية)."], "badge": "imminent_effect", "effective_on": "2026-12-28", "section_code": "00", "image_path": "/journal/2026-11/news_judges.webp", "library_links": [{"label": "لائحة شؤون القضاة الوظيفية", "url": "/laws/judges-employment-affairs-regulation-1448h"}], "is_featured": false}, {"source_key": "2026-11/news_whiteland", "title": "تعديل الفقرة (5) من المادة الثالثة عشرة من اللائحة التنفيذية لرسوم الأراضي البيضاء", "published_on": "2026-11-27", "issuing_body": "وزير البلديات والإسكان", "source_url": "https://www.uqn.gov.sa/decisions-and-regulations/4002511", "impact_lines": ["النص المعدل: يجب على المكلف سداد الرسم عند رغبته بتوثيق تصرف ناقل للملكية في الأرض البيضاء الخاضعة للرسم قبل اكتمال التطوير أو البناء (قرار 4800268678).", "تصدر الحالات المستثناة من ذلك بعد موافقة اللجنة الوزارية.", "كان نص الفقرة قبل التعديل: «عند رغبة المكلف بيع الأرض البيضاء قبل اكتمال التطوير تنقضي مدة السداد، وعلى المكلف سداد قيمة الرسوم على الأرض قبل نقل ملكيتها»."], "badge": "amended", "effective_on": "2026-11-27", "section_code": "07", "image_path": "/journal/2026-11/news_whiteland.webp", "library_links": [{"label": "اللائحة التنفيذية لرسوم الأراضي البيضاء", "url": "/laws/white-land-fees-implementing-regulation-1447h"}, {"label": "المادة 13", "url": "/laws/white-land-fees-implementing-regulation-1447h#white-land-fees-implementing-regulation-1447h__art-13", "article": true}], "is_featured": false}, {"source_key": "2026-11/news_coast", "title": "إضافة فقرة إلى استثناءات قرار مجلس الوزراء رقم (433) بشأن أراضي السواحل والشواطئ", "published_on": "2026-11-27", "issuing_body": "مجلس الوزراء", "source_url": "https://www.uqn.gov.sa/decisions-and-regulations/4002509", "impact_lines": ["أضاف قرار مجلس الوزراء رقم (482) وتاريخ 1448/06/07هـ فقرة إلى الاستثناءات الواردة في البند أولًا من القرار رقم (433) وتاريخ 1436/10/18هـ المعدل بالقرارين (262) و(209).", "الاستثناء المضاف (8): المشاريع التي تهدف إلى تطوير قطاع الثروة السمكية والأحياء المائية، والمحافظة على بيئة السواحل والشواطئ وتنميتها.", "يشترط أن تكون هذه المشاريع خارج النطاق العمراني وحد حماية التنمية، وأن يتم ذلك بالتنسيق مع وزارة البلديات والإسكان وفقًا للأمر السامي رقم (43987) وتاريخ 1437/9/11هـ.", "البند أولًا من القرار (433) يقرر لكل شاطئ حرمًا (100م) مفتوحًا للعامة لا يجوز التأجير فيه أو إقامة أي منشأة عليه، عدا الاستثناءات الواردة فيه.", "لم يتضمن القرار حكمًا لتاريخ نفاذه؛ صدر في 1448/06/07هـ ونُشر في الجريدة الرسمية في 2026-11-27."], "badge": "amended", "effective_on": null, "section_code": "02", "image_path": "/journal/2026-11/news_coast.webp", "library_links": [{"label": "الترتيبات الخاصة بتأجير أراضي السواحل والشواطئ", "url": "/laws/decision-433-1436-10-18"}, {"label": "قرار مجلس الوزراء رقم (482) وتاريخ 1448/06/07هـ بإضافة فقرة إلى استثناءات قرار مجلس الوزراء رقم (433) بشأن أراضي السواحل والشواطئ", "url": "/laws/orders/33656ad0-ff21-56bc-a59a-78ed39001f24"}], "is_featured": false}, {"source_key": "2026-11/news_participation", "title": "سياسة المشاركة الاقتصادية (هيئة المحتوى المحلي والمشتريات الحكومية)", "published_on": "2026-11-26", "issuing_body": "هيئة المحتوى المحلي والمشتريات الحكومية", "source_url": "https://www.uqn.gov.sa/cdn/?url=uploads/pdf/2026/11/26/ummalqura_pdf-20261126-1.pdf", "impact_lines": ["تسري على المشتريات الحكومية من السلع أو الخدمات المستوردة التي تساوي أو تتجاوز الحد الأدنى، سواء كان المتعاقد شركة أجنبية أو محلية، دون إخلال باختصاصات الهيئة العامة للصناعات العسكرية (المادة 3).", "الحد الأدنى على مستوى المنافسة (75,000,000) ريال من شركة أجنبية واحدة في العقد الرئيس المرتبط بمنافسة واحدة، والتراكمي على مستوى الشركة الأجنبية (100,000,000) ريال في الشراء الموحد خلال سنتين ميلاديتين متتاليتين، دون ضريبة القيمة المضافة (المادة 6).", "نسب الالتزام على شرائح قيمة المشتريات المستوردة: (25%) لأول 300 مليون، و(20%) لما يتجاوز 300 إلى 500 مليون ريال، و(15%) لما يتجاوز 500 مليون ريال (المادة 7).", "لا تتجاوز فترة استيفاء التزامات المشاركة الاقتصادية (5) سنوات، وللمتعهد طلب تمديدها بمسوغات وبشرط موافقة الهيئة قبل توقيع عقد المشاركة (المادة 11).", "يقدم المتعهد تقريرًا مرحليًّا للهيئة كل (3) أشهر خلال (10) أيام عمل من نهاية كل ربع سنة، وله طلب جعله كل (6) أشهر بموافقة الهيئة (المادة 16).", "تقيّم الهيئة التزام المتعهد في نهاية كل سنة، وعند الإخلال بالنسب المستهدفة دون مبرر تقبله الهيئة يقدم خطة معالجة خلال (30) يومًا توافق عليها الهيئة؛ فإن لم يقدم خطة مقبولة أو لم يلتزم بها استقطعت الهيئة من الضمان البنكي مبلغًا بنسبة الالتزام غير المستوفى، أو أُلزم -إن كان الضمان غير بنكي- بسداد المبلغ نفسه خلال (15) يوم عمل وإلا طولب بتفعيل الضمان بكامل قيمته المتبقية (المادة 17)."], "badge": null, "effective_on": "2027-03-27", "section_code": "02", "image_path": "/journal/2026-11/news_participation.webp", "library_links": [{"label": "سياسة المشاركة الاقتصادية", "url": "/laws/economic-participation-policy-1448h"}], "is_featured": false}, {"source_key": "2026-11/news_education", "title": "ضوابط الإسناد للشراكة مع القطاع الخاص وغير الربحي في التعليم العام", "published_on": "2026-11-20", "issuing_body": "مجلس شؤون التعليم العام", "source_url": "https://www.uqn.gov.sa/decisions-and-regulations/4002439", "impact_lines": ["مع مراعاة أحكام نظام التعليم العام، تسري على الشراكات المتعلقة بالتعليم العام ومؤسساته وخدماته وأصوله التي تكون الوزارة أو من تفوضه طرفًا فيها مع القطاع الخاص، بما فيه المستثمر الأجنبي، أو مع القطاع غير الربحي؛ وإذا كانت الشراكة خاضعة بطبيعتها لنظام خاص كأحكام المنافسات والمشتريات الحكومية والتخصيص طُبّقت أحكامه، وطُبّقت الضوابط فيما لا يتعارض معها (المادة 3).", "من نماذج الشراكة إسناد إدارة مؤسسة تعليمية حكومية أو تشغيلها كليًّا أو جزئيًّا، وإسناد مهمات أو خدمات تعليمية، وإسناد الخدمات غير التعليمية والمساندة (المادة 6).", "لا تُعدّ من الشراكات عقود الشراء الاعتيادية للأعمال والخدمات التي لا تتضمن استثمارًا أو تشغيلًا لمؤسسة تعليمية أو أصل تعليمي أو خدمة تُقدَّم مباشرة للمستفيد (المادة 3).", "لا تشمل الضوابط نقل ملكية أي أصل تعليمي (المادة 15).", "الشراكات والعقود والبرامج القائمة قبل العمل بالضوابط تستمر إلى نهاية مددها، وتوفَّق حوكمتها وتقاريرها خلال سنة من العمل بها دون مساس بحقوق الشريك التعاقدية، ولا تجدد ولا يوسَّع نطاقها إلا وفقًا لها (المادة 21)."], "badge": "imminent_effect", "effective_on": "2027-01-21", "section_code": "20", "image_path": "/journal/2026-11/news_education.webp", "library_links": [{"label": "ضوابط الإسناد للشراكة مع القطاع الخاص وغير الربحي في التعليم العام", "url": "/laws/general-education-outsourcing-partnership-controls-1448h"}], "is_featured": false}, {"source_key": "2026-11/news_reserve", "title": "ضوابط التنزه في محمية الملك عبدالعزيز الملكية", "published_on": "2026-11-20", "issuing_body": "هيئة تطوير محمية الملك عبدالعزيز الملكية", "source_url": "https://www.uqn.gov.sa/decisions-and-regulations/4002443", "impact_lines": ["الدخول إلى المناطق المخصصة للتنزه داخل المحمية بموجب تصريح يصدر إلكترونيًّا من موقع الهيئة أو قنواتها الإلكترونية المعتمدة (المادة 4).", "الدخول إلى منطقتي الصمان والدهناء يوميًّا من (6:00) صباحًا حتى (6:00) مساءً بتصريح إلكتروني، وخارج ذلك بتصريح استثنائي (المادة 6).", "تصريح باقي مناطق المحمية (عدا مناطق الحفظ البيئي والتطوير والمقيدة أو المحظورة) سارٍ من (6:00) صباحًا حتى (12:00) منتصف الليل، والتصاريح الاستثنائية وتصاريح المناطق المقيدة تطلب قبل الدخول بيوم على الأقل (المادة 7).", "يستثنى من تصريح الدخول أهالي المراكز الإدارية داخل المحمية المسجلون لدى الهيئة، ومشاركو أنشطة مقدم خدمة مرخص بموجب حجز أو إثبات معتمد، ولا يشمل ذلك المناطق المقيدة ما لم تنص الهيئة على خلافه (المادة 5).", "من دخل منطقة تتطلب تصريحًا دون الحصول عليه يُنذَر في المرة الأولى مع قيد الواقعة، وتطبق الإجراءات والجزاءات المقررة من المرة الثانية، دون إخلال بحق الهيئة في الإجراءات المباشرة في حالات منها دخول المناطق المحظورة أو المقيدة (المادة 10)."], "badge": null, "effective_on": "2026-11-20", "section_code": "11", "image_path": "/journal/2026-11/news_reserve.webp", "library_links": [{"label": "ضوابط التنزه في محمية الملك عبدالعزيز الملكية", "url": "/laws/king-abdulaziz-reserve-picnic-controls-1448h"}], "is_featured": false}, {"source_key": "2026-11/news_vehicles", "title": "لائحة نشاط نقل الركاب بالمركبات ذاتية القيادة، وتعديلات لائحة نشاط النقل التعليمي", "published_on": "2026-11-06", "issuing_body": "الهيئة العامة للنقل", "source_url": "https://www.uqn.gov.sa/decisions-and-regulations/4002329", "impact_lines": ["اعتمد قرار مجلس إدارة الهيئة رقم (1/10/2026/4) اللائحة التنفيذية لنشاط نقل الركاب بالمركبات ذاتية القيادة، وتسري بعد (60) يومًا من نشرها في الجريدة الرسمية.", "يشترط للترخيص بالنشاط، ضمن اشتراطات أخرى، توفير خمس مركبات حدًّا أدنى ومسؤول سلامة لكل مركبة (المادة 3)، ويصدر الترخيص للمنشأة لمدة (3) سنوات (المادة 4).", "لا يتجاوز العمر التشغيلي للمركبة (10) سنوات من سنة الصنع (المادة 11)، ويجوز لمقدم الخدمة طلب التشغيل دون مسؤول سلامة داخل المركبة، وللهيئة قبوله أو رفضه (المادة 10).", "اعتمد القرار رقم (2/10/2026/4) تعديلات لائحة النقل التعليمي، وتسري بعد (60) يومًا من نشرها في الجريدة الرسمية.", "النقل التعليمي: خُفّض العمر التشغيلي للحافلة من (12) إلى (10) سنوات من سنة الصنع (المادة 20)، ويجوز تمديده للحافلة الحاصلة على بطاقة تشغيل حتى (15) سنة لما تزيد سعته على (15) راكبًا و(12) سنة لغيرها، بشرط اجتياز الفحص الفني الدوري كل (6) أشهر من تاريخ تجاوزها (10) سنوات (المادة 21 المضافة).", "النقل التعليمي: بطاقة تشغيل الحافلة الممدَّد عمرها لمدة (6) أشهر، وتقتصر ممارسة النشاط بها على المدينة محل الترخيص."], "badge": "imminent_effect", "effective_on": "2027-01-06", "section_code": "13", "image_path": "/journal/2026-11/news_vehicles.webp", "library_links": [{"label": "اللائحة التنفيذية لنشاط نقل الركاب بالمركبات ذاتية القيادة", "url": "/laws/autonomous-vehicle-passenger-transport-executive-regulation"}, {"label": "المادة 3", "url": "/laws/autonomous-vehicle-passenger-transport-executive-regulation#autonomous-vehicle-passenger-transport-executive-regulation__art-3", "article": true}, {"label": "المادة 4", "url": "/laws/autonomous-vehicle-passenger-transport-executive-regulation#autonomous-vehicle-passenger-transport-executive-regulation__art-4", "article": true}, {"label": "المادة 10", "url": "/laws/autonomous-vehicle-passenger-transport-executive-regulation#autonomous-vehicle-passenger-transport-executive-regulation__art-10", "article": true}, {"label": "المادة 11", "url": "/laws/autonomous-vehicle-passenger-transport-executive-regulation#autonomous-vehicle-passenger-transport-executive-regulation__art-11", "article": true}, {"label": "التعديلات على أحكام اللائحة التنفيذية لنشاط النقل التعليمي", "url": "/laws/educational-transport-regulation-amendments-1448"}], "is_featured": true}, {"source_key": "2026-11/news_awqaf", "title": "قواعد الرقابة المالية على حسابات الأوقاف التي تتولى النظارة عليها أو إدارتها جهة حكومية", "published_on": "2026-11-13", "issuing_body": "مجلس الوزراء", "source_url": "https://www.uqn.gov.sa/cdn/?url=uploads/pdf/2026/11/13/ummalqura_pdf-20261113-1.pdf&ts=042659", "impact_lines": ["وافق قرار مجلس الوزراء رقم (435) على القواعد، وتسري على الأوقاف التي تتولى الجهة (الهيئة العامة للأوقاف أو غيرها من الجهات الحكومية الناظرة أو المديرة) النظارة عليها أو إدارتها (المادتان 1 و3).", "على الجهات الحكومية الناظرة أو المديرة للوقف توفيق أوضاعها خلال سنة من تاريخ القرار، ويجوز لوزير المالية رئيس مجلس إدارة الهيئة العامة للأوقاف تمديدها مدة مماثلة (البند ثانيًا).", "تشكَّل، إذا لم تكن في الجهة لجنة مراجعة، لجنة مستقلة من (3) إلى (5) أعضاء بينهم مختص مالي ومحاسبي ويرأسها عضو مستقل (المادة 4).", "على الجهة وضع لائحة مالية للأوقاف منفصلة عن لائحتها، والاحتفاظ بحسابات وقوائم مالية للوقف مستقلة عن حساباتها (المادة 7).", "دون إخلال بشروط الواقفين، لا يجوز التصرف في أصل الوقف بالبيع أو الاستبدال أو النقل أو غيرها إلا بعد الموافقات النظامية اللازمة (المادة 7).", "يجب أن يفصح كل عضو في المجلس وكل موظف من موظفي الجهة كتابةً -حال علمه- عن أي مصلحة مباشرة أو غير مباشرة له أو لزوجه أو لأحد أقاربه إلى الدرجة الرابعة في أي مشروع أو اتفاق يعقد مع الوقف، ويبطل أي تصرف مخالف يترتب عليه الإخلال بمصلحة الوقف (المادة 13)."], "badge": null, "effective_on": "2026-11-03", "section_code": "24", "image_path": "/journal/2026-11/news_awqaf.webp", "library_links": [{"label": "قرار مجلس الوزراء رقم (435) وتاريخ 1448/05/23هـ بالموافقة على قواعد الرقابة المالية على حسابات الأوقاف التي تتولى النظارة عليها أو إدارتها جهة حكومية", "url": "/laws/orders/1ffe97c8-f52c-5723-a1c8-351159351e33"}], "is_featured": false}, {"source_key": "2026-11/news_waste", "title": "الضوابط والأدلة الفنية لفصل النفايات الزراعية والصناعية والبلدية الصلبة والخاصة من المصدر", "published_on": "2026-11-09", "issuing_body": "وزير البيئة والمياه والزراعة رئيس مجلس إدارة المركز الوطني لإدارة النفايات", "source_url": "https://www.uqn.gov.sa/cdn/?url=uploads/pdf/2026/11/09/ummalqura_pdf-20261109-1.pdf", "impact_lines": ["اعتمد القرار رقم (48102464) أربعة أدلة لفصل النفايات من المصدر: الزراعية، والصناعية، والبلدية الصلبة، والخاصة.", "الدليل الصناعي: تنطبق الضوابط على جميع مسارات النفايات الصناعية الناتجة عن الأنشطة الصناعية.", "الدليل البلدي: يلتزم منتجو النفايات بفرز نفاياتهم إلى فئات محددة وفق الإرشادات المعتمدة من المركز الوطني لإدارة النفايات.", "الدليل الزراعي: يقدم منتجو النفايات الزراعية ومقدمو خدماتها تقارير شهرية إلى المركز تلخص أنواع النفايات وكمياتها ومستوى الامتثال العام.", "الدليل الزراعي: تصنَّف المخالفات استنادًا إلى جدول تصنيف مخالفات نظام إدارة النفايات الصادر بالقرار الوزاري رقم (1444/20688/170689)، ويملك المركز صلاحية فرض العقوبات."], "badge": null, "effective_on": "2026-11-09", "section_code": "11", "image_path": "/journal/2026-11/news_waste.webp", "library_links": [{"label": "الضوابط والأدلة الفنية لفصل النفايات من المصدر (الزراعية والصناعية والبلدية الصلبة والخاصة) المعتمدة بقرار وزير البيئة والمياه والزراعة رئيس مجلس إدارة المركز الوطني لإدارة النفايات رقم (48102464) وتاريخ 1448/04/02هـ", "url": "/laws/mewa-mwan-decision-48102464-1448-source-segregation-waste-controls-and-technical-guides"}], "is_featured": false}]$journal_2026_11$::jsonb) as r;

-- ── 2. load ──────────────────────────────────────────────────────────────────
do $load$
declare
  v_rows      int;
  v_inserted  int := 0;
  v_updated   int := 0;
  v_unchanged int := 0;
  v_approved  int := 0;
  v_twin      int := 0;
  v_issue     record;
  rec         record;
begin
  select count(*) into v_rows from pg_temp.journal_load_rows;
  if v_rows <> 12 then
    raise exception '20261220_61: expected 12 rows in the file, found %', v_rows;
  end if;

  -- a typed-in twin (no key, same title and date): skipped, printed
  for rec in
    select l.source_key, e.id::text as entry_id, e.status
      from pg_temp.journal_load_rows l
      join public.journal_entries e
        on e.source_key is null and e.published_on = l.published_on and btrim(e.title) = l.title
  loop
    v_twin := v_twin + 1;
    raise notice 'skipped % — a typed-in entry % (%) already carries this title and date', rec.source_key, rec.entry_id, rec.status;
  end loop;

  -- approved (or any non-draft) rows with the key: never touched
  for rec in
    select l.source_key, e.status
      from pg_temp.journal_load_rows l
      join public.journal_entries e on e.source_key = l.source_key and e.status <> 'draft'
  loop
    v_approved := v_approved + 1;
    raise notice 'kept % — already %, left exactly as it is', rec.source_key, rec.status;
  end loop;

  -- drafts with the key: refreshed only where a field differs
  for rec in
    update public.journal_entries e
       set title = l.title, published_on = l.published_on, issuing_body = l.issuing_body,
           source_url = l.source_url, impact_lines = l.impact_lines, badge = l.badge,
           effective_on = l.effective_on, section_code = l.section_code,
           image_path = l.image_path, library_links = l.library_links, is_featured = l.is_featured
      from pg_temp.journal_load_rows l
     where e.source_key = l.source_key
       and e.status = 'draft'
       and (e.title, e.published_on, e.issuing_body, e.source_url, e.impact_lines, e.badge,
            e.effective_on, e.section_code, e.image_path, e.library_links, e.is_featured)
           is distinct from
           (l.title, l.published_on, l.issuing_body, l.source_url, l.impact_lines, l.badge,
            l.effective_on, l.section_code, l.image_path, l.library_links, l.is_featured)
    returning e.source_key
  loop
    v_updated := v_updated + 1;
    raise notice 'updated draft %', rec.source_key;
  end loop;

  select count(*) into v_unchanged
    from pg_temp.journal_load_rows l
    join public.journal_entries e on e.source_key = l.source_key and e.status = 'draft';
  v_unchanged := v_unchanged - v_updated;

  -- new keys: inserted as drafts
  for rec in
    insert into public.journal_entries
           (source_key, title, published_on, issuing_body, source_url, impact_lines, badge,
            effective_on, section_code, image_path, library_links, is_featured, status)
    select l.source_key, l.title, l.published_on, l.issuing_body, l.source_url, l.impact_lines, l.badge,
           l.effective_on, l.section_code, l.image_path, l.library_links, l.is_featured, 'draft'
      from pg_temp.journal_load_rows l
     where not exists (select 1 from public.journal_entries e where e.source_key = l.source_key)
       and not exists (select 1 from public.journal_entries e
                        where e.source_key is null and e.published_on = l.published_on and btrim(e.title) = l.title)
     order by l.published_on, l.source_key
    on conflict (source_key) do nothing
    returning source_key
  loop
    v_inserted := v_inserted + 1;
    raise notice 'inserted %', rec.source_key;
  end loop;

  -- the issue of November 2026
  select id, status, cover_path, banner_path, social_path into v_issue
    from public.journal_issues where period_month = date '2026-11-01';
  if not found then
    insert into public.journal_issues (period_month, title, status, cover_path, banner_path, social_path)
    values (date '2026-11-01', 'مجلة نظامي التشريعية — عدد نوفمبر ٢٠٢٦ م', 'draft', '/journal/2026-11/cover_a4.webp', '/journal/2026-11/banner_16x9.webp', '/journal/2026-11/social_card_4x5.png');
    raise notice 'issue 2026-11 created as a draft (cover, banner, share card set)';
  elsif v_issue.status = 'draft' then
    if (v_issue.cover_path, v_issue.banner_path, v_issue.social_path)
       is distinct from ('/journal/2026-11/cover_a4.webp'::text, '/journal/2026-11/banner_16x9.webp'::text, '/journal/2026-11/social_card_4x5.png'::text) then
      update public.journal_issues
         set cover_path = '/journal/2026-11/cover_a4.webp', banner_path = '/journal/2026-11/banner_16x9.webp', social_path = '/journal/2026-11/social_card_4x5.png'
       where id = v_issue.id and status = 'draft';
      raise notice 'issue 2026-11 (draft): cover, banner and share card set';
    else
      raise notice 'issue 2026-11 (draft): pictures already set';
    end if;
  else
    raise notice 'issue 2026-11 is % — left exactly as it is', v_issue.status;
  end if;

  -- verify: every key of the file is in the table, or a typed-in twin stands for it
  if (select count(*) from pg_temp.journal_load_rows l
       where not exists (select 1 from public.journal_entries e where e.source_key = l.source_key)
         and not exists (select 1 from public.journal_entries e
                          where e.source_key is null and e.published_on = l.published_on and btrim(e.title) = l.title)) > 0 then
    raise exception 'l21_journal_load verify: a row of the file is neither loaded nor matched';
  end if;
  if to_regclass('public.journal_issues') is not null
     and not exists (select 1 from public.journal_issues where period_month = date '2026-11-01') then
    raise exception 'l21_journal_load verify: the 2026-11 issue row is missing';
  end if;
  raise notice 'l21_journal_load verify: OK — inserted %, updated %, unchanged drafts %, approved kept %, typed-in twins skipped %',
    v_inserted, v_updated, v_unchanged, v_approved, v_twin;
end
$load$;

commit;

-- The SQL editor hides NOTICEs — read this row: loaded = 12 (minus any typed-in twin).
select '20261220_61 journal issue 2026-11 loaded as drafts (l21-journal)' as migration,
       (select count(*) from public.journal_entries where source_key in ('2026-11/news_commercial', '2026-11/news_consumer', '2026-11/news_ip', '2026-11/news_judges', '2026-11/news_whiteland', '2026-11/news_coast', '2026-11/news_participation', '2026-11/news_education', '2026-11/news_reserve', '2026-11/news_vehicles', '2026-11/news_awqaf', '2026-11/news_waste')) as loaded,
       (select count(*) from public.journal_entries where source_key in ('2026-11/news_commercial', '2026-11/news_consumer', '2026-11/news_ip', '2026-11/news_judges', '2026-11/news_whiteland', '2026-11/news_coast', '2026-11/news_participation', '2026-11/news_education', '2026-11/news_reserve', '2026-11/news_vehicles', '2026-11/news_awqaf', '2026-11/news_waste') and status = 'draft') as drafts,
       (select count(*) from public.journal_entries where source_key in ('2026-11/news_commercial', '2026-11/news_consumer', '2026-11/news_ip', '2026-11/news_judges', '2026-11/news_whiteland', '2026-11/news_coast', '2026-11/news_participation', '2026-11/news_education', '2026-11/news_reserve', '2026-11/news_vehicles', '2026-11/news_awqaf', '2026-11/news_waste') and image_path is not null) as with_picture,
       (select count(*) from public.journal_entries where source_key in ('2026-11/news_commercial', '2026-11/news_consumer', '2026-11/news_ip', '2026-11/news_judges', '2026-11/news_whiteland', '2026-11/news_coast', '2026-11/news_participation', '2026-11/news_education', '2026-11/news_reserve', '2026-11/news_vehicles', '2026-11/news_awqaf', '2026-11/news_waste') and jsonb_array_length(library_links) > 0) as with_links;
