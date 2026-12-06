/**
 * Final review of batch 2026-11-08, items 4 and 6 (owner ٤١٧: the contract
 * tools and the assistant are for lawyers and law firms only).
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/lawyerOnlyScreens.finalReview.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { canSeeLawyerTools, isLawyerOnlyAiHref } from "./lawyerOnlyTools.ts";
import { isRouteAllowedFor } from "../auth/routeAccess.ts";

const src = (rel: string) => readFileSync(join(process.cwd(), "src", rel), "utf8").replace(/\r\n/g, "\n");

test("item 4: the template drawer sends a non-lawyer to a consultation, not to the lawyer-only contract tool", () => {
  const page = src("app/ai/templates/page.tsx");
  // The contract templates point at /ai/contracts — a lawyer-only page.
  assert.ok(isLawyerOnlyAiHref("/ai/contracts?mode=draft&type=services"));
  // The drawer decides by the same rule as LawyerToolLink, and waits for the session.
  assert.match(
    page,
    /\{selected\.redirectTo && isLawyerOnlyAiHref\(selected\.redirectTo\) && !canSeeLawyerTools\(user\.userType\) \? \([\s\S]{0,400}user\.loading \? null : \(\s*<Link href="\/dashboard\/client\/consultation\/new"[\s\S]{0,400}اطلب استشارة/,
  );
  // …and only then falls back to the template's own link (the lawyer, firm, admin, and the non-lawyer page /ai/draft).
  // Owner ١٢٢ (batch l12): /ai/legal-opinion is lawyer-only now, so a client is sent to the consultation instead.
  assert.match(page, /\) : selected\.redirectTo \? \(\s*<Link href=\{selected\.redirectTo\}/);
  assert.ok(!isLawyerOnlyAiHref("/ai/draft"));
  assert.ok(isLawyerOnlyAiHref("/ai/legal-opinion"));
  // The alternative is a page the client and the company may open.
  for (const t of ["individual", "corporate"]) assert.ok(isRouteAllowedFor("/dashboard/client/consultation/new", t), t);
  for (const t of ["lawyer", "firm", "admin"]) assert.ok(canSeeLawyerTools(t), t);
});

// Owner item ١٧ (1 Dec 2026, batch l24) supersedes «the admin stays»: the page
// is gone, so the address redirects every account — the lawyer, the firm and
// the admin to the assistant, everyone else to the quick question.
// l28 Track M item A (owner ٩) changed this pin on purpose: the assistant and
// the quick question are one page, so /ai/consult sends every account to it and
// the page's default mode follows the account (src/app/ai/assistant/_mode.ts).
test("item 6: /ai/consult sends every account to «المستشار القانوني الذكي», which opens the chat for lawyers and firms", () => {
  const page = src("app/ai/consult/page.tsx");
  assert.match(page, /router\.replace\(legacyConsultTarget\(isLoggedIn \? userType : null\)\);/);
  assert.doesNotMatch(page, /GatedToolScreen|BetaReviewGate/, "the gated chat mock is back");
  const routes = src("constants/navigation.deadRoutes.ts");
  assert.match(routes, /export function legacyConsultTarget\(_userType\?: string \| null\): "\/ai\/assistant" \{\s*return "\/ai\/assistant";/);
  for (const t of ["lawyer", "firm", "admin"]) assert.ok(canSeeLawyerTools(t), t);
  for (const t of ["individual", "corporate", "micro", "ngo", "government", "provider", null]) assert.ok(!canSeeLawyerTools(t), String(t));
});
