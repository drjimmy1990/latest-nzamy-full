/**
 * l28 Track M item D (owner ٩): «مفاوض العقود» is deleted. Its address is a 308
 * to the review of «محترف العقود» (/ai/contracts?mode=review), whose clauses now
 * carry the three negotiation stances and a fallback (contractReview.test.ts).
 *
 * The page reads `?mode=review` only: `?mode=draft` (the templates' links) opens
 * nothing, because the draft is reserved for some consultants and its own button
 * decides that. The wizard keeps its state for the tab (useSessionState), put
 * back once the signed-in user is known, so the address is applied after that
 * — and a review already under way keeps its step.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/contracts/_mode.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { CONTRACT_REVIEW_HREF, contractsModeFor } from "./_mode.ts";
import { AI_TOOL_PAGES } from "../../../lib/ai/toolLabels.ts";

const AI = join(process.cwd(), "src", "app", "ai");
const read = (rel: string) => readFileSync(join(AI, rel), "utf8").replace(/\r\n/g, "\n");

test("the review's address, and only `review` is read", () => {
  assert.equal(CONTRACT_REVIEW_HREF, "/ai/contracts?mode=review");
  assert.equal(contractsModeFor("review"), "review");
  for (const v of [null, undefined, "", "draft", "REVIEW", " review", "negotiate"]) {
    assert.equal(contractsModeFor(v), null, String(v));
  }
});

test("both review ids open the review itself, with no redirect hop", () => {
  assert.equal(AI_TOOL_PAGES["contract-review"], CONTRACT_REVIEW_HREF);
  assert.equal(AI_TOOL_PAGES["contract-negotiator"], CONTRACT_REVIEW_HREF);
  assert.equal(AI_TOOL_PAGES["contracts-pro"], "/ai/contracts", "the draft keeps the bare page");
});

test("the page applies ?mode=review once the kept wizard state is back, and keeps a review under way", () => {
  const page = read("contracts/page.tsx");
  assert.ok(page.includes('import { contractsModeFor } from "./_mode";'));
  assert.ok(page.includes('const urlMode = contractsModeFor(searchParams.get("mode"));'));
  assert.ok(page.includes("if (!user.loading) setKeptStateBack(true);"), "waits for the user, as useSessionState does");
  assert.ok(page.includes('if (urlMode !== "review" || before === "review" || s.contractMode === "review") return;'));
  assert.ok(page.includes('s.setContractMode("review");\n    s.setStep("r_identity");'));
  const state = page.indexOf("const s = useContractsState(");
  const applied = page.indexOf("const urlMode = contractsModeFor(");
  assert.ok(state > 0 && applied > state, "declared after the wizard state, so its effect runs after the restore");
  assert.ok(page.includes("<Suspense>"), "useSearchParams stays inside a Suspense boundary");
});

test("the negotiator's page is gone", () => {
  assert.equal(existsSync(join(AI, "contract-negotiator")), false);
});
