/**
 * sayeghV2View.test.ts — batch l23 «sayegh» (owner س١٣ / س١٤): the v2 memo's
 * page on /ai/runs/<id>.
 *
 *   V1  the memo's parts; the notes to the lawyer in Arabic with no internal
 *       word (stage ids, «v2», engine / model names); skipped stages in Arabic.
 *   V2  the blank groups and their Arabic places; the «left» line.
 *   V3  the page wiring (source): a v2 memo gets SayeghV2RunView and NOT the
 *       generic blocks / «حفظ في القضية»; the view mounts the export bar only
 *       when memoExportRefusal is null (س١٣), and the /ext door hands out the
 *       filled copy (outputWithFill) before it computes export_refusal_ar.
 *
 * NEGATIVE CONTROLS (each run once by hand, seen red, restored):
 *   NC1 SayeghV2RunView with `{!refusal && (` → `{(` before <AiResultActions → V3 fails.
 *   NC2 lawyerNotesBlocks without the stage label map (headings = the stage id)
 *       → V1 fails («extraction» on the screen).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/ai/sayegh/sayeghV2View.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankPlaceAr, blanksLeftAr, groupsOf, lawyerNotesBlocks, sayeghV2Memo } from "./sayeghV2View.ts";
import { listMemoBlanks } from "../../../lib/ai/memoBlankFill.ts";

const SRC = join(import.meta.dirname, "..", "..", "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");
const LEAK = /\bv2\b|sayegh|extraction|adversary|refine|intake|engine|gemini|n8n|pipeline|deadline/i;

const OUTPUT = {
  phase: "draft",
  pipeline: "v2",
  title: " لائحة اعتراض ",
  preamble: "إلى فضيلة رئيس المحكمة",
  sections: [{ heading: "الوقائع", body: "في تاريخ [....] أبرم الطرفان عقداً." }, { heading: "", body: "" }, "x"],
  requests: ["إلغاء الحكم", "", 3],
  najiz: { text: "في تاريخ [....] أبرم الطرفان عقداً.", chars: 30, over_limit: true },
  lawyer_notes: {
    intake: "قرأتُ المرفقات الثلاثة.",
    extraction: { sid: ["S1"], dropped: 2, notes: ["المادة ٧٦ من نظام المرافعات"] },
    adversary: [{ point: "الدفع بعدم الاختصاص", severity: "high" }],
    refine: null,
    skipped: [{ stage: "najiz", reason: "deadline" }, { stage: "refine", reason: "error" }, { stage: "bogus" }],
    engine: { models: ["gemini-3.5-pro"] },
  },
  court_ready: false,
};

test("V1: the memo's parts and the notes to the lawyer — Arabic headings, no internal word", () => {
  const m = sayeghV2Memo(OUTPUT);
  assert.equal(m.title, "لائحة اعتراض");
  assert.equal(m.sections.length, 1, "empty and malformed sections dropped");
  assert.deepEqual(m.requests, ["إلغاء الحكم"]);
  assert.deepEqual(m.najiz, { text: "في تاريخ [....] أبرم الطرفان عقداً.", overLimit: true });
  const notes = lawyerNotesBlocks(OUTPUT.lawyer_notes);
  assert.deepEqual(notes.map((n) => n.heading), ["التهيئة وقراءة المرفقات", "الاستخراج من المكتبة", "الفحص العدائي", "مراحل لم تكتمل"]);
  assert.deepEqual(notes[1].lines, ["المادة ٧٦ من نظام المرافعات"], "sid / dropped are bookkeeping");
  assert.ok(notes[2].lines[0].includes("عالية"), "severity in Arabic");
  assert.deepEqual(notes[3].lines, ["تهيئة نسخة ناجز: انتهت المهلة قبل إكمالها", "التنقيح: تعذّر إكمالها"]);
  for (const n of notes) {
    assert.ok(!LEAK.test(n.heading), n.heading);
    for (const l of n.lines) assert.ok(!LEAK.test(l), l);
  }
  assert.deepEqual(lawyerNotesBlocks(null), []);
});

test("V2: one box per group, its places in Arabic; the «left» line", () => {
  const { slots } = listMemoBlanks(OUTPUT);
  const groups = groupsOf(slots);
  assert.equal(slots.length, 2);
  assert.equal(groups.length, 1, "the Najiz repeat shares the memo blank's box");
  assert.equal(blankPlaceAr(groups[0].slots), "القسم ١ ونسخة ناجز");
  assert.equal(blankPlaceAr([{ index: 0, where: "title", marker: "blank", before: "", after: "", group: 0 }]), "العنوان");
  assert.equal(blankPlaceAr([{ index: 0, where: "request:2", marker: "blank", before: "", after: "", group: 0 }]), "الطلب ٢");
  assert.deepEqual([0, 1, 2, 3, 11].map(blanksLeftAr), ["لم يبقَ فراغ.", "بقي فراغ واحد.", "بقي فراغان.", "بقي ٣ فراغات.", "بقي ١١ فراغاً."]);
});

test("V3: the page gives a v2 memo its own view; export only when no blank is left; the /ext door reads the filled copy", () => {
  const page = read("app/ai/runs/[id]/page.tsx");
  assert.match(page, /const sayeghMemo = view\.kind === "output" && run\.tool === "sayegh-v2"/);
  assert.match(page, /\{sayeghMemo && <SayeghV2RunView /);
  assert.match(page, /\{!sayeghMemo && view\.blocks\.length > 0 && \(/, "no generic blocks for a v2 memo");
  assert.match(page, /\{view\.kind === "output" && !sayeghMemo && view\.blocks\.length > 0 && \(\s*<SaveToCaseButton/, "no save-to-case outside the view's export bar");
  const v = read("components/ai/sayegh/SayeghV2RunView.tsx");
  assert.match(v, /const refusal = memoExportRefusal\(shown\);/);
  assert.match(v, /\{!refusal && \(\s*<AiResultActions/, "the export bar only with no blank left");
  assert.equal((v.match(/<AiResultActions/g) ?? []).length, 1);
  assert.ok(!/SaveToCaseButton/.test(v), "no other export path in the view");
  assert.ok(!/(?:>|")[^<"]*(?:\bv2\b|n8n|Gemini)[^<"]*(?:<|")/.test(v.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").replace(/import[^;]+;/g, "")), "no internal word in the view's text");
  const ext = read("app/api/v1/ext/ai/runs/[id]/route.ts");
  const overlay = ext.indexOf("row.output = outputWithFill(row.output");
  assert.ok(overlay > 0, "the /ext door overlays the filled memo");
  assert.ok(overlay < ext.indexOf("toExtRunResponse(data as ExtRunRow, rid)"), "before export_refusal_ar is computed");
  assert.match(ext, /from\("ai_run_blank_fills"\)\.select\("filled"\)\.eq\("run_id", id\)\.eq\("user_id", caller\.userId\)/);
});
