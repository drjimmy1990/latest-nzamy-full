/**
 * Release 29, C1 (b) and (c): the same law written another way is the same law, two laws are never
 * one, and the number of a contract's own clause is not an article of a law.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { checkCitations, cleanCited, documentRefs } from "./citationCheck.ts";
import { ARTICLES, fakeLibrary, LAWS } from "./citationGate.test-helper.ts";

const refs = (text: string, contract = false) => documentRefs([text], { contract }).map((r) => [r.law, r.article]);
const check = (text: string, laws = LAWS, articles = ARTICLES) => checkCitations(fakeLibrary(laws, articles) as never, documentRefs([text]));
const listed = (law: string, article: number, laws = LAWS, articles = ARTICLES) =>
  checkCitations(fakeLibrary(laws, articles) as never, cleanCited([{ law, article }]));

test("(b) the same law under its harmless longer names is found, in a text and in the model's list", async () => {
  for (const name of [
    "نظام العمل السعودي",
    "نظام العمل في المملكة العربية السعودية",
    "نظام العمل بالمملكة العربية السعودية",
    "نظام العمل الصادر بالمرسوم الملكي رقم م/51 وتاريخ 23/8/1426هـ",
    "نظام العمل ولائحته التنفيذية",
    "نظام العمل وتعديلاته",
    "نِظام العَمَل",
    "قانون العمل السعودي",
  ]) {
    assert.deepEqual((await check(`استناداً إلى المادة 80 من ${name}.`)).map((r) => [r.status, r.law_title]), [["ok", "نظام العمل"]], name);
    assert.deepEqual((await listed(name, 80)).map((r) => r.status), ["ok"], `listed: ${name}`);
  }
  assert.equal((await listed("نظام المعاملات المدنيه السعودي", 94))[0].status, "ok");
  assert.equal((await listed("نظام الاثبات", 3))[0].status, "ok");
});

test("(b) a title that carries the suffix itself is found by the short name, the law in force first", async () => {
  const laws = [
    { slug: "sharia-old", title: "نظام المرافعات الشرعية", status: "repealed" },
    { slug: "sharia", title: "نظام المرافعات الشرعية ولائحته التنفيذية" },
    { slug: "sama", title: "نظام البنك المركزي السعودي" },
  ];
  const articles = [{ law_slug: "sharia-old", number: 5, status: "repealed" }, { law_slug: "sharia", number: 5 }, { law_slug: "sama", number: 5 }];
  const [r] = await listed("نظام المرافعات الشرعية", 5, laws, articles);
  assert.deepEqual([r.status, r.library_id], ["ok", "sharia__art-5"]);
  assert.equal((await listed("نظام البنك المركزي السعودي", 5, laws, articles))[0].status, "ok");
});

const PAIRS: Array<[string, string, string]> = [
  ["نظام العمل", "نظام العمل التطوعي", "labor"],
  ["نظام الشركات", "نظام الشركات المهنية", "companies"],
  ["نظام التنفيذ", "نظام التنفيذ أمام ديوان المظالم", "execution"],
];
for (const [short, long, slug] of PAIRS) {
  test(`(b) «${short}» and «${long}» are two laws, whichever of them the library has`, async () => {
    const both = [...LAWS, { slug: "long", title: long }];
    const articles = [...ARTICLES, { law_slug: "long", number: 3 }];
    const title = LAWS.find((l) => l.slug === slug)!.title;
    for (const text of [`وفق المادة 5 من ${long} يلتزم الطرف بما يأتي`, `وفق المادة 5 من ${long}.`]) {
      const missing = (await check(text))[0];
      assert.deepEqual([missing.status, missing.missing], ["not_found", "law"], `${text}: the longer law is not in the library`);
      const present = (await check(text, both, articles))[0];
      assert.deepEqual([present.status, present.missing, present.law_title], ["not_found", "article", long], text);
    }
    assert.equal((await listed(long, 5))[0].status, "not_found");
    assert.equal((await listed(long, 3, both, articles))[0].library_id, "long__art-3");
    assert.equal((await listed(short, 5, both, articles))[0].law_title, title);
    // Only the longer law is there: the short name is not it.
    assert.equal((await listed(short, 3, [{ slug: "long", title: long }], articles))[0].status, "not_found");
  });
}

test("(b) the words after a law's name are not part of it", async () => {
  for (const tail of ["يستحق العامل المكافأة كاملة", "السعودي يستحق العامل المكافأة", "ويستحق العامل المكافأة", "العامل حق ترك العمل", "المشار إليها أعلاه", "صاحب العمل بالتعويض", "رقم م 51", "لا يجوز الاتفاق على خلافها", "في حال انتهاء العقد يستحق العامل"]) {
    const [r] = await check(`وفق المادة 80 من نظام العمل ${tail}`);
    assert.deepEqual([r.law.replace(/ السعودي$/u, ""), r.status], ["نظام العمل", "ok"], tail);
  }
});

test("(b) a name that goes on past «من» or «على» is read whole", async () => {
  const laws = [...LAWS, { slug: "abuse", title: "نظام الحماية من الإيذاء" }, { slug: "expropriation", title: "نظام نزع ملكية العقارات للمنفعة العامة ووضع اليد المؤقت على العقار" }];
  const articles = [...ARTICLES, { law_slug: "abuse", number: 13 }, { law_slug: "expropriation", number: 7 }];
  assert.equal((await check("تعاقب المادة 13 من نظام الحماية من الإيذاء كل من يرتكبه", laws, articles))[0].library_id, "abuse__art-13");
  assert.equal((await check("وفق المادة 7 من نظام نزع ملكية العقارات للمنفعة العامة ووضع اليد المؤقت على العقار يعوض المالك", laws, articles))[0].library_id, "expropriation__art-7");
});

test("(c) a clause heading is the contract's own numbering, never an article of a law", () => {
  for (const heading of [
    "المادة 12: القانون الواجب التطبيق",
    "الماده ١٢: القانون الواجب التطبيق",
    "المادة (12) القانون الواجب التطبيق",
    "## المادة الثانية عشرة - القانون الواجب التطبيق والاختصاص القضائي",
    "المادة الثانية عشرة – الاختصاص القضائي",
    "المادة 12: النظام المطبق وتسوية المنازعات",
  ]) {
    assert.deepEqual(refs(heading, true), [], heading);
    assert.deepEqual(refs(heading), [], `outside a contract too: ${heading}`);
  }
  for (const clause of [
    "المادة 12: يخضع هذا العقد لنظام العمل السعودي",
    "المادة ١٢ - الأنظمة المطبقة: تسري أحكام نظام المعاملات المدنية على هذا العقد",
    "المادة الثانية عشرة – الاختصاص القضائي: تنظر المحاكم المختصة في النزاع وفق نظام الإثبات",
    "المادة 3: نظام العمل وساعات الدوام",
    "المادة (8) يلتزم الطرف الثاني بأحكام نظام العمل",
    "تنص المادة الثامنة على مدة إشعار أقل مما يسمح به نظام العمل",
    "المادة 8 تخالف المقرر في نظام العمل",
    "م 8: يلتزم الطرف الأول بنظام العمل",
    "نظام العمل الصادر بالمرسوم الملكي رقم م/51",
    "المادة 8 (الإنهاء) تحيل إلى نظام العمل",
    "تعدّل المادة 8 بما يتوافق مع نظام العمل",
    "يتعارض مع نظام العمل، لذا تعدل المادة 8 لتصبح",
    "المادة 8 والمادة 9 من هذا العقد تخالفان نظام العمل",
  ]) assert.deepEqual(refs(clause, true), [], clause);
});

test("(c) a number that names the document itself never borrows the next law", () => {
  assert.deepEqual(refs("المادة الثامنة من هذا العقد تخالف المادة 80 من نظام العمل"), [["نظام العمل", 80]]);
  assert.deepEqual(refs("المادة 8 من العقد مخالفة لنظام العمل"), []);
  assert.deepEqual(refs("المادة (4) من الاتفاقية تحيل إلى نظام الشركات"), []);
  assert.deepEqual(refs("المادة الخامسة: التزامات الطرف الثاني وفق المادة 80 من نظام العمل", true), [["نظام العمل", 80]]);
});

test("(c) in a contract, a citation tied to its law is still read, the law before or after the number", () => {
  for (const text of [
    "المادة 80 من نظام العمل",
    "نظام العمل، المادة 80: يستحق العامل",
    "نظام العمل (المادة 80)",
    "وفق نظام العمل في المادة 80 منه",
    "يخضع الإنهاء للمادة 80 من أحكام نظام العمل",
    "المادة 80 الفقرة الثانية من نظام العمل",
    "بموجب المادة (80) من نظام العمل السعودي يجوز الفسخ",
    "م/80 من نظام العمل",
  ]) assert.deepEqual(refs(text, true), [["نظام العمل", 80]], text);
  assert.deepEqual(refs("المادتان 80 و81 من نظام العمل", true), [["نظام العمل", 80], ["نظام العمل", 81]]);
  assert.deepEqual(refs("المادة 1 من المرافعات الشرعية", true), [["نظام المرافعات الشرعية", 1]]);
});

test("an article the model invented is still read in a contract, however it is tied to the law", () => {
  for (const text of [
    "المادة 999 وما بعدها من نظام العمل", "المادة 999 المنصوص عليها في نظام العمل", "المادة 999 (مدة الإشعار) من نظام العمل",
    "وفقاً لنظام العمل ولا سيما المادة 999", "نظام العمل في مادته 999", "بحسب نظام العمل، وتحديداً المادة 999، يستحق", "المادة 999، من نظام العمل",
    "المادة 999 الواردة بنظام العمل", "المادة 999 لنظام العمل", "المادة 999 نظام العمل", "المادة 999 المعدلة من نظام العمل",
    "نظام العمل، المادة 5 والمادة 999", "المادة 5 والمادة 999 من نظام العمل", "نظام العمل ينص صراحة في المادة 999",
  ]) {
    assert.ok(refs(text, true).some(([law, n]) => law === "نظام العمل" && n === 999), text);
    assert.ok(refs(text).some(([law, n]) => law === "نظام العمل" && n === 999), `memo: ${text}`);
  }
});

test("(c) «القانون الواجب التطبيق هو …» leaves the law it names readable", () => {
  assert.deepEqual(refs("البند 5: القانون الواجب التطبيق هو نظام المعاملات المدنية، المادة 94"), [["نظام المعاملات المدنية", 94]]);
});
