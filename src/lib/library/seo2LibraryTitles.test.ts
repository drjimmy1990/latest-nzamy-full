/**
 * Batch seo2 (owner ٢٥٥, 29 Nov): a library document's NAME — its visible
 * title, <title>, hub list entry and JSON-LD `name` — keeps the instrument's
 * number and date for every viewer. Nothing else opens: the description, the
 * موجز, the excerpt and the decree's separate ref / date / official link keep
 * their checks exactly as before (publicTextLeaks, summaryForViewer,
 * maskDecreeOfficialFields). Inputs are shaped like live documents.
 *
 * Negative controls (run against base 5b26f220's libraryMetadata.ts and
 * libraryDocumentSeo.ts, swapped in with `git show`): every title test below
 * fails (the name came back as «قرار مجلس الوزراء — ضوابط …», «أمر سامٍ
 * (برقية) — …», JSON-LD `name` the same), and the import of
 * publicTitleLeaks / isBareInstrumentTitle / descriptionDocumentName fails.
 * The lock tests at the end pass on the base too — they pin that it did not
 * loosen.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildLibraryJsonLd,
  descriptionDocumentName,
  isBareInstrumentTitle,
  libraryDocHeading,
  libraryPageTitle,
  publicDescription,
  publicDocumentTitle,
  publicFieldsDescription,
  publicTextLeaks,
  publicTitleLeaks,
  type LibraryDocSeo,
} from "./libraryMetadata.ts";
import { decreeTitleForViewer } from "./decreeDisplay.ts";
import { buildLibraryMetadata } from "../seo.ts";

/** A number or a date of an instrument: what the non-title texts still never carry. */
const NUMBER_OR_DATE = [/م\s*\/\s*[0-9٠-٩]/u, /[0-9٠-٩]{1,4}\s*[/.]\s*[0-9٠-٩]{1,2}\s*[/.]\s*[0-9٠-٩]{1,4}/u, /رقم\s*\(?\s*[0-9٠-٩]/u];
const assertNoNumberOrDate = (s: string, label: string) => {
  for (const re of NUMBER_OR_DATE) assert.doesNotMatch(s, re, `${label}: ${s}`);
};

const CABINET_433 = "قرار مجلس الوزراء رقم (433) وتاريخ 24/05/1398ه — ضوابط وقواعد إنشاء الطرق الزراعية بالمملكة";

/* ── The name ─────────────────────────────────────────────────────────────── */

test("a law with its decree number and Hijri date: the name is the stored title, everywhere a name goes", () => {
  const title = "نظام العمل الصادر بالمرسوم الملكي رقم م/51 وتاريخ 1426/08/23هـ";
  const name = publicDocumentTitle("law", { title, type: "نظام" });
  assert.equal(name, title);
  assert.equal(libraryPageTitle(name), `${title} | نظامي`);
  assert.equal(libraryDocHeading({ kind: "law", name }).title, title, "the server H1");
  const meta = buildLibraryMetadata({ kind: "law", id: "labor", name, description: "" });
  assert.equal(meta.title, `${title} | نظامي`);
  assert.equal((meta.openGraph as { title?: string }).title, `${title} | نظامي`);
});

test("a cabinet decision (the live /laws/cabinet-decision-433-1398-05-24): number, date and subject in the name", () => {
  const name = publicDocumentTitle("law", { title: CABINET_433, type: "قرار مجلس الوزراء" });
  assert.equal(name, CABINET_433);
  const doc: LibraryDocSeo = { kind: "law", id: "cabinet-decision-433-1398-05-24", name, description: "", dateModified: null };
  const graph = (buildLibraryJsonLd(doc)["@graph"] as Array<Record<string, unknown>>);
  assert.equal(graph[0].name, CABINET_433, "JSON-LD name");
  const crumbs = graph[1].itemListElement as Array<{ name: string }>;
  assert.equal(crumbs[crumbs.length - 1].name, CABINET_433, "the BreadcrumbList's last crumb");
});

test("royal orders and أمر سامٍ: the stored heading, not the stripper's leftovers seen on the live hub", () => {
  const cases = [
    ["أمر ملكي رقم أ/12 وتاريخ 1440/1/1هـ بشأن تنظيم الهيئة", "royal"],
    ["أمر سامٍ (برقية رقم ح/9574 وتاريخ 1402/05/10هـ) — التأكيد الصارم على استعمال اللغة العربية في العقود والمراسلات", ""],
    ["أمر سامٍ (رقم م/8 وتاريخ 1395/03/04هـ) — تشكيل اللجنة الدائمة للوثائق بالجهاز الحكومي", ""],
    ["إضافة مادة (11 مكرر) إلى نظام الإقامة", "royal"],
  ] as const;
  for (const [title, type] of cases) {
    const name = publicDocumentTitle("order", { title, type, summary: "موجز مراجع عن الموضوع" });
    assert.equal(name, title, "kept as stored; no subject appended to a title with its own");
    assert.doesNotMatch(name, /برقيح|سامٍ[مهب]\)|بمكرر\)/u, name);
    assert.equal(decreeTitleForViewer({ title, type }, false), title, "the decree API's guest title is the same name");
  }
});

test("rule numbers (4.2.1) and mixed Hijri / Gregorian dates stay in the name", () => {
  const circular = "تعميم بشأن تعديل متطلبات القاعدة رقم 4.2.1 ورقم 4.2.3 من قواعد الحسابات البنكية";
  assert.equal(publicDocumentTitle("order", { title: circular, type: "circular" }), circular);
  const mixed = "أمر سامٍ رقم 8/ب/4044 وتاريخ 1440/10/12هـ الموافق 2019/06/15م — إنشاء هيئة تطوير منطقة حائل";
  assert.equal(publicDocumentTitle("order", { title: mixed }), mixed);
  const convention = "اللائحة التنفيذية للاتفاقية الدولية لمنع التلوث من السفن لعام 1973م وتعديلاتها لعام 1978م و 1997م";
  assert.equal(publicDocumentTitle("law", { title: convention }), convention);
});

test("a decree whose title is only its number and date: kept, with the subject from the viewer's موجز (still stripped)", () => {
  const t = publicDocumentTitle("order", {
    title: "المرسوم الملكي رقم م/44 وتاريخ 1446/02/08هـ",
    type: "royal",
    summary: "إنشاء الهيئة العليا لأندية الفروسية بتاريخ 1446/02/08هـ وفق القرار رقم (12)",
  });
  assert.ok(t.startsWith("المرسوم الملكي رقم م/44 وتاريخ 1446/02/08هـ — إنشاء الهيئة العليا لأندية الفروسية"), t);
  const subject = t.split(" — ")[1];
  assertNoNumberOrDate(subject, "the subject from the موجز");
  // no موجز (or an unreviewed one, passed as ''): the bare heading alone
  assert.equal(publicDocumentTitle("order", { title: "قرار مجلس الوزراء رقم (135) وتاريخ 1442/2/26هـ", type: "cabinet", summary: "" }), "قرار مجلس الوزراء رقم (135) وتاريخ 1442/2/26هـ");
  // idempotent: the head builder runs it again without the موجز
  assert.equal(publicDocumentTitle("order", { title: t }), t);
});

test("isBareInstrumentTitle: only the instrument, its number and date", () => {
  for (const t of ["المرسوم الملكي رقم م/44 وتاريخ 1446/02/08هـ", "قرار مجلس الوزراء رقم (135) وتاريخ 1442/2/26هـ", "أمر سامٍ رقم 4567", "", "رقم 4567 وتاريخ 1440/1/1هـ"]) {
    assert.equal(isBareInstrumentTitle(t), true, t);
  }
  for (const t of ["أمر ملكي رقم أ/12 بشأن تنظيم الهيئة", "تعميم بشأن الإجراءات", "إلغاء المادة (232) من نظام الشركات", CABINET_433]) {
    assert.equal(isBareInstrumentTitle(t), false, t);
  }
});

test("a link, a domain, a tag or a trailing brand never stays in a name", () => {
  const t = publicDocumentTitle("order", { title: "<b>أمر ملكي</b> رقم أ/12 وتاريخ 1440/1/1هـ بشأن تنظيم الهيئة — https://laws.boe.gov.sa/BoeLaws/x | نظامي" });
  assert.equal(t, "أمر ملكي رقم أ/12 وتاريخ 1440/1/1هـ بشأن تنظيم الهيئة");
  assert.equal(publicDocumentTitle("law", { title: "[نظام الشركات](https://www.boe.gov.sa/x) - نظامي | Nezamy" }), "نظام الشركات");
  assert.equal(publicTitleLeaks("نظام العمل www.boe.gov.sa"), true);
  assert.equal(publicTitleLeaks("نظام العمل <a href=x>"), true);
  assert.equal(publicTitleLeaks(CABINET_433), false, "a number and a date are allowed in a name");
  // JSON-LD: a name that still carries a link falls back to the generic name
  const graph = buildLibraryJsonLd({ kind: "order", id: "00000000-0000-0000-0000-000000000000", name: "أمر www.boe.gov.sa", description: "", dateModified: null })["@graph"] as Array<Record<string, unknown>>;
  assert.equal(graph[0].name, "أمر أو قرار");
});

/* ── The lock did not loosen ─────────────────────────────────────────────── */

test("the same text that passes as a name still fails every non-title check", () => {
  assert.equal(publicTextLeaks(CABINET_433), true, "publicTextLeaks (٣١٩) unchanged");
  const d = publicDescription("law", CABINET_433);
  assertNoNumberOrDate(d, "publicDescription");
  // A description built from the name uses the name WITHOUT the number and date.
  const descName = descriptionDocumentName("law", { title: CABINET_433, type: "قرار مجلس الوزراء" });
  assert.equal(descName, "قرار مجلس الوزراء — ضوابط وقواعد إنشاء الطرق الزراعية بالمملكة");
  const line = publicDescription("law", "", publicFieldsDescription("law", { name: descName, status: "active", articleCount: 1 }));
  assert.equal(line, "نص قرار مجلس الوزراء — ضوابط وقواعد إنشاء الطرق الزراعية بالمملكة في مكتبة نظامي: مادة واحدة، الحالة: ساري، مع آخر تحديث تشريعي.");
  const royal = descriptionDocumentName("order", { title: "أمر ملكي رقم أ/12 وتاريخ 1440/1/1هـ بشأن تنظيم الهيئة", type: "royal" });
  assert.equal(royal, "أمر ملكي بشأن تنظيم الهيئة");
  assert.doesNotMatch(royal, /تاريخ/u);
  // JSON-LD: a description that carries a number is still dropped; no locked field appears.
  const graph = buildLibraryJsonLd({ kind: "law", id: "x", name: CABINET_433, description: CABINET_433, dateModified: null })["@graph"] as Array<Record<string, unknown>>;
  assert.equal(graph[0].description, undefined);
  for (const k of ["legislationIdentifier", "legislationDate", "legislationPassedBy", "datePublished", "sameAs"]) {
    assert.equal(k in graph[0], false, k);
  }
  // <head>: the description through buildLibraryMetadata keeps the ٣١٩ strip too.
  const meta = buildLibraryMetadata({ kind: "law", id: "x", name: CABINET_433, description: CABINET_433 });
  assertNoNumberOrDate(String(meta.description), "meta description");
});

test("the reader's server read feeds the name to the title and the number-free name to the description", () => {
  const src = readFileSync(new URL("./libraryDocumentSeo.ts", import.meta.url), "utf8");
  assert.match(src, /const name = publicDocumentTitle\("law", \{ title: str\(data\.title\), type \}\);/);
  assert.match(src, /publicFieldsDescription\("law", \{ name: descriptionDocumentName\("law", \{ title: str\(data\.title\), type \}\), status, articleCount \}\)/);
  assert.match(src, /const name = publicDocumentTitle\("order", \{ title: str\(data\.title\), type: str\(data\.type\), summary \}\);/);
  assert.match(src, /publicFieldsDescription\("order", \{ name: descriptionDocumentName\("order", \{ title: str\(data\.title\), type: str\(data\.type\), summary \}\), typeLabel, issuer: str\(data\.issuer\) \}\)/);
  // The separate fail-closed checks are untouched: the summary stripper and its forbidden list live in legislativeEvent.ts.
  const meta = readFileSync(new URL("./libraryMetadata.ts", import.meta.url), "utf8");
  assert.match(meta, /export function publicTextLeaks\(text: string\): boolean \{\s*return summaryLeaksOfficialRefs\(text\) \|\| LINK_OR_DOMAIN\.test\(text\.replace\(BIDI, ""\)\);\s*\}/);
  assert.match(meta, /const description = doc\.description && !publicTextLeaks\(doc\.description\) \? doc\.description : "";/);
});

test("the hub lists the same name (cache key bumped so no old list is served)", () => {
  const src = readFileSync(new URL("./libraryHubsServer.ts", import.meta.url), "utf8");
  assert.match(src, /const name = publicDocumentTitle\(kind, \{ title: str\(row\.title\), type: str\(row\.type\), summary \}\);/);
  assert.match(src, /"library-hub-v4"/);
  assert.doesNotMatch(src, /"library-hub-v2"/);
});
