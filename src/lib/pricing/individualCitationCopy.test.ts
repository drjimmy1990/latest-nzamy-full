/**
 * individualCitationCopy.test.ts — owner v3 (09 item 3): an individual gets a
 * practical answer with no article texts, so nothing an individual reads may
 * still sell «استشهاد مباشر» or promise «رابط كل نص»: the individuals' plans
 * (pricing page and the plan catalogue), their comparison table, the client
 * dashboard's question box and the assistant page's description.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/pricing/individualCitationCopy.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { INDIVIDUALS_PYRAMID_PLANS } from "./plans.ts";

const AR_PROMISE = /استشهاد|رابط كل نص|بمواد الأنظمة/;
const EN_PROMISE = /citation/i;

const ROOT = join(import.meta.dirname, "../..");
const source = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

test("the individuals' pricing page (plans and comparison, both languages) sells no direct citation", () => {
  // pricing.individuals.ts imports without extensions, so node reads its text (as pricingHonesty.test.ts does).
  const file = source("constants/pricing/pricing.individuals.ts");
  assert.doesNotMatch(file, AR_PROMISE);
  assert.doesNotMatch(file, EN_PROMISE);
});

test("the plan catalogue's individual plans sell no citation", () => {
  for (const [id, plan] of Object.entries(INDIVIDUALS_PYRAMID_PLANS)) {
    for (const line of plan.featuresAr ?? []) assert.doesNotMatch(line, AR_PROMISE, `${id}: ${line}`);
    for (const line of plan.featuresEn ?? []) assert.doesNotMatch(line, EN_PROMISE, `${id}: ${line}`);
  }
});

test("the client dashboard's question box and the assistant page's description promise no link to each text", () => {
  assert.doesNotMatch(source("app/dashboard/client/page.tsx"), /رابط كل نص/);
  assert.doesNotMatch(source("app/ai/assistant/layout.tsx"), /رابط كل نص/);
});

// ── G4 (fix pass) ────────────────────────────────────────────────────────────

test("G4: the AI hub (seen by individuals) no longer promises that the models cite the texts", () => {
  const hub = source("app/ai/_hub/AiHub.tsx");
  assert.doesNotMatch(hub, /تستشهد|يستشهد|and cite them/);
  assert.match(hub, /descAr: "نماذج لغوية متقدمة تعتمد نصوص الأنظمة السعودية مصدراً\."/);
  assert.match(hub, /descEn: "Advanced language models that take Saudi statutory texts as their source\."/);
});

test("G4: the assignee's heading over the summary says the client consented, in the brief's words", () => {
  const ctx = source("lib/services/requestAiContext.ts");
  assert.match(ctx, /export const AI_CONTEXT_HEADING_AR = "ملخص سؤال العميل وإجابته \(أُرفق بموافقة العميل\)";/);
  assert.doesNotMatch(ctx, /أرفقه بموافقته/);
});
