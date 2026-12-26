/**
 * Release 29, C1 (b) and (c): the same law written another way is the same law, two laws are never
 * one, and the number of a contract's own clause is not an article of a law.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { checkCitations, cleanCited, documentRefs, sameLawKey } from "./citationCheck.ts";
import { namesSameLaw, shortLawName } from "./citationNames.ts";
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

test("(b) «وله», «ومنها», «ولكل» after a law's name open a new statement, and hide no invented article", async () => {
  // 21 Dec 2026: a legal study was refused for a real article, read as «نظام … وله استرداد».
  for (const tail of [
    "وله استرداد ما دفعه", "ولها أن تطلب التعويض", "ولهما الاتفاق على غير ذلك", "ومنه يتبين الحق", "ومنها حق الفسخ", "وبه يثبت الحق",
    "وعليها يقوم الطلب", "ولكل طرف الفسخ", "وهذا يكفي", "وهذه قاعدة عامة", "وإذا تأخر التسليم جاز الفسخ", "وكان العقد قائماً", "ومع ذلك يبقى الحق", "كما أن له التعويض",
  ]) {
    const [r] = await check(`وفق المادة 80 من نظام العمل ${tail}`);
    assert.deepEqual([r.law, r.status], ["نظام العمل", "ok"], tail);
    const [invented] = await check(`وفق المادة 999 من نظام العمل ${tail}`);
    assert.equal(invented.status, "not_found", tail);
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

// 22 Dec 2026: article 88 of the commercial papers law, quoted word for word, was refused as «نظام الأحوال الآتية 88».
test("a law called without «نظام» is read where it names one, not wherever its word stands", () => {
  const papers = "نظام الأوراق التجارية";
  assert.deepEqual(refs(`${papers}: المادة 87 تنص على أن «يشتمل السند لأمر على البيانات الآتية:» [S7]، والمادة 88 تنص على أن «السند الخالي من أحد البيانات لا يعتبر سند لأمر إلا في الأحوال الآتية:» [S8]`), [[papers, 87], [papers, 88]]);
  assert.deepEqual(refs("المادة 80 من نظام العمل لا تسري في المعاملات المالية، والمادة 81 منه لا تمس الشركاء من الشركات الأجنبية"), [["نظام العمل", 80], ["نظام العمل", 81]]);
  // Still read where a lawyer writes it so.
  assert.deepEqual(refs("المادة 80 والمادة 81 من المرافعات الشرعية"), [["نظام المرافعات الشرعية", 80], ["نظام المرافعات الشرعية", 81]]);
  assert.deepEqual(refs("المواد 34 و46 من التنفيذ"), [["نظام التنفيذ", 34], ["نظام التنفيذ", 46]]);
  assert.deepEqual(refs("المادة الأولى في الأحوال الشخصية"), [["نظام الأحوال الشخصية", 1]]);
  // What a claim stands on beside the law is not its name; a name of the library that does hold such a word stays whole.
  for (const on of ["والمستندات المؤيدة", "والعقد المبرم بين الطرفين", "والوقائع الثابتة", "والفواتير المرفقة", "والإقرار"]) {
    assert.deepEqual(refs(`التعويض وفق المادة 170 من نظام المعاملات المدنية ${on}`), [["نظام المعاملات المدنية", 170]], on);
  }
  assert.deepEqual(refs("المادة 3 من نظام الوظائف المؤقتة والعقد النموذجي"), [["نظام الوظائف المؤقتة والعقد النموذجي", 3]]);
  // An invented article 999 written so must reach the check too: one that is not read is delivered unchecked.
  const shariah = "نظام المرافعات الشرعية";
  for (const n of [76, 999]) {
    for (const text of [
      `المادة ${n} الفقرة الثانية من المرافعات الشرعية`, `المادة ${n} وما بعدها من المرافعات الشرعية`, `المادة ${n} المنصوص عليها في المرافعات الشرعية`,
      `في المرافعات الشرعية، المادة ${n}`, `تقرر المادة ${n} وجوب التبليغ في المرافعات الشرعية`,
    ]) assert.deepEqual(refs(text), [[shariah, n]], text);
  }
  assert.deepEqual(refs("المادة 14 فقرة 2 من الإثبات"), [["نظام الإثبات", 14]]);
  assert.deepEqual(refs("المادة 34 الفقرة الأولى من التنفيذ"), [["نظام التنفيذ", 34]]);
  assert.deepEqual(refs("في الإثبات، المادة 14"), [["نظام الإثبات", 14]]);
  assert.deepEqual(refs("المادة 9 الفقرة (ب) من الأحوال الشخصية"), [["نظام الأحوال الشخصية", 9]]);
  // The words of statutes, which name no law.
  for (const text of [
    "المادة (40): تمتنع الجمعية بأي حال من الأحوال عن طلب التبرعات", "حالات الإلغاء في الشركات القابضة بموجب المادة (23) من الضوابط",
    "تكون له حجية الأصل في الإثبات، ويستثنى من ذلك ما ورد في المادة (8)", "إنذاره للبدء في التنفيذ خلال خمسة عشر يوماً وفق المادة 5",
  ]) assert.deepEqual(refs(text), [], text);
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

// ── 20 Dec 2026: what Sayegh v2 really wrote in an administrative appeal ─────

const BOG = [{ slug: "bog", title: "نظام المرافعات أمام ديوان المظالم ولائحته التنفيذية والقرارات والتعاميم المرتبطة بهما" }, ...LAWS];
const BOG_ARTICLES = [8, 33, 36, 37, 46].map((number) => ({ law_slug: "bog", number })).concat(ARTICLES as never);
const HR = "اللائحة التنفيذية للموارد البشرية في الخدمة المدنية";
const ITEMS = [141, 210, 226, 227, 231].map((reg_num) => ({ ref: HR, law_slug: "civil-service", reg_num }));
const found = async (texts: string[], articles = BOG_ARTICLES) =>
  (await checkCitations(fakeLibrary(BOG, articles, undefined, ITEMS) as never, documentRefs(texts))).map((r) => [r.article, r.status, r.missing, r.library_id?.split(/[-_]/)[0]]);

test("a title that goes on with the decisions and circulars tied to the law is that law", async () => {
  const [r] = await listed("نظام المرافعات أمام ديوان المظالم", 33, BOG, BOG_ARTICLES);
  assert.deepEqual([r.status, r.library_id], ["ok", "bog__art-33"]);
  assert.equal((await listed(BOG[0].title, 36, BOG, BOG_ARTICLES))[0].status, "ok");
  assert.equal((await listed("نظام المرافعات أمام ديوان المظالم", 999, BOG, BOG_ARTICLES))[0].status, "not_found");
});

test("the words that bring in the article's text, or judge its use, are not part of the name", async () => {
  for (const tail of ["بقولها: «تكون المهلة المحددة ثلاثين يوماً»", "بنصها على أن تكون المهلة ثلاثين يوماً", "من الصورة المسلَّمة للمستأنف من الحكم", "المتعلق بأحكام الاستئناف", "المرسل ضمن المصادر"]) {
    assert.deepEqual(await found([`وفق المادة (33) من نظام المرافعات أمام ديوان المظالم ${tail}`]), [[33, "ok", undefined, "bog"]], tail);
  }
  for (const tail of ["بقولها: «دون عذر مشروع مدة خمسة عشر يوماً»", "على جواز الإنهاء إذا انقطع", "في غير موضعه", "وردت في مذكرة المدعى عليها"]) {
    assert.deepEqual(await found([`نصت المادة (226) من ${HR} ${tail}`]), [[226, "ok", undefined, "civil"]], tail);
  }
});

test("«النظام ذاته», «اللائحة نفسها» are the last one the text named, and are checked as it", async () => {
  const bog = "تُرفع وفق المادة (36) من نظام المرافعات أمام ديوان المظالم.";
  assert.deepEqual(await found([bog, "وتُقدَّم وفق المادة (33) من النظام ذاته، وهي ثلاثون يوماً"]), [[36, "ok", undefined, "bog"], [33, "ok", undefined, "bog"]]);
  assert.deepEqual(await found([`${bog} ونصت المادة (226) من ${HR} على جواز الإنهاء، وذكرت المادة (210) من اللائحة ذاتها في تعداد الأسباب، ونصت المادة (141) من اللائحة نفسها على أنه`]),
    [[36, "ok", undefined, "bog"], [226, "ok", undefined, "civil"], [210, "ok", undefined, "civil"], [141, "ok", undefined, "civil"]]);
  // It hides no invented article: the last law named has none by this number, whatever another law has.
  assert.deepEqual(await found([`نصت المادة (80) من نظام العمل. ${bog} والمادة (80) من النظام ذاته.`]),
    [[80, "ok", undefined, "labor"], [36, "ok", undefined, "bog"], [80, "not_found", "article", undefined]]);
});

test("«النظام» or «اللائحة» alone is one of the laws the document names, the same word first; with none named it is not checked", async () => {
  const named = `استندت إلى المادة (231) من ${HR}.`;
  assert.deepEqual(await found([named, "فإن النظام وإن ميّز بين الانقطاع والفصل في المادة (210) إذ نص على ذلك"]), [[231, "ok", undefined, "civil"], [210, "ok", undefined, "civil"]]);
  assert.deepEqual(await found([named, "والمادة (226) من اللائحة [S5] شرطت انتفاء العذر"]), [[231, "ok", undefined, "civil"], [226, "ok", undefined, "civil"]]);
  assert.deepEqual((await found([named, "والمادة (999) من اللائحة تمنع ذلك"])).at(-1), [999, "not_found", "article", undefined]);
  assert.deepEqual(await found(["والمادة (12) من النظام ذاته تمنع ذلك"]), [[12, "unchecked", "law_name", undefined]]);
  assert.deepEqual((await found([named, "أُحيل إلى المادة (226) من اللائحة التنفيذية وإلى مذكرة المدعى عليها"])).at(-1), [226, "ok", undefined, "civil"]);
  assert.deepEqual(await found(["والمادة (12) من اللائحة التنفيذية تمنع ذلك"]), [[12, "unchecked", "law_name", undefined]]);
  // A regulation named short is the one the library has; one whose name goes on another way is not.
  assert.deepEqual(await found(["نصت المادة (226) من اللائحة التنفيذية للموارد البشرية."]), [[226, "ok", undefined, "civil"]]);
  assert.deepEqual(await found(["نصت المادة (226) من اللائحة التنفيذية للموارد البشرية في القطاع الصحي."]), [[226, "not_found", "law", undefined]]);
  // A law whose own name begins with the word is itself.
  assert.deepEqual(await found([named, "المادة (5) من النظام الأساسي للحكم"]), [[231, "ok", undefined, "civil"], [5, "not_found", "law", undefined]]);
});

test("a listed law that carries its article («… — المادة 33») is the law", () => {
  assert.deepEqual(cleanCited([{ law: `${BOG[0].title} — المادة 33`, article: 33 }, { law: `${HR} (المادة ٢٢٦)`, article: 226 }]).map((c) => [c.law, c.article]), [[BOG[0].title, 33], [HR, 226]]);
});

test("a title the parser cuts short is found where the text has it whole, and only there", async () => {
  const titles = ["نظام حقوق الأشخاص ذوي الإعاقة", "نظام إدارة المواد الكيميائية", "نظام الجنسية العربية السعودية", "نظام نقل الحجاج إلى المملكة وإعادتهم إلى بلادهم", "نظام السجل التجاري الجديد"];
  const laws = titles.map((title, i) => ({ slug: `t${i}`, title }));
  const articles = laws.map((l) => ({ law_slug: l.slug, number: 5 }));
  for (const [i, title] of titles.entries()) {
    for (const text of [`وقد نصت المادة (5) من ${title} على أن للجهة ذلك`, `واستناداً إلى المادة 5 من ${title}، نطلب الإلغاء`, `وذلك وفق المادة (5) من ${title} بقولها: «يجب»`]) {
      assert.deepEqual((await check(text, laws, articles)).map((r) => [r.status, r.library_id]), [["ok", `t${i}__art-5`]], text);
    }
  }
  assert.equal((await check("وفق المادة 5 من نظام حقوق الأشخاص كبار السن", laws, articles))[0].status, "not_found", "another law that begins the same");
  assert.equal((await check("وفق المادة 5 من نظام حقوق الأشخاص ذوي الإعاقة الذهنية يلتزم الطرف", laws, articles))[0].status, "not_found", "a longer name that begins with the title");
  assert.equal((await check("وفق المادة 5 من نظام حقوق الأشخاص.", laws, articles))[0].status, "not_found", "the name is never completed by a guess");
  const regs = [{ ref: "اللائحة التنفيذية لنظام ضمان الحقوق بالأموال المنقولة عدا الفصل الثالث", law_slug: "r", reg_num: 5 }];
  const [r] = await checkCitations(fakeLibrary([], [], undefined, regs) as never, documentRefs([`نصت المادة 5 من ${regs[0].ref} على ذلك`]));
  assert.equal(r.status, "ok");
});

test("a name that ends in «وتمويله», «وفرزها» ends there when the article's text is brought in", async () => {
  const laws = [{ slug: "terror", title: "نظام مكافحة جرائم الإرهاب وتمويله" }, { slug: "units", title: "نظام ملكية الوحدات العقارية وفرزها وإدارتها" }];
  const articles = [{ law_slug: "terror", number: 5 }, { law_slug: "units", number: 5 }];
  for (const { slug, title } of laws) {
    for (const tail of ["بقولها: «يجب على الجهة»", "على أن للجهة ذلك", "المشار إليها"]) {
      assert.equal((await check(`نصت المادة 5 من ${title} ${tail}`, laws, articles))[0].library_id, `${slug}__art-5`, tail);
    }
  }
});

test("a regulation that is both a title of its own and part of its law is looked for in both", async () => {
  const name = "اللائحة التنفيذية لنظام العلامات التجارية";
  const lib = fakeLibrary([{ slug: "marks-regulation", title: name }], [{ law_slug: "marks-regulation", number: 1 }], undefined, [{ ref: name, law_slug: "marks", reg_num: 8 }]);
  const got = await checkCitations(lib as never, [1, 8, 99].map((article) => ({ law: name, article, as_written: "" })));
  assert.deepEqual(got.map((r) => [r.article, r.status, r.library_id]), [[1, "ok", "marks-regulation__art-1"], [8, "ok", "marks-8"], [99, "not_found", undefined]]);
});

test("a name past the parser's seven words is never taken for the shorter title it begins with", async () => {
  const laws = [{ slug: "rehab", title: "لائحة تحديد إجراءات سماع دعوى رد الاعتبار" }];
  const articles = [{ law_slug: "rehab", number: 1 }];
  assert.equal((await check(`نصت المادة (1) من ${laws[0].title} على ذلك`, laws, articles))[0].status, "ok");
  assert.equal((await check(`نصت المادة (1) من ${laws[0].title} الجنائي على ذلك`, laws, articles))[0].status, "not_found");
});

test("a source marker after a name is not part of it", async () => {
  const laws = [{ slug: "old", title: "نظام حقوق كبير السن ورعايته" }];
  assert.equal((await check("وذلك وفق المادة (5) من نظام حقوق كبير السن ورعايته [S1]، وهو ما يوجب الإلغاء", laws, [{ law_slug: "old", number: 5 }]))[0].status, "ok");
  assert.equal((await check("وذلك وفق المادة (80) [S1] من نظام العمل"))[0].status, "ok");
});

test("a shorter name, or one that runs on, is the law named in full; what may be another law's name is not", () => {
  const same = (name: string, full: string) => namesSameLaw(sameLawKey(name), sameLawKey(full));
  const HR = "اللائحة التنفيذية للموارد البشرية في الخدمة المدنية";
  for (const [name, full] of [
    ["لائحة الموارد البشرية", HR], ["اللائحة التنفيذية للموارد البشرية بحسم الأيام", HR], ["لائحة الموارد البشرية المعدلة", HR],
    ["نظام المرافعات أمام ديوان المظالم ومدة السكوت", "نظام المرافعات أمام ديوان المظالم"], ["نظام العمل وطلب التعويض", "نظام العمل"],
  ]) assert.equal(same(name, full), true, name);
  for (const [name, full] of [
    ["نظام الموارد البشرية", HR], ["لائحة الموارد المائية", HR], ["لائحة الموارد", HR], ["اللائحة التنفيذية للموارد البشرية في القطاع الخاص", HR],
    ["نظام العمل التطوعي", "نظام العمل"], ["لائحة الموارد البشرية والتنمية", HR], ["نظام العمل لدول مجلس التعاون", "نظام العمل"], ["نظام المحاكم التجارية الإلكترونية", "نظام المحاكم التجارية"],
    ["اللائحة التنفيذية لنظام العمل", "اللائحة التنفيذية لنظام العمل التطوعي"], ["نظام ديوان المظالم", "نظام العمل"], ["نظام مكافحة غسل الأموال", "نظام مكافحة التستر"],
  ]) assert.equal(same(name, full), false, `${name} / ${full}`);
});

// 26 Dec 2026: a rent memo's section was refused for a true article, «المادة 419 من نظام المعاملات المدنية المتعلقة بالتزام المؤجر».
test("«المتعلقة ب…» after a «نظام» is the article's, and stays in the names of bylaws and rules that have it", () => {
  assert.equal(shortLawName("نظام المعاملات المدنية المتعلقة بالتزام المؤجر"), "نظام المعاملات المدنية");
  assert.deepEqual(refs("يلزم التحقق من نص المادة 419 من نظام المعاملات المدنية المتعلقة بالتزام المؤجر بالإصلاحات الضرورية بعد الإعذار قبل الاستناد إليها"), [["نظام المعاملات المدنية", 419]]);
  for (const name of ["اللائحة التنفيذية المتعلقة بمهام ومسؤوليات المؤسسة العامة للموانئ", "لائحة تنظيم الإجراءات المتعلقة بحصر الإعانات الحكومية", "قواعد نظر دعاوى إلغاء القرارات المتعلقة بتطبيق أحكام أوامر الطوارئ"]) {
    assert.equal(shortLawName(name), name);
  }
});
