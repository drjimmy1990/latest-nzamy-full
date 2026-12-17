import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mergedNamesForViewer, mergedTitlesForSearch } from "./mergedRegulationNames.ts";
import { mergedReaderHref, mergedSelection } from "./mergedSearch.ts";
import { groupLawSearchCards } from "../../app/laws/lawSearchGroups.ts";
import { rankLawTitleCandidates } from "../../app/api/library/search/searchPlan.ts";
import { parseAutocompleteQuery } from "../../utils/normalizeArabic.ts";
import { instantBoxItems } from "../../app/laws/instantBox.ts";

const title = "الأدلة الإجرائية لنظام الإثبات";
const slug = "evidence-law-qadha-edition";
const parentTitle = "نظام الإثبات";
test("a merged title has its own card and opens its instrument from autocomplete", () => {
  assert.deepEqual(mergedNamesForViewer([title], false), [title]);
  const query = "الادلة الاجرائية";
  const hits = rankLawTitleCandidates([{ slug, title: parentTitle }, { slug, title, parentTitle }], query, query.split(" "), 4);
  assert.equal(hits[0]?.title, title);
  const cards = groupLawSearchCards([
    { id: "merged:" + slug + ":" + title, slug, title, hitKind: "law", free: false },
    { id: "a1", slug, title: parentTitle, hitKind: "article", free: false },
  ]);
  assert.equal(cards.length, 2);
  assert.equal(cards[0].title, title);
  assert.equal(cards[0].free, false);
  const href = mergedReaderHref(slug, title);
  const [suggestion] = instantBoxItems([{ title, section: "laws", slug, href }], query);
  const url = new URL(suggestion.href, "https://example.org");
  assert.equal(url.pathname, "/laws/" + slug);
  assert.equal(url.searchParams.get("viewMode"), "regulation");
  assert.equal(url.searchParams.get("q"), query);
  assert.equal(mergedSelection(url.searchParams.get("regulation")!, [
    { kind: "merged", label: "لائحة أخرى", key: "other" },
    { kind: "merged", label: title, key: "actual-ref" },
  ])?.key, "actual-ref");
});

test("never guess a sibling or open a locked or linked instrument", () => {
  const option = { kind: "merged", key: "one", label: title };
  assert.equal(mergedSelection("الأدلة", [option]), null);
  assert.equal(mergedSelection(title, [option, { ...option, key: "two" }]), null);
  assert.equal(mergedSelection(title, [{ ...option, kind: "linked" }]), null);
  assert.equal(mergedSelection(title, [{ ...option, kind: "locked" }])?.kind, "locked");
});

// ── Owner v9 (16 Dec 2026), OWN16-21: typing the title of ANY merged document
// suggests it, whatever its parent law, and opens it there.
const merged = (slug: string, title: string, parentTitle: string) => ({ slug, title, parentTitle, type: "لائحة تنفيذية" });
/** What the suggestions route does with what is typed: the first six words, then the whole text. */
const suggest = (candidates: Parameters<typeof rankLawTitleCandidates>[0], typed: string, max = 2) =>
  rankLawTitleCandidates(candidates, typed, parseAutocompleteQuery(typed).plainTerms, max).map((h) => `${h.slug}|${h.title}`);

test("brackets, dashes, commas and tashkeel in a title do not hide it", () => {
  for (const title of [
    "المواصفة القياسية للحم المرتديلا (اللانشون)",
    "اللائحة التنفيذية لنظام التخصيص (المعدلة)",
    "قواعد العمل، وآلية النظر في المخالفات",
    "اللائحة المنظمة للأندية — الجهاز الانتخابي",
    "اللائحة التنفيذية لنظام الضمان الاجتماعي (النسخة المعدَّلة 1429هـ)",
  ]) assert.deepEqual(suggest([merged("p", title, "نظام")], title), [`p|${title}`], title);
  assert.deepEqual(suggest([merged("p", "اللائحة المعدَّلة (للحج)", "نظام")], "اللائحه المعدلة للحج"), ["p|اللائحة المعدَّلة (للحج)"]);
});

test("titles that share their first six words: the seventh decides", () => {
  const names = ["النقل التعليمي", "النقل المتخصص", "توصيل الطلبات", "نقل الركاب"].map((n) => `جدول تصنيف المخالفات والعقوبات للائحة التنفيذية لنشاط ${n}`);
  const all = names.map((n) => merged("law-transport-land", n, "نظام النقل"));
  for (const n of names) assert.equal(suggest(all, n)[0], `law-transport-land|${n}`);
});

test("one title merged in two laws: both are suggested, each opens its own", () => {
  const title = "اللائحة التنظيمية للمزادات العقارية";
  assert.deepEqual(suggest([merged("a", title, "نظام أ"), merged("b", title, "نظام ب")], title), [`a|${title}`, `b|${title}`]);
  // A separate file of the same name does not hide the merged one …
  assert.deepEqual(suggest([{ slug: "own", title, type: "لائحة تنفيذية" }, merged("a", title, "نظام أ")], title).sort(), [`a|${title}`, `own|${title}`]);
  // … and a law is never listed twice under one name.
  assert.equal(suggest([{ slug: "a", title }, merged("a", title, title)], title).length, 1);
  assert.equal(suggest([merged("a", title, "ن"), merged("a", `${title} لعام 1445هـ`, "ن")], title).length, 1);
});

test("a title is suggested while it is still being typed", () => {
  const all = [merged("e", "الأدلة الإجرائية لنظام الإثبات", "نظام الإثبات")];
  assert.equal(suggest(all, "الأدلة الإجر").length, 1);
  assert.equal(suggest(all, "الأدلة الإجرائية لنظام الإ").length, 1);
  assert.equal(suggest(all, "الأد").length, 0, "one unfinished word is too little");
  assert.equal(suggest(all, "الإجرائية لنظ").length, 0, "only from the title's beginning");
});

test("a merged title that does not name its law is found with the law's name", () => {
  const all = [merged("law-food", "اللائحة التنفيذية", "نظام الغذاء"), merged("x", "اللائحة التنفيذية", "نظام الزراعة")];
  assert.deepEqual(suggest(all, "اللائحة التنفيذية لنظام الغذاء"), ["law-food|اللائحة التنفيذية"]);
  assert.deepEqual(suggest(all, "اللائحة التنفيذية لنظام المرور"), []);
  assert.deepEqual(suggest(all, "نظام الغذاء"), [], "the law's own name is not the regulation's");
});

test("the search catalogue names every merged document, not only those called regulation or rules", () => {
  const refs = ["أحكام تقديم الصيانة وتوفير قطع الغيار", "المواصفة القياسية للحليب المبستر", "شروط وضوابط إصدار الرخص", "وثيقة حقوق المستفيدين",
    "الأولى", "التاسعة والستون بعد المائتين", "اثنا عشر بعد المائتين", "المادة (2 مكرر) - الإدخال المؤقت", "الباب الرابع: المواد (19-21) - الإعفاءات",
    "المادة الأولى من اللائحة التنفيذية لنظام المدفوعات", "المادة الثانية من اللائحة التنفيذية لنظام المدفوعات"];
  assert.deepEqual(mergedTitlesForSearch([{ name: "دليل المستهلك" }], refs, true),
    ["دليل المستهلك", refs[0], refs[1], refs[2], refs[3], "اللائحة التنفيذية لنظام المدفوعات"]);
  assert.deepEqual(mergedTitlesForSearch(null, undefined, true), []);
  // A visitor's names carry no decree number or date.
  assert.deepEqual(mergedTitlesForSearch([{ name: "ضوابط الإعلان (قرار وزاري رقم 12 وتاريخ 1440/1/1هـ)" }], [], false), ["ضوابط الإعلان"]);
});

test("the name opens its regulation when the law stores it a little differently", () => {
  const opt = (label: string, key = label) => ({ kind: "merged", key, label });
  const key = (name: string, options: ReturnType<typeof opt>[], parent = "") => mergedSelection(name, options, parent)?.key ?? null;
  const other = opt("لائحة أخرى");
  // a year or a decree in one of the two only, brackets, tashkeel
  assert.equal(key("اللائحة التنفيذية لنظام الغش لعام 1430هـ", [other, opt("اللائحة التنفيذية لنظام الغش")]), "اللائحة التنفيذية لنظام الغش");
  assert.equal(key("اللائحة التنفيذية للنقل", [other, opt("اللائحة التنفيذية للنقل (قرار وزاري رقم 2 وتاريخ 1412/1/5هـ)", "k")]), "k");
  assert.equal(key("لائحة الأندية — الجهاز الانتخابي (المواد 18-39)", [opt("لائحة الأندية"), opt("لائحة الأندية — الجهاز الانتخابي (اللجنة العامة)", "k")]), "k");
  // two editions: the exact one, or none — never a guess
  const editions = [opt("لائحة العمل لعام 1430هـ"), opt("لائحة العمل لعام 1445هـ")];
  assert.equal(key("لائحة العمل لعام 1445هـ", editions), "لائحة العمل لعام 1445هـ");
  assert.equal(key("لائحة العمل", editions), null);
  // the law keeps the short name, the catalogue the long one
  assert.equal(key("اللائحة التنفيذية لنظام الغذاء", [other, opt("اللائحة التنفيذية")], "نظام الغذاء"), "اللائحة التنفيذية");
  assert.equal(key("اللائحة التنفيذية لنشاط التخزين", [other, opt("اللائحة التنفيذية")], "نظام الغذاء"), null);
});

test("a law that stores one regulation article by article: the first of them, marked as a part", () => {
  const ref = (n: string, reg: string) => ({ kind: "merged", key: `المادة ${n} من ${reg}`, label: `المادة ${n} من ${reg}` });
  const options = [ref("الأولى", "القواعد الإجرائية"), ref("الثانية", "القواعد الإجرائية"), ref("الأولى", "قواعد الأندية"), ref("الثانية", "قواعد الأندية")];
  const hit = mergedSelection("قواعد الأندية", options);
  assert.deepEqual([hit?.key, hit?.part], ["المادة الأولى من قواعد الأندية", true]);
  assert.equal(mergedSelection("القواعد الإجرائية لمركز التحكيم", options, "النظام الأساسي لمركز التحكيم")?.key, options[0].key);
  // Behind the paywall only: the upgrade, not an empty page.
  assert.equal(mergedSelection("قواعد الأندية", options.map((o) => ({ ...o, kind: "locked" })))?.kind, "locked");
  assert.equal(mergedSelection(title, [{ kind: "merged", key: "k", label: title }])?.part, undefined);
});

test("the suggestions route scores the whole text, and the reader goes to the first article of a part", () => {
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const route = read("../../app/api/library/autocomplete/route.ts");
  assert.match(route, /const titlePhrase = \/\(\^\|\\s\)-\\S\/\.test\(query\) \? titleQuery : query;/, "a «-word» is never searched for");
  assert.match(route, /phrase: titlePhrase,/);
  const hits = read("../../app/api/library/search/lawTitleHits.ts");
  assert.match(hits, /rankLawTitleCandidates\(\[\.\.\.candidates, \.\.\.\(merged \?\? \[\]\)\], opts\.phrase \?\? opts\.rawQuery, opts\.terms, opts\.max\)/);
  assert.match(hits, /mergedTitlesForSearch\(row\.merged_regulations, row\.merged_regulation_names, subscriber\)/);
  const page = read("../../app/laws/[slug]/page.tsx");
  assert.match(page, /mergedSelection\(arrivalRegulation, regOptions, law\?\.title \?\? ""\)/);
  assert.match(page, /arrivalTarget\?\.kind === "merged" && !arrivalTarget\.part \? arrivalTarget\.key : null/);
  assert.match(page, /jumpToReaderAnchor\(isScrolling, arrivalCard\)/);
  assert.match(page, /<ReaderArrivalScroll query=\{arrivalCard \? "" : arrivalQuery\}/, "its first article wins over the first coloured word");
});
