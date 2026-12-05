/**
 * l26 — library item 2.7ب-3 (priority): a `<details>` titled «تعديلات المادة»
 * holds an amendment the library did NOT merge into the article's text («صدر
 * القرار … المتضمن …», newer than the text above it). It used to sit under
 * «الإصدارات السابقة», where a reader takes it for OLD text. Now:
 *   - HISTORIC_SUMMARY_RE knows the title, so the block is read, not quarantined;
 *   - every card from such a block carries `unmerged: true` (seeded into
 *     article_amendments.unmerged, migration 20261226_30) and the reader shows
 *     it in its own fold «تعديلات المادة (N)»;
 *   - its text is never the article's prior wording (articles.original_text).
 * Small synthetic fixtures only — no corpus, no database (the seeder runs on an
 * in-memory client).
 *
 *   node --import tsx --test scripts/parsers/parse-laws.l26-unmerged-amendments.test.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { afterEach } from "node:test";
import { parseLaws } from "./parse-laws.ts";
import { HISTORIC_SUMMARY_RE, extractArticleHistory, isUnmergedSummary } from "./lib/article-history.ts";
import { seedLaws } from "../seed-library.ts";

type Row = Record<string, any>;

afterEach(() => {
  process.exitCode = 0;
});

const anchor = (o: Record<string, unknown>) => `<!-- AMENDMENT ${JSON.stringify(o)} -->`;
const article = (number: string, numberText: string, body: string, status = "active") =>
  `<!-- ARTICLE_START ${JSON.stringify({ number, number_text: numberText, status })} -->\n${body}\n<!-- ARTICLE_END -->`;

const DECREE_TEXT =
  "صدر قرار مجلس الوزراء رقم (88) وتاريخ 1446/05/10هـ المتضمن تعديل الفقرة (2) من المادة لتكون بالنص الآتي: «يجوز للجهة المختصة تمديد المدة ثلاثين يوماً».";

const unmergedBlock = (...lines: string[]) =>
  ["<details>", "<summary>📜 تعديلات المادة</summary>", "", ...lines, "", "</details>"].join("\n");

const previousBlock = (...lines: string[]) =>
  ["<details>", "<summary>📜 الإصدارات السابقة</summary>", "", ...lines, "", "</details>"].join("\n");

function lawFile(articles: string[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nzamy-l26-unmerged-"));
  const file = path.join(dir, "law.md");
  fs.writeFileSync(
    file,
    `---\nid: LAW-TEST-L26U\nslug: test-l26-unmerged\ntitle: نظام اختباري للتعديلات غير المدمجة\ntype: نظام\nstatus: active\nsection_code: "00"\n---\n${articles.join("\n\n")}\n`,
    "utf8",
  );
  return file;
}

async function seed(parsed: Row): Promise<Row[]> {
  const inserted = new Map<string, Row[]>();
  const client = {
    async upsert(table: string, rows: Row[]) {
      inserted.set(table, [...(inserted.get(table) || []), ...rows]);
      return { data: rows, error: null };
    },
    async delete() { return { error: null }; },
  };
  const errors: string[] = [];
  await seedLaws(client as never, parsed, false, errors, false);
  assert.deepEqual(errors, []);
  return inserted.get("article_amendments") || [];
}

test("HISTORIC_SUMMARY_RE knows «تعديلات المادة»", () => {
  assert.equal(HISTORIC_SUMMARY_RE.test("📜 تعديلات المادة"), true);
  assert.equal(HISTORIC_SUMMARY_RE.test("تعديلات   المادة (2)"), true);
  assert.equal(HISTORIC_SUMMARY_RE.test("📊 بطاقة تعريف النظام"), false);
});

test("fix round 1: only a block TITLED «تعديلات المادة» is unmerged — a summary merely mentioning it is not", () => {
  for (const title of ["📜 تعديلات المادة", "تعديلات   المادة (2)", "**تَعْدِيلَاتُ المَادَّةِ**", "📝 تعديلات المادة:"]) {
    assert.equal(isUnmergedSummary(title), true, title);
  }
  for (const title of ["📜 النص قبل تعديلات المادة", "سجل تعديلات المادة السابقة", "تعديلات المادة قبل الإلغاء", "📜 الإصدارات السابقة"]) {
    assert.equal(isUnmergedSummary(title), false, title);
  }
  const h = extractArticleHistory(
    ["النص الحالي.", "<details>", "<summary>📜 النص قبل تعديلات المادة</summary>", "", "> النص القديم للمادة.", "", "</details>"].join("\n"),
    "amended",
  );
  assert.equal(h.records.length, 1);
  assert.equal(h.records[0].unmerged, undefined, "a prior wording, not an unmerged amendment");
  assert.deepEqual(h.entries.map((e) => e.original_text), ["النص القديم للمادة."]);
});

test("a «تعديلات المادة» block: one card flagged unmerged, its text kept, never the article's prior text", () => {
  const h = extractArticleHistory(["النص الحالي.", unmergedBlock(DECREE_TEXT)].join("\n"), "active");
  assert.equal(h.records.length, 1);
  assert.equal(h.records[0].unmerged, true);
  assert.equal(h.records[0].anchor, null);
  assert.deepEqual(h.records[0].texts.map((t) => t.original_text), [DECREE_TEXT]);
  assert.deepEqual(h.entries, [], "an unmerged amendment is newer than the text: never articles.original_text");
  assert.deepEqual(h.unparsed, [], "read, not quarantined");
});

test("tashkeel in the title, an anchor inside, and a lone notice all stay unmerged", () => {
  const anchored = extractArticleHistory(
    [
      "<details>",
      "<summary>📜 تعديلاتُ المادّة</summary>",
      anchor({ type: "تعديل", decree: "قرار مجلس الوزراء رقم (88)", date: "1446/05/10" }),
      DECREE_TEXT,
      "</details>",
    ].join("\n"),
    "active",
  );
  assert.equal(anchored.records.length, 1);
  assert.equal(anchored.records[0].unmerged, true);
  assert.equal(anchored.records[0].anchor?.date, "1446/05/10");
  assert.deepEqual(anchored.records[0].texts.map((t) => t.original_text), [DECREE_TEXT]);
  assert.deepEqual(anchored.entries, []);

  const notice = extractArticleHistory(unmergedBlock("عُدّلت هذه المادة بموجب قرار مجلس الوزراء رقم (88) وتاريخ 1446/05/10هـ."), "active");
  assert.equal(notice.records.length, 1);
  assert.equal(notice.records[0].unmerged, true);
  assert.deepEqual(notice.records[0].texts, []);
});

test("next to a «الإصدارات السابقة» block: only the «تعديلات المادة» card is unmerged; the prior text stays the article's", () => {
  const h = extractArticleHistory(
    ["النص الحالي.", previousBlock("**النص قبل التعديل:**", "> النص القديم للمادة."), unmergedBlock(DECREE_TEXT)].join("\n"),
    "amended",
  );
  assert.equal(h.records.length, 2);
  assert.equal(h.records[0].unmerged, undefined, "an ordinary card carries no flag");
  assert.equal(h.records[1].unmerged, true);
  assert.deepEqual(h.entries.map((e) => e.original_text), ["النص القديم للمادة."]);
});

test("parser → seeder: the flag reaches article_amendments.unmerged; every other row is false", async () => {
  const body = [
    "يجوز للجهة المختصة تمديد المدة خمسة عشر يوماً.",
    previousBlock(anchor({ type: "تعديل", decree: "م/7", date: "1440/01/01" }), "**النص قبل التعديل:**", "> النص القديم للمادة."),
    unmergedBlock(DECREE_TEXT),
  ].join("\n");
  const plain = previousBlock("**النص قبل التعديل:**", "> يعاقب المخالف بغرامة لا تزيد على ألف ريال.");
  const parsed = parseLaws(lawFile([article("1", "الأولى", body, "amended"), article("2", "الثانية", `النص الحالي.\n${plain}`, "amended")]));
  const [first, second] = parsed.laws[0].chapters[0].articles;
  assert.equal(first.amendments.length, 2);
  assert.equal(first.amendments[0].unmerged, undefined);
  assert.equal(first.amendments[1].unmerged, true);
  assert.equal(first.amendments[1].original_text, DECREE_TEXT, "the card shows the decree's text");
  assert.equal(first.original_text, "النص القديم للمادة.", "the article's prior wording is the merged card's, never the decree's");
  // The block leaves the live text like every history block: the reader shows it once, in its fold.
  assert.equal(first.text, "يجوز للجهة المختصة تمديد المدة خمسة عشر يوماً.");
  assert.doesNotMatch(first.text, /تعديلات المادة|قرار مجلس الوزراء/);
  assert.equal(second.amendments[0].unmerged, undefined);

  const rows = await seed(parsed as unknown as Row);
  assert.deepEqual(rows.map((r) => r.unmerged), [false, true, false], "written on every row (the loader requires the column)");
  assert.equal(rows[1].full_text, DECREE_TEXT);
});

test("an article whose only card is unmerged keeps its own status and has no prior wording", () => {
  const parsed = parseLaws(lawFile([article("1", "الأولى", `النص الحالي للمادة.
${unmergedBlock(DECREE_TEXT)}`, "active")]));
  const [only] = parsed.laws[0].chapters[0].articles;
  assert.equal(only.status, "active", "an unmerged change leaves the article «سارية»");
  assert.equal(only.original_text, undefined);
  assert.equal(only.text, "النص الحالي للمادة.");
  assert.equal(only.amendments.length, 1);
  assert.equal(only.amendments[0].unmerged, true);
});
