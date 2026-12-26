/**
 * «عدّل هذا القسم» through the real start and callback of a run (26 Dec 2026): the section is rewritten from the texts it was
 * written from, and what the lawyer gets when his edited section cites none.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/sectionSources.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { analysis, cite, DRAFT, FRAME, GOOD, memo, platform, type Json } from "./drafterPlatform.test-helper.ts";

const art = (law: string, title: string, n: number) => ({ kind: "article", id: `${law}__art-${n}`, title: `${title} — المادة ${n}` });
const labor = (n: number) => art("labor", "نظام العمل", n);
const evidence = art("evidence", "نظام الإثبات", 3);
const EDIT = { phase: "section", ...FRAME, section_index: 1, instruction: "اختصر هذا القسم وأبقِ سنده النظامي" };
const LEGAL = "تنص المادة 80 من نظام العمل على شروط الفسخ [S3]. وتنص المادة 77 من نظام العمل على التعويض [S2]، وهو المعنى نفسه [S3].";
const edited = (body: string, cited: unknown[] = []): Json => ({ heading: "الأسانيد", body, cited });
const sids = (body: Json) => (body.sources as Array<{ sid: string; title: string }>).map((s) => `${s.sid} ${s.title}`);
const section = (body: Json) => (body.input as { section: { body: string } }).section.body;

/** A memo whose section 1 was written from the third and the second text of its draft. */
async function written(body = LEGAL, cited: unknown[] = [cite(80), cite(77)]) {
  const p = platform([labor(5), labor(77), labor(80)]);
  await p.start({ phase: "issues", ...FRAME });
  await p.answer(analysis(GOOD));
  await p.start(DRAFT);
  const draft = await p.answer(memo(body, cited));
  assert.equal(draft.status, "succeeded", `${draft.error_code}: ${draft.error_message}`);
  return { ...p, draft };
}

test("an edit is sent the texts its section was written from, first and under the section's own markers, and what the library finds after them", async () => {
  const p = await written();
  p.finds([labor(12), labor(77)]);
  const sent = await p.start(EDIT);
  assert.deepEqual(sids(sent), ["S1 نظام العمل — المادة 80", "S2 نظام العمل — المادة 77", "S3 نظام العمل — المادة 12"], "each text once");
  assert.equal(section(sent), LEGAL.replaceAll("[S3]", "[S1]"), "each marker still beside its sentence, and its text's new number in it");
  assert.doesNotMatch(String((sent.input as Json).search_text), /\[S\d/, "the library is searched for words, not markers");
  const run = p.runs.at(-1)!;
  assert.deepEqual(run.input, sent.input, "what is stored is what was sent");
  await p.answer(edited("شروط الفسخ في المادة 80 من نظام العمل [S1].", [cite(80)]));
  assert.equal(run.status, "succeeded", `${run.error_code}: ${run.error_message}`);
  assert.deepEqual((run.citations as Array<{ id: string }>).map((c) => c.id), ["labor__art-80"]);
  assert.doesNotMatch(JSON.stringify([run.output, run.citations]), /متن|given/);
});

test("a second edit of a section starts from the first one's texts: its markers are that run's, not the draft's", async () => {
  const p = await written();
  p.finds([labor(12)]);
  await p.start(EDIT);
  await p.answer(edited("تنظم المادة 12 من نظام العمل لائحة العمل [S3].", [cite(12)]));
  p.finds([labor(74)]);
  const sent = await p.start(EDIT);
  assert.deepEqual(sids(sent), ["S1 نظام العمل — المادة 12", "S2 نظام العمل — المادة 74"]);
  assert.match(section(sent), /لائحة العمل \[S1\]/);
});

test("a section of its texts alone is edited when the library finds nothing more", async () => {
  const p = await written();
  p.finds([]);
  assert.deepEqual(sids(await p.start(EDIT)), ["S1 نظام العمل — المادة 80", "S2 نظام العمل — المادة 77"]);
});

test("a memo of a release that kept no texts is edited as before: markers out, the library searched", async () => {
  const p = await written();
  p.draft.source_ids = Object.fromEntries(Object.entries(p.draft.source_ids as Json).map(([sid, s]) => [sid, { ...(s as Json), given: undefined }]));
  p.finds([labor(12)]);
  const sent = await p.start(EDIT);
  assert.deepEqual(sids(sent), ["S1 نظام العمل — المادة 12"]);
  assert.doesNotMatch(JSON.stringify(sent.input), /\[S\d|texts_from/);
});

test("the browser cannot name the run whose texts an edit is given", async () => {
  const p = await written();
  const other = p.runs[0].id;
  const sent = await p.start({ ...EDIT, texts_from: { run: other, sids: ["S1"] }, section: { heading: "س", body: "نص [S1]" } });
  assert.equal(((sent.input as Json).texts_from as Json).run, p.draft.id);
});

test("an edited section that cites none: delivered when the library holds what it names, and said to have no source when it names no law", async () => {
  // The three answers refused in the trials of 26 Dec 2026, their articles those of this test's library.
  const named = "ويستند المدعي في حجية هذا السند إلى نص المادة 3 من نظام الإثبات، إذ يعد المحرر العادي صادراً ممن وقعه وحجة عليه.";
  const facts = "في 1446/05/10هـ أقرض المدعي المدعى عليه مبلغ خمسين ألف ريال بموجب سند مكتوب، وحدد الطرفان موعد السداد في 1446/11/10هـ.";
  const parties = "المدعي: سالم التجريبي، هويته [....]. المدعى عليها: شركة المثال الافتراضية. الجهة المختصة: هيئة تسوية الخلافات العمالية بـ[....].";
  for (const [body, cited, uncited] of [[named, [cite(3, "نظام الإثبات")], undefined], [facts, [], true], [parties, [], true]] as const) {
    const p = await written();
    p.finds([evidence]);
    await p.start(EDIT);
    const run = await p.answer(edited(body, [...cited]));
    assert.equal(run.status, "succeeded", `${run.error_code}: ${run.error_message}`);
    assert.equal((run.output as Json).ungrounded, uncited, body.slice(0, 40));
  }
});

test("an article left in the reply's list alone is not named by the section: he is told it has no source", async () => {
  // 26 Dec 2026, asked to strike the reference out: the text lost its article and its marker, and the list kept it.
  const p = await written();
  await p.start({ ...EDIT, instruction: "احذف الإحالة النظامية من هذا القسم وأبقِ المعنى" });
  const run = await p.answer(edited("يجب على صاحب العمل دفع أجر العامل وتصفية حقوقه خلال أسبوع على الأكثر من تاريخ انتهاء العلاقة العقدية.", [cite(80)]));
  assert.equal(run.status, "succeeded", `${run.error_code}`);
  assert.equal((run.output as Json).ungrounded, true);
});

test("a section that cited nothing before its edit is edited as before, and is told nothing", async () => {
  const p = await written();
  const sent = await p.start({ ...EDIT, section_index: 0 });
  assert.equal((sent.input as Json).texts_from, undefined);
  const run = await p.answer({ heading: "الوقائع", body: "عمل المدعي لدى الشركة.", cited: [] });
  assert.equal(run.status, "succeeded");
  assert.equal((run.output as Json).ungrounded, undefined);
});

test("an analysis or a memo that cites none is refused as before", async () => {
  const p = platform();
  await p.start({ phase: "issues", ...FRAME });
  assert.equal((await p.answer(analysis("الفصل بلا سبب"))).error_code, "ungrounded");
  const q = platform();
  await q.start({ phase: "issues", ...FRAME });
  await q.answer(analysis(GOOD));
  await q.start(DRAFT);
  assert.equal((await q.answer(memo("الفصل بلا سبب"))).error_code, "ungrounded");
});

test("an edit sent back for a wrong article keeps its texts, and one that strikes it out follows the same rule", async () => {
  const p = await written();
  p.finds([labor(12)]);
  const first = await p.start(EDIT);
  const run = await p.answer(edited("تنص المادة 1080 من نظام العمل على شروط الفسخ [S1].", [cite(1080)]));
  assert.equal(run.status, "running", `${run.error_code}`);
  const again = p.sent.at(-1)!.body;
  assert.deepEqual([again.input, again.sources], [first.input, first.sources]);
  await p.answer(edited("أُنهي عقد المدعي بلا سبب."));
  assert.equal(run.status, "succeeded", `${run.error_code}: ${run.error_message}`);
  const output = run.output as { ungrounded?: boolean; citation_check: Array<{ article: number; origin?: string }> };
  assert.deepEqual([output.ungrounded, output.citation_check.map((c) => [c.article, c.origin])], [true, [[1080, "removed"]]]);
});
