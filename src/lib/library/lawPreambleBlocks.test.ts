/**
 * N2.1 / N2.2 — the موجز and the identity card lifted out of a law's preamble.
 * Fixtures are shaped like the owner corpus (last_owner «أنظمة ولوائح»,
 * 2026-10-25). The summary_brief cases come from the Docker fixture itself
 * (supabase/tests/rls/prelude_law_summary_brief_fixture.sql), so the SQL
 * function and lawSummaryBrief() are held to the same expected text.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LAW_SUMMARY_BRIEF_MAX_CHARS, extractLawCard, extractLawPreambleBlocks, isHollowPreamble, lawSummaryBrief, stripAuditNotes, stripPipelineNotes } from "./lawPreambleBlocks.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE_SQL = readFileSync(
  path.join(here, "../../../supabase/tests/rls/prelude_law_summary_brief_fixture.sql"),
  "utf8",
).replace(/\r\n/g, "\n");

interface Fixture { slug: string; preamble: string; expected: string | null }

function sqlFixtures(): Fixture[] {
  const re = /\('([^']+)',\s*\$p(\d+)\$([\s\S]*?)\$p\2\$,\s*\$e\2\$([\s\S]*?)\$e\2\$\)/g;
  return [...FIXTURE_SQL.matchAll(re)].map((m) => ({
    slug: m[1],
    preamble: m[1].endsWith("-crlf") ? m[3].replace(/\n/g, "\r\n") : m[3],
    expected: m[4] === "" ? null : m[4],
  }));
}

const FIXTURES = sqlFixtures();
const byslug = (slug: string) => {
  const f = FIXTURES.find((x) => x.slug === slug);
  assert.ok(f, `fixture ${slug} missing from the SQL prelude`);
  return f;
};

test("the SQL fixture parses into its nine row-format cases", () => {
  assert.equal(FIXTURES.length, 9);
});

for (const f of FIXTURES) {
  test(`summary_brief twin: ${f.slug} gives the same text as the SQL fixture expects`, () => {
    assert.equal(lawSummaryBrief(f.preamble), f.expected);
  });
}

test("summary_brief is cut at the cap and ends in «…» (fixture sb-10)", () => {
  const long = `<details open>\n<summary>📝 موجز المستند (خلاصة سريعة)</summary>\n\n> ${"أ".repeat(2100)}\n\n</details>`;
  assert.equal(lawSummaryBrief(long), "أ".repeat(LAW_SUMMARY_BRIEF_MAX_CHARS) + "…");
  assert.match(FIXTURE_SQL, /repeat\('أ', 2100\)[\s\S]*repeat\('أ', 2000\) \|\| '…'/);
  assert.equal(LAW_SUMMARY_BRIEF_MAX_CHARS, 2000);
});

test("non-text input gives no brief and empty blocks", () => {
  assert.equal(lawSummaryBrief(null), null);
  assert.equal(lawSummaryBrief(42), null);
  assert.deepEqual(extractLawPreambleBlocks(undefined), { summary: "", summaryLabel: "", metadataCard: null, rest: "" });
});

test("موجز at the top + heading card: both lifted, the H1 stays, no orphan rules", () => {
  const out = extractLawPreambleBlocks(byslug("sb-01").preamble);
  assert.equal(out.summary, "**الموضوع والقرار المتخذ:** يهدف الدليل إلى مساعدة تجار المعادن الثمينة على الامتثال.");
  assert.equal(out.summaryLabel, "📝 موجز المستند (خلاصة سريعة)");
  assert.deepEqual(out.metadataCard, {
    main: [
      { key: "نوع الوثيقة", value: "دليل إرشادي" },
      { key: "الجهة المصدرة", value: "وزارة التجارة" },
    ],
    more: [],
  });
  assert.equal(out.rest, "# الدليل الإرشادي بشأن العناية الواجبة بالعميل");
});

test("card + ➕ first, موجز after, ديباجة later: each block ends at its own </details>", () => {
  const out = extractLawPreambleBlocks(byslug("sb-02").preamble);
  assert.match(out.summary, /^### 🎯 ملخص محتوى المستند/);
  assert.ok(!out.summary.includes("ديباجة"), "the موجز must not run into the ديباجة block");
  assert.deepEqual(out.metadataCard?.main.map((f) => f.key), ["نوع الوثيقة", "الجهة المصدرة"]);
  // «النسخة | 3.1» is the pipeline's schema version, not an edition.
  assert.deepEqual(out.metadataCard?.more, [{ key: "التصنيف", value: "القسم الصحي والدوائي" }]);
  assert.ok(out.rest.startsWith("## ديباجة النظام"), out.rest);
  assert.match(out.rest, /<summary>📜 ديباجة اللائحة<\/summary>[\s\S]*نص الديباجة\.[\s\S]*<\/details>$/);
  assert.ok(!/بطاقة تعريف|موجز/.test(out.rest));
});

test("V2 card: file order, links kept, placeholders absent, nothing invented", () => {
  const out = extractLawPreambleBlocks(byslug("sb-03").preamble);
  assert.equal(out.summary, "");
  assert.deepEqual(out.metadataCard, {
    main: [
      { key: "نوع التشريع", value: "لائحة تنفيذية" },
      { key: "حالة التشريع", value: "ساري" },
      { key: "أداة الإصدار", value: "قرار مجلس الوزراء رقم (468) وتاريخ 1447/07/10هـ" },
      { key: "تاريخ النشر", value: "1447/07/27هـ (جريدة أم القرى، العدد 5140)" },
      { key: "المصدر الرسمي", value: "[جريدة أم القرى](https://uqn.gov.sa/details?p=28791)" },
    ],
    more: [
      { key: "التصنيف", value: "القسم الاستثماري" },
      { key: "عدد المواد", value: "35" },
    ],
  });
  assert.ok(out.rest.startsWith("# اللائحة التنظيمية"), out.rest);
});

test("a card without a «حالة التشريع» row gets none — no default «ساري»", () => {
  const out = extractLawPreambleBlocks(byslug("sb-01").preamble);
  assert.ok(!out.metadataCard?.main.some((f) => f.key.includes("حالة")));
});

test("plain-prose موجز after the H1", () => {
  const out = extractLawPreambleBlocks(byslug("sb-04").preamble);
  assert.equal(out.summary, "دليل إجرائي صادر عن وزارة العدل لتطبيق إجراءات خدمة التقاضي الإلكتروني.\nيبيّن الدليل ضوابط تحديد المواعيد وتبليغها.");
  assert.equal(out.rest, "# الدليل الإجرائي لخدمة التقاضي الإلكتروني");
});

test("an unclosed or empty موجز is not read and stays in the preamble", () => {
  const unclosed = byslug("sb-05").preamble;
  assert.deepEqual(extractLawPreambleBlocks(unclosed), { summary: "", summaryLabel: "", metadataCard: null, rest: unclosed.trim() });
  const empty = byslug("sb-06").preamble;
  assert.equal(extractLawPreambleBlocks(empty).summary, "");
  assert.equal(extractLawPreambleBlocks(empty).rest, empty.trim());
});

test("CRLF rows read like LF rows", () => {
  const out = extractLawPreambleBlocks(byslug("sb-07-crlf").preamble);
  assert.ok(!out.summary.includes("\r"));
  assert.match(out.summary, /^\*\*وصف موجز \(تحرير المكتبة — وليس ترجمة رسمية\):\*\*/);
  assert.equal(out.summaryLabel, "📝 موجز الذكاء الاصطناعي");
});

test("a card wrapped in <details><summary>📊 …: read; the موجز after it too", () => {
  const out = extractLawPreambleBlocks(byslug("sb-08").preamble);
  assert.deepEqual(out.metadataCard, {
    main: [
      { key: "رقم المستند / المرجع", value: "قرار مجلس الخدمة المدنية رقم ١٤١" },
      { key: "تاريخ الإصدار", value: "٢٧-٠٥-١٣٩٩هـ" },
    ],
    more: [],
  });
  assert.equal(out.summary, "الأحكام الخاصة بالموظفين المعينين على بند الأجور.");
  assert.equal(out.rest, "");
});

test("a preamble with neither block is returned as it was", () => {
  const p = byslug("sb-09").preamble;
  assert.deepEqual(extractLawPreambleBlocks(p), { summary: "", summaryLabel: "", metadataCard: null, rest: p.trim() });
});

test("a bullet-list card (GACA forms) is not parsed and stays in the preamble", () => {
  const p = [
    "<details>",
    "<summary>📊 بطاقة تعريف النموذج وبيانات التشريع / Model Definition Card</summary>",
    "",
    "- **رمز النموذج (Model ID):** GACA-AVSES-AIR-F012",
    "- **الجهة المصدرة (Issuing Body):** الهيئة العامة للطيران المدني",
    "",
    "</details>",
    "",
    "## ديباجة النموذج",
  ].join("\n");
  const out = extractLawPreambleBlocks(p);
  assert.equal(out.metadataCard, null);
  assert.equal(out.rest, p);
});

test("values: a relative file link becomes text, a javascript: link too, <br> is a line, ** goes", () => {
  const p = [
    "### 📊 بطاقة تعريف نظام",
    "",
    "| الحقل | القيمة |",
    "| :--- | :--- |",
    "| **المصدر الرسمي** | [هيئة الخبراء](https://laws.boe.gov.sa/x) · [الملف](../../تم_استخراجه/ncar.gov.sa/a.pdf) |",
    "| **وثيقة** | [اضغط](javascript:alert(1)) |",
    "| **اللوائح المدمجة** | اللائحة التنفيذية<br>لائحة الاعتراض |",
    "| **الجهة المصدرة** | **مجلس الوزراء** |",
    "| **تاريخ المعالجة** | 2026-06-08 |",
    "| **الملف الأصلي** | x.md |",
    "| **النسخة** | الإصدار الثالث |",
    "| **عدد المواد** | — |",
  ].join("\n");
  const out = extractLawPreambleBlocks(p);
  assert.deepEqual(out.metadataCard?.main, [
    { key: "المصدر الرسمي", value: "[هيئة الخبراء](https://laws.boe.gov.sa/x) · الملف" },
    { key: "وثيقة", value: "اضغط" },
    { key: "اللوائح المدمجة", value: "اللائحة التنفيذية\nلائحة الاعتراض" },
    { key: "الجهة المصدرة", value: "مجلس الوزراء" },
    { key: "النسخة", value: "الإصدار الثالث" },
  ]);
  assert.equal(out.rest, "");
});

test("a heading with no table under it is not a card", () => {
  const p = "### 📊 بطاقة تعريف نظام\n\nنص بلا جدول.";
  const out = extractLawPreambleBlocks(p);
  assert.equal(out.metadataCard, null);
  assert.equal(out.rest, p);
});

test("isHollowPreamble: headings, rules, details wrappers and the placeholder only", () => {
  assert.equal(isHollowPreamble(extractLawPreambleBlocks(byslug("sb-01").preamble).rest), true);
  assert.equal(isHollowPreamble(extractLawPreambleBlocks(byslug("sb-04").preamble).rest), true);
  const emptyToggle = [
    "# نظام", "", "***", "", "## ديباجة النظام", "<details>", "<summary>📜 ديباجة</summary>", "",
    "لم تتوفر ديباجة في المصدر المستخدم.", "", "</details>",
  ];
  assert.equal(isHollowPreamble(emptyToggle.join("\n")), true);
  assert.equal(isHollowPreamble(emptyToggle.join("\r\n")), true);
  assert.equal(isHollowPreamble(extractLawPreambleBlocks(byslug("sb-03").preamble).rest), false, "the decree text keeps it");
  assert.equal(isHollowPreamble("# نظام\n\nإن مجلس الوزراء…"), false);
  assert.equal(isHollowPreamble("| أ | ب |"), false);
  assert.equal(isHollowPreamble(""), true);
});

test("isHollowPreamble: a file whose preamble is ONE line under `#` (collapsed newlines) keeps it", () => {
  // Shape of «نظام البريد» and ~100 logistics / GACAR files in last_owner
  // 2026-10-25: title, rule, ديباجة heading, <details> and the decree text all
  // on the H1 line. Dropping it lost the royal decree for subscribers.
  const collapsed = "# نظام البريد --- ## ديباجة النظام <details> <summary>📜 ديباجة نظام البريد</summary> بسم الله الرحمن الرحيم مرسوم ملكي رقم (م/22) وتاريخ 1443/3/8هـ </details>";
  assert.equal(isHollowPreamble(collapsed), false);
  assert.equal(isHollowPreamble("# تنظيم الفحص الفني 1431ه > 🚫 **[ملغى — استُبدل بالكامل بتنظيم (الصادر بتاريخ 17/3/1447هـ)]**"), false, "an inline repeal notice is prose");
  assert.equal(isHollowPreamble("### الصفحة 1 اللائحة التنفيذية لنشاط الوساطة في نقل الركاب بالسيارات عبر التطبيقات الإلكترونية رقم قرار مجلس الإدارة (1/2/3) وتاريخ 1445/01/01هـ وقد قرر المجلس ما يلي من الأحكام: أولاً الموافقة على اللائحة بالصيغة المرافقة، ثانياً يعمل بها من تاريخ نشرها في الجريدة الرسمية"), false, "a long heading line is collapsed text");
  assert.equal(isHollowPreamble("# GACAR PART 39 – AIRWORTHINESS DIRECTIVES # الجزء 39 *** ## صفحات القواعد"), false, "two headings on one line");
  // A title with a trailing rule is still only a title.
  assert.equal(isHollowPreamble("# الجزء 1 - التعريفات والاختصارات (GACAR Part 1) ***"), true);
  assert.equal(isHollowPreamble("# الصيغه النموذجية لوثيقة التأمين الصحي الالزامي للعمالة المنزلية و من في حكمهم الذين يزيد عددهـم على (4)"), true);
});

test("isHollowPreamble: the «لم تتوفر ديباجة» placeholder only when it says nothing else", () => {
  assert.equal(isHollowPreamble("## ديباجة\n\nلم تتوفر ديباجة في المصدر المستخدم."), true);
  assert.equal(isHollowPreamble("## ديباجة\n\nلم تتوفر ديباجة تفصيلية خارج المقدمة والتمهيد."), true);
  assert.equal(
    isHollowPreamble("## ديباجة\n\nلم تتوفر ديباجة تفصيلية في المصدر المستخدم، وصدرت اللائحة بقرار من مجلس إدارة الهيئة السعودية للمحامين."),
    false,
    "the issuing decision after the comma is text",
  );
});

test("owner ٢٦٠: a card whose table sits under a sub-heading is lifted (23 files in last_owner)", () => {
  const p = [
    "### 📊 بطاقة تعريف نظام وبيانات التشريع",
    "",
    "### ⚖️ معلومات التشريع الأساسية",
    "| الحقل | القيمة |",
    "| :--- | :--- |",
    "| **نوع التشريع** | نظام |",
    "| **حالة التشريع** | ساري |",
    "",
    "<details>",
    "<summary>➕ المزيد من بيانات التشريع</summary>",
    "",
    "| الحقل | القيمة |",
    "| :--- | :--- |",
    "| **التصنيف** | دستوري |",
    "",
    "</details>",
    "",
    "## ديباجة النظام",
    "",
    "بعون الله تعالى",
  ].join("\n");
  const out = extractLawPreambleBlocks(p);
  assert.deepEqual(out.metadataCard, {
    main: [{ key: "نوع التشريع", value: "نظام" }, { key: "حالة التشريع", value: "ساري" }],
    more: [{ key: "التصنيف", value: "دستوري" }],
  });
  assert.equal(out.rest, "## ديباجة النظام\n\nبعون الله تعالى");
});

test("owner ٢٦٠: a second card is lifted too; its rows join «المزيد», none repeated", () => {
  const p = [
    "### 📊 بطاقة تعريف لائحة تنفيذية",
    "",
    "| الحقل | القيمة |",
    "| :--- | :--- |",
    "| **نوع التشريع** | لائحة تنفيذية |",
    "",
    "## ديباجة اللائحة",
    "",
    "نص الديباجة.",
    "",
    "<details>",
    "<summary>📊 بطاقة تعريف القرار وبيانات التعديلات</summary>",
    "",
    "| الحقل | القيمة |",
    "| :--- | :--- |",
    "| **نوع التشريع** | لائحة تنفيذية |",
    "| **أداة آخر تعديل** | قرار رقم (5) |",
    "",
    "</details>",
  ].join("\n");
  const out = extractLawPreambleBlocks(p);
  assert.deepEqual(out.metadataCard, {
    main: [{ key: "نوع التشريع", value: "لائحة تنفيذية" }],
    more: [{ key: "أداة آخر تعديل", value: "قرار رقم (5)" }],
  });
  assert.equal(out.rest, "## ديباجة اللائحة\n\nنص الديباجة.");
});

test("a second 📊 heading is never read as the first card's sub-heading", () => {
  const p = "### 📊 بطاقة تعريف نظام\n\n### 📊 بطاقة تعريف أخرى\n\n| الحقل | القيمة |\n| :--- | :--- |\n| **نوع التشريع** | نظام |";
  const out = extractLawPreambleBlocks(p);
  // The first heading has no table of its own; the second is the card.
  assert.deepEqual(out.metadataCard?.main, [{ key: "نوع التشريع", value: "نظام" }]);
  assert.equal(out.rest, "### 📊 بطاقة تعريف نظام");
});

// ── Note ١٢ item ٧: stripPipelineNotes ──

test("stripPipelineNotes removes the pipeline's bracket notes and HTML comments, never a link or law text", () => {
  // The owner's own example.
  assert.equal(stripPipelineNotes("اللائحة التنفيذية [بوابة 6/تحقُّق حي 2026-08-11: النص مطابق]"), "اللائحة التنفيذية");
  assert.equal(stripPipelineNotes("مجلس الوزراء <!-- review_note: x --> الموقر"), "مجلس الوزراء الموقر");
  assert.equal(stripPipelineNotes("نص [review_pending] هنا"), "نص هنا");
  // Untouched: a markdown link, a bracket of law text, a numbered note.
  for (const keep of ["[هيئة الخبراء](https://laws.boe.gov.sa/x)", "المادة [مُلغاة]", "الحاشية [1]", "  نص  بمسافات  "]) {
    assert.equal(stripPipelineNotes(keep), keep);
  }
  assert.equal(stripPipelineNotes(null), "");
});

// ── Owner 2026-11-07 (screenshot ٢): stripAuditNotes ──

/** The owner's literal example from law-traffic article 1. */
const OWNER_AUDIT_NOTE =
  "تصحيح 2026-08-14 (جولة تدقيق منهجي): النص المخزن سابقاً هنا (...) كان نصاً سابقاً على تعديل م/115 لم يُحدث فعلياً رغم وسم المادة \"[معدلة]\" - نفس نمط الخلل المكتشف بـ 1056... راجع سجل المشاكل ف1072.";
const REAL_AMENDMENT_SUMMARY = "عُدّلت هذه المادة بموجب المرسوم الملكي رقم (م/115) وتاريخ 1439/12/5هـ";

test("stripAuditNotes: the owner's audit note vanishes entirely, in both modes", () => {
  assert.equal(stripAuditNotes(OWNER_AUDIT_NOTE, "summary"), "");
  assert.equal(stripAuditNotes(OWNER_AUDIT_NOTE, "fullText"), "");
  // With a pipeline note too: stripPipelineNotes runs first.
  assert.equal(stripAuditNotes(`${OWNER_AUDIT_NOTE} [بوابة 6/تحقق حي]`, "summary"), "");
});

test("stripAuditNotes: a real amendment summary stays when the note follows it in the same field", () => {
  assert.equal(stripAuditNotes(`${REAL_AMENDMENT_SUMMARY}. ${OWNER_AUDIT_NOTE}`, "summary"), `${REAL_AMENDMENT_SUMMARY}.`);
  assert.equal(stripAuditNotes(`${REAL_AMENDMENT_SUMMARY} ${OWNER_AUDIT_NOTE}`, "summary"), REAL_AMENDMENT_SUMMARY);
  assert.equal(stripAuditNotes(`${REAL_AMENDMENT_SUMMARY}\n${OWNER_AUDIT_NOTE}`, "summary"), REAL_AMENDMENT_SUMMARY);
  assert.equal(stripAuditNotes(`${REAL_AMENDMENT_SUMMARY} — ${OWNER_AUDIT_NOTE}`, "summary"), REAL_AMENDMENT_SUMMARY);
  // fullText: the note line goes, the statutory line stays.
  assert.equal(stripAuditNotes(`${REAL_AMENDMENT_SUMMARY}\n${OWNER_AUDIT_NOTE}`, "fullText"), REAL_AMENDMENT_SUMMARY);
});

test("stripAuditNotes: undated markers drop their clause or aside only", () => {
  assert.equal(stripAuditNotes("عُدّلت الفقرة (2)؛ راجع سجل المشاكل ف12", "summary"), "عُدّلت الفقرة (2)");
  assert.equal(stripAuditNotes("عُدّلت الفقرة (2) (نفس نمط الخلل) بالمرسوم", "summary"), "عُدّلت الفقرة (2) بالمرسوم");
  assert.equal(stripAuditNotes("عُدّلت الفقرة. نفس نمط الخلل المكتشف. ثم أُلغيت", "summary"), "عُدّلت الفقرة. ثم أُلغيت");
  assert.equal(stripAuditNotes("عُدّلت الفقرة. نفس نمط الخلل.", "summary"), "عُدّلت الفقرة.");
  // Diacritics and tatweel do not hide a marker (M2 counts inside an aside).
  assert.equal(stripAuditNotes("عُدّلت المادة (جَولة تَدقـيق ثانية)", "summary"), "عُدّلت المادة");
  assert.equal(stripAuditNotes("عُدّلت المادة — سِجـلّ المشاكل ف3", "summary"), "عُدّلت المادة");
  // fullText: an aside goes, the sentence around it stays; a note line goes whole.
  assert.equal(
    stripAuditNotes("يعاقب المخالف بغرامة [تدقيق منهجي: مطابق] لا تزيد على ألف ريال.", "fullText"),
    "يعاقب المخالف بغرامة لا تزيد على ألف ريال.",
  );
  assert.equal(
    stripAuditNotes("يعاقب المخالف بغرامة **(سجل المشاكل ف3)** لا تزيد على ألف ريال.", "fullText"),
    "يعاقب المخالف بغرامة لا تزيد على ألف ريال.",
  );
  assert.equal(stripAuditNotes("الفقرة الأولى.\nراجع سجل المشاكل ف1072\nالفقرة الثانية.", "fullText"), "الفقرة الأولى.\nالفقرة الثانية.");
});

test("stripAuditNotes: legal vocabulary and bare ف-numbers are never markers", () => {
  for (const keep of [
    "تصحيح الخطأ المادي في المادة",
    "يجوز تصحيح القرار خلال 2024 يوماً",
    "كما ورد في ف3 من هذه المادة",
    REAL_AMENDMENT_SUMMARY,
    "سجل المخالفات المرورية",
  ]) {
    assert.equal(stripAuditNotes(keep, "summary"), keep);
    assert.equal(stripAuditNotes(keep, "fullText"), keep);
  }
  assert.equal(stripAuditNotes(null, "summary"), "");
  assert.equal(stripAuditNotes(undefined, "fullText"), "");
});

// ── Review 2026-11-07, fix round 1 ──

test("stripAuditNotes: a correction dated in Arabic-Indic digits is still cut (digits are not folded away)", () => {
  const field = "عُدّلت المادة بالمرسوم (م/115). تصحيح ٢٠٢٦-٠٨-١٤: كان النص المخزن… والمطبق هو النص بعد م/115";
  assert.equal(stripAuditNotes(field, "summary"), "عُدّلت المادة بالمرسوم (م/115).");
  assert.equal(stripAuditNotes(field, "fullText"), "عُدّلت المادة بالمرسوم (م/115).");
  assert.equal(stripAuditNotes("تصحيح ۲۰۲۶/۸/۱۴: ملاحظة داخلية", "summary"), "");
});

test("stripAuditNotes: a Hijri-dated «تصحيح» is law, not an audit note", () => {
  const hijri = "تصحيح 1441/3/10هـ: صُحّح الخطأ المطبعي في الفقرة (ب) بموجب قرار مجلس الوزراء";
  assert.equal(stripAuditNotes(hijri, "summary"), hijri);
  assert.equal(stripAuditNotes(hijri, "fullText"), hijri);
});

test("stripAuditNotes: «تدقيق منهجي» / «جولة تدقيق» alone are law vocabulary", () => {
  const statute = "يتولى الديوان إجراء تدقيق منهجي على حسابات الجهات المشمولة برقابته.";
  assert.equal(stripAuditNotes(statute, "fullText"), statute);
  assert.equal(stripAuditNotes(statute, "summary"), statute);
  const summary = "عُدّلت المادة وأُضيفت فقرة تلزم الجهة بإجراء جولة تدقيق سنوية";
  assert.equal(stripAuditNotes(summary, "summary"), summary);
  assert.equal(stripAuditNotes(summary, "fullText"), summary);
});

test("stripAuditNotes: fullText cuts a dated correction to the end of its line, not the whole line", () => {
  assert.equal(
    stripAuditNotes("يعاقب المخالف بغرامة لا تزيد على ألف ريال. تصحيح 2026-08-14: النص السابق مكرر\nالفقرة الثانية.", "fullText"),
    "يعاقب المخالف بغرامة لا تزيد على ألف ريال.\nالفقرة الثانية.",
  );
});

test("stripAuditNotes: a list label left alone by a cut goes with the note", () => {
  assert.equal(stripAuditNotes("أ- عُدّلت الفقرة.\nب- تصحيح 2026-08-14: ملاحظة", "summary"), "أ- عُدّلت الفقرة.");
  assert.equal(stripAuditNotes("أ- عُدّلت الفقرة.\nب) تصحيح 2026-08-14: ملاحظة", "fullText"), "أ- عُدّلت الفقرة.");
  // One nested level inside an aside.
  assert.equal(stripAuditNotes("عُدّلت الفقرة (نفس نمط الخلل (انظر ف3)) بالمرسوم", "summary"), "عُدّلت الفقرة بالمرسوم");
});

test("extractLawCard lifts only the card; the موجز and the rest stay", () => {
  const text = [
    "<details open><summary>📝 موجز اللائحة</summary>",
    "> تنظم اللائحة إجراءات التملك.",
    "</details>",
    "### 📊 بطاقة تعريف اللائحة",
    "| الحقل | القيمة |",
    "| :--- | :--- |",
    "| نوع التشريع | لائحة تنفيذية |",
    "",
    "نص الديباجة.",
  ].join("\n");
  const { card, rest } = extractLawCard(text);
  assert.deepEqual(card, { main: [{ key: "نوع التشريع", value: "لائحة تنفيذية" }], more: [] });
  assert.match(rest, /موجز اللائحة/);
  assert.match(rest, /نص الديباجة/);
  assert.doesNotMatch(rest, /بطاقة تعريف/);
  assert.deepEqual(extractLawCard("نص فقط"), { card: null, rest: "نص فقط" });
});

// ── l26 (library reply 2026-12-04 §5): «بطاقة وثيقة تنظيمية» ───────────────
// A table the library made itself, at the top of a decree's preamble inside a
// centred <div>, with a `---` rule under it. Its fields (name, issuer, number
// and date, section) repeat the side card: it is DROPPED, never lifted as a
// card. Synthetic fixture shaped from the library's description of decree 282.
const REGULATORY_CARD = [
  '<div align="center">',
  "",
  "| بطاقة وثيقة تنظيمية | |",
  "| :---: | :---: |",
  "| **اسم الوثيقة** | آلية تجريبية للأجور والمكافآت |",
  "| **الجهة المصدرة** | — |",
  "| **رقم وتاريخ الإصدار** | 282 — 1439-10-11 |",
  "| **التصنيف** | تعاميم |",
  "",
  "</div>",
  "",
  "---",
];

test("l26: «بطاقة وثيقة تنظيمية», its centred frame and the rule under it leave the preamble; the H1 and the prose stay", () => {
  const text = ["# قرار وزاري رقم (282)", "", ...REGULATORY_CARD, "", "## الديباجة", "", "إن الوزير، بناءً على الصلاحيات المخولة له …"].join("\n");
  const out = extractLawPreambleBlocks(text);
  assert.equal(out.rest, "# قرار وزاري رقم (282)\n\n## الديباجة\n\nإن الوزير، بناءً على الصلاحيات المخولة له …");
  assert.equal(out.metadataCard, null, "never lifted as a card");
  // CRLF reads like LF
  assert.equal(extractLawPreambleBlocks(text.replace(/\n/g, "\r\n")).rest, out.rest);
});

test("l26: a one-column title row in bold and a frame with no </div> are dropped too", () => {
  const text = [
    '<div align="center">',
    "",
    "| **بطاقة وثيقة تنظيمية** |",
    "|:---:|",
    "| اسم الوثيقة: آلية تجريبية |",
    "| الجهة المصدرة: — |",
    "",
    "---",
    "",
    "نص الديباجة.",
  ].join("\n");
  assert.equal(extractLawPreambleBlocks(text).rest, "نص الديباجة.");
});

test("l26: a 📊 card after «بطاقة وثيقة تنظيمية» keeps its rows in «main»; the library's rows appear nowhere", () => {
  const text = [
    ...REGULATORY_CARD,
    "",
    "### 📊 بطاقة تعريف القرار",
    "",
    "| الحقل | القيمة |",
    "| :--- | :--- |",
    "| **نوع الوثيقة** | قرار وزاري |",
    "| **تاريخ النشر** | 1439/10/20هـ |",
    "",
    "نص الديباجة.",
  ].join("\n");
  const out = extractLawPreambleBlocks(text);
  assert.deepEqual(out.metadataCard, {
    main: [
      { key: "نوع الوثيقة", value: "قرار وزاري" },
      { key: "تاريخ النشر", value: "1439/10/20هـ" },
    ],
    more: [],
  });
  assert.equal(out.rest, "نص الديباجة.");
  assert.doesNotMatch(JSON.stringify(out), /بطاقة وثيقة تنظيمية|اسم الوثيقة|رقم وتاريخ الإصدار|<div/);
});

test("l26: a centred header with prose, and a table with another title, are not touched", () => {
  const header = [
    '<div align="center">',
    "",
    "**المملكة العربية السعودية**",
    "**الأمانة العامة لمجلس الوزراء**",
    "",
    "</div>",
    "",
    "---",
    "",
    "| الوثيقة | الرقم |",
    "| :--- | :--- |",
    "| قرار | 282 |",
    "",
    "نص الديباجة.",
  ].join("\n");
  assert.equal(extractLawPreambleBlocks(header).rest, header);
});

test("l26: a centred frame that holds more than the card keeps its frame and the rest; only the table goes", () => {
  const text = [
    '<div align="center">',
    "",
    "**المملكة العربية السعودية**",
    "",
    "| بطاقة وثيقة تنظيمية | |",
    "| :---: | :---: |",
    "| **اسم الوثيقة** | آلية تجريبية |",
    "",
    "</div>",
    "",
    "نص الديباجة.",
  ].join("\n");
  assert.equal(
    extractLawPreambleBlocks(text).rest,
    '<div align="center">\n\n**المملكة العربية السعودية**\n\n</div>\n\nنص الديباجة.',
  );
});

// The real shape, read from prod 2026-12-05 (the one decrees_circulars row
// that still holds it): the title cell has a suffix («… واستراتيجية»), one
// column, a `# title` above the frame, blank lines inside the div. Values synthetic.
test("l26: the real «بطاقة وثيقة تنظيمية واستراتيجية» shape goes; the title and «بسم الله» stay", () => {
  const text = [
    "# وثيقة تجريبية للتنظيم",
    "",
    '<div align="center">',
    "",
    "| بطاقة وثيقة تنظيمية واستراتيجية |",
    "| :--- |",
    "| **اسم الوثيقة:** وثيقة تجريبية للتنظيم |",
    "| **الجهة المصدرة:** جهة تجريبية |",
    "| **رقم وتاريخ التوجيه السامي:** الأمر السامي البرقي رقم (1) وتاريخ 1440/01/01هـ |",
    "| **رقم وتاريخ قرار المجلس:** قرار رقم (2) وتاريخ 1440/02/02هـ |",
    "| **المستند النظامي:** مستند تجريبي |",
    "",
    "</div>",
    "",
    "---",
    "",
    "بسم الله الرحمن الرحيم",
    "المملكة العربية السعودية",
  ].join("\n");
  const out = extractLawPreambleBlocks(text);
  assert.equal(out.rest, "# وثيقة تجريبية للتنظيم\n\nبسم الله الرحمن الرحيم\nالمملكة العربية السعودية");
  assert.equal(out.metadataCard, null);
  assert.equal(extractLawPreambleBlocks(text.replace(/\n/g, "\r\n")).rest, out.rest);
});
