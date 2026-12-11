/**
 * W-08 follow-up (owner package 12-10; the owner's rule «لا تُباع ميزة «قريباً»»):
 * the four contract rows on /pricing keep their catalog prices, and a row whose
 * tool customers cannot run yet (effective mode not "live") says «قريباً».
 *
 * The mode is the run path's own: platform_settings.ai_tools read by
 * readAiToolsSetting (runCore.ts) and merged with the registry defaults by
 * resolveToolRuntime (aiToolsConfig.ts), served to the page by
 * GET /api/v1/public/ai-tools-live.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/aiToolsLive.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  AI_TOOL_SOON_AR,
  LIVE_GATED_PRICE_ROWS,
  aiToolsLiveFrom,
  aiToolsLiveFromBody,
  pricingRowSoonLabel,
} from "./aiToolsLive.ts";
import { PRICED_AI_TOOL_IDS } from "./toolPointsDisplay.ts";

const src = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const CONTRACT_TOOLS = ["contracts-pro", "contract-drafter", "contract-review", "simple-contract"] as const;

test("live only when the effective mode is \"live\": staff, off, a stored review and a missing entry are not", () => {
  const live = aiToolsLiveFrom(
    {
      "contracts-pro": { mode: "live" },
      "contract-review": { mode: "staff" },
      "contract-drafter": { mode: "review" },
      "legal-drafter": { mode: "off" },
      "simple-contract": { mode: "typo" },
    },
    [...CONTRACT_TOOLS, "legal-drafter", "not-a-tool"],
  );
  assert.deepEqual(live, {
    "contracts-pro": true,
    "contract-drafter": false,
    "contract-review": false,
    "simple-contract": false,
    "legal-drafter": false,
  });
  // A read error (readAiToolsSetting → null) leaves the registry defaults: never live.
  assert.deepEqual(
    aiToolsLiveFrom(null, CONTRACT_TOOLS),
    Object.fromEntries(CONTRACT_TOOLS.map((id) => [id, false])),
  );
});

test("production as read on 11 Dec: none of the four contract tools is live", () => {
  const prod = {
    "contracts-pro": { mode: "staff" },
    "contract-drafter": { mode: "staff" },
    "contract-review": { mode: "staff" },
    "simple-contract": { mode: "off" },
    "contract-negotiator": { mode: "staff" },
  };
  const live = aiToolsLiveFrom(prod, CONTRACT_TOOLS);
  for (const id of CONTRACT_TOOLS) assert.equal(live[id], false, id);
});

test("one row live and one not: «قريباً» only on the row whose tool is not live", () => {
  const live = { "contracts-pro": true, "contract-review": false };
  assert.equal(pricingRowSoonLabel("contracts-pro", live), null, "live: reads as available");
  assert.equal(pricingRowSoonLabel("contract-review", live), AI_TOOL_SOON_AR);
  assert.equal(AI_TOOL_SOON_AR, "قريباً");
  // Missing from the answer: not live.
  assert.equal(pricingRowSoonLabel("contract-drafter", live), AI_TOOL_SOON_AR);
});

test("not known yet (loading, or the read failed): the four contract rows say «قريباً»; other rows are untouched", () => {
  for (const id of CONTRACT_TOOLS) assert.equal(pricingRowSoonLabel(id, null), AI_TOOL_SOON_AR, id);
  // Only the contract rows are gated (the lead's W-08 ruling); the other rows keep today's look.
  for (const id of ["legal-drafter", "brief-check", "assistant"] as const) {
    assert.equal(pricingRowSoonLabel(id, null), null, id);
    assert.equal(pricingRowSoonLabel(id, { [id]: false }), null, id);
  }
  assert.equal(pricingRowSoonLabel(["legal-opinion-consult", "legal-opinion-letter"], null), null);
});

test("the gated rows are the four contract tools on /pricing; the route answers for every priced tool", () => {
  assert.deepEqual([...LIVE_GATED_PRICE_ROWS].sort(), [...CONTRACT_TOOLS].sort());
  for (const id of LIVE_GATED_PRICE_ROWS) assert.ok((PRICED_AI_TOOL_IDS as readonly string[]).includes(id), id);
});

test("the route's answer is read strictly: booleans only, anything else is «not known»", () => {
  assert.deepEqual(aiToolsLiveFromBody({ live: { "contracts-pro": true, "contract-review": false, x: "yes", y: 1 } }), {
    "contracts-pro": true,
    "contract-review": false,
  });
  for (const bad of [null, "x", [], {}, { live: null }, { live: [] }, { live: "all" }]) {
    assert.equal(aiToolsLiveFromBody(bad), null, JSON.stringify(bad));
  }
});

test("the route reads the run path's own setting and merge, and fails closed", () => {
  // Code only: the doc comment may say "live".
  const route = src("../../app/api/v1/public/ai-tools-live/route.ts").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.ok(route.includes('import { readAiToolsSetting } from "@/lib/ai/runCore";'));
  assert.ok(route.includes("aiToolsLiveFrom(setting, PRICED_AI_TOOL_IDS)"));
  assert.ok(route.includes("await readAiToolsSetting(await createServiceClient())"));
  assert.ok(route.includes('export const dynamic = "force-static";'));
  assert.match(route, /export const revalidate = \d+;/);
  assert.match(route, /try \{[\s\S]*readAiToolsSetting[\s\S]*\} catch \{/, "no env at build, or a failed read: null → never live");
  assert.doesNotMatch(route, /defaultMode|"live"|mode ===/, "no second merge with the code defaults");
  const helper = src("./aiToolsLive.ts");
  assert.ok(helper.includes("resolveToolRuntime(AI_TOOLS[id], setting).mode === \"live\""));
  assert.doesNotMatch(helper, /^import .*(runCore|supabase|server-only)/m, "the client imports this file: no server module");
});

test("the price list asks once and labels the row; the number stays", () => {
  const hook = src("../../components/pricing/useAiToolsLive.ts");
  assert.match(hook, /^\s*["']use client["']/m);
  assert.ok(hook.includes('fetch("/api/v1/public/ai-tools-live")'));
  assert.ok(hook.includes("aiToolsLiveFromBody("));
  const cards = src("../../components/pricing/PricingCards.tsx");
  const table = cards.slice(cards.indexOf("function LawyerServicesTable"), cards.indexOf("function DefaultLayout"));
  assert.ok(table.includes("const live = useAiToolsLive();"));
  assert.ok(table.includes("const soon = aiTool && pricingRowSoonLabel(aiTool, live);"));
  assert.ok(table.includes('const note = [soon, item.note, aiTool && aiToolPriceUnit(aiTool, "ar")].filter(Boolean).join(" · ");'));
  // The cell still prints the registry's charge (the owner asked for the catalog prices).
  assert.ok(table.includes('{aiTool ? aiToolPointsLabel(aiTool, "ar") : "—"}'));
});
