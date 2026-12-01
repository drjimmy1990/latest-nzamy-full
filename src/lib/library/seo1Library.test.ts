/**
 * Batch seo1 (library): the pure helpers behind the titles, descriptions,
 * excerpt, JSON-LD, sitemaps and hubs. Inputs are shaped like the live
 * documents the audit named.
 *
 * Negative controls (each run against the base commit's code, 4c8b2df5):
 *   - (seo1) the four title cases below returned «قرار مجلس الوزراء وتاريخ — …»,
 *     «… وتعديلاتها و», «… القاعدة رقم ورقم من …» / «القاعدتين و من» and
 *     «أمر ملكيوتاريخ …» (tidyStrippedText did not exist);
 *   - librarySitemapEntry carried changeFrequency "monthly" and a priority;
 *   - the order / book BreadcrumbList had 3 items, crumb 2 = /laws for a book;
 *   - no legislationLegalForce, bookFormat or isPartOf was emitted;
 *   - excerptBlocks / libraryHubs / publicFieldsDescription did not exist.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  articleCountPhrase,
  buildLibraryJsonLd,
  descriptionDocumentName,
  libraryDocCrumbs,
  libraryDocHeading,
  librarySitemapEntry,
  publicDescription,
  publicDocumentTitle,
  publicFieldsDescription,
  publicTextLeaks,
  rowUpdatedDay,
  tidyStrippedText,
  type LibraryDocSeo,
} from "./libraryMetadata.ts";
import { blocksText, excerptBlocks, inlineRuns } from "./excerptBlocks.ts";
import {
  HUB_MAX_PAGE,
  HUB_PAGE_SIZE,
  buildHubJsonLd,
  hubPageCount,
  hubPageLinks,
  hubPagePath,
  hubPageUrl,
  hubRange,
  hubRootPath,
  parseHubPage,
} from "./libraryHubs.ts";

/** What a guest's title / description must never carry (as libraryMetadata.test.ts). */
const FORBIDDEN = [/م\s*\/\s*[0-9٠-٩]/u, /[0-9٠-٩]{1,4}\s*[/.]\s*[0-9٠-٩]{1,2}\s*[/.]\s*[0-9٠-٩]{1,4}/u, /رقم\s*\(?\s*[0-9٠-٩]/u, /1398|1440|١٤٤٢/u];
const assertClean = (s: string, label: string) => {
  for (const re of FORBIDDEN) assert.doesNotMatch(s, re, `${label}: ${s}`);
};

/* ── Batch seo2 (owner ٢٥٥): the NAME keeps the number and date; the
 *    description's name (descriptionDocumentName) still loses them, and
 *    seo1's leftover tidy now pins that path. Before seo2 these four title
 *    cases asserted the stripped names on publicDocumentTitle. ── */

test("owner ٢٥٥: a cabinet decision's title keeps its number and date; its description name does not", () => {
  const input = {
    title: "قرار مجلس الوزراء رقم (433) وتاريخ 24/05/1398ه — ضوابط وقواعد إنشاء الطرق الزراعية بالمملكة",
    type: "قرار مجلس الوزراء",
  };
  assert.equal(publicDocumentTitle("law", input), input.title);
  const d = descriptionDocumentName("law", input);
  assert.equal(d, "قرار مجلس الوزراء — ضوابط وقواعد إنشاء الطرق الزراعية بالمملكة");
  assertClean(d, "cabinet description name");
});

test("owner ٢٥٥: a convention's regulation keeps its years (Gregorian «م»); the description name drops them cleanly", () => {
  const input = {
    title: "اللائحة التنفيذية للاتفاقية الدولية لمنع التلوث من السفن لعام 1973م وتعديلاتها لعام 1978م و 1997م",
    type: "لائحة تنفيذية",
  };
  assert.equal(publicDocumentTitle("law", input), input.title);
  assert.equal(descriptionDocumentName("law", input), "اللائحة التنفيذية للاتفاقية الدولية لمنع التلوث من السفن وتعديلاتها");
});

test("owner ٢٥٥: a circular keeps its rule numbers (4.2.1); no subject is appended to a title with its own", () => {
  const input = {
    title: "تعميم بشأن تعديل متطلبات القاعدة رقم 4.2.1 ورقم 4.2.3 من قواعد الحسابات البنكية",
    type: "circular",
    summary: "يعدّل التعميم القاعدتين 4.2.1 و 4.2.3 من قواعد الحسابات البنكية لإيضاح متطلبات فتح حسابات المؤسسات",
  };
  assert.equal(publicDocumentTitle("order", input), input.title);
  const d = descriptionDocumentName("order", input);
  assert.doesNotMatch(d, /رقم|(?:^|\s)و(?:\s|$)/u, d);
  assert.match(d, /^تعميم بشأن تعديل متطلبات القاعدة من قواعد الحسابات البنكية — يعدّل التعميم القاعدتين من قواعد/);
  assertClean(d, "circular description name");
  const desc = publicDescription("order", input.summary);
  assert.match(desc, /^يعدّل التعميم القاعدتين من قواعد الحسابات البنكية/);
});

test("owner ٢٥٥: a royal order keeps «رقم أ/12 وتاريخ 1440/1/1هـ»; the description name has no «ملكيوتاريخ»", () => {
  const input = { title: "أمر ملكي رقم أ/12 وتاريخ 1440/1/1هـ بشأن تنظيم الهيئة", type: "royal" };
  assert.equal(publicDocumentTitle("order", input), input.title);
  assert.equal(descriptionDocumentName("order", input), "أمر ملكي بشأن تنظيم الهيئة");
  assertClean(descriptionDocumentName("order", input), "royal description name");
});

test("the tidy only removes leftovers: real words, other numbers and «٧ و ٨» stay", () => {
  assert.equal(publicDocumentTitle("law", { title: "نظام الرقم الموحد للمنشآت" }), "نظام الرقم الموحد للمنشآت");
  assert.equal(publicDocumentTitle("law", { title: "نظام التاريخ الوطني" }), "نظام التاريخ الوطني");
  assert.equal(publicDocumentTitle("order", { title: "تعميم بشأن المادتين 7 و 8", type: "circular" }), "تعميم بشأن المادتين 7 و 8");
  assert.equal(descriptionDocumentName("law", { title: "نظام الرقم الموحد للمنشآت" }), "نظام الرقم الموحد للمنشآت");
  assert.equal(descriptionDocumentName("order", { title: "تعميم بشأن المادتين 7 و 8", type: "circular" }), "تعميم بشأن المادتين 7 و 8");
  assert.equal(tidyStrippedText("تعديل المادتين ٧ و ٨ من النظام", false), "تعديل المادتين ٧ و ٨ من النظام");
  assert.equal(tidyStrippedText("حقوق و واجبات العامل", false), "حقوق و واجبات العامل");
  assert.equal(tidyStrippedText("يسري منذ تاريخ صدوره", false), "يسري منذ تاريخ صدوره", "outside a title, «تاريخ» before a word stays");
  // Idempotent: the head builder runs it again on the clean name (src/lib/seo.ts).
  const once = publicDocumentTitle("law", { title: "قرار مجلس الوزراء رقم (433) وتاريخ 24/05/1398ه — ضوابط" });
  assert.equal(publicDocumentTitle("law", { title: once }), once);
  const d = descriptionDocumentName("law", { title: "قرار مجلس الوزراء رقم (433) وتاريخ 24/05/1398ه — ضوابط" });
  assert.equal(descriptionDocumentName("law", { title: d }), d);
});

/* ── Descriptions from the public fields ── */

test("a law without a reviewed موجز gets its own line: its name, article count and status", () => {
  const d = publicDescription("law", "", publicFieldsDescription("law", { name: "نظام الشركات", status: "active", articleCount: 287 }));
  assert.equal(d, "نص نظام الشركات في مكتبة نظامي: 287 مادة، الحالة: ساري، مع آخر تحديث تشريعي.");
  const other = publicDescription("law", "", publicFieldsDescription("law", { name: "نظام العمل", status: "repealed", articleCount: 3 }));
  assert.notEqual(d, other, "two laws, two descriptions");
  assert.match(other, /3 مواد، الحالة: ملغى/);
  // A reviewed موجز still comes first.
  assert.equal(publicDescription("law", "يهدف النظام إلى تنظيم الشركات.", "نص نظام الشركات في مكتبة نظامي: مع آخر تحديث تشريعي."), "يهدف النظام إلى تنظيم الشركات.");
  assert.equal(articleCountPhrase(1), "مادة واحدة");
  assert.equal(articleCountPhrase(2), "مادتان");
  assert.equal(articleCountPhrase(10), "10 مواد");
  assert.equal(articleCountPhrase(11), "11 مادة");
  assert.equal(articleCountPhrase(103), "103 مواد");
  assert.equal(articleCountPhrase(0), "");
});

test("a decree's line names its issuing body; a leaky issuer is left out", () => {
  const d = publicFieldsDescription("order", { name: "تعميم بشأن ضوابط الحسابات", typeLabel: "تعميم", issuer: "البنك المركزي السعودي" });
  assert.equal(d, "تعميم بشأن ضوابط الحسابات، صادر عن البنك المركزي السعودي. نصّه في مكتبة نظامي.");
  const typed = publicFieldsDescription("order", { name: "ضوابط الإعلانات العقارية", typeLabel: "تعميم", issuer: "" });
  assert.equal(typed, "ضوابط الإعلانات العقارية (تعميم): نصّه في مكتبة نظامي.");
  const leaky = publicFieldsDescription("order", { name: "قرار مجلس الوزراء", typeLabel: "قرار مجلس الوزراء", issuer: "انظر www.boe.gov.sa م/14" });
  assert.equal(publicTextLeaks(leaky), false, leaky);
  assert.equal(publicFieldsDescription("book", { name: "المغني" }), "");
});

/* ── The excerpt: Markdown / HTML read, never printed raw, no word lost ── */

const CABINET_EXCERPT = [
  '<div align="center">',
  "",
  "**المملكة العربية السعودية**  ",
  "**الأمانة العامة لمجلس الوزراء**",
  "",
  "</div>",
  "",
  "---",
  "",
  "### بطاقة الوثيقة التشريعية",
  "",
  "| الحقل | البيان |",
  "| :--- | :--- |",
  "| **نوع الوثيقة** | قرار مجلس وزراء تنظيمي |",
  "| **الجهة المصدرة** | مجلس الوزراء |",
  "| **المستفيدون** | المزارعون، سكان القرى…",
].join("\n");

test("the excerpt's marks become structure: heading, table (cut row kept), bold — no raw mark left", () => {
  const blocks = excerptBlocks(CABINET_EXCERPT);
  const text = blocksText(blocks);
  for (const mark of ["**", "###", "<div", "</div>", "| :---", ":---", "---"]) assert.ok(!text.includes(mark), mark);
  assert.deepEqual(blocks.map((b) => b.type), ["paragraph", "paragraph", "heading", "table"]);
  const table = blocks[3];
  assert.equal(table.type, "table");
  if (table.type === "table") {
    assert.equal(table.rows.length, 4, "the :--- row is dropped, the cut last row kept");
    assert.deepEqual(table.rows[1][0], [{ text: "نوع الوثيقة", bold: true }]);
    assert.equal(table.rows[3][1].map((r) => r.text).join(""), "المزارعون، سكان القرى…");
  }
  // Every word of the excerpt is still there.
  for (const word of ["المملكة العربية السعودية", "بطاقة الوثيقة التشريعية", "قرار مجلس وزراء تنظيمي", "مجلس الوزراء"]) assert.ok(text.includes(word), word);
});

test("numbered paragraphs keep their own numbers; HTML is removed, not drawn", () => {
  const blocks = excerptBlocks("**1- يقصد بالكلمات** الآتية:\n1- الوزارة: وزارة التجارة.\n2- الوزير: وزير التجارة.\n<script>alert(1)</script>نص");
  assert.equal(blocks[0].type, "paragraph");
  const list = blocks[1];
  assert.equal(list.type, "list");
  if (list.type === "list") {
    assert.equal(list.ordered, true);
    assert.equal(list.items[0].map((r) => r.text).join(""), "1- الوزارة: وزارة التجارة.");
  }
  const text = blocksText(blocks);
  assert.ok(!/<|>/.test(text), text);
  assert.deepEqual(inlineRuns("نص **غامق** و`رمز`"), [
    { text: "نص ", bold: false },
    { text: "غامق", bold: true },
    { text: " ورمز", bold: false },
  ]);
  assert.deepEqual(excerptBlocks(""), []);
});

/* ── JSON-LD: status, collection, book format, crumbs through the hubs ── */

const LAW: LibraryDocSeo = {
  kind: "law",
  id: "companies-law",
  name: "نظام الشركات",
  description: "نص نظام الشركات في مكتبة نظامي.",
  dateModified: "2023-01-16",
  legislationType: "نظام",
  status: "active",
};
type Graph = { "@graph": Array<Record<string, unknown>> };

test("Legislation: legislationLegalForce from the public status, part of the library; still no locked field", () => {
  const [main, crumbs] = (buildLibraryJsonLd(LAW) as Graph)["@graph"];
  assert.equal(main.legislationLegalForce, "https://schema.org/InForce");
  assert.deepEqual(main.isPartOf, { "@type": "CollectionPage", "@id": "https://nezamy.sa/laws" });
  assert.equal((crumbs.itemListElement as unknown[]).length, 3);
  const repealed = (buildLibraryJsonLd({ ...LAW, status: "repealed" }) as Graph)["@graph"][0];
  assert.equal(repealed.legislationLegalForce, "https://schema.org/NotInForce");
  const unknown = (buildLibraryJsonLd({ ...LAW, status: "status_undeclared" }) as Graph)["@graph"][0];
  assert.equal("legislationLegalForce" in unknown, false, "only a plain status");
  const json = JSON.stringify(buildLibraryJsonLd(LAW));
  for (const banned of ["legislationDate", "legislationIdentifier", "legislationPassedBy", "datePublished"]) assert.ok(!json.includes(banned), banned);
});

test("a decree's and a book's crumbs pass through their hub; a book is an EBook in /laws/books", () => {
  const order = (buildLibraryJsonLd({ ...LAW, kind: "order", id: "0015f634-bdd9-577a-ab2b-6513b52edefe", status: "active" }) as Graph)["@graph"];
  assert.equal("legislationLegalForce" in order[0], false, "a decree has no status field");
  assert.deepEqual(
    (order[1].itemListElement as Array<{ item: string }>).map((c) => c.item),
    ["https://nezamy.sa/", "https://nezamy.sa/laws", "https://nezamy.sa/laws/orders", "https://nezamy.sa/laws/orders/0015f634-bdd9-577a-ab2b-6513b52edefe"],
  );
  const book = (buildLibraryJsonLd({ ...LAW, kind: "book", id: "المغني - الجزء 01", author: "ابن قدامة" }) as Graph)["@graph"];
  assert.equal(book[0].bookFormat, "https://schema.org/EBook");
  assert.deepEqual(book[0].isPartOf, { "@type": "CollectionPage", "@id": "https://nezamy.sa/laws/books" });
  assert.deepEqual((book[1].itemListElement as Array<{ name: string }>).map((c) => c.name).slice(0, 3), ["الرئيسية", "مكتبة الأنظمة", "الكتب الفقهية"]);
  assert.deepEqual(libraryDocCrumbs("collection"), [{ name: "الرئيسية", href: "/" }, { name: "السوابق القضائية", href: "/precedents" }]);
  assert.deepEqual(libraryDocHeading({ kind: "law", name: "نظام الشركات" }), {
    title: "نظام الشركات",
    crumbs: [{ name: "الرئيسية", href: "/" }, { name: "مكتبة الأنظمة", href: "/laws" }],
  });
});

/* ── Sitemaps ── */

test("sitemap rows: the row's updated_at day, none when unknown, never changefreq / priority", () => {
  assert.equal(rowUpdatedDay("2026-10-15T09:12:44.123+00:00"), "2026-10-15");
  assert.equal(rowUpdatedDay("2026-10-15 09:12:44+00"), "2026-10-15");
  assert.equal(rowUpdatedDay("2026-02-30T00:00:00Z"), null, "not a real day");
  assert.equal(rowUpdatedDay("1398/05/24"), null);
  assert.equal(rowUpdatedDay(null), null);
  const e = librarySitemapEntry("law", "companies-law", rowUpdatedDay("2026-10-15T09:12:44Z"));
  assert.deepEqual(e, { url: "https://nezamy.sa/laws/companies-law", lastModified: "2026-10-15" });
  assert.deepEqual(librarySitemapEntry("order", "x", null), { url: "https://nezamy.sa/laws/orders/x" });
});

/* ── Hubs ── */

test("hub paths: page 1 is the hub itself; pages are /…/page/<n>", () => {
  assert.equal(hubRootPath("law"), "/laws");
  assert.equal(hubRootPath("order"), "/laws/orders");
  assert.equal(hubRootPath("collection"), "/precedents");
  assert.equal(hubRootPath("book"), "/laws/books");
  assert.equal(hubPagePath("order", 1), "/laws/orders");
  assert.equal(hubPagePath("order", 3), "/laws/orders/page/3");
  assert.equal(hubPageUrl("law", 2), "https://nezamy.sa/laws/page/2");
  // l21 (library delivery 30-Nov §2.2ن): the laws hub's page 1 is its own index page.
  assert.equal(hubPagePath("law", 1), "/laws/page/1");
  assert.equal(hubPageUrl("law", 1), "https://nezamy.sa/laws/page/1");
});

test("hub page numbers: plain positive integers only, capped; counts and ranges", () => {
  for (const ok of [["1", 1], ["2", 2], ["46", 46], [String(HUB_MAX_PAGE), HUB_MAX_PAGE]] as const) assert.equal(parseHubPage(ok[0]), ok[1]);
  for (const bad of ["0", "-1", "01", "+2", "2.0", "abc", "", "1e3", String(HUB_MAX_PAGE + 1), "99999", " 2", undefined, null]) {
    assert.equal(parseHubPage(bad as string), null, String(bad));
  }
  assert.equal(HUB_PAGE_SIZE, 100);
  assert.equal(hubPageCount(4578), 46);
  assert.equal(hubPageCount(100), 1);
  assert.equal(hubPageCount(0), 1);
  assert.deepEqual(hubRange(1), [0, 99]);
  assert.deepEqual(hubRange(3), [200, 299]);
  assert.deepEqual(hubPageLinks(1, 46), [1, 2, 3, null, 46]);
  assert.deepEqual(hubPageLinks(10, 46), [1, null, 8, 9, 10, 11, 12, null, 46]);
  assert.deepEqual(hubPageLinks(2, 3), [1, 2, 3]);
});

test("hub JSON-LD: a CollectionPage of names and links, and its crumbs", () => {
  const ld = buildHubJsonLd({
    kind: "order",
    page: 2,
    pageCount: 42,
    total: 4199,
    items: [{ href: "/laws/orders/0015f634-bdd9-577a-ab2b-6513b52edefe", name: "تعميم بشأن ضوابط الحسابات" }],
  }) as Graph;
  const [page, crumbs] = ld["@graph"];
  assert.equal(page["@type"], "CollectionPage");
  assert.equal(page.url, "https://nezamy.sa/laws/orders/page/2");
  const list = page.mainEntity as { itemListElement: Array<{ position: number; url: string }> };
  assert.equal(list.itemListElement[0].position, 101);
  assert.equal(list.itemListElement[0].url, "https://nezamy.sa/laws/orders/0015f634-bdd9-577a-ab2b-6513b52edefe");
  assert.deepEqual(
    (crumbs.itemListElement as Array<{ item: string }>).map((c) => c.item),
    ["https://nezamy.sa/", "https://nezamy.sa/laws", "https://nezamy.sa/laws/orders", "https://nezamy.sa/laws/orders/page/2"],
  );
  const json = JSON.stringify(ld);
  for (const banned of ["description", "summary", "articleBody", "text"]) assert.ok(!json.includes(`"${banned}"`), banned);
});
