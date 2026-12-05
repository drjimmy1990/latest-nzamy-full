/**
 * Library delivery 30-Nov-2026 §2.1 — the three parser defects a reader sees,
 * each on a small synthetic file shaped like the corpus case (no corpus, no
 * database):
 *
 *   1. الإجراءات الجزائية م101 showed the prior text of its regulation م71: a
 *      regulation item's «📜 الإصدارات السابقة» became the system article's card.
 *   2. حقوق المؤلف م21: a before-label written in front of its AMENDMENT anchor
 *      made a card whose «prior text» was the label line alone (23 characters).
 *   3. نظام الإقامة م61 مكرر: «✨ أُضيفت هذه المادة بموجب …» was stored as the
 *      article's prior text (the notice test never matched an Arabic word).
 *
 * Negative controls (run by hand on 2026-12-01, each made the named test fail):
 *   - parse-laws.ts: extractArticleHistory(articleBody, …) instead of
 *     historyBody → «bug 1» fails (1 card, original_text = the regulation's);
 *   - article-history.ts: `dangling = -1` → «bug 2» fails (2 cards, the first
 *     «المادة الحادية والعشرون»);
 *   - article-history.ts: the old `^(verbs)\b` test → «bug 3» fails.
 *
 *   node --import tsx --test scripts/parsers/parse-laws.l21-history-bugs.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { afterEach } from "node:test";
import { parseLaws } from "./parse-laws.ts";
import { danglingBeforeLabelStart, extractArticleHistory, isLabelOnlyText, isSingleNoticeParagraph } from "./lib/article-history.ts";

afterEach(() => {
  process.exitCode = 0;
});

const anchor = (o: Record<string, unknown>) => `<!-- AMENDMENT ${JSON.stringify(o)} -->`;
const article = (number: string, numberText: string, body: string, status = "active") =>
  `<!-- ARTICLE_START ${JSON.stringify({ number, number_text: numberText, status })} -->\n${body}\n<!-- ARTICLE_END -->`;

function lawFile(articles: string[]): { file: string; reportDir: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nzamy-l21-history-"));
  const file = path.join(dir, "law.md");
  fs.writeFileSync(
    file,
    `---\nid: LAW-TEST-L21\nslug: test-l21-history\ntitle: نظام اختباري للتاريخ\ntype: نظام\nstatus: active\nsection_code: "00"\n---\n${articles.join("\n\n")}\n`,
    "utf8",
  );
  const reportDir = path.join(dir, "report");
  fs.mkdirSync(reportDir);
  return { file, reportDir };
}

function report(reportDir: string) {
  const name = fs.readdirSync(reportDir).find((f) => f.startsWith("parse-report-laws"));
  assert.ok(name, "the laws parse report is written");
  return JSON.parse(fs.readFileSync(path.join(reportDir, name), "utf8"));
}

test("bug 1: a regulation item's previous versions stay with the item, never the system article's card", () => {
  const body = [
    "### المادة الأولى بعد المائة:",
    "1 - يجب على المحقق عند حضور المتهم لأول مرة للتحقيق أن يدون جميع البيانات الشخصية.",
    "",
    '<!-- REGULATION {"instrument": "اللائحة التنفيذية", "ref": "اللائحة التنفيذية لنظام اختباري", "regNum": "71", "status": "amended"} -->',
    "> **اللائحة التنفيذية لنظام اختباري:**",
    "> #### المادة الحادية والسبعون: `[معدّلة]`",
    "> 1- للمحقق أن يثبت في محضر خاص توكيل المتهم لمحاميه.",
    "> 3- يكون سماع أقوال المتهم في قضايا العنف الأسري بحضور أخصائي.",
    ">",
    "> <details>",
    ">   <summary>📜 الإصدارات السابقة</summary>",
    ">",
    "> " + anchor({ type: "تعديل", decree: "قرار مجلس الوزراء رقم (332)", date: "1440/06/14" }),
    ">   📝 **عُدّلت هذه المادة بموجب:**",
    ">   - قرار مجلس الوزراء رقم (332) وتاريخ 1440/6/14 (إضافة الفقرة الثالثة)",
    ">",
    ">   **النص قبل التعديل:**",
    ">   > 1- للمحقق أن يثبت في محضر خاص توكيل المتهم لمحاميه.",
    ">",
    "> </details>",
    "",
    '<!-- REGULATION {"instrument": "اللائحة التنفيذية", "ref": "اللائحة التنفيذية لنظام اختباري", "regNum": "72", "status": "active"} -->',
    "> #### المادة الثانية والسبعون:",
    "> 1- يُفتتح محضر التحقيق ببيان اسم المحقق.",
  ].join("\n");
  const { file, reportDir } = lawFile([article("101", "الأولى بعد المائة", body, "amended")]);
  const art = parseLaws(file, reportDir).laws[0].chapters[0].articles[0];
  assert.equal(art.amendments.length, 0, "no card of the system article comes from regulation م71");
  assert.equal(art.original_text, undefined, "م101 carries no prior text of the regulation");
  assert.ok(!art.text.includes("للمحقق"), "the regulation text is not in the article's live text");
  assert.equal(art.regulations.length, 2);
  assert.ok(art.regulations[0].text.includes("الإصدارات السابقة") && art.regulations[0].text.includes("1- للمحقق أن يثبت"), "the item keeps its own previous versions");
  const r = report(reportDir);
  assert.equal(r.counts.anchorProblems, 0, "the regulation's AMENDMENT anchor is counted as read");
});

test("bug 1 (control): the system article's own previous versions, before its regulation, stay its card", () => {
  const body = [
    "النص الحالي للمادة.",
    "<details>",
    "<summary>📜 الإصدارات السابقة</summary>",
    anchor({ type: "تعديل", decree: "م/1", date: "1440/01/01" }),
    "**النص قبل التعديل:**",
    "> النص السابق للمادة نفسها.",
    "</details>",
    '<!-- REGULATION {"ref": "اللائحة", "regNum": "1"} -->',
    "> نص لائحي.",
  ].join("\n");
  const { file } = lawFile([article("1", "الأولى", body, "amended")]);
  const art = parseLaws(file).laws[0].chapters[0].articles[0];
  assert.equal(art.amendments.length, 1);
  assert.equal(art.amendments[0].original_text, "النص السابق للمادة نفسها.");
  assert.equal(art.amendments[0].date, "1440/01/01");
});

test("bug 1: the system article's own <details> written AFTER its quoted regulation stays the article's (المرافعات م65 layout)", () => {
  const body = [
    "1- تكون إجراءات نظر الدعوى والمرافعة فيها كتابة.",
    "",
    '<!-- REGULATION {"instrument": "لائحة تنفيذية", "ref": "اللائحة التنفيذية", "regNum": "3/65", "status": "amended"} -->',
    "> #### المادة (3/65): `[معدّلة]`",
    "> 1 - تعقد الدائرة جلسة تحضيرية.",
    "> <details>",
    "> <summary>📜 الإصدارات السابقة</summary>",
    "> " + anchor({ type: "تعديل", decree: "قرار وزير العدل رقم (7414)" }),
    "> **ونصها قبل التعديل:**",
    "> تتحقق الدائرة في الجلسة الأولى من المسائل الأولية.",
    "> </details>",
    "",
    "<details>",
    "<summary>📜 الإصدارات السابقة</summary>",
    anchor({ type: "تعديل", decree: "المرسوم الملكي رقم (م/78) وتاريخ 1442/9/10ه" }),
    "  > **ونصها قبل التعديل:**",
    "  > تكون المرافعة شفهية.",
    "</details>",
  ].join("\n");
  const { file, reportDir } = lawFile([article("65", "الخامسة والستون", body, "amended")]);
  const art = parseLaws(file, reportDir).laws[0].chapters[0].articles[0];
  assert.equal(art.amendments.length, 1, "only the article's own card");
  assert.equal(art.amendments[0].decree, "المرسوم الملكي رقم (م/78) وتاريخ 1442/9/10ه");
  assert.equal(art.original_text, "تكون المرافعة شفهية.");
  assert.equal(report(reportDir).counts.anchorProblems, 0, "both AMENDMENT anchors are read");
});

const COPYRIGHT_FULL =
  "تعد التصرفات الآتية تعديًا على الحقوق التي يحميها النظام:\n1 - القيام بنشر مصنف غير مملوك لمن قام بالنشر.\n2 - تعديل محتويات المصنف دون علم المؤلف.";

test("bug 2: a before-label written in front of its AMENDMENT anchor makes ONE card with the whole prior text", () => {
  const body = [
    "النص الحالي للمادة الحادية والعشرين.",
    "<details>",
    "<summary>📜 الإصدارات السابقة</summary>",
    "**النص قبل التعديل:** المادة الحادية والعشرون",
    anchor({ type: "تعديل", decree: "قرار مجلس الوزراء رقم (536)", date: "1439/10/19" }),
    ...COPYRIGHT_FULL.split("\n").map((l) => "> " + l),
    "</details>",
  ].join("\n");
  const { file, reportDir } = lawFile([article("21", "الحادية والعشرون", body, "amended")]);
  const art = parseLaws(file, reportDir).laws[0].chapters[0].articles[0];
  assert.equal(art.amendments.length, 1, "one amendment = one card");
  const card = art.amendments[0];
  assert.equal(card.date, "1439/10/19");
  assert.ok(card.original_text && card.original_text.includes("2 - تعديل محتويات المصنف"), "the whole prior text is on the card");
  assert.ok((card.original_text ?? "").length > 100, `not the label line alone (${(card.original_text ?? "").length} chars)`);
  assert.equal(report(reportDir).counts.labelOnlyHistoryTexts, 0);
});

test("bug 2: the label alone on its line, then the anchor, then the quote — same one card", () => {
  const body = [
    "النص الحالي.",
    "<details>",
    "<summary>📜 الإصدارات السابقة</summary>",
    "**النص قبل التعديل:**",
    anchor({ type: "تعديل", decree: "م/2", date: "1441/02/02" }),
    "> النص السابق الكامل للمادة.",
    "</details>",
  ].join("\n");
  const { file } = lawFile([article("2", "الثانية", body, "amended")]);
  const art = parseLaws(file).laws[0].chapters[0].articles[0];
  assert.equal(art.amendments.length, 1);
  assert.equal(art.amendments[0].original_text, "النص السابق الكامل للمادة.");
  assert.equal(art.amendments[0].date, "1441/02/02");
});

test("bug 2 (control): an older before-text WITH its own wording before an anchor stays an older card", () => {
  const body = [
    "النص الحالي.",
    "<details>",
    "<summary>📜 الإصدارات السابقة</summary>",
    "**النص الأصلي عند صدور النظام:**",
    "> نص أقدم كامل للمادة عند صدور النظام.",
    anchor({ type: "تعديل", decree: "م/3", date: "1442/03/03" }),
    "**النص قبل التعديل:**",
    "> نص ما قبل التعديل الأخير.",
    "</details>",
  ].join("\n");
  const { file } = lawFile([article("3", "الثالثة", body, "amended")]);
  const art = parseLaws(file).laws[0].chapters[0].articles[0];
  assert.equal(art.amendments.length, 2);
  assert.equal(art.amendments[0].original_text, "نص أقدم كامل للمادة عند صدور النظام.");
  assert.equal(art.amendments[1].original_text, "نص ما قبل التعديل الأخير.");
});

test("bug 2 gate: a prior text that is only a heading line refuses the run («أوقف البناء»)", () => {
  const body = [
    "النص الحالي.",
    "<details>",
    "<summary>📜 الإصدارات السابقة</summary>",
    "**النص قبل التعديل:** المادة الخامسة",
    "</details>",
  ].join("\n");
  const { file, reportDir } = lawFile([article("5", "الخامسة", body, "amended")]);
  assert.throws(() => parseLaws(file, reportDir), /Law parse rejected/);
  const r = report(reportDir);
  assert.equal(r.counts.labelOnlyHistoryTexts, 1);
  assert.match(r.notes.labelOnlyHistoryTexts[0], /article الخامسة — prior text is only «المادة الخامسة»/);
});

const ADDED_NOTICE =
  "✨ أُضيفت هذه المادة بموجب المرسوم الملكي رقم (م/56) وتاريخ 4/9/1427هـ، المصادِق على قرار مجلس الوزراء رقم (221) وتاريخ 2/9/1427هـ.";

test("bug 3: «✨ أُضيفت هذه المادة بموجب …» is a notice, never the article's prior text", () => {
  const body = [
    "### المادة الحادية والستون مكرر `[مادة مضافة]`",
    "يجوز الحكم بنشر قرار العقوبة النهائي على نفقة المخالف.",
    "",
    "<details>",
    "<summary>📜 الإصدارات السابقة</summary>",
    "",
    ADDED_NOTICE,
    "",
    "</details>",
  ].join("\n");
  const { file } = lawFile([article("61 مكرر", "المادة الحادية والستون مكرر", body, "added")]);
  const art = parseLaws(file).laws[0].chapters[0].articles[0];
  assert.equal(art.original_text, undefined, "no prior text");
  // l26 (library 2.10-2): a lone notice with no anchor is now a card of its
  // own — its description is the notice, it has no prior text, no date.
  assert.equal(art.amendments.length, 1, "an older block's lone notice makes ONE card");
  const card = art.amendments[0];
  assert.equal(card.summary, ADDED_NOTICE.replace(/^✨ /, ""), "the notice, without its decorative emoji, is the card's description");
  assert.equal(card.original_text, undefined, "the notice is never the card's prior text");
  assert.equal(card.date, "");
  assert.equal(card.decree, "");
  assert.equal(art.unparsed_details, undefined, "and is not quarantined either");
});

test("bug 3: in an anchor's stretch the notice is that card's description", () => {
  const h = extractArticleHistory(
    ["<details>", "<summary>📜 الإصدارات السابقة</summary>", anchor({ type: "إضافة", decree: "م/56", date: "1427/09/04" }), ADDED_NOTICE, "</details>"].join("\n"),
    "added",
  );
  assert.equal(h.entries.length, 0);
  assert.equal(h.records.length, 1);
  assert.equal(h.records[0].texts.length, 0);
  assert.match(h.records[0].notes[0], /أُضيفت هذه المادة بموجب المرسوم الملكي رقم \(م\/56\)/);
});

// l26 pin (library 2.10-2: the library anchored 103 such blocks with AMENDMENT):
// an anchored block yields exactly ONE card, never a second from the lone-notice
// rule — whichever side of the anchor the notice is written on.
for (const [order, lines] of [
  ["anchor, then the notice", [anchor({ type: "إضافة", decree: "م/56", date: "1427/09/04" }), ADDED_NOTICE]],
  ["the notice, then the anchor", [ADDED_NOTICE, anchor({ type: "إضافة", decree: "م/56", date: "1427/09/04" })]],
] as const) {
  test(`l26 pin: an AMENDMENT-anchored lone notice is one card (${order})`, () => {
    const body = ["النص الحالي للمادة المضافة.", "", "<details>", "<summary>📜 الإصدارات السابقة</summary>", "", ...lines, "", "</details>"].join("\n");
    const { file, reportDir } = lawFile([article("61 مكرر", "المادة الحادية والستون مكرر", body, "added")]);
    const art = parseLaws(file, reportDir).laws[0].chapters[0].articles[0];
    assert.equal(art.amendments.length, 1, "one anchor = one card, the notice is its description");
    assert.equal(art.amendments[0].date, "1427/09/04");
    assert.equal(art.amendments[0].decree, "م/56");
    assert.match(art.amendments[0].summary, /^أُضيفت هذه المادة بموجب المرسوم الملكي رقم \(م\/56\)/);
    assert.equal(art.amendments[0].original_text, undefined);
    assert.equal(art.original_text, undefined);
    assert.equal(report(reportDir).counts.anchorProblems, 0, "the AMENDMENT anchor is counted as read");
  });
}

test("l26 2.10-2 (control): a lone «عُدّلت … بموجب» notice in an older block is a card too; a block with prior text is unchanged", () => {
  const lone = extractArticleHistory(["<details>", "<summary>📜 الإصدارات السابقة</summary>", "عُدّلت هذه المادة بموجب المرسوم الملكي رقم (م/9) وتاريخ 1440/01/01هـ.", "</details>"].join("\n"), "amended");
  assert.equal(lone.records.length, 1);
  assert.equal(lone.records[0].anchor, null);
  assert.deepEqual(lone.records[0].texts, []);
  assert.deepEqual(lone.records[0].notes, ["عُدّلت هذه المادة بموجب المرسوم الملكي رقم (م/9) وتاريخ 1440/01/01هـ."]);
  assert.deepEqual(lone.entries, [], "never a prior text");
  const withText = extractArticleHistory(
    ["<details>", "<summary>📜 الإصدارات السابقة</summary>", "📝 **عُدّلت هذه المادة بموجب:** المرسوم الملكي رقم (م/95)", "**النص قبل التعديل:**", "> النص القديم.", "</details>"].join("\n"),
    "amended",
  );
  assert.equal(withText.records.length, 1, "the reference label still describes the text's card — no extra card");
  assert.deepEqual(withText.records[0].texts.map((t) => t.original_text), ["النص القديم."]);
});

test("bug 3 (control): a notice followed by an unlabelled prior text in a second paragraph keeps the text", () => {
  const h = extractArticleHistory(
    ["<details>", "<summary>📜 الإصدارات السابقة</summary>", "عُدّلت هذه المادة بموجب المرسوم الملكي رقم (م/9).", "", "كان نص المادة: يعاقب كل من خالف بغرامة.", "</details>"].join("\n"),
    "amended",
  );
  assert.equal(h.entries.length, 1, "two paragraphs: read by the summary fallback, as before");
  assert.match(h.entries[0].original_text, /يعاقب كل من خالف بغرامة/);
});

test("isSingleNoticeParagraph / isLabelOnlyText / danglingBeforeLabelStart", () => {
  assert.equal(isSingleNoticeParagraph(ADDED_NOTICE), true);
  assert.equal(isSingleNoticeParagraph("> 📝 **عُدّلت** بموجب م/1"), true);
  assert.equal(isSingleNoticeParagraph("ألغيت هذه المادة."), true);
  assert.equal(isSingleNoticeParagraph("عدلي مكتوب"), false, "a word that only starts like a verb");
  assert.equal(isSingleNoticeParagraph("يعاقب كل من خالف."), false);
  assert.equal(isSingleNoticeParagraph("أضيفت بموجب م/1\n\nنص آخر"), false);
  assert.equal(isLabelOnlyText("المادة الحادية والعشرون"), true);
  assert.equal(isLabelOnlyText("**المادة (21):**"), true);
  assert.equal(isLabelOnlyText(""), true);
  assert.equal(isLabelOnlyText("المادة الأولى: يسمى هذا النظام نظام الاختبار."), false);
  assert.equal(isLabelOnlyText("يعاقب كل من خالف."), false);
  assert.equal(isLabelOnlyText("المادة الحادية والعشرون\nتعد التصرفات الآتية"), false);
  const lead = "\n**النص قبل التعديل:** المادة الحادية والعشرون\n";
  assert.equal(danglingBeforeLabelStart(lead), lead.indexOf("**"));
  assert.equal(danglingBeforeLabelStart("\n**النص قبل التعديل:**\n> نص كامل سابق للمادة.\n"), -1);
  assert.equal(danglingBeforeLabelStart("\n**عُدّلت بموجب:** م/1\n"), -1, "a reference label is not a before-label");
});
