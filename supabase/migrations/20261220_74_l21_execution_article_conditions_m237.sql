-- =============================================================================
-- Migration: 20261220_74_l21_execution_article_conditions_m237.sql   (verify id: l21_execution_article_conditions_m237)
-- =============================================================================
-- PURPOSE (batch l21 fixer, owner v4.5 P-07 / TC-07 «تحديث مقالات الحبس
-- التنفيذي» — the second article; review correctness H1)
--
--   20261220_73 rewrote cancellation-execution-imprisonment-saudi-2026 on
--   نظام التنفيذ لعام 1447هـ (م/237). Its sister article
--   execution-imprisonment-conditions-saudi-2026 still said the imprisonment
--   was «abolished» (section 5 «إلغاء الحبس التنفيذي في نظام التنفيذ الجديد
--   وضوابطه», with a one-million-riyal threshold and an age-60 rule) and built
--   its body and FAQ on arts. 83 / 84 / 85 of the older law (م/53). After _73
--   the site would state two contradictory legal positions.
--
--   This file rewrites that article the way _73 did, on the SAME text and
--   nothing more: every legal statement below is a paraphrase of what _73
--   already says about م/237 (arts. 18, 19, 36, 37 and the remark on art. 60).
--   No new legal claim, no court principle, no verbatim quotation, nothing
--   about the older law. Removed with the old text: the quotations of arts.
--   83 / 84 / 85, the count of «six cases», the million-riyal and age-60
--   claims, the seven-year fraud claim, the court-principle numbers and the
--   step-by-step insolvency advice (none of it is in _73's reading of م/237).
--   Its title, excerpt, body, FAQ (aeo_pairs) and related_laws are replaced.
--   The old related_laws was «نظام التنفيذ السعودي — المواد (83، 84، 85)»
--   (kept here, the backup table has no column for it).
--
-- GUARD: md5(body without CR) equals the body read live on 2026-11-29
--   (4436afd3c0e3dcb6489600f46f13f34d; no migration touched this article
--   since — grep) → backup into public.article_merge_backup_l20 (batch
--   '20261220_74'), then title, excerpt, body, aeo_pairs, related_laws are
--   written; already this body → nothing; anything else → SKIPPED notice (an
--   admin edited it: the owner decides). One row at most (by slug).
--
-- HOW TO RUN (after 20261215_80, which creates the backup table; before or
--   after the deploy — no code depends on it; any order with _73):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
--     < supabase/migrations/20261220_74_l21_execution_article_conditions_m237.sql
--   Expect: NOTICE  20261220_74: execution-imprisonment conditions article rewritten on م/237: 1
--           (0 on a re-run), NOTICE  l21_execution_article_conditions_m237 verify: OK, and a row with `t`.
--   Rows changed: public.articles 1 (0 on a re-run); article_merge_backup_l20 +1.
--
-- ROLLBACK (only with the owner's yes):
--   update public.articles a set title = b.old_title, excerpt = b.old_excerpt, body = b.old_body,
--          aeo_pairs = b.old_aeo_pairs, related_laws = 'نظام التنفيذ السعودي — المواد (83، 84، 85)'
--     from public.article_merge_backup_l20 b where b.batch = '20261220_74' and a.id = b.article_id;
-- =============================================================================
set lock_timeout = '5s';

begin;

do $fix$
declare
  a record;
  v_old_md5 text;
  v_title   text := pg_catalog.replace($l21t$الحبس التنفيذي في نظام التنفيذ لعام 1447هـ: شروطه والأحوال التي لا يجوز فيها$l21t$, chr(13), '');
  v_excerpt text := pg_catalog.replace($l21e$ما شروط الحبس التنفيذي في نظام التنفيذ لعام 1447هـ (المرسوم الملكي م/237)؟ تنظّمه المادة السابعة والثلاثون وسيلةً لإجبار المنفذ ضده على التنفيذ بعد إجراءات التنفيذ الجبري في المادة السادسة والثلاثين، مدةً لا تزيد على مائة وثمانين يوماً قابلة للتمديد، ولا يجوز في أحوال حددها النظام.$l21e$, chr(13), '');
  v_body    text := pg_catalog.replace($l21b$# الحبس التنفيذي في نظام التنفيذ لعام 1447هـ: شروطه والأحوال التي لا يجوز فيها

صدر نظام التنفيذ الجديد بالمرسوم الملكي رقم (م/237) وتاريخ 1447/11/03هـ، وهو النظام الساري اليوم في المكتبة القانونية لمنصة [نظامي (nezamy.sa)](https://nezamy.sa). ويسأل كثير من المتعاملين مع محاكم التنفيذ: متى يُحبس المنفذ ضده، وما شروط ذلك، ومتى لا يجوز حبسه؟

يجيب هذا الدليل من نص النظام وحده: نظّم النظام الحبس التنفيذي في المادة (السابعة والثلاثين) وسيلةً لإجبار المنفذ ضده على التنفيذ، وربطه بإجراءات التنفيذ الجبري الواردة في المادة (السادسة والثلاثين)، وهي الخاصة بالتنفيذ الذي يكون محله فعلاً أو امتناعاً عن فعل. أما التنفيذ على الأموال فقد رتّب له النظام إجراءات أخرى في المادتين (الثامنة عشرة) و(التاسعة عشرة).

---

## جدول المحتويات
* [1. متى تأمر المحكمة بالحبس التنفيذي؟](#1-متى-تأمر-المحكمة-بالحبس-التنفيذي)
* [2. الأحوال التي لا يجوز فيها الحبس](#2-الأحوال-التي-لا-يجوز-فيها-الحبس)
* [3. مدة الحبس ومكانه وبقاء الحق](#3-مدة-الحبس-ومكانه-وبقاء-الحق)
* [4. ما يسبق الحبس: التنفيذ المباشر في المادة السادسة والثلاثين](#4-ما-يسبق-الحبس-التنفيذ-المباشر-في-المادة-السادسة-والثلاثين)
* [5. إذا كان محل التنفيذ مالاً: الحجز والإشعار الائتماني والغرامة والمنع من السفر](#5-إذا-كان-محل-التنفيذ-مالاً-الحجز-والإشعار-الائتماني-والغرامة-والمنع-من-السفر)
* [6. هل أُلغي الحبس التنفيذي في النظام الجديد؟](#6-هل-أُلغي-الحبس-التنفيذي-في-النظام-الجديد)
* [أسئلة شائعة حول الحبس التنفيذي](#أسئلة-شائعة-حول-الحبس-التنفيذي)
* [السند النظامي](#السند-النظامي)

## 1. متى تأمر المحكمة بالحبس التنفيذي؟

بحسب **المادة السابعة والثلاثين** من نظام التنفيذ لعام 1447هـ، إذا مضى ثلاثون يوم عمل على اتخاذ أي من إجراءات التنفيذ الجبري الواردة في المادة السادسة والثلاثين ولم ينفذ المنفذ ضده التزامه، تأمر المحكمة -بناءً على طلب طالب التنفيذ- بحبسه لإجباره على التنفيذ.

فالحبس في النظام ليس الخطوة الأولى، ولا يكون إلا:
*   **بطلب من طالب التنفيذ.**
*   **بعد مهلة:** مضي ثلاثين يوم عمل على اتخاذ أي من إجراءات المادة السادسة والثلاثين دون أن ينفذ المنفذ ضده التزامه.

## 2. الأحوال التي لا يجوز فيها الحبس

نصت المادة السابعة والثلاثون على أحوال لا يجوز فيها حبس المنفذ ضده، وهي:
*   إذا لم يتجاوز الثامنة عشرة من عمره.
*   إذا ثبتت -بتقرير طبي معتمد- إصابته بمرض لا يتحمل معه الحبس.
*   إذا كانت امرأة حاملاً، أو لها طفل لم يتجاوز الثانية من عمره.
*   إذا كان المنفذ ضده أحد أصول طالب التنفيذ أو فروعه.

## 3. مدة الحبس ومكانه وبقاء الحق

*   **المدة:** لا تزيد على مائة وثمانين يوماً، ويجوز تمديدها مدة أخرى بناءً على طلب طالب التنفيذ.
*   **المكان:** يُنفَّذ الحبس بمعزل عن المسجونين في القضايا الجزائية.
*   **الحق باقٍ:** لا ينقضي الحق محل السند التنفيذي بانتهاء مدة الحبس.

## 4. ما يسبق الحبس: التنفيذ المباشر في المادة السادسة والثلاثين

نصت **المادة السادسة والثلاثون** على أنه إذا كان محل التنفيذ فعلاً أو امتناعاً عن فعل، ولم ينفذ المنفذ ضده التزامه خلال خمسة أيام عمل من إبلاغه بأمر التنفيذ (أو من تاريخ الإعلان)، اتُّخذت إجراءات التنفيذ الجبري الآتية:
*   تأمر المحكمة فوراً باستعمال القوة المختصة للقيام بما يلزم من إجراءات التنفيذ، ما لم يتطلب التنفيذ أن يقوم به المنفذ ضده بنفسه.
*   تخاطب المحكمة فوراً الجهة المختصة -عند الاقتضاء- لتنفيذ الحق محل السند التنفيذي.
*   فإن تعذر التنفيذ بذلك، أو اقتضى التنفيذ قيام المنفذ ضده به بنفسه ولم يقم به: تأمر المحكمة بمنعه من السفر -بطلب من طالب التنفيذ- وفق المادة التاسعة عشرة، وتفرض عليه غرامة لا تزيد على عشرة آلاف ريال يومياً عن كل يوم يمضي دون إتمام التنفيذ، في حدود ما تحدده اللائحة.

## 5. إذا كان محل التنفيذ مالاً: الحجز والإشعار الائتماني والغرامة والمنع من السفر

نصت **المادة الثامنة عشرة** على أنه إذا مضت خمسة أيام عمل من تاريخ إبلاغ المنفذ ضده بأمر التنفيذ (أو من تاريخ الإعلان) ولم ينفذ التزامه، بدأت فوراً إجراءات التنفيذ الجبري في الأموال، ما لم يقدم ضماناً بنكياً يكفي للوفاء بالحق، فيُمهل عشرة أيام عمل إضافية. وهذه الإجراءات:
*   **الإشعار الائتماني:** إشعار الجهات المرخص لها بتسجيل المعلومات الائتمانية بواقعة عدم التنفيذ.
*   **الحجز والتنفيذ:** حجز أموال المنفذ ضده وما يرد إليه مستقبلاً، والتنفيذ عليها، بما في ذلك مستحقاته لدى الجهات العامة.
*   **الغرامة اليومية:** للمحكمة أن تفرض غرامة لا تزيد على خمسة آلاف ريال يومياً عن كل يوم يمضي دون إتمام التنفيذ، في حدود ما تحدده اللائحة، ولها إلغاؤها أو إلغاء جزء منها إذا نفذ المنفذ ضده ما عليه.

ونصت **المادة التاسعة عشرة** على أنه إذا انقضت المدة المذكورة في الفقرة (١) من المادة الثامنة عشرة، تأمر المحكمة -بناءً على طلب طالب التنفيذ- بمنع المنفذ ضده من السفر إلى خارج المملكة مدة لا تتجاوز ثلاث سنوات، ويجوز تمديدها بطلب جديد على ألا تتجاوز مدد المنع ست سنوات، وينقضي الأمر بالمنع في جميع الأحوال بانتهاء طلب التنفيذ. وترفع المحكمة المنع في أحوال نصت عليها المادة نفسها، منها: حاجة المنفذ ضده إلى العلاج خارج المملكة بتقرير طبي معتمد، وأن يكون الدين من المبالغ اليسيرة وفق ما تحدده اللائحة، وأن يفصح المنفذ ضده عن أموال تكفي للوفاء بالدين.

## 6. هل أُلغي الحبس التنفيذي في النظام الجديد؟

لا. الحبس باقٍ في المادة السابعة والثلاثين من نظام التنفيذ لعام 1447هـ بالشروط والحدود المذكورة أعلاه. ولم نجد في نصوص النظام المنشورة في المكتبة نصاً آخر في الحبس غير المادة السابعة والثلاثين، وما ورد في المادة (الستين) من استثناء أوامر الحبس مما يجوز إسناده من إجراءات التنفيذ. وللاطلاع على النص الكامل للمواد ارجع إلى النظام في [المكتبة القانونية](https://nezamy.sa/laws/execution-law-1447h).

---

## أسئلة شائعة حول الحبس التنفيذي

**س: متى تأمر المحكمة بحبس المنفذ ضده في نظام التنفيذ لعام 1447هـ؟**
**ج:** نصت المادة السابعة والثلاثون على أن تأمر المحكمة -بناءً على طلب طالب التنفيذ- بحبس المنفذ ضده لإجباره على التنفيذ، إذا مضى ثلاثون يوم عمل على اتخاذ أي من إجراءات التنفيذ الجبري الواردة في المادة السادسة والثلاثين ولم ينفذ التزامه، بما لا يزيد على مائة وثمانين يوماً قابلة للتمديد.

**س: متى لا يجوز حبس المنفذ ضده؟**
**ج:** نصت المادة السابعة والثلاثون على أنه لا يجوز حبسه إذا لم يتجاوز الثامنة عشرة من عمره، أو ثبتت إصابته بمرض لا يتحمل معه الحبس بتقرير طبي معتمد، أو كانت امرأة حاملاً أو لها طفل لم يتجاوز الثانية من عمره، أو كان من أصول طالب التنفيذ أو فروعه.

**س: هل ينقضي الحق بانتهاء مدة الحبس؟**
**ج:** لا. نصت المادة السابعة والثلاثون على أن الحق محل السند التنفيذي لا ينقضي بانتهاء مدة الحبس، وأن الحبس يُنفَّذ بمعزل عن المسجونين في القضايا الجزائية.

---

## السند النظامي

*   **نظام التنفيذ لعام 1447هـ** (الصادر بالمرسوم الملكي رقم م/237 وتاريخ 1447/11/03هـ):
    *   **المادة (18):** إجراءات التنفيذ الجبري في الأموال والغرامة اليومية.
    *   **المادة (19):** المنع من السفر وحالات رفعه.
    *   **المادة (36):** التنفيذ الذي محله فعل أو امتناع عن فعل.
    *   **المادة (37):** الحبس التنفيذي وشروطه والأحوال التي لا يجوز فيها.
*   فريق [نظامي (nezamy.sa)](https://nezamy.sa) القانوني.
*   تنويه: المحتوى الوارد للتوعية النظامية، ولا يغني عن الاستشارة المهنية المباشرة.$l21b$, chr(13), '');
  v_aeo     jsonb := pg_catalog.replace($l21j$[{"question": "متى تأمر المحكمة بحبس المنفذ ضده في نظام التنفيذ لعام 1447هـ؟", "answer": "نصت المادة السابعة والثلاثون على أن تأمر المحكمة -بناءً على طلب طالب التنفيذ- بحبس المنفذ ضده لإجباره على التنفيذ، إذا مضى ثلاثون يوم عمل على اتخاذ أي من إجراءات التنفيذ الجبري الواردة في المادة السادسة والثلاثين ولم ينفذ التزامه، بما لا يزيد على مائة وثمانين يوماً قابلة للتمديد."}, {"question": "متى لا يجوز حبس المنفذ ضده؟", "answer": "نصت المادة السابعة والثلاثون على أنه لا يجوز حبسه إذا لم يتجاوز الثامنة عشرة من عمره، أو ثبتت إصابته بمرض لا يتحمل معه الحبس بتقرير طبي معتمد، أو كانت امرأة حاملاً أو لها طفل لم يتجاوز الثانية من عمره، أو كان من أصول طالب التنفيذ أو فروعه."}, {"question": "هل ينقضي الحق بانتهاء مدة الحبس؟", "answer": "لا. نصت المادة السابعة والثلاثون على أن الحق محل السند التنفيذي لا ينقضي بانتهاء مدة الحبس، وأن الحبس يُنفَّذ بمعزل عن المسجونين في القضايا الجزائية."}]$l21j$, chr(13), '')::jsonb;
  v_related text := pg_catalog.replace($l21r$نظام التنفيذ لعام 1447هـ (المرسوم الملكي رقم م/237 وتاريخ 1447/11/03هـ) — المادة (37) في الحبس التنفيذي، والمواد (18، 19، 36) في الإجراءات التي تسبقه$l21r$, chr(13), '');
begin
  if to_regclass('public.article_merge_backup_l20') is null then
    raise exception '20261220_74: run 20261215_80_l20_article_merge.sql first (it creates the backup table)';
  end if;
  select x.id, x.status, x.title, x.excerpt, x.body, x.aeo_pairs into a
    from public.articles x where x.slug = 'execution-imprisonment-conditions-saudi-2026' for update;
  if not found then
    raise notice '20261220_74: SKIPPED — no article execution-imprisonment-conditions-saudi-2026';
    return;
  end if;
  v_old_md5 := md5(pg_catalog.replace(coalesce(a.body, ''), chr(13), ''));
  if v_old_md5 = md5(v_body) and a.title = v_title then
    raise notice '20261220_74: execution-imprisonment conditions article rewritten on م/237: 0 (already this text)';
  elsif v_old_md5 = '4436afd3c0e3dcb6489600f46f13f34d' then
    insert into public.article_merge_backup_l20 (batch, article_id, slug, old_status, old_title, old_excerpt, old_body, old_aeo_pairs)
      values ('20261220_74', a.id, 'execution-imprisonment-conditions-saudi-2026', a.status, a.title, a.excerpt, a.body, a.aeo_pairs);
    update public.articles x
       set title = v_title, excerpt = v_excerpt, body = v_body, aeo_pairs = v_aeo, related_laws = v_related
     where x.id = a.id;
    raise notice '20261220_74: execution-imprisonment conditions article rewritten on م/237: 1 (old values in article_merge_backup_l20 batch 20261220_74)';
  else
    raise notice '20261220_74: SKIPPED — the article body (md5 %) is not the text read on 2026-11-29: edited since; nothing changed — show the owner this file''s text', v_old_md5;
  end if;
end
$fix$;

do $verify$
declare
  v_body text;
  v_aeo  text;
begin
  select body, aeo_pairs::text into v_body, v_aeo from public.articles where slug = 'execution-imprisonment-conditions-saudi-2026';
  if v_body is null then
    raise notice 'l21_execution_article_conditions_m237 verify: OK — no such article here (nothing to check)';
  elsif position('م/237' in v_body) > 0 then
    if position('م/53' in v_body) > 0 or position('إلغاء الحبس التنفيذي في نظام التنفيذ الجديد' in v_body) > 0
       or position('المادة 83' in coalesce(v_aeo, '')) > 0 or position('المادة 84' in coalesce(v_aeo, '')) > 0 then
      raise exception 'l21_execution_article_conditions_m237 verify: the article still cites م/53 / arts. 83-84 or claims abolition';
    end if;
    raise notice 'l21_execution_article_conditions_m237 verify: OK — the article cites م/237 (arts. 18, 19, 36, 37) and no longer م/53';
  else
    raise notice 'l21_execution_article_conditions_m237 verify: OK (SKIPPED case) — the article was not rewritten; see the notice above';
  end if;
end
$verify$;

commit;

select '20261220_74 execution-imprisonment conditions article on نظام التنفيذ 1447هـ (م/237), owner P-07' as migration,
       coalesce((select position('م/237' in a.body) > 0 and position('م/53' in a.body) = 0
                   from public.articles a where a.slug = 'execution-imprisonment-conditions-saudi-2026'), false) as ok;
