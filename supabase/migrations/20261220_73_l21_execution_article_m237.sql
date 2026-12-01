-- =============================================================================
-- Migration: 20261220_73_l21_execution_article_m237.sql   (verify id: l21_execution_article_m237)
-- =============================================================================
-- PURPOSE (batch l21, owner v4.5 P-07 — closes the file l20 left on hold)
--
--   The owner (1-Dec-2026, P-07): update the execution-imprisonment article
--   «وفق النص الساري في المكتبة: نظام التنفيذ لعام 1447هـ (م/237)». l20's
--   20261215_81 had only removed the claim that imprisonment was abolished and
--   kept arts. 83/84 of the older law (م/53). This file rewrites the article
--   cancellation-execution-imprisonment-saudi-2026 on the text of م/237 alone:
--
--     art. 18  execution on money: credit-information notice, seizure of
--              present and future money, a daily fine up to 5,000 SAR;
--     art. 19  travel ban up to 3 years (extendable, 6 at most) and the cases
--              where it is lifted;
--     art. 36  direct execution (an act or an abstention): the competent force,
--              the competent body, then travel ban and a daily fine up to
--              10,000 SAR;
--     art. 37  imprisonment to compel the party, after 30 working days of the
--              art. 36 measures, at most 180 days (extendable on request); its
--              five exemptions; served apart from criminal prisoners; the right
--              does not lapse when the imprisonment ends.
--
--   WHERE THE TEXT WAS READ (rule: never invent legal facts): the platform's
--   public library page of «نظام التنفيذ لعام 1447ه» (execution-law-1447h,
--   shown «ساري») — the opening words of arts. 18, 19, 36, 37 and 60 read
--   there on 2026-12-01 match — and the owner's own library source file of
--   the same law (full text of the four articles). The article PARAPHRASES
--   them faithfully, with no verbatim quotation: the public page shows only
--   the opening words, and the live wording differs slightly from the older
--   source copy («يوم عمل» / «يوماً عمل»), so no sentence is put in quotes
--   that the reader could not find word for word.
--   Only arts. 37 and 60 of م/237 mention imprisonment. Effective date: the
--   decree says 180 days after publication (published 1447/11/14هـ), i.e.
--   late October 2026 — before this batch.
--   Nothing is said about the older law (م/53); no court ruling is cited.
--
-- GUARD: md5(body without CR) equals the body read live on 2026-11-29
--   (387f81f4…, before l20) or the body 20261215_81 wrote (1dba6ed3…) →
--   backup into public.article_merge_backup_l20 (batch '20261220_73'), then
--   title, excerpt, body, aeo_pairs, related_laws are written; already this
--   body → nothing; anything else → SKIPPED notice (an admin edited it: the
--   owner decides). One row at most (by slug).
--
-- NOTE: the l20 _verify check «l20 execution imprisonment …» pins the l20
--   body's md5, so it reads false after this file — expected; this file's own
--   _verify block (l21_execution_article_m237) replaces it.
--
-- HOW TO RUN (after 20261215_80, which creates the backup table; _81 may or
--   may not have run; before or after the deploy — no code depends on it):
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 \
--     < supabase/migrations/20261220_73_l21_execution_article_m237.sql
--   Expect: NOTICE  20261220_73: execution-imprisonment article rewritten on م/237: 1 (from …)
--           (0 on a re-run), NOTICE  l21_execution_article_m237 verify: OK, and a row with `t`.
-- =============================================================================
set lock_timeout = '5s';

begin;

do $fix$
declare
  a record;
  v_old_md5 text;
  v_title   text := pg_catalog.replace($l21t$الحبس التنفيذي في نظام التنفيذ لعام 1447هـ: متى يُحكم به، وما الإجراءات في التنفيذ على الأموال$l21t$, chr(13), '');
  v_excerpt text := pg_catalog.replace($l21e$هل أُلغي الحبس التنفيذي؟ في نظام التنفيذ لعام 1447هـ (المرسوم الملكي م/237) يبقى الحبس وسيلة لإجبار المنفذ ضده على التنفيذ المباشر بشروط المادة السابعة والثلاثين، وينظّم النظام التنفيذ على الأموال بالحجز والإشعار الائتماني والغرامة والمنع من السفر.$l21e$, chr(13), '');
  v_body    text := pg_catalog.replace($l21b$# الحبس التنفيذي في نظام التنفيذ لعام 1447هـ: متى يُحكم به، وما الإجراءات في التنفيذ على الأموال

صدر نظام التنفيذ الجديد بالمرسوم الملكي رقم (م/237) وتاريخ 1447/11/03هـ، وهو النظام الساري اليوم في المكتبة القانونية لمنصة [نظامي (nezamy.sa)](https://nezamy.sa). ويتساءل كثير من الدائنين والمدينين: هل أُلغي الحبس التنفيذي؟

والجواب من نص النظام: لم يُلغَ الحبس، وإنما نظّمه النظام في المادة (السابعة والثلاثين) وسيلةً لإجبار المنفذ ضده على التنفيذ، وربطه بإجراءات التنفيذ الجبري الواردة في المادة (السادسة والثلاثين)، وهي الخاصة بالتنفيذ الذي يكون محله فعلاً أو امتناعاً عن فعل. أما التنفيذ على الأموال فقد رتّب له النظام إجراءات أخرى في المادتين (الثامنة عشرة) و(التاسعة عشرة).

---

## جدول المحتويات
* [1. التنفيذ على الأموال: الحجز والإشعار الائتماني والغرامة](#1-التنفيذ-على-الأموال-الحجز-والإشعار-الائتماني-والغرامة)
* [2. المنع من السفر وحالات رفعه](#2-المنع-من-السفر-وحالات-رفعه)
* [3. التنفيذ المباشر: إذا كان محل التنفيذ فعلاً أو امتناعاً عن فعل](#3-التنفيذ-المباشر-إذا-كان-محل-التنفيذ-فعلاً-أو-امتناعاً-عن-فعل)
* [4. الحبس التنفيذي وشروطه والأحوال التي لا يجوز فيها](#4-الحبس-التنفيذي-وشروطه-والأحوال-التي-لا-يجوز-فيها)
* [أسئلة شائعة حول الحبس التنفيذي](#أسئلة-شائعة-حول-الحبس-التنفيذي)
* [السند النظامي](#السند-النظامي)

## 1. التنفيذ على الأموال: الحجز والإشعار الائتماني والغرامة

نصت **المادة الثامنة عشرة** من نظام التنفيذ على أنه إذا مضت خمسة أيام عمل من تاريخ إبلاغ المنفذ ضده بأمر التنفيذ (أو من تاريخ الإعلان) ولم ينفذ التزامه، بدأت فوراً إجراءات التنفيذ الجبري في الأموال، ما لم يقدم ضماناً بنكياً يكفي للوفاء بالحق، فيُمهل عشرة أيام عمل إضافية. وهذه الإجراءات بحسب المادة:
*   **الإشعار الائتماني:** إشعار الجهات المرخص لها بتسجيل المعلومات الائتمانية بواقعة عدم التنفيذ.
*   **الحجز والتنفيذ:** حجز أموال المنفذ ضده وما يرد إليه مستقبلاً، والتنفيذ عليها، بما في ذلك مستحقاته لدى الجهات العامة.
*   **الغرامة اليومية:** للمحكمة أن تفرض غرامة لا تزيد على خمسة آلاف ريال يومياً عن كل يوم يمضي دون إتمام التنفيذ، في حدود ما تحدده اللائحة، ولها إلغاؤها أو إلغاء جزء منها إذا نفذ المنفذ ضده ما عليه.

## 2. المنع من السفر وحالات رفعه

ونصت **المادة التاسعة عشرة** على أنه إذا انقضت المدة المذكورة في الفقرة (١) من المادة الثامنة عشرة، تأمر المحكمة -بناءً على طلب طالب التنفيذ- بمنع المنفذ ضده من السفر إلى خارج المملكة مدة لا تتجاوز ثلاث سنوات، ويجوز تمديدها بطلب جديد على ألا تتجاوز مدد المنع ست سنوات، وينقضي الأمر بالمنع في جميع الأحوال بانتهاء طلب التنفيذ.

وترفع المحكمة المنع من السفر في أحوال نصت عليها الفقرة (٣) من المادة نفسها، منها: حاجة المنفذ ضده إلى العلاج خارج المملكة بتقرير طبي معتمد، وأن يكون الدين من المبالغ اليسيرة وفق ما تحدده اللائحة، وأن يفصح المنفذ ضده عن أموال تكفي للوفاء بالدين.

## 3. التنفيذ المباشر: إذا كان محل التنفيذ فعلاً أو امتناعاً عن فعل

ونصت **المادة السادسة والثلاثون** على أنه إذا كان محل التنفيذ فعلاً أو امتناعاً عن فعل، ولم ينفذ المنفذ ضده التزامه خلال خمسة أيام عمل من إبلاغه بأمر التنفيذ (أو من تاريخ الإعلان)، اتُّخذت إجراءات التنفيذ الجبري الآتية:
*   تأمر المحكمة فوراً باستعمال القوة المختصة للقيام بما يلزم من إجراءات التنفيذ، ما لم يتطلب التنفيذ أن يقوم به المنفذ ضده بنفسه.
*   تخاطب المحكمة فوراً الجهة المختصة -عند الاقتضاء- لتنفيذ الحق محل السند التنفيذي.
*   فإن تعذر التنفيذ بذلك، أو اقتضى التنفيذ قيام المنفذ ضده به بنفسه ولم يقم به: تأمر المحكمة بمنعه من السفر -بطلب من طالب التنفيذ- وفق المادة التاسعة عشرة، وتفرض عليه غرامة لا تزيد على عشرة آلاف ريال يومياً عن كل يوم يمضي دون إتمام التنفيذ، في حدود ما تحدده اللائحة.

## 4. الحبس التنفيذي وشروطه والأحوال التي لا يجوز فيها

نظّمت **المادة السابعة والثلاثون** الحبس التنفيذي على النحو الآتي:
*   **بطلب من طالب التنفيذ وبعد مهلة محددة:** إذا مضى ثلاثون يوم عمل على اتخاذ أي من إجراءات التنفيذ الجبري الواردة في المادة السادسة والثلاثين ولم ينفذ المنفذ ضده التزامه، تأمر المحكمة -بناءً على طلب طالب التنفيذ- بحبسه لإجباره على التنفيذ.
*   **مدة محددة:** لا تزيد على مائة وثمانين يوماً، ويجوز تمديدها مدة أخرى بناءً على طلب طالب التنفيذ.
*   **أحوال لا يجوز فيها الحبس:** إذا لم يتجاوز المنفذ ضده الثامنة عشرة من عمره، أو ثبتت -بتقرير طبي معتمد- إصابته بمرض لا يتحمل معه الحبس، أو كانت امرأة حاملاً أو لها طفل لم يتجاوز الثانية من عمره، أو كان المنفذ ضده أحد أصول طالب التنفيذ أو فروعه.
*   **مكان الحبس:** يُنفَّذ بمعزل عن المسجونين في القضايا الجزائية.
*   **الحق باقٍ:** لا ينقضي الحق محل السند التنفيذي بانتهاء مدة الحبس.

ولم نجد في نصوص نظام التنفيذ لعام 1447هـ المنشورة في المكتبة نصاً آخر في الحبس غير المادة السابعة والثلاثين، وما ورد في المادة (الستين) من استثناء أوامر الحبس مما يجوز إسناده من إجراءات التنفيذ. وللاطلاع على النص الكامل للمواد ارجع إلى النظام في [المكتبة القانونية](https://nezamy.sa/laws/execution-law-1447h).

---

## أسئلة شائعة حول الحبس التنفيذي

**س: هل أُلغي الحبس التنفيذي في نظام التنفيذ الجديد لعام 1447هـ؟**
**ج:** لا. نصت المادة السابعة والثلاثون من نظام التنفيذ لعام 1447هـ على أن تأمر المحكمة -بناءً على طلب طالب التنفيذ- بحبس المنفذ ضده لإجباره على التنفيذ، إذا مضى ثلاثون يوم عمل على اتخاذ أي من إجراءات التنفيذ الجبري الواردة في المادة السادسة والثلاثين ولم ينفذ التزامه، بما لا يزيد على مائة وثمانين يوماً قابلة للتمديد.

**س: ما الإجراءات التي ينص عليها النظام إذا كان محل التنفيذ مالاً؟**
**ج:** نصت المادة الثامنة عشرة على إشعار الجهات المرخص لها بتسجيل المعلومات الائتمانية، وحجز أموال المنفذ ضده وما يرد إليه مستقبلاً والتنفيذ عليها، وأجازت للمحكمة فرض غرامة لا تزيد على خمسة آلاف ريال يومياً، ونصت المادة التاسعة عشرة على منعه من السفر بطلب من طالب التنفيذ.

**س: متى لا يجوز حبس المنفذ ضده؟**
**ج:** نصت الفقرة (٢) من المادة السابعة والثلاثين على أنه لا يجوز حبسه إذا لم يتجاوز الثامنة عشرة من عمره، أو ثبتت إصابته بمرض لا يتحمل معه الحبس بتقرير طبي معتمد، أو كانت امرأة حاملاً أو لها طفل لم يتجاوز الثانية من عمره، أو كان من أصول طالب التنفيذ أو فروعه.

---

## السند النظامي

*   **نظام التنفيذ لعام 1447هـ** (الصادر بالمرسوم الملكي رقم م/237 وتاريخ 1447/11/03هـ):
    *   **المادة (18):** إجراءات التنفيذ الجبري في الأموال والغرامة اليومية.
    *   **المادة (19):** المنع من السفر وحالات رفعه.
    *   **المادة (36):** التنفيذ الذي محله فعل أو امتناع عن فعل.
    *   **المادة (37):** الحبس التنفيذي وشروطه والأحوال التي لا يجوز فيها.
*   فريق [نظامي (nezamy.sa)](https://nezamy.sa) القانوني.
*   تنويه: المحتوى الوارد للتوعية النظامية، ولا يغني عن الاستشارة المهنية المباشرة.$l21b$, chr(13), '');
  v_aeo     jsonb := pg_catalog.replace($l21j$[{"question": "هل أُلغي الحبس التنفيذي في نظام التنفيذ الجديد لعام 1447هـ؟", "answer": "لا. نصت المادة السابعة والثلاثون من نظام التنفيذ لعام 1447هـ على أن تأمر المحكمة -بناءً على طلب طالب التنفيذ- بحبس المنفذ ضده لإجباره على التنفيذ، إذا مضى ثلاثون يوم عمل على اتخاذ أي من إجراءات التنفيذ الجبري الواردة في المادة السادسة والثلاثين ولم ينفذ التزامه، بما لا يزيد على مائة وثمانين يوماً قابلة للتمديد."}, {"question": "ما الإجراءات التي ينص عليها النظام إذا كان محل التنفيذ مالاً؟", "answer": "نصت المادة الثامنة عشرة على إشعار الجهات المرخص لها بتسجيل المعلومات الائتمانية، وحجز أموال المنفذ ضده وما يرد إليه مستقبلاً والتنفيذ عليها، وأجازت للمحكمة فرض غرامة لا تزيد على خمسة آلاف ريال يومياً، ونصت المادة التاسعة عشرة على منعه من السفر بطلب من طالب التنفيذ."}, {"question": "متى لا يجوز حبس المنفذ ضده؟", "answer": "نصت الفقرة (٢) من المادة السابعة والثلاثين على أنه لا يجوز حبسه إذا لم يتجاوز الثامنة عشرة من عمره، أو ثبتت إصابته بمرض لا يتحمل معه الحبس بتقرير طبي معتمد، أو كانت امرأة حاملاً أو لها طفل لم يتجاوز الثانية من عمره، أو كان من أصول طالب التنفيذ أو فروعه."}]$l21j$, chr(13), '')::jsonb;
  v_related text := pg_catalog.replace($l21r$نظام التنفيذ لعام 1447هـ (المرسوم الملكي رقم م/237 وتاريخ 1447/11/03هـ) — المواد (18، 19، 36، 37) في التنفيذ على الأموال والتنفيذ المباشر والحبس التنفيذي$l21r$, chr(13), '');
begin
  if to_regclass('public.article_merge_backup_l20') is null then
    raise exception '20261220_73: run 20261215_80_l20_article_merge.sql first (it creates the backup table)';
  end if;
  select x.id, x.status, x.title, x.excerpt, x.body, x.aeo_pairs into a
    from public.articles x where x.slug = 'cancellation-execution-imprisonment-saudi-2026' for update;
  if not found then
    raise notice '20261220_73: SKIPPED — no article cancellation-execution-imprisonment-saudi-2026';
    return;
  end if;
  v_old_md5 := md5(pg_catalog.replace(coalesce(a.body, ''), chr(13), ''));
  if v_old_md5 = md5(v_body) and a.title = v_title then
    raise notice '20261220_73: execution-imprisonment article rewritten on م/237: 0 (already this text)';
  elsif v_old_md5 in ('387f81f46030b301b0eda648ac31bb1e', '1dba6ed3ba2ebae88c3e53d6e824f77e') then
    insert into public.article_merge_backup_l20 (batch, article_id, slug, old_status, old_title, old_excerpt, old_body, old_aeo_pairs)
      values ('20261220_73', a.id, 'cancellation-execution-imprisonment-saudi-2026', a.status, a.title, a.excerpt, a.body, a.aeo_pairs);
    update public.articles x
       set title = v_title, excerpt = v_excerpt, body = v_body, aeo_pairs = v_aeo, related_laws = v_related
     where x.id = a.id;
    raise notice '20261220_73: execution-imprisonment article rewritten on م/237: 1 (from the % body; old values in article_merge_backup_l20 batch 20261220_73)',
      case when v_old_md5 = '1dba6ed3ba2ebae88c3e53d6e824f77e' then 'l20 (20261215_81)' else 'pre-l20' end;
  else
    raise notice '20261220_73: SKIPPED — the article body (md5 %) is neither the pre-l20 nor the l20 text: edited since; nothing changed — show the owner this file''s text', v_old_md5;
  end if;
end
$fix$;

do $verify$
declare
  v_body text;
  v_aeo  text;
begin
  select body, aeo_pairs::text into v_body, v_aeo from public.articles where slug = 'cancellation-execution-imprisonment-saudi-2026';
  if v_body is null then
    raise notice 'l21_execution_article_m237 verify: OK — no such article here (nothing to check)';
  elsif position('م/237' in v_body) > 0 then
    if position('م/53' in v_body) > 0 or position('حقيقة إلغاء الحبس' in v_body) > 0 or position('نعم، اعتمد النظام الجديد' in coalesce(v_aeo, '')) > 0 then
      raise exception 'l21_execution_article_m237 verify: the article still cites م/53 or claims abolition';
    end if;
    raise notice 'l21_execution_article_m237 verify: OK — the article cites م/237 (arts. 18, 19, 36, 37) and no longer م/53';
  else
    raise notice 'l21_execution_article_m237 verify: OK (SKIPPED case) — the article was not rewritten; see the notice above';
  end if;
end
$verify$;

commit;

select '20261220_73 execution-imprisonment article on نظام التنفيذ 1447هـ (م/237), owner P-07' as migration,
       coalesce((select position('م/237' in a.body) > 0 and position('م/53' in a.body) = 0
                   from public.articles a where a.slug = 'cancellation-execution-imprisonment-saudi-2026'), false) as ok;
