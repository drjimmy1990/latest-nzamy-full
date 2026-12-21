/**
 * sayeghV2Stages.test.ts — owner 20 Dec 2026 («الصائغ القانوني … الفرونت اند
 * بالباك اند كاملاً»), release T1: what each stage of an integrated-drafter
 * run produced, on its run page, so the owner judges every stage.
 *
 *   S1  the six stages in order, each with its Arabic label and state; intake
 *       only when it ran; a stage the run never reached is «missing».
 *   S2  a skipped stage keeps its reason (deadline / error), from the final
 *       notes or from its own row; the skipped list leads.
 *   S3  each stage's own content: the first draft (rows only), the facts, the
 *       library extracts (no source id, no `dropped` count), the adversary's
 *       findings, the refine changes, the Najiz copy's length.
 *   S4  a row is the stage BEFORE the purity gate: a first draft with thinking
 *       tags, prompt markup or a quoted stage text is hidden, never shown.
 *   S5  a failed run (no final output) still shows the rows it has.
 *   S6  no internal word reaches the screen (stage ids, sid, engine, model).
 *
 * NEGATIVE CONTROLS (each run once by hand, seen red, restored):
 *   NC1 draftOf without the purity check → S4 fails (the thinking tag shows).
 *   NC2 extractionOf keeping `sid` → S6 fails.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/sayeghV2Stages.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { sayeghV2StagesView, type StageRow } from "./sayeghV2Stages.ts";

const memo = (title: string) => ({
  title,
  sections: [
    { heading: "الوقائع", body: "أُنهيت خدمة الموكل وهو منوَّم [S1]." },
    { heading: "الأسباب", body: "خالف الحكم المادة ٧٧ من نظام العمل." },
  ],
  requests: ["نقض الحكم"],
});

const notes = {
  intake: { brief: "موجز القضية", facts: ["الواقعة الأولى", "الواقعة الثانية"] },
  extraction: {
    items: [{ sid: "S1", law: "نظام العمل", article: 77, verbatim: "إذا أُنهي العقد لسبب غير مشروع", supports: "التعويض", verified: true }],
    gaps: ["لا نص على مدة الإشعار"],
    conflicts: [],
    dropped: 2,
  },
  adversary: { verdict: "المذكرة متماسكة", findings: [{ severity: "high", where: "الأسباب", issue: "لم تُذكر المدة", suggestion: "أضف المدة" }] },
  refine: { changes: [{ where: "الأسباب", what: "أُضيفت المدة" }], requests_changed: false },
  skipped: [],
};

const output = { ...memo("مذكرة استئناف"), pipeline: "v2", lawyer_notes: notes, najiz: { text: "نص ناجز", chars: 3200, over_limit: false, markers_kept: true } };

const rows = (extra: StageRow[] = []): StageRow[] => [
  { stage: "intake", skipped: false, output: notes.intake },
  { stage: "write", skipped: false, output: memo("المسودة الأولى") },
  { stage: "extraction", skipped: false, output: notes.extraction },
  { stage: "adversary", skipped: false, output: notes.adversary },
  { stage: "refine", skipped: false, output: { memo: memo("مذكرة استئناف"), ...notes.refine } },
  ...extra,
];

test("S1 the six stages in order with Arabic labels; intake only when it ran", () => {
  const v = sayeghV2StagesView(rows(), output, { bodies: [] });
  assert.deepEqual(v.stages.map((s) => s.stage), ["intake", "write", "extraction", "adversary", "refine", "najiz"]);
  assert.deepEqual(v.stages.map((s) => s.label), ["التهيئة وقراءة المرفقات", "الصياغة", "الاستخراج من المكتبة", "الفحص العدائي", "التنقيح", "تهيئة نسخة ناجز"]);
  assert.ok(v.stages.every((s) => s.state === "done"));
  const noIntake = sayeghV2StagesView(rows().filter((r) => r.stage !== "intake"), { ...output, lawyer_notes: { ...notes, intake: null } }, { bodies: [] });
  assert.equal(noIntake.stages[0].stage, "write");
  const early = sayeghV2StagesView(rows().slice(0, 2), null, { bodies: [] });
  assert.deepEqual(early.stages.map((s) => s.state), ["done", "done", "missing", "missing", "missing", "missing"]);
});

test("S2 skipped stages keep their reason and are listed first", () => {
  const out = { ...output, lawyer_notes: { ...notes, refine: null, skipped: [{ stage: "refine", reason: "deadline" }, { stage: "najiz", reason: "error" }] } };
  delete (out as Record<string, unknown>).najiz;
  const v = sayeghV2StagesView(rows().filter((r) => r.stage !== "refine"), out, { bodies: [] });
  const refine = v.stages.find((s) => s.stage === "refine")!;
  assert.equal(refine.state, "skipped");
  assert.equal(refine.reason, "deadline");
  assert.equal(v.stages.find((s) => s.stage === "najiz")!.reason, "error");
  assert.deepEqual(v.skipped, [
    { label: "التنقيح", reasonAr: "انتهت المهلة قبل إكمالها" },
    { label: "تهيئة نسخة ناجز", reasonAr: "تعذّر إكمالها" },
  ]);
  // a skipped row with no note
  const fromRow = sayeghV2StagesView([...rows().slice(0, 4), { stage: "refine", skipped: true, output: null }], null, { bodies: [] });
  assert.equal(fromRow.stages.find((s) => s.stage === "refine")!.state, "skipped");
});

test("S3 each stage's own content", () => {
  const v = sayeghV2StagesView(rows(), output, { bodies: [] });
  const by = Object.fromEntries(v.stages.map((s) => [s.stage, s.body]));
  assert.deepEqual(by.intake, { kind: "intake", brief: "موجز القضية", facts: ["الواقعة الأولى", "الواقعة الثانية"] });
  assert.equal(by.write!.kind, "draft");
  assert.equal((by.write as { title: string }).title, "المسودة الأولى");
  assert.equal((by.write as { sections: unknown[] }).sections.length, 2);
  assert.deepEqual(by.extraction, {
    kind: "extraction",
    items: [{ law: "نظام العمل", article: 77, verbatim: "إذا أُنهي العقد لسبب غير مشروع", supports: "التعويض", verified: true }],
    gaps: ["لا نص على مدة الإشعار"],
    conflicts: [],
  });
  assert.deepEqual(by.adversary, { kind: "adversary", verdict: "المذكرة متماسكة", findings: [{ severity: "high", where: "الأسباب", issue: "لم تُذكر المدة", suggestion: "أضف المدة" }] });
  assert.deepEqual(by.refine, { kind: "refine", changes: [{ where: "الأسباب", what: "أُضيفت المدة" }], requestsChanged: false });
  assert.deepEqual(by.najiz, { kind: "najiz", chars: 3200, overLimit: false });
});

test("S4 a first draft that fails the purity gate or quotes a stage text is hidden", () => {
  const dirty = rows();
  dirty[1] = { stage: "write", skipped: false, output: { ...memo("x"), sections: [{ heading: "أ", body: "<thinking>خطة</thinking> نص" }, { heading: "ب", body: "نص" }] } };
  const v = sayeghV2StagesView(dirty, output, { bodies: [] });
  assert.deepEqual(v.stages[1].body, { kind: "draft", hidden: true });
  const body = "هذا نص تعليمات مرحلة الصياغة الطويل الذي لا يجوز أن يظهر في أي مخرج يُعرض على المحامي أبداً مهما كان";
  const quoted = rows();
  quoted[1] = { stage: "write", skipped: false, output: { ...memo("x"), sections: [{ heading: "أ", body: `مقدمة ${body} خاتمة` }, { heading: "ب", body: "نص" }] } };
  assert.deepEqual(sayeghV2StagesView(quoted, output, { bodies: [body] }).stages[1].body, { kind: "draft", hidden: true });
});

test("S5 a failed run shows the rows it has", () => {
  const v = sayeghV2StagesView(rows().slice(0, 3), null, { bodies: [] });
  assert.equal(v.stages.find((s) => s.stage === "extraction")!.body!.kind, "extraction");
  assert.equal(v.stages.find((s) => s.stage === "adversary")!.state, "missing");
  assert.equal(v.stages.find((s) => s.stage === "adversary")!.body, null);
});

test("S6 no internal word reaches the view", () => {
  const v = sayeghV2StagesView(rows(), { ...output, lawyer_notes: { ...notes, engine: { models: ["claude-haiku-5-5"], prompts: { write: "temp" } } } }, { bodies: [] });
  // `stage` and `kind` are the screen's own switches, never shown as words.
  const json = JSON.stringify({ stages: v.stages, skipped: v.skipped }, (k, val) => (k === "stage" || k === "kind" ? undefined : val));
  for (const word of ["sid", "dropped", "engine", "claude", "haiku", "temp", "intake", "extraction", "adversary", "refine", "najiz\""]) {
    assert.ok(!json.includes(word), `«${word}» reached the view`);
  }
});

// ── the reader behind GET /api/v1/ai/runs/<id>/stages ───────────────────────

import { stagesGetWith, STAGES_COPY } from "./sayeghV2StagesCore.ts";

const RUN = "11111111-2222-4333-8444-555555555555";
const ME = "u-me";
type Answer = { data?: unknown; error?: { code?: string; message?: string } | null };
interface Q { table: string; filters: Array<[string, unknown]> }

function fake(handler: (q: Q) => Answer) {
  const log: Q[] = [];
  const from = (table: string) => {
    const q: Q = { table, filters: [] };
    const chain = {
      select: () => chain,
      eq: (c: string, v: unknown) => { q.filters.push([c, v]); return chain; },
      maybeSingle: () => chain,
      then: <A>(resolve: (v: { data: unknown; error: unknown }) => A) => {
        log.push(q);
        const r = handler(q);
        return Promise.resolve({ data: r.data ?? null, error: r.error ?? null }).then(resolve);
      },
    };
    return chain;
  };
  return { client: { from } as never, log };
}

function world(w: { run?: Record<string, unknown> | null; runError?: boolean; role?: string | null; prompts?: unknown[]; stagesError?: string }) {
  return fake((q) => {
    if (q.table === "ai_runs") {
      if (w.runError) return { error: { code: "XX000", message: "boom" } };
      const mine = q.filters.some(([c, v]) => c === "user_id" && v === ME);
      return { data: mine ? (w.run === undefined ? { id: RUN, tool: "sayegh-v2", status: "succeeded", output } : w.run) : null };
    }
    if (q.table === "ai_run_stages") return w.stagesError ? { error: { code: w.stagesError, message: "x" } } : { data: rows() };
    if (q.table === "platform_staff") return { data: w.role ? { staff_role: w.role } : null };
    if (q.table === "ai_prompts") return { data: w.prompts ?? [] };
    return { data: null };
  });
}

test("S7 the owner's own integrated-drafter run only; anyone else's is 404", async () => {
  const mine = await stagesGetWith(world({}).client, ME, RUN);
  assert.equal(mine.status, 200);
  assert.equal((mine.body as { stages: unknown[] }).stages.length, 6);
  const other = await stagesGetWith(world({}).client, "u-other", RUN);
  assert.equal(other.status, 404);
  const contract = await stagesGetWith(world({ run: { id: RUN, tool: "contracts-pro", status: "succeeded", output: {} } }).client, ME, RUN);
  assert.equal(contract.status, 404);
  const hidden = await stagesGetWith(world({ run: { id: RUN, tool: "sayegh-v2", status: "succeeded", output, user_hidden_at: "2026-12-20" } }).client, ME, RUN);
  assert.equal(hidden.status, 404);
  const broken = await stagesGetWith(world({ runError: true }).client, ME, RUN);
  assert.equal(broken.status, 503);
  assert.equal((broken.body as { error: string }).error, STAGES_COPY.loadFailed);
});

test("S8 a running or failed run answers with its stages so far; an old platform without the table answers none", async () => {
  const running = await stagesGetWith(world({ run: { id: RUN, tool: "sayegh-v2", status: "running", output: null } }).client, ME, RUN);
  assert.equal(running.status, 200);
  assert.equal((running.body as { running: boolean }).running, true);
  const noTable = await stagesGetWith(world({ stagesError: "42P01" }).client, ME, RUN);
  assert.equal(noTable.status, 200);
  assert.ok((noTable.body as { stages: Array<{ stage: string; body: unknown }> }).stages.every((s) => s.stage === "write" ? s.body === null : true));
});

test("S9 the super admin reads which stage texts are loaded now; nobody else does", async () => {
  const admin = await stagesGetWith(world({ role: "super_admin" }).client, ME, RUN);
  assert.equal((admin.body as { textsNote?: string }).textsNote, STAGES_COPY.allTemp);
  const loaded = await stagesGetWith(world({ role: "super_admin", prompts: [{ stage: "draft", version: 1, body: "نص" }, { stage: "refine", version: 1, body: "نص" }] }).client, ME, RUN);
  assert.equal((loaded.body as { textsNote?: string }).textsNote, "نصوصكم محمّلة الآن لمراحل: الصياغة، التنقيح. وبقية المراحل تعمل بنصوص المنصة المؤقتة.");
  const lawyer = await stagesGetWith(world({ role: null }).client, ME, RUN);
  assert.equal("textsNote" in (lawyer.body as object), false);
});

test("S10 wiring: the run page mounts the panel for every one-run memo, sends a memo written stage by stage to its own page, and the panel reads /stages", async () => {
  const { readFileSync } = await import("node:fs");
  const page = readFileSync(new URL("../../app/ai/runs/[id]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /\{run\.tool === "sayegh-v2" && !stagedHref && <SayeghV2StagesPanel runId=\{run\.id\}/);
  assert.match(page, /const stagedHref = run\.tool === "sayegh-v2" && run\.conversation_id \?/, "only a run that belongs to a staged memo");
  const panel = readFileSync(new URL("../../components/ai/sayegh/SayeghV2StagesPanel.tsx", import.meta.url), "utf8");
  assert.match(panel, /\/api\/v1\/ai\/runs\/\$\{encodeURIComponent\(runId\)\}\/stages/);
  const route = readFileSync(new URL("../../app/api/v1/ai/runs/[id]/stages/route.ts", import.meta.url), "utf8");
  assert.match(route, /stagesGetWith\(await createServiceClient\(\), auth\.user\.id, id\.toLowerCase\(\)\)/);
});

test("S11 a held run (status review) shows no stage to its owner, as the run's own GET hides its output", async () => {
  const held = await stagesGetWith(world({ run: { id: RUN, tool: "sayegh-v2", status: "review", output } }).client, ME, RUN);
  assert.equal(held.status, 200);
  const body = held.body as { stages: Array<{ body: unknown; state: string }>; skipped: unknown[] };
  assert.ok(body.stages.every((s) => s.body === null && s.state === "missing"));
});
