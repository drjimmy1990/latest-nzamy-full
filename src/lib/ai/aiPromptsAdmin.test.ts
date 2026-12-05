/**
 * aiPromptsAdmin.test.ts — owner س١٢ (batch l23 «sayegh»): «نصوص المراحل» in the
 * admin panel.
 *
 *   P1  a new version's fields are checked as the SQL checks them (tool, stage,
 *       body, note, model); activate only on a literal true.
 *   P2  the audit row never carries the text: stage, version, length, a 12-hex
 *       SHA-256 prefix.
 *   P3  readiness: the five required stages each need an active non-empty
 *       text; intake is optional; versions newest first.
 *   P4  the SQL answers map to the screen's (migration missing, invalid model,
 *       not found) and a success gives the audit action.
 *   P5  the routes: settings.write AND role super_admin before any read or
 *       write, no-store, and no text in any log line.
 *   P6  the page is in the console's map (settings.write: super_admin only)
 *       and the nav; it runs nothing (l26: the test memo moved to /ai/draft).
 *
 * NEGATIVE CONTROLS (each run once by hand, seen red, restored):
 *   NC1 route.ts POST without `if (gate.role !== "super_admin")` → P5 fails.
 *   NC2 promptAuditMeta spreading the whole row (`...row`) → P2 fails (the body is in it).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/aiPromptsAdmin.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PROMPTS_COPY,
  checkPromptAdd,
  checkPromptStatus,
  promptAddArgs,
  promptAddReply,
  promptAuditMeta,
  promptsOverviewOf,
  promptsOverviewWith,
  promptStatusReply,
} from "./aiPromptsAdmin.ts";
import { fakeDb } from "../payments/fakeDb.test-helper.ts";
import { ADMIN_PAGE_ACTION, staffMaySee } from "../auth/adminNavAccess.ts";

const SRC = join(import.meta.dirname, "..", "..");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8");
const SECRET = "نص المالك السري للمرحلة: لا يُعرض لغير المشرف الرئيسي ولا يُسجّل أبداً";
const ID = "11111111-2222-4333-8444-555555555555";

test("P1: a new version's fields", () => {
  const ok = checkPromptAdd({ stage: "draft", body: SECRET, note: "  أول نص ", model: " gemini-3.5-pro ", activate: true });
  assert.deepEqual(ok, { ok: true, value: { tool: "sayegh-v2", stage: "draft", body: SECRET, note: "أول نص", model: "gemini-3.5-pro", activate: true } });
  assert.equal((checkPromptAdd({ stage: "draft", body: SECRET, activate: "true" }) as { ok: true; value: { activate: boolean } }).value.activate, false, "only a literal true activates");
  assert.deepEqual(checkPromptAdd({ stage: "draft", body: SECRET, model: "" }), { ok: true, value: { tool: "sayegh-v2", stage: "draft", body: SECRET, note: null, model: null, activate: false } });
  const refusals: Array<[unknown, string]> = [
    [{ tool: "legal-drafter", stage: "draft", body: "x" }, PROMPTS_COPY.tool],
    [{ stage: "summary", body: "x" }, PROMPTS_COPY.stage],
    [{ stage: "draft", body: "   " }, PROMPTS_COPY.body],
    [{ stage: "draft", body: "x".repeat(400_001) }, PROMPTS_COPY.body],
    [{ stage: "draft", body: "x", note: "n".repeat(2001) }, PROMPTS_COPY.note],
    [{ stage: "draft", body: "x", model: "bad model; drop" }, PROMPTS_COPY.model],
    [null, PROMPTS_COPY.body],
  ];
  for (const [raw, error] of refusals) assert.deepEqual(checkPromptAdd(raw), { ok: false, error }, JSON.stringify(raw)?.slice(0, 60));
  assert.deepEqual(promptAddArgs(ok.ok ? ok.value : (null as never), "u-owner"), {
    p_tool: "sayegh-v2", p_stage: "draft", p_body: SECRET, p_note: "أول نص", p_model: "gemini-3.5-pro", p_actor: "u-owner", p_activate: true,
  });
  assert.deepEqual(checkPromptStatus("not-a-uuid", { status: "active" }), { ok: false, reply: { status: 404, body: { error: PROMPTS_COPY.notFound } } });
  assert.deepEqual(checkPromptStatus(ID, { status: "draft" }), { ok: false, reply: { status: 400, body: { error: PROMPTS_COPY.status } } });
  assert.deepEqual(checkPromptStatus(ID, { status: "retired" }), { ok: true, status: "retired" });
});

test("P2: the audit row never carries the text", () => {
  const meta = promptAuditMeta({ tool: "sayegh-v2", stage: "draft", version: 3, body: SECRET }, { model: null });
  assert.equal(meta.chars, SECRET.length);
  assert.match(String(meta.sha256_12), /^[0-9a-f]{12}$/);
  assert.ok(!JSON.stringify(meta).includes(SECRET.slice(0, 20)), "no part of the text");
  const v = checkPromptAdd({ stage: "refine", body: SECRET, activate: true });
  const reply = promptAddReply((v as unknown as { value: never }).value, [{ id: ID, version: 2, status: "active", retired_id: null }], null);
  assert.equal(reply.status, 201);
  assert.equal(reply.audit?.action, "ai_prompt_added_active");
  assert.ok(!JSON.stringify(reply).includes(SECRET.slice(0, 20)), "neither the answer nor the audit holds the text");
});

test("P3: ready = the five required stages each with an active text; intake optional; newest first", () => {
  const row = (stage: string, version: number, status: string, body = "نص") => ({ id: `${stage}-${version}`, stage, version, status, note: null, model: null, body, created_at: null, updated_at: null });
  const four = ["draft", "extraction", "adversary", "refine"].map((s) => row(s, 1, "active"));
  const notReady = promptsOverviewOf("sayegh-v2", [...four, row("najiz", 1, "retired"), row("najiz", 2, "draft")], "staff", false);
  assert.equal(notReady.ready, false);
  assert.deepEqual(notReady.missing, ["najiz"]);
  const najiz = notReady.stages.find((s) => s.stage === "najiz")!;
  assert.deepEqual(najiz.versions.map((v) => v.version), [2, 1]);
  assert.equal(najiz.active, null);
  const ready = promptsOverviewOf("sayegh-v2", [...four, row("najiz", 3, "active")], "staff", false);
  assert.equal(ready.ready, true, "intake is not needed");
  assert.equal(ready.stages.find((s) => s.stage === "intake")!.required, false);
  assert.equal(ready.lawyerPathBuilt, false);
  assert.equal(ready.stages[1].label, "الصياغة");
});

test("P3: the overview reads the tool's mode and the lawyers' switch; the table missing is said", async () => {
  const db = fakeDb((q) => {
    if (q.table === "ai_prompts") return { data: [] };
    const key = q.filters.find(([, c]) => c === "key")?.[2];
    if (key === "ai_tools") return { data: { value: { "sayegh-v2": { mode: "staff" } } } };
    if (key === "sayegh_v2_enabled") return { data: { value: false } };
    return {};
  });
  const r = await promptsOverviewWith(db.client as never, "sayegh-v2");
  assert.equal(r.status, 200);
  assert.equal(r.body.toolMode, "staff");
  assert.equal(r.body.lawyerSwitchOn, false);
  assert.equal((await promptsOverviewWith(db.client as never, "legal-drafter")).status, 400);
  const missing = fakeDb((q) => (q.table === "ai_prompts" ? { error: { code: "42P01", message: "x" } } : {}));
  assert.equal((await promptsOverviewWith(missing.client as never, "sayegh-v2")).body.migrationMissing, true);
});

test("P4: the SQL's answers on the screen", () => {
  const v = (checkPromptAdd({ stage: "draft", body: "x" }) as unknown as { value: never }).value;
  assert.equal(promptAddReply(v, null, { code: "42883", message: "x" }).body.code, "migration_missing");
  assert.equal(promptAddReply(v, null, { code: "P0001", message: "invalid_model" }).body.error, PROMPTS_COPY.model);
  assert.equal(promptAddReply(v, [], null).status, 503);
  assert.equal(promptStatusReply("active", null, { code: "P0001", message: "not_found" }).status, 404);
  const ok = promptStatusReply("active", [{ id: ID, tool: "sayegh-v2", stage: "draft", version: 1, status: "active", retired_id: "r" }], null);
  assert.deepEqual(ok.body, { id: ID, version: 1, status: "active", retiredId: "r" });
  assert.equal(ok.audit?.action, "ai_prompt_activated");
  assert.equal(promptStatusReply("retired", [{ id: ID, stage: "draft" }], null).audit?.action, "ai_prompt_retired");
});

test("P5: the routes — settings.write AND super_admin before anything, no-store, no text in a log", () => {
  for (const file of ["app/api/v1/admin/ai-prompts/route.ts", "app/api/v1/admin/ai-prompts/[id]/route.ts"]) {
    const src = read(file);
    const handlers = src.split(/export async function (?=GET|POST|PATCH)/).slice(1);
    assert.ok(handlers.length >= 1, file);
    for (const h of handlers) {
      const gate = h.indexOf('await requireStaff("settings.write")');
      const role = h.indexOf('if (gate.role !== "super_admin")');
      const firstUse = Math.min(...["createServiceClient(", ".rpc(", "request.json("].map((m) => h.indexOf(m)).filter((i) => i > -1));
      assert.ok(gate > -1 && role > gate && role < firstUse, `${file}: the gate and the role check come first`);
    }
    assert.match(src, /"Cache-Control": "private, no-store"/);
    for (const line of src.split("\n").filter((l) => /console\.(log|error|warn)/.test(l))) {
      assert.ok(!/body|raw|checked\.value/.test(line), `${file}: ${line.trim()}`);
    }
  }
  const lib = read("lib/ai/aiPromptsAdmin.ts");
  for (const line of lib.split("\n").filter((l) => /console\.(log|error|warn)/.test(l))) {
    assert.ok(/error\.code\)/.test(line) && !/body|v\.|raw/.test(line.replace(/error\.code/, "")), line.trim());
  }
});

test("P6: the page is the super_admin's in the console map and the nav; it runs nothing (l26: the studio in /ai/draft is the matrix's starter)", () => {
  assert.equal(ADMIN_PAGE_ACTION["/dashboard/admin/sayegh"], "settings.write");
  assert.equal(staffMaySee("super_admin", "settings.write"), true);
  for (const role of ["operations", "auditor", "partner_ops"] as const) assert.equal(staffMaySee(role, "settings.write"), false, role);
  assert.match(read("constants/adminNavItems.ts"), /href: "\/dashboard\/admin\/sayegh"/);
  assert.doesNotMatch(read("app/dashboard/admin/sayegh/page.tsx"), /useAiRun|\.start\(/);
  assert.match(read("lib/ai/l21PointsMatrix.test.ts"), /"sayegh-v2": \{[^}]*starters: \[\["components\/ai\/sayegh\/SayeghV2Studio\.tsx", "ai-modal"\]\]/);
});
