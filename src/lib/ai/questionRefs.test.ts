/**
 * questionRefs.test.ts — what a library question names outright, with the
 * owner's own questions from his live test (29 Oct).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/questionRefs.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { articleNumber, articleRefs, bareArticleNumbers, lawNames, stripFraming } from "./questionRefs.ts";

test("article numbers: digits, Arabic-Indic, brackets, ordinals", () => {
  assert.deepEqual(articleNumber(["77"]), { n: 77, used: 1 });
  assert.deepEqual(articleNumber(["(٧٧)"]), { n: 77, used: 1 });
  assert.deepEqual(articleNumber(["الأولى"]), { n: 1, used: 1 });
  assert.deepEqual(articleNumber(["العاشرة"]), { n: 10, used: 1 });
  assert.deepEqual(articleNumber(["الحادية", "عشرة"]), { n: 11, used: 2 });
  assert.deepEqual(articleNumber(["الثالثة", "والعشرون"]), { n: 23, used: 2 });
  assert.deepEqual(articleNumber(["الخامسة", "والسبعين"]), { n: 75, used: 2 });
  assert.deepEqual(articleNumber(["الثلاثون"]), { n: 30, used: 1 });
  assert.deepEqual(articleNumber(["المائة"]), { n: 100, used: 1 });
  assert.deepEqual(articleNumber(["الثانية", "من"]), { n: 2, used: 1 });
  for (const bad of [["0"], ["الحادية"], ["من"], [], ["12345"]]) assert.equal(articleNumber(bad), null, bad.join(" "));
});

test("articleRefs: the owner's «ما هي المادة الأولى من نظام العمل»", () => {
  assert.deepEqual(articleRefs("ما هي المادة الأولى من نظام العمل؟"), [{ law: "نظام العمل", article: 1 }]);
  assert.deepEqual(articleRefs("اشرح المادة (٧٧) من نظام العمل"), [{ law: "نظام العمل", article: 77 }]);
  assert.deepEqual(articleRefs("مادة 80 نظام العمل في الفصل"), [{ law: "نظام العمل", article: 80 }]);
  assert.deepEqual(articleRefs("المادة الثالثة والعشرون من نظام المرافعات الشرعية متى تطبق"), [
    { law: "نظام المرافعات الشرعية", article: 23 },
  ]);
});

test("articleRefs: no law named, no number, or a bare «النظام» → nothing", () => {
  assert.deepEqual(articleRefs("ما هي المادة الأولى؟"), []);
  assert.deepEqual(articleRefs("المادة من نظام العمل"), []);
  assert.deepEqual(articleRefs("المادة الأولى من النظام"), []);
  assert.deepEqual(articleRefs(""), []);
});

test("articleRefs: at most `max`, each once", () => {
  const q = "قارن المادة 1 من نظام العمل والمادة 2 من نظام العمل والمادة 3 من نظام العمل";
  assert.equal(articleRefs(q, 2).length, 2);
  assert.equal(articleRefs(q).length, 3);
  assert.equal(articleRefs("المادة 1 من نظام العمل ثم المادة 1 من نظام العمل").length, 1);
});

test("20 Dec: an article in brackets belongs to the law before it, not to the next one named", () => {
  // What the file reader wrote of a judgment; article 8 was read as the regulation's.
  const read = "تم الاحتجاج بنظام المرافعات أمام ديوان المظالم (المادة الثامنة)، واللائحة التنفيذية للموارد البشرية في الخدمة المدنية (المادة 231).";
  assert.deepEqual(articleRefs(read), [
    { law: "نظام المرافعات أمام ديوان المظالم", article: 8 },
    { law: "اللائحة التنفيذية للموارد البشرية", article: 231 },
  ]);
  // Brackets before the law, and no law before them: the law after, as always.
  assert.deepEqual(articleRefs("(المادة 81) من نظام العمل"), [{ law: "نظام العمل", article: 81 }]);
  assert.deepEqual(articleRefs("في نظام الإثبات كلام طويل ثم (المادة 81) من نظام العمل"), [{ law: "نظام العمل", article: 81 }]);
});

test("bareArticleNumbers: «المادة الأولى» with no law after it, for the law page the reader is on", () => {
  assert.deepEqual(bareArticleNumbers("ما هي المادة الأولى؟"), [1]);
  assert.deepEqual(bareArticleNumbers("اشرح المادة 77 والمادة 80"), [77, 80]);
  assert.deepEqual(bareArticleNumbers("المادة الأولى من نظام العمل"), []);
  assert.deepEqual(bareArticleNumbers("ما حقوق العامل"), []);
});

test("lawNames: a named law ends at a stop word or a number", () => {
  assert.deepEqual(lawNames("ما حقوق المستفيد في نظام الضمان الاجتماعي؟"), ["نظام الضمان الاجتماعي"]);
  assert.deepEqual(lawNames("لائحة الجزاءات في نظام العمل"), ["لائحة الجزاءات", "نظام العمل"]);
  assert.deepEqual(lawNames("نظام العمل 1426"), ["نظام العمل"]);
  assert.deepEqual(lawNames("هل يطبق النظام على العامل"), []);
  assert.deepEqual(lawNames("تعريف عقد البيع"), []);
});

test("stripFraming: the owner's «تعريف عقد البيع» → «عقد البيع»", () => {
  assert.equal(stripFraming("تعريف عقد البيع"), "عقد البيع");
  assert.equal(stripFraming("ما هو مفهوم الإقالة"), "الإقالة");
  assert.equal(stripFraming("المادة الأولى نظام العمل"), "نظام العمل");
  assert.equal(stripFraming("نص المادة 77 العمل"), "العمل");
  assert.equal(stripFraming("المادة الحادية عشرة الأجر"), "الأجر");
  assert.equal(stripFraming("تعريف"), "");
  // Words that carry meaning stay.
  assert.equal(stripFraming("فسخ عقد العمل"), "فسخ عقد العمل");
});

test("articleRefs: the shapes the 14-Dec backtest found unread", () => {
  const one = (q: string) => articleRefs(q).map((r) => `${r.law}|${r.article}`);
  for (const q of ["المادة 81 في نظام العمل", "نظام العمل المادة 81", "مادة رقم 81 من نظام العمل", "نص المادة 81 بنظام العمل", "م/81 من نظام العمل", "المادة 81 من قانون العمل السعودي", "المَادَّةُ 81 مِنْ نِظَامِ العَمَلِ"]) {
    assert.deepEqual(one(q), ["نظام العمل|81"], q);
  }
  assert.deepEqual(one("المادة التاسعة بعد المائة من نظام العمل"), ["نظام العمل|109"]);
  assert.deepEqual(one("المواد من 80 إلى 82 من نظام العمل"), ["نظام العمل|80", "نظام العمل|81", "نظام العمل|82"]);
  assert.deepEqual(one("المادتين 74 و75 من نظام العمل"), ["نظام العمل|74", "نظام العمل|75"]);
  assert.equal(articleRefs("المادة 3 من نظام الشركات لعام 1437")[0].year, 1437);
  assert.deepEqual(one("م/٣٨ من النظام الأساسي للحكم"), ["النظام الأساسي للحكم|38"]);
  assert.deepEqual(one("ما المرسوم الملكي م/51"), []);
  assert.deepEqual(one("مرسوم ملكي م/38 من النظام الأساسي للحكم"), []);
});

test("topic routing recognises statutory terms across paraphrases without selecting article numbers", async () => {
  const { concepts, coverage, subjectLaws, principleConcepts, MAX_CONCEPTS } = await import("./questionSearch.ts");
  for (const [q, slug, relevant] of [
    ["هل للموظف مكافأة عند نهاية الخدمة؟", "labor-law", "مكافأة عن مدة خدمة العامل"],
    ["How many hours may an employee work?", "labor-law", "تشغيل العامل ساعات العمل"],
    ["من يتحمل عبء الإثبات في النزاع؟", "evidence-law-qadha-edition", "البينة على المدعي"],
    ["إلغاء العقد بإرادة منفردة", "civil-transactions-law", "العقد ونقضه أو تعديله"],
    ["هل معالجة بياناتي الشخصية مسموحة؟", "personal-data-protection-law", "معالجة البيانات الشخصية"],
    ["ميعاد الاعتراض أمام ديوان المظالم", "grievance-board-litigation-law", "مدة الاعتراض على الحكم"],
    ["نزاع من اختصاص المحاكم التجارية بين الشركاء", "commercial-courts-law", "تختص المحكمة بالمنازعات"],
    ["ما عقوبة التزوير؟", "forgery-crimes-penal-law", "عقوبة تزوير محرر"],
    ["متى يعتبر النشاط تستر تجاري؟", "anti-concealment-law", "التستر وممارسة النشاط"],
    ["إفشاء وثائق سرية", "classified-documents-disclosure-penalties-law", "إفشاء الوثائق السرية"],
  ]) {
    assert.equal(subjectLaws(q)[0], slug, q);
    assert.ok(concepts(q).length <= MAX_CONCEPTS);
    assert.ok(coverage(relevant, concepts(q)).words >= 2, q);
  }
  assert.equal(coverage("عقوبة الشتم", principleConcepts("أريد مبادئ قضائية عن الشتيمة")).words, 1);
});

test("a subject asked in two words is searched without the joined «ل» and framing words", async () => {
  const { concepts, subjectLaws } = await import("./questionSearch.ts");
  const words = concepts("ما الحد الأقصى لساعات العمل؟").map((c) => c.words[0]);
  assert.deepEqual(words.slice(0, 2), ["ساعات", "العمل"]);
  assert.ok(!words.includes("الحد") && !words.includes("الأقصى"));
  assert.ok(words.includes("تشغيل"));
  assert.deepEqual(subjectLaws("ساعات العمل"), ["labor-law"]);
});

test("a law called without «نظام»: read by its whole title anywhere, by one word only beside the article", () => {
  const one = (text: string) => articleRefs(text).map((r) => [r.law, r.article]);
  for (const text of [
    "المادة 76 الفقرة الثانية من المرافعات الشرعية", "المادة 76 وما بعدها من المرافعات الشرعية", "المادة 76 المنصوص عليها في المرافعات الشرعية",
    "في المرافعات الشرعية، المادة 76", "المادة (76/2) من المرافعات الشرعية",
  ]) assert.deepEqual(one(text), [["نظام المرافعات الشرعية", 76]], text);
  assert.deepEqual(one("المادة 14 فقرة 2 من الإثبات"), [["نظام الإثبات", 14]]);
  assert.deepEqual(one("المادة 34 الفقرة الأولى من التنفيذ"), [["نظام التنفيذ", 34]]);
  assert.deepEqual(one("في الإثبات، المادة 14"), [["نظام الإثبات", 14]]);
  for (const text of ["المادة (40): تمتنع الجمعية بأي حال من الأحوال عن طلب التبرعات", "المادة 5 تسري على كل شركة من الشركات المرخص لها", "المادة 88 إلا في الأحوال الآتية"]) {
    assert.deepEqual(one(text), [], text);
  }
});
