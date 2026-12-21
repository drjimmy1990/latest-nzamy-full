/**
 * The rules of the paragraph-by-paragraph memo review (memoReview.ts): what the browser may send,
 * what an answer must be, whose turn it is, and where a quote stands in a paragraph.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/memoReview.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  locate, MEMO_EDITS_MAX, MEMO_REVIEW_COPY as COPY, MEMO_TEXT_MAX, memoReviewFromPrior, memoReviewInput, memoReviewOutput, memoReviewTurn,
  paragraphsOf, reviewSearchText,
} from "./memoReview.ts";

const LINES = [
  "صاحب الفضيلة رئيس الدائرة العمالية وفقه الله",
  "الوقائع: عمل موكلي لدى المدعى عليها خمس سنوات ثم أُنهي عقده دون سبب مشروع ولم تُصرف مستحقاته حتى تاريخه.",
  "وحيث إن الإنهاء وقع بلا سبب مشروع، فإنه يستحق التعويض وفق المادة 77 من نظام العمل.",
  "الطلبات: إلزام المدعى عليها بالتعويض ومكافأة نهاية الخدمة.",
];
const MEMO = LINES.join("\n");
const FRAME = { client_capacity: "المدعي", court: "المحكمة العمالية", case_type: "عمالي" };
const ok = (r: ReturnType<typeof memoReviewInput>) => { assert.ok(r.ok, "error" in r ? r.error : ""); return r.input; };
const refused = (r: ReturnType<typeof memoReviewInput>) => { assert.ok(!r.ok); return r.error; };
const run = (stage: string, more: Record<string, unknown> = {}, status = "succeeded") =>
  ({ input: { path: "paragraphs", stage, ...FRAME, ...more }, output: { path: "paragraphs", stage }, status });

test("a memo is its lines, each a paragraph, without the empty ones", () => {
  assert.deepEqual(paragraphsOf("  أولاً \r\n\n\n ثانياً\t\n   \nثالثاً"), ["أولاً", "ثانياً", "ثالثاً"]);
});

test("a quote is found where it stands, whatever its spaces, tashkeel, hamza or digits", () => {
  const text = "فإنّه يستحقّ  التعويض وفق المادة ٧٧ من نظام العمل.";
  const at = locate(text, "فانه يستحق التعويض وفق المادة 77");
  assert.ok(typeof at === "object");
  assert.equal(text.slice(at.start, at.end), "فإنّه يستحقّ  التعويض وفق المادة ٧٧");
});

test("a quote that is gone, stands twice, or cuts a word is not a place to write in", () => {
  assert.equal(locate("نص الفقرة", "نص آخر"), "none");
  assert.equal(locate("يستحق التعويض ثم يستحق التعويض", "يستحق التعويض"), "twice");
  assert.equal(locate("وقع عقده باطلاً", "وقع عقد"), "none", "«عقد» is not a word of its own there");
  assert.equal(locate("نص", "  "), "none");
});

test("reading a file: the frame of the case, and no words of the memo", () => {
  assert.deepEqual(ok(memoReviewInput({ path: "paragraphs", stage: "read", ...FRAME, notes: "  ", paragraphs: LINES })), {
    path: "paragraphs", stage: "read", ...FRAME, notes: null,
  });
  assert.equal(refused(memoReviewInput({ path: "paragraphs", stage: "read" })), "اختر صفة موكّلك");
  for (const bad of [{ path: "x", stage: "read" }, { path: "paragraphs", stage: "one-run" }, { path: "paragraphs" }]) {
    assert.equal(refused(memoReviewInput({ ...FRAME, ...bad })), COPY.invalid);
  }
});

test("reviewing: every paragraph as he confirmed it, and never cut", () => {
  const input = ok(memoReviewInput({ path: "paragraphs", stage: "review", ...FRAME, text: MEMO }));
  assert.deepEqual(input.paragraphs, LINES);
  assert.equal(refused(memoReviewInput({ path: "paragraphs", stage: "review", ...FRAME, text: "قصير" })), COPY.short);
  assert.equal(refused(memoReviewInput({ path: "paragraphs", stage: "review", ...FRAME, text: "م ".repeat(MEMO_TEXT_MAX) })), COPY.long);
});

test("what is read from a file can always be reviewed", () => {
  const long = Array.from({ length: 900 }, (_, i) => `الفقرة ${i} ${"نص ".repeat(25)}`.trim());
  const read = memoReviewOutput({ paragraphs: long, unreadable: ["ختم الصفحة ٣", ""] }, { path: "paragraphs", stage: "read" })!;
  assert.equal((read.paragraphs as string[]).length, 900);
  assert.deepEqual(read.unreadable, ["ختم الصفحة ٣"]);
  ok(memoReviewInput({ path: "paragraphs", stage: "review", ...FRAME, text: (read.paragraphs as string[]).join("\n") }));
  // a reading the review would refuse is no reading: the run fails and is refunded
  assert.equal(memoReviewOutput({ paragraphs: ["قصير"] }, { path: "paragraphs", stage: "read" }), null);
  assert.equal(memoReviewOutput({ paragraphs: [`${"نص ".repeat(MEMO_TEXT_MAX)}`] }, { path: "paragraphs", stage: "read" }), null);
});

test("the search reads the cited articles, the requests and the arguments, not the header", () => {
  const facts = Array.from({ length: 60 }, (_, i) => `حضر الطرفان في اليوم ${i} وتبادلا الحديث في مقر الشركة ثم انصرفا إلى شؤونهما المعتادة.`);
  const text = reviewSearchText([LINES[0], ...facts, LINES[2], LINES[3]], "عمالي");
  assert.ok(text.length <= 3000);
  assert.ok(text.startsWith("المادة 77 من نظام العمل"), text.slice(0, 80));
  assert.ok(text.includes("إلزام المدعى عليها بالتعويض"));
  assert.ok(text.includes("بلا سبب مشروع"));
  assert.ok(!text.includes("صاحب الفضيلة"));
  // a memo that argues nothing is searched as it reads
  assert.ok(reviewSearchText(["سطر أول عن الموضوع", "سطر ثان"], "").includes("سطر أول"));
});

const input = { path: "paragraphs", stage: "review", ...FRAME, paragraphs: LINES };
const finding = (f: Record<string, unknown>) => ({ paragraph: 3, quote: "يستحق التعويض", severity: "high", title: "سند ناقص", why: "لا يكفي", basis: ["S1"], replacement: "يستحق تعويضاً", ...f });
const findings = (...list: unknown[]) => memoReviewOutput({ summary: "خلاصة", findings: list }, input)!.findings as Array<Record<string, unknown>>;

test("a note stands on a paragraph and its exact words", () => {
  assert.deepEqual(findings(finding({})), [{
    paragraph: 2, quote: "يستحق التعويض", severity: "high", title: "سند ناقص", why: "لا يكفي", basis: ["S1"], action: "replace", text: "يستحق تعويضاً",
  }]);
});

test("a note on the wrong paragraph goes to the one that holds its words", () => {
  assert.equal(findings(finding({ paragraph: 1 }))[0].paragraph, 2);
  assert.equal(findings(finding({ paragraph: 77 }))[0].paragraph, 2);
});

test("a note whose words are not in the memo stays, and cannot be applied", () => {
  const [f] = findings(finding({ quote: "عبارة لم ترد" }));
  assert.equal(f.paragraph, 2);
  assert.equal(f.action, "none");
  assert.equal(f.withheld, "quote");
  assert.equal(f.text, "يستحق تعويضاً", "the wording is still his to read");
  assert.equal(findings(finding({ quote: "عبارة لم ترد", paragraph: 77 }))[0].paragraph, null);
  // nothing suggested: nothing withheld either
  const [plain] = findings(finding({ replacement: "" }));
  assert.equal(plain.action, "none");
  assert.equal(plain.withheld, undefined);
});

test("a missing passage is added after a paragraph, and needs no quote", () => {
  const [f] = findings(finding({ quote: "", insert: true, replacement: "وندفع بكذا" }));
  assert.equal(f.action, "insert");
  assert.equal(f.paragraph, 2);
  assert.equal(findings(finding({ quote: "", insert: true, paragraph: 0 }))[0].action, "none");
});

test("no marker of a source enters the memo; one written there is a basis of the note", () => {
  const [f] = findings(finding({ basis: [], why: "لأن النص صريح [S2]", replacement: "يستحق تعويضاً [S1، S3]" }));
  assert.equal(f.text, "يستحق تعويضاً");
  assert.deepEqual(f.basis, ["S2", "S1", "S3"]);
  assert.equal(f.why, "لأن النص صريح");
});

test("an answer with no summary, or a note with no title, is not one", () => {
  assert.equal(memoReviewOutput({ findings: [] }, input), null);
  assert.equal(findings(finding({ title: " " }), "x", null).length, 0);
  assert.equal(findings(...Array.from({ length: 40 }, () => finding({}))).length, 25);
});

test("an edit: the paragraph and what he asks of it", () => {
  const edit = { path: "paragraphs", stage: "edit", paragraph: LINES[2], before: LINES[1], after: LINES[3] };
  const shorter = ok(memoReviewInput({ ...edit, way: "shorten" }));
  assert.equal(shorter.search_text, undefined, "shortening needs no text of the library");
  assert.ok(String(ok(memoReviewInput({ ...edit, way: "basis" })).search_text).includes("المادة 77"));
  assert.ok(String(ok(memoReviewInput({ ...edit, request: "أضف مدة الإشعار" })).search_text).startsWith("أضف مدة الإشعار"));
  assert.equal(refused(memoReviewInput(edit)), COPY.request);
  assert.equal(refused(memoReviewInput({ ...edit, way: "delete" })), COPY.request);
  assert.equal(refused(memoReviewInput({ ...edit, way: "formal", paragraph: "م".repeat(8001) })), COPY.paragraph);
  assert.equal(refused(memoReviewInput({ ...edit, way: "formal", paragraph: " " })), COPY.paragraph);
});

test("an edit's answer: the paragraph, or why it was left", () => {
  const as = { path: "paragraphs", stage: "edit" };
  assert.deepEqual(memoReviewOutput({ text: "نص\n\nجديد [S1]", note: "اختصرت", basis: ["S1", "x"] }, as), { ...as, text: "نص جديد", note: "اختصرت", basis: ["S1"] });
  assert.deepEqual(memoReviewOutput({ text: "", note: "لا سند في المكتبة" }, as), { ...as, text: "", note: "لا سند في المكتبة", basis: [] });
  assert.equal(memoReviewOutput({ text: " ", note: "" }, as), null);
});

test("one file, one review, and then its edits", () => {
  const turn = (stage: string, prior: ReturnType<typeof run>[]) => memoReviewTurn({ path: "paragraphs", stage }, prior.length, prior);
  assert.equal(turn("read", []), null);
  assert.equal(turn("review", []), null, "a pasted memo is reviewed at once");
  assert.equal(turn("review", [run("read")]), null);
  assert.equal(turn("edit", [run("read"), run("review")]), null);
  assert.equal(turn("edit", []), COPY.order);
  assert.equal(turn("edit", [run("read")]), COPY.order);
  assert.equal(turn("read", [run("read")]), COPY.again);
  assert.equal(turn("review", [run("read"), run("review")]), COPY.again, "a second memo would be reviewed for nothing");
  assert.equal(turn("review", [run("read", {}, "running")]), COPY.wait);
  assert.equal(turn("edit", [run("review"), ...Array.from({ length: MEMO_EDITS_MAX - 1 }, () => run("edit"))]), null);
  assert.equal(turn("edit", [run("review"), ...Array.from({ length: MEMO_EDITS_MAX }, () => run("edit"))]), COPY.edits);
  assert.equal(memoReviewTurn({ path: "paragraphs", stage: "edit" }, 1, [{ input: null, output: null, status: "succeeded" }]), COPY.deleted);
});

test("an edit is written for the case the review was asked for, not for one the browser names", () => {
  const asked = memoReviewFromPrior({ path: "paragraphs", stage: "edit", paragraph: "نص", client_capacity: "غيره" }, [run("read"), run("review", { client_capacity: "المدعى عليه" })]);
  assert.ok(asked.ok);
  assert.deepEqual(asked.input, { path: "paragraphs", stage: "edit", paragraph: "نص", client_capacity: "المدعى عليه", court: FRAME.court, case_type: FRAME.case_type });
});
