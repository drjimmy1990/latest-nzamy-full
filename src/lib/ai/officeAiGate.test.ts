/**
 * officeAiGate.test.ts — the user's decision of 2026-12-13, reversing owner
 * ق٢٦-٥ for the AI tools: an office (user_type firm) with no paid office plan
 * («مكتب المحاماة» / «شركة المحاماة») keeps only the tools its free plan lists
 * (the quick answer and the assistant of «المستشار القانوني الذكي», and the
 * library assistant of the library's own grant). Every other professional tool
 * is refused ON THE SERVER, and the screens say why.
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/officeAiGate.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AI_TOOLS } from "./tools.ts";
import { FREE_OFFICE_AI_TOOL_IDS, readOfficeAiGate, toolNeedsOfficePlan } from "./officeAiGate.ts";
import { officePlanRefusalBody } from "../auth/officePlan.ts";
import { getPermissions } from "../../hooks/userPermissions.ts";

const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

test("a free office keeps the quick answer, the assistant and the library assistant; every other office tool needs the plan", () => {
  assert.deepEqual([...FREE_OFFICE_AI_TOOL_IDS].sort(), ["assistant", "library-assistant", "quick-answer"]);
  for (const id of FREE_OFFICE_AI_TOOL_IDS) assert.ok(AI_TOOLS[id]?.roles.includes("firm"), `${id} is a tool an office may run`);
  const gated = Object.values(AI_TOOLS)
    .filter((t) => t.roles.includes("firm") && toolNeedsOfficePlan(t.id, "firm"))
    .map((t) => t.id)
    .sort();
  assert.deepEqual(gated, [
    "analyze-strength",
    "brief-check",
    "canvas-card",
    "case-brief",
    "communicate",
    "contract-drafter",
    "contract-negotiator",
    "contract-review",
    "contracts-pro",
    "due-diligence",
    "echo-fast",
    "echo-job",
    "legal-drafter",
    "legal-opinion-consult",
    "legal-opinion-letter",
    "legal-research",
    "legal-study",
    "najiz-optimizer",
    "sayegh-v2",
    "wargaming",
  ]);
});

test("only the office account is asked: a lawyer (a firm's member included), the admin and every client type never are", () => {
  for (const t of Object.values(AI_TOOLS)) {
    for (const type of ["lawyer", "admin", "individual", "corporate", "micro", "provider", "government", "ngo", ""]) {
      assert.equal(toolNeedsOfficePlan(t.id, type), false, `${t.id}:${type}`);
    }
  }
});

test("the refusal names the office plans and links to the prices", () => {
  const body = officePlanRefusalBody("ai", "firm");
  assert.equal(body.error, "أدوات الذكاء الاصطناعي المهنية متاحة في باقة المكتب («مكتب المحاماة» أو «شركة المحاماة»).");
  assert.equal(body.code, "office_plan_required");
  assert.equal(body.linkHref, "/pricing");
  assert.equal(body.linkLabel, "اطّلع على الباقات");
});

test("the read: the database's own answer for that account (office_features_locked), closed on any doubt", async () => {
  const calls: unknown[] = [];
  const admin = (reply: unknown) => ({ rpc: async (fn: string, args: unknown) => (calls.push([fn, args]), reply) });
  assert.equal(await readOfficeAiGate(admin({ data: true, error: null }) as never, "u-9"), "locked");
  assert.deepEqual(calls[0], ["office_features_locked", { p_user: "u-9" }]);
  assert.equal(await readOfficeAiGate(admin({ data: false, error: null }) as never, "u-9"), "allow");
  assert.equal(await readOfficeAiGate(admin({ data: null, error: { code: "42883" } }) as never, "u-9"), "not_installed");
  assert.equal(await readOfficeAiGate(admin({ data: null, error: { code: "XX000" } }) as never, "u-9"), "unavailable");
  assert.equal(await readOfficeAiGate(admin({ data: "yes", error: null }) as never, "u-9"), "unavailable");
  const throwing = { rpc: async () => { throw new Error("down"); } };
  assert.equal(await readOfficeAiGate(throwing as never, "u-9"), "unavailable");
});

test("both run doors and tool-status ask it, with the service client for the id the route verified", () => {
  for (const p of ["src/app/api/v1/ai/runs/route.ts", "src/app/api/v1/ext/ai/runs/route.ts"]) {
    assert.match(src(p), /officeLocked: \(userId\) => readOfficeAiGate\(admin, userId\)/, p);
  }
  const status = src("src/app/api/v1/ai/tool-status/route.ts");
  assert.match(status, /const officeLocked = \(userId: string\) => readOfficeAiGate\(admin, userId\);/);
  assert.match(status, /toolStatusWith\(supabase, admin, auth\.user\.id, spec, \{ licence, officeLocked \}\)/);
});

test("the three gates of the tool pages show the office notice (the plan and its link) instead of the tool", () => {
  const notice = src("src/components/ai/LicenceRequiredNotice.tsx");
  assert.match(notice, /status\.officePlan\s*\?\s*\{ state: "office_plan", linkHref: status\.officePlan\.linkHref \}/);
  assert.match(notice, /export function OfficePlanAiNotice\(/);
  const layout = src("src/app/ai/layout.tsx");
  assert.match(layout, /licence\.state === "office_plan" \? \(\s*<OfficePlanAiNotice linkHref=\{licence\.linkHref\} \/>/);
  for (const p of ["src/app/ai/draft/page.tsx", "src/app/ai/draft/_BriefReviewTab.tsx"]) {
    assert.match(src(p), /if \(licence\.state === "office_plan"\) return <OfficePlanAiNotice linkHref=\{licence\.linkHref\} \/>;/, p);
  }
});

test("the hub: a paid office (firm-basic = corp, firm-enterprise = enterprise) sees every lawyer AI card; a free office only the advisor", () => {
  const lawyerAi = getPermissions("lawyer", "free").filter((p) => p.startsWith("ai:"));
  assert.ok(lawyerAi.includes("ai:brief-check"));
  for (const tier of ["corp", "enterprise"] as const) {
    const office = getPermissions("firm", tier);
    for (const p of lawyerAi) assert.ok(office.includes(p), `${tier}: ${p}`);
    assert.ok(!office.some((p) => p.startsWith("dashboard:")), `${tier}: AI cards only — the office pages keep their own gate`);
  }
  assert.deepEqual(getPermissions("firm", "free"), ["ai:consult", "ai:quick-answer"]);
  assert.deepEqual(getPermissions("firm", "shield"), ["ai:consult", "ai:quick-answer"]);
});
