import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decreePreambleForDisplay } from "../../lib/library/decreeDisplay.ts";
import { DECREE_SIDE_FIELDS, decreeSideFields } from "./decreeSideFields.ts";

/** The shape of the owner's screenshot (item ٩): a ministerial regulation's identity card, then its preamble. */
const TOURISM_INSPECTION = [
  "### 📊 بطاقة تعريف اللائحة",
  "",
  "| الحقل | القيمة |",
  "| :--- | :--- |",
  "| **نوع التشريع** | لائحة |",
  "| **حالة التشريع** | ساري |",
  "| **أداة الإصدار** | قرار وزاري رقم (2296) وتاريخ 1444/05/19هـ |",
  "| **الجهة المصدرة** | وزارة السياحة |",
  "| **تاريخ الإصدار** | 1444/05/19هـ |",
  "| **تاريخ النشر** | 1444/06/06هـ (عدد أم القرى رقم 4963) |",
  "| **تاريخ النفاذ** | 1444/06/06هـ — من تاريخ نشرها (المادة الثالثة والعشرون) |",
  "| **التصنيف** | السياحة والضيافة |",
  "| **عدد المواد** | 23 |",
  "| **أداة آخر تحديث** | لا توجد تعديلات لاحقة |",
  "",
  "## لائحة التفتيش على الأنشطة السياحية",
  "",
  "إن وزير السياحة، بناءً على الصلاحيات المخولة له نظاماً …",
].join("\n");

test("item ٩: the owner's five fields, in his order, from the identity card", () => {
  const { card, text } = decreePreambleForDisplay(TOURISM_INSPECTION);
  assert.ok(card, "the card is still lifted out of the preamble (never printed raw)");
  assert.ok(!/\|/.test(text) && text.includes("إن وزير السياحة"), text);
  const fields = decreeSideFields(card);
  assert.deepEqual(
    fields.map((f) => [f.label, f.value]),
    [
      ["تاريخ النشر", "1444/06/06هـ (عدد أم القرى رقم 4963)"],
      ["تاريخ النفاذ", "1444/06/06هـ — من تاريخ نشرها (المادة الثالثة والعشرون)"],
      ["عدد المواد", "23"],
      ["حالة السريان", "ساري"],
      ["أداة آخر تحديث", "لا توجد تعديلات لاحقة"],
    ],
  );
  // What the side card already shows (type, issuer, number, date, link, section) is never taken twice.
  const keys = DECREE_SIDE_FIELDS.flatMap((f) => f.keys);
  for (const shown of ["نوع التشريع", "الجهة المصدرة", "تاريخ الإصدار", "أداة الإصدار", "المصدر الرسمي", "التصنيف"]) {
    assert.ok(!keys.includes(shown), shown);
  }
});

test("item ٩: keys match exactly, empty values and missing fields are left out, no card → nothing", () => {
  assert.deepEqual(decreeSideFields(null), []);
  assert.deepEqual(decreeSideFields({ main: [], more: [] }), []);
  const fields = decreeSideFields({
    main: [
      { key: "تاريخ النشر", value: "لا يوجد" },
      { key: "تاريخ النشر الأصلي", value: "1440/01/01هـ" },
      { key: "عدد المواد الكلي", value: " 12 " },
    ],
    more: [{ key: "آخر تعديل", value: "قرار وزاري رقم 5" }],
  });
  assert.deepEqual(fields.map((f) => [f.id, f.value]), [["articles", "12"], ["lastUpdate", "قرار وزاري رقم 5"]]);
});

test("item ٩: the reader prints no identity-card table in the preamble; the side card and the folded copy carry the fields", () => {
  const page = readFileSync(new URL("./orders/[slug]/page.tsx", import.meta.url), "utf8");
  const sidebar = readFileSync(new URL("./orders/[slug]/_sidebar.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /decree-identity-card/);
  assert.doesNotMatch(page, /بطاقة التعريف"/);
  assert.match(page, /\) : preambleView\.text && \(/, "an empty «الديباجة التمهيدية» never shows for a card-only preamble");
  assert.match(page, /const sideFields = useMemo\(\(\) => decreeSideFields\(preambleView\.card\), \[preambleView\.card\]\);/);
  assert.match(page, /extraFields=\{sideFields\}\s*\/>/);
  // The phone (and reading mode) has no side card: the same rows, folded.
  assert.match(page, /data-testid="decree-details-folded"/);
  assert.match(page, /<DecreeMetaRows isDark=\{isDark\} isRTL=\{isRTL\} order=\{order\} issuerLabel=\{issuerLabel\} extraFields=\{sideFields\} \/>/);
  assert.match(sidebar, /<DecreeMetaRows isDark=\{isDark\} isRTL=\{isRTL\} order=\{order\} issuerLabel=\{issuerLabel\} extraFields=\{extraFields\} \/>/);
  assert.match(sidebar, /\{extraFields\.map\(\(f\) => \(/);
});

// ── l26 (owner ١٠, library reply 2026-12-04 §5): «الرابط الرسمي» ────────────
// The parser fills official_url from `source` when a file has no link, so
// 597 orders carry an issuer's NAME there («المركز الوطني للوثائق والمحفوظات»,
// «ncar.gov.sa»). Rendered as href it became the broken relative path
// /laws/orders/المركز الوطني…. Only an http(s) URL is a link; anything else is text.

test("l26: only an http(s) official_url is a link; a name or a bare host is plain text", async () => {
  const { decreeOfficialSource } = await import("./decreeSideFields.ts");
  assert.deepEqual(decreeOfficialSource("https://ncar.gov.sa/x"), { kind: "link", href: "https://ncar.gov.sa/x" });
  assert.deepEqual(decreeOfficialSource(" http://laws.boe.gov.sa/BoeLaws/Laws/Viewer/1 "), { kind: "link", href: "http://laws.boe.gov.sa/BoeLaws/Laws/Viewer/1" });
  assert.deepEqual(decreeOfficialSource("المركز الوطني للوثائق والمحفوظات"), { kind: "text", text: "المركز الوطني للوثائق والمحفوظات" });
  assert.deepEqual(
    decreeOfficialSource("المركز الوطني للوثائق والمحفوظات  (دار الوثائق ncar.gov.sa)"),
    { kind: "text", text: "المركز الوطني للوثائق والمحفوظات (دار الوثائق ncar.gov.sa)" },
  );
  for (const notALink of ["ncar.gov.sa", "/laws/orders/x", "javascript:alert(1)", "https://", "ftp://ncar.gov.sa/x"]) {
    assert.equal(decreeOfficialSource(notALink)?.kind, "text", notALink);
  }
  for (const nothing of ["", "   ", "—", null, undefined, 5]) assert.equal(decreeOfficialSource(nothing), null, String(nothing));
});

test("l26: the side card's official row takes its href from the guard, never from order.official_url", () => {
  const sidebar = readFileSync(new URL("./orders/[slug]/_sidebar.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.doesNotMatch(sidebar, /href=\{order\.official_url\}/);
  assert.match(sidebar, /const officialSource = decreeOfficialSource\(order\.official_url\);/);
  assert.match(sidebar, /officialSource\.kind === "link" \? \(\s*<a\s+href=\{officialSource\.href\}/);
  // The text branch is a span, not an anchor.
  assert.match(sidebar, /\) : \(\s*<span[^>]*>\{officialSource\.text\}<\/span>\s*\)\}/);
  assert.equal((sidebar.match(/<a\b/g) ?? []).length, 1, "one anchor in the side card: the guarded link");
});
