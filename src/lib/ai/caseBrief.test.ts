/**
 * caseBrief.test.ts — L7 عصارة المرفقات (its only name, owner ٤٤١) through the run
 * pipeline: a job tool with files. The files are checked before the charge,
 * the page total picks the tier (30 / 150), the signed files go in the
 * package, n8n answers 202, and the callback's BriefResult is rebuilt field
 * by field.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/caseBrief.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fakeDb, type FakeQuery } from "../payments/fakeDb.test-helper.ts";
import { startRunWith, type RunActor, type StartRunDeps } from "./runCore.ts";
import type { FilesCheck } from "./aiFiles.ts";
import { AI_TOOLS, CASE_BRIEF_FILES, CASE_BRIEF_PRICES, CASE_BRIEF_SMALL_PAGES } from "./tools.ts";
import { AI_TOOL_PAGES, aiToolLabelAr } from "./toolLabels.ts";

const RUN = "11111111-2222-4333-8444-555555555555";
const F1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LAWYER: RunActor = { userId: "u-1", userType: "lawyer", practiceKind: "advocate", displayName: null };

function db() {
  return fakeDb((q: FakeQuery) => {
    if (q.table === "platform_settings") return { data: { value: { "case-brief": { mode: "live" } } } };
    if (q.op === "rpc" && q.table === "ai_start_run") {
      const p = q.payload as Record<string, unknown>;
      return { data: [{ run_id: RUN, created: true, status: "running", charged: true, charged_points: p.p_price }] };
    }
    if (q.op === "rpc" && q.table === "ai_fail_run") return { data: true };
    return {};
  });
}

const file = (pages: number) => ({
  id: F1, name: "صحيفة.pdf", mime: "application/pdf", bytes: 1000, pages,
  url: "https://auth.example/storage/v1/object/sign/documents/u-1/x.pdf?token=t", url_expires_at: "2026-10-28T10:15:00.000Z",
});

function deps(files: FilesCheck, calls: Array<Record<string, unknown>> = [], seen: unknown[] = []): StartRunDeps {
  return {
    callbackUrl: "https://app.test/api/v1/ai/callback",
    n8n: async (call) => {
      calls.push(call as unknown as Record<string, unknown>);
      return { kind: "accepted" };
    },
    resolveFiles: async (userId, fileIds, rules) => {
      seen.push([userId, fileIds, rules]);
      return files;
    },
  };
}

const body = (over: Record<string, unknown> = {}) => ({
  tool: "case-brief",
  input: { role_note: "وكيل المدعي في دعوى عمالية", want_requests: true },
  fileIds: [F1],
  idempotencyKey: "key-abcdef01",
  ...over,
});

test("moving the page to /ai/analyze moved no money and no rule: same prices, same validator, same request", () => {
  const t = AI_TOOLS["case-brief"];
  assert.deepEqual(CASE_BRIEF_PRICES, { small: 30, large: 150 });
  assert.equal(CASE_BRIEF_SMALL_PAGES, 5);
  assert.deepEqual(CASE_BRIEF_FILES, { max: 5, maxPages: 30, maxBytes: 22 * 1024 * 1024 });
  for (const [pages, price] of [[0, 30], [1, 30], [5, 30], [6, 150], [30, 150]] as const) {
    assert.equal(t.price({}, { pages } as never), price, `${pages} pages`);
  }
  assert.equal(t.n8nPath, "nzamy-ai/case-brief");
  assert.equal(t.defaultMode, "off");

  // The studio prints the registry's constants, asks for this one tool and sends these fields.
  const studio = readFileSync(join(process.cwd(), "src/components/ai/caseBrief/CaseBriefStudio.tsx"), "utf8");
  // l11 (T8-Q511a): a fourth argument keeps the form for a top-up round trip
  assert.ok(studio.includes('run.start("case-brief", { role_note: chatInput.trim(), want_requests: generateClientRequests }, { fileIds: readyIds }, {'));
  assert.ok(studio.includes("readyIds.length <= CASE_BRIEF_FILES.max"));
  assert.ok(studio.includes("chatInput.trim().length >= 3"));
  assert.ok(studio.includes('CASE_BRIEF_PRICES.small.toLocaleString("ar-SA")'));
  assert.ok(studio.includes('CASE_BRIEF_PRICES.large.toLocaleString("ar-SA")'));
  assert.ok(studio.includes("<AiThinkingStage"), "R4: the stage moved with it");

  // What that request becomes on the server.
  assert.deepEqual(t.validateInput({ role_note: " وكيل المدعي ", want_requests: false }), {
    ok: true,
    input: { role_note: "وكيل المدعي", want_requests: false },
  });
  assert.equal(t.validateInput({ role_note: "ab", want_requests: true }).ok, false);
  assert.equal(t.validateInput({ want_requests: true }).ok, false);
  assert.equal(t.validateInput(null).ok, false);
});

test("the registry entry: a job for lawyers and firms only (owner ٤١٧, 8 Nov), 30 up to 5 pages and 150 above, files required", () => {
  const t = AI_TOOLS["case-brief"];
  assert.equal(t.class, "job");
  assert.deepEqual([...t.roles], ["lawyer", "firm"]);
  assert.deepEqual(t.files, CASE_BRIEF_FILES);
  assert.equal(t.price({}, { pages: 5 }), 30);
  assert.equal(t.price({}, { pages: 6 }), 150);
  assert.equal(t.validateInput({ role_note: "س" }).ok, false);
  assert.deepEqual(t.validateInput({ role_note: "وكيل المدعى عليه" }), { ok: true, input: { role_note: "وكيل المدعى عليه", want_requests: true } });
});

test("a refused file stops the run before anything is charged or sent", async () => {
  const { client, log } = db();
  const calls: Array<Record<string, unknown>> = [];
  const r = await startRunWith(client as never, deps({ ok: false, error: "عدد الصفحات أكثر من ٣٠", code: "too_many_pages" }, calls), LAWYER, body());
  assert.equal(r.status, 422);
  assert.equal(r.body.code, "too_many_pages");
  assert.ok(!log.some((q) => q.table === "ai_start_run"));
  assert.equal(calls.length, 0);
});

test("the pages set the tier; the run records the files and pages; the package carries the signed files; 202", async () => {
  for (const [pages, price] of [[3, 30], [12, 150]] as const) {
    const { client, log } = db();
    const calls: Array<Record<string, unknown>> = [];
    const seen: unknown[] = [];
    const r = await startRunWith(client as never, deps({ ok: true, files: [file(pages)], pages }, calls, seen), LAWYER, body());
    assert.equal(r.status, 202);
    assert.equal(r.body.chargedPoints, price);
    const p = log.find((q) => q.table === "ai_start_run")!.payload as Record<string, unknown>;
    assert.equal(p.p_price, price);
    assert.equal(p.p_pages, pages);
    assert.deepEqual(p.p_file_ids, [F1]);
    assert.deepEqual(seen[0], ["u-1", [F1], CASE_BRIEF_FILES]);
    const pkg = calls[0].body as Record<string, unknown>;
    assert.equal(calls[0].mode, "async");
    assert.deepEqual((pkg.files as Array<Record<string, unknown>>).map((f) => [f.id, f.pages, typeof f.url]), [[F1, pages, "string"]]);
    assert.deepEqual(pkg.respond, { mode: "async", callback_url: "https://app.test/api/v1/ai/callback" });
  }
});

test("a tool without files still refuses fileIds", async () => {
  const { client } = fakeDb((q) => (q.table === "platform_settings" ? { data: { value: { "echo-fast": { mode: "live" } } } } : {}));
  const r = await startRunWith(client as never, deps({ ok: true, files: [], pages: 0 }), LAWYER, { tool: "echo-fast", input: { text: "x" }, fileIds: [F1], idempotencyKey: "key-abcdef01" });
  assert.equal(r.body.code, "files_not_accepted");
});

test("the BriefResult is rebuilt: bounded strings, fixed levels, no extra field, no link", () => {
  const out = AI_TOOLS["case-brief"].validateOutput(
    {
      caseCard: { type: "عمالية", parties: "خالد ضد شركة النور", court: "", extra: "x" },
      story: "التحق المدعي بالعمل…",
      highlights: [{ kind: "warning", text: "لا إثبات للعمل الإضافي" }, { kind: "boom", text: "مستوى غريب" }, { text: "" }],
      assessment: "very strong",
      assessmentReason: "سبب",
      options: [{ label: "تقديم سجلات الدوام", requires: "كشوف الحضور", tool: { href: "javascript:alert(1)", label: "x" } }],
      questions: ["هل وُجّه إنذار؟", 7],
      clientRequests: [{ request: "كشف الحساب", reason: "إثبات الأجر", priority: "urgent", type: "financial" }],
      sneaky: "<script>",
    },
    {},
  ) as Record<string, any>;
  assert.equal(out.caseCard.court, "غير مذكور");
  assert.equal(out.caseCard.extra, undefined);
  assert.deepEqual(out.highlights.map((h: { kind: string }) => h.kind), ["warning", "info"]);
  assert.equal(out.assessment, null, "owner ١٧٤: «very strong» is no level — none shown, never a made-up «متوسط»");
  assert.deepEqual(out.options, [{ label: "تقديم سجلات الدوام", requires: "كشوف الحضور" }]);
  assert.deepEqual(out.questions, ["هل وُجّه إنذار؟"]);
  assert.deepEqual(out.clientRequests, [{ request: "كشف الحساب", reason: "إثبات الأجر", priority: "normal", type: "financial" }]);
  assert.equal(out.sneaky, undefined);
  assert.equal(AI_TOOLS["case-brief"].validateOutput({ caseCard: {}, story: "" }, {}), null, "no story, no brief");
});

test("l28 item E (owner ٩): «إحاطة القضية وطلبات الموكل» is the tool's name; the id, page and key stay case-brief", () => {
  // Changed on purpose: owner ٤٤١ (8 Nov 2026) made «عصارة المرفقات» the only
  // name; owner ٩ (6 Dec 2026) renames the tool «إحاطة القضية وطلبات الموكل».
  // The older names stay gone. The n8n workflow's internal name keeps the
  // owner-٤٤١ name (no customer reads it, and renaming it is a live n8n change).
  const OLD = ["الموجز القضائي", "الخطوة صفر"];
  const RETIRED = "عصارة المرفقات";
  const appFiles = [
    "src/components/ai/caseBrief/CaseBriefStudio.tsx",
    "src/components/ai/caseBrief/caseBriefExport.ts",
    "src/app/ai/analyze/_components/AttachmentSqueezer.tsx",
    "src/app/ai/analyze/page.tsx",
    "src/constants/navigation.sidebars.legal.ts",
    "src/constants/lawyerAiCatalog.ts",
    "src/app/ai/assistant/_quickAnswer.ts",
    "src/lib/draftInboxStore.ts",
    "src/lib/ai/toolLabels.ts",
    "src/lib/ai/tools.ts",
  ];
  for (const rel of [...appFiles, "n8n/ai/workflows.mjs", "n8n/ai/case-brief.json"]) {
    const text = readFileSync(join(process.cwd(), rel), "utf8");
    for (const name of OLD) assert.ok(!text.includes(name), `${rel} still says «${name}»`);
  }
  for (const rel of appFiles) {
    assert.ok(!readFileSync(join(process.cwd(), rel), "utf8").includes(RETIRED), `${rel} still says «${RETIRED}»`);
  }
  assert.equal(aiToolLabelAr("case-brief"), "إحاطة القضية وطلبات الموكل");
  assert.equal(AI_TOOL_PAGES["case-brief"], "/ai/analyze");
  assert.ok(AI_TOOLS["case-brief"]);
  const studio = readFileSync(join(process.cwd(), "src/components/ai/caseBrief/CaseBriefStudio.tsx"), "utf8");
  assert.match(studio, /\{aiToolLabelAr\("case-brief"\)\}\s*<\/h1>/, "the heading is the registry's name");
});
