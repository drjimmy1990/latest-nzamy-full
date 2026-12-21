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
import {
  blankPlaceAr, blanksLeftAr, groupsOf, lawyerNotesBlocks, sayeghV2Memo, sayeghV2StudioBlock, sayeghV2StudioInput, sayeghV2StudioShown, sayeghV2StudioStages,
} from "./sayeghV2View.ts";
import { SAYEGH_V2_LAWYER_PATH_BUILT, stageDoneLineAr } from "../../../lib/ai/sayeghV2Platform.ts";
import { AI_TOOLS } from "../../../lib/ai/tools.ts";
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
  assert.match(page, /\{!sayeghMemo && !ownView && view\.blocks\.length > 0 && \(/, "no generic blocks for a v2 memo");
  assert.match(page, /\{view\.kind === "output" && !sayeghMemo && !ownView && view\.blocks\.length > 0 && \(\s*<SaveToCaseButton/, "no save-to-case outside the view's export bar");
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

// ── l26: the studio in /ai/draft (SayeghV2Studio) ───────────────────────────
//   S1  the run's input from the wizard: intake asked exactly when files are attached,
//       and the registry accepts it as phase «draft».
//   S2  the live stages from useAiRun().events: the app's own «اكتملت مرحلة» lines,
//       monotonic (an early line that fell out of the 60 kept still counts).
//   S3  who sees it: tool-status usable AND, for an admin, the admin display as the
//       super_admin (the server's rule while the tool is not «live»).
//   S4  the studio's wiring (source): AiThinkingStage, the run page on finish, no
//       internal word on screen, under ~250 lines.

const FACTS_OK = "وقائع القضية كما رواها المحامي بالتفصيل الكافي";
const NO_CASE = { legalBranch: "", plaintiffName: "", defendantName: "", judgment: { court: "", number: "", date: "", text: "", reasons: "" } };

test("S1: the studio's input — intake only with files; the registry takes it as phase «draft»", () => {
  const w = { kind: "appeal", clientRole: "plaintiff", facts: `  ${FACTS_OK}  `, notes: "  ملاحظة  ", files: 0, ...NO_CASE };
  assert.deepEqual(sayeghV2StudioInput(w), { kind: "appeal", client_role: "plaintiff", facts: FACTS_OK, notes: "ملاحظة" });
  assert.deepEqual(sayeghV2StudioInput({ ...w, notes: " ", files: 2 }), { kind: "appeal", client_role: "plaintiff", facts: FACTS_OK, intake: true });
  const checked = AI_TOOLS["sayegh-v2"].validateInput(sayeghV2StudioInput({ ...w, files: 1 }));
  assert.ok(checked.ok);
  if (checked.ok) {
    assert.equal(checked.input.phase, "draft");
    assert.deepEqual(checked.input.stages, ["intake", "extraction", "adversary", "refine", "najiz"]);
  }
});

test("20 Dec: the names, the branch and the judgment typed in the wizard reach the run (they used to stop at the screen)", () => {
  const w = {
    kind: "appeal", clientRole: "plaintiff", facts: FACTS_OK, notes: "", files: 0, legalBranch: " إداري ",
    plaintiffName: " سالم التجريبي ", defendantName: "أمانة تجريبية",
    judgment: { court: "المحكمة الإدارية", number: "88", date: "", text: "رفض الدعوى", reasons: "" },
  };
  const checked = AI_TOOLS["sayegh-v2"].validateInput(sayeghV2StudioInput(w));
  assert.ok(checked.ok);
  if (checked.ok) {
    assert.equal(checked.input.branch, "إداري");
    assert.equal(checked.input.plaintiff_name, "سالم التجريبي");
    assert.equal(checked.input.defendant_name, "أمانة تجريبية");
    assert.deepEqual(checked.input.judgment, { court: "المحكمة الإدارية", number: "88", text: "رفض الدعوى" });
  }
  // «أخرى» names no branch, as in the two-step drafter.
  assert.ok(!("branch" in sayeghV2StudioInput({ ...w, legalBranch: "أخرى" })));
  // The page and the studio hand them over.
  const page = readFileSync(join(process.cwd(), "src/app/ai/draft/page.tsx"), "utf8");
  const studioAt = page.indexOf("<SayeghV2Studio");
  const mounted = page.slice(studioAt, page.indexOf("/>", studioAt));
  for (const prop of ["legalBranch=", "plaintiffName=", "defendantName=", "judgment="]) assert.ok(mounted.includes(prop), prop);
});

test("l27 P0 (owner item ٢): «ابدأ الصياغة المتكاملة» opens with an attached case file even with no typed facts", () => {
  const w = { kind: "appeal", clientRole: "plaintiff", facts: "", notes: "", files: 1, ...NO_CASE };
  assert.equal(sayeghV2StudioBlock(w), null);
  assert.equal(sayeghV2StudioBlock({ ...w, files: 0 }), "facts");
  assert.equal(sayeghV2StudioBlock({ ...w, files: 0, facts: FACTS_OK }), null);
  assert.equal(sayeghV2StudioBlock({ ...w, clientRole: "" }), "role");
  // The server takes the same run: intake with empty facts.
  assert.ok(AI_TOOLS["sayegh-v2"].validateInput(sayeghV2StudioInput(w)).ok);
  const src = readFileSync(join(process.cwd(), "src/components/ai/sayegh/SayeghV2Studio.tsx"), "utf8");
  assert.ok(src.includes("sayeghV2StudioBlock("), "the studio asks the same rule");
  assert.ok(!src.includes("لا تكتفي بالمرفقات وحدها"), "the old refusal sentence is gone");
});

const line = (stage: Parameters<typeof stageDoneLineAr>[0]["stage"], skipped = false) => stageDoneLineAr({ stage, skipped, output: null });
const ev = (labels: string[]) => labels.map((label, id) => ({ id, kind: "note", label }));

test("S2: the five stages live from the events; the digest stage first when files are attached", () => {
  const idle = sayeghV2StudioStages([], false, false);
  assert.deepEqual(idle.map((s) => s.stage), ["write", "extraction", "adversary", "refine", "najiz"]);
  assert.ok(idle.every((s) => s.state === "waiting"));
  assert.deepEqual(sayeghV2StudioStages([], true, true).map((s) => [s.stage, s.state]), [
    ["intake", "running"], ["write", "waiting"], ["extraction", "waiting"], ["adversary", "waiting"], ["refine", "waiting"], ["najiz", "waiting"],
  ]);
  const mid = sayeghV2StudioStages(ev(["يقرأ ٢ ملف", line("intake"), "الصياغة", line("write"), line("extraction"), "الفحص العدائي"]), true, true);
  assert.deepEqual(mid.map((s) => s.state), ["done", "done", "done", "running", "waiting", "waiting"]);
  // only the furthest line kept (the earlier ones fell out of the 60): everything before it is done
  assert.deepEqual(sayeghV2StudioStages(ev([line("adversary")]), false, true).map((s) => s.state), ["done", "done", "done", "running", "waiting"]);
  // a skipped stage says so; nothing runs once the run stopped
  const skipped = sayeghV2StudioStages(ev([line("write"), line("extraction", true)]), false, false);
  assert.deepEqual(skipped.map((s) => s.state), ["done", "skipped", "waiting", "waiting", "waiting"]);
  // labels are the waiting screen's Arabic words, never an internal name
  for (const s of sayeghV2StudioStages([], true, false)) assert.ok(!LEAK.test(s.label), s.label);
});

test("S3: who sees the studio — usable, for an admin only the super_admin in the admin display, no customer yet", () => {
  const admin = { userType: "admin", staffRole: "super_admin", adminShowAll: true };
  assert.equal(sayeghV2StudioShown({ ...admin, usable: true }), true);
  for (const usable of [null, false]) assert.equal(sayeghV2StudioShown({ ...admin, usable }), false, String(usable));
  for (const staffRole of ["operations", "auditor", "partner_ops", null]) {
    assert.equal(sayeghV2StudioShown({ ...admin, staffRole, usable: true }), false, String(staffRole));
  }
  assert.equal(sayeghV2StudioShown({ ...admin, adminShowAll: false, usable: true }), false, "previewing a role's limits: what that role sees");
  // a lawyer (any customer) waits for the priced path: the studio shows no price and
  // sends no expectedPrice, so the owner's «live» switch alone (usable) must not open
  // it while SAYEGH_V2_LAWYER_PATH_BUILT is false (sayeghV2Gate.test.ts G2).
  assert.equal(SAYEGH_V2_LAWYER_PATH_BUILT, false);
  for (const userType of ["lawyer", "individual", "corporate", null]) {
    for (const usable of [true, false, null]) {
      assert.equal(sayeghV2StudioShown({ userType, staffRole: null, adminShowAll: false, usable }), false, `${userType} ${usable}`);
    }
  }
  // and when that path is built, the server's answer decides (the constant, then usable)
  assert.match(
    read("components/ai/sayegh/sayeghV2View.ts"),
    /if \(v\.userType !== "admin"\) return SAYEGH_V2_LAWYER_PATH_BUILT && v\.usable === true;/,
  );
});

test("S4: the studio — AiThinkingStage for the stage lines, the run page on finish, no internal word, focused", () => {
  const studio = read("components/ai/sayegh/SayeghV2Studio.tsx");
  assert.match(studio, /const ai = useAiRun\(\);/);
  assert.match(studio, /ai\.start\(\s*"sayegh-v2",\s*sayeghV2StudioInput\(/);
  assert.match(studio, /sayeghV2StudioStages\(ai\.events, /);
  // the last stage's «اكتملت» line never arrives: no stage list once the memo is done
  assert.match(studio, /const showStages = working \|\| ai\.phase === "error";/);
  assert.match(studio, /\{showStages && \(\s*<ol /);
  assert.match(studio, /<AiThinkingStage run=\{ai\}/);
  assert.match(studio, /\(ai\.phase === "done" \|\| ai\.phase === "review"\) && ai\.runId/);
  assert.match(studio, /router\.push\(`\/ai\/runs\/\$\{ai\.runId\}`\)/);
  assert.ok(!/adminSimulation/.test(studio), "no simulation import");
  const shown = [
    ...[...studio.matchAll(/>([^<>{}]*[\u0600-\u06FF][^<>{}]*)</g)].map((m) => m[1]),
    ...[...studio.matchAll(/"([^"\n]*[\u0600-\u06FF][^"\n]*)"/g)].map((m) => m[1]),
    ...[...studio.matchAll(/`([^`\n]*[\u0600-\u06FF][^`\n]*)`/g)].map((m) => m[1]),
  ];
  assert.ok(shown.length > 5, "the studio's Arabic text was found");
  for (const t of shown) assert.ok(!LEAK.test(t), t);
  assert.ok(studio.split("\n").length <= 250, `${studio.split("\n").length} lines`);
});
