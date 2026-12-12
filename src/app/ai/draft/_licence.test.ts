/**
 * _licence.test.ts — owner package v3 (11 Dec 2026), §8 row 5: «الصائغ يطلب
 * التوثيق بعد ٣ خطوات، والعقود والرأي يطلبونه أول ما تفتح».
 *
 * The drafter tab now asks tool-status for legal-drafter when it opens, for a
 * lawyer or a firm, and an unverified one reads the same «وثّق رخصتك» notice as
 * /ai/contracts and /ai/legal-opinion instead of the wizard. Unchanged:
 *   - every other account (a client, a company…) keeps the drafter: the gate is
 *     lawyer/firm only and /ai/draft is still not a lawyer-only page;
 *   - the review tab keeps its own gates (brief-check is a licence tool too
 *     since owner package v3, memo review: its LawyerReviewGate asks for it);
 *   - the team-order modes (?mode=arbitration|notary|report|minutes) never run
 *     legal-drafter, so they are not gated.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/draft/_licence.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DRAFTER_LICENCE_TOOL, TEAM_ORDER_MODES, drafterLicenceTool } from "./_licence.ts";
import { lawyerOnlyAiTool } from "../../../lib/ai/lawyerOnlyTools.ts";
import { AI_TOOLS } from "../../../lib/ai/tools.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("§8.5: the drafter's licence tool is legal-drafter, a licence tool, except in the team-order modes", () => {
  assert.equal(DRAFTER_LICENCE_TOOL, "legal-drafter");
  assert.equal(AI_TOOLS["legal-drafter"].licenceRequired, true);
  for (const mode of [null, undefined, "", "reply", "anything"]) assert.equal(drafterLicenceTool(mode), "legal-drafter", String(mode));
  assert.deepEqual([...TEAM_ORDER_MODES], ["arbitration", "notary", "report", "minutes"]);
  for (const mode of TEAM_ORDER_MODES) assert.equal(drafterLicenceTool(mode), null, mode);
});

test("§8.5: /ai/draft stays open to every account (not a lawyer-only page)", () => {
  assert.equal(lawyerOnlyAiTool("/ai/draft"), null);
  assert.equal(lawyerOnlyAiTool("/ai/draft?mode=reply"), null);
});

test("§8.5: the drafter tab is wrapped in the licence gate when the page opens", () => {
  const page = read("./page.tsx");
  assert.match(page, /<DrafterLicenceGate>\s*<AIDrafter onOpenReview=\{reviewOffered \? \(\) => selectTab\("review"\) : undefined\} \/>\s*<\/DrafterLicenceGate>/);
  assert.match(page, /const licence = useToolLicenceGate\(drafterLicenceTool\(searchParams\.get\("mode"\)\), user\.userType, !user\.loading && user\.isLoggedIn\);/);
  // While the account loads, nothing: drawing the drafter first and swapping it for the notice
  // (or AILoading) a moment later would mount it twice and flash the wizard to an unverified lawyer.
  assert.match(page, /\);\n(?:\s*\/\/.*\n)*\s+if \(user\.loading\) return <AILoading \/>;\n\s+if \(licence\.state === "required"\)/);
  assert.match(page, /if \(licence\.state === "required"\) return <LicenceRequiredNotice verifyHref=\{licence\.verifyHref\} userType=\{user\.userType\} \/>;/);
  assert.match(page, /if \(licence\.state === "unknown"\) return <AILoading \/>;/);
});

test("§8.5: one gate — the page gate and the drafter gate share the lawyer/firm rule and the tool-status read", () => {
  const notice = read("../../../components/ai/LicenceRequiredNotice.tsx");
  assert.match(notice, /export function useToolLicenceGate\(toolId: string \| null, userType: string \| null \| undefined, enabled: boolean\): LicenceGate \{\n\s+const tool = enabled && \(userType === "lawyer" \|\| userType === "firm"\) \? toolId : null;/);
  assert.match(notice, /export function useLicenceGate\(pathname: string, userType: string \| null \| undefined, enabled: boolean\): LicenceGate \{\n\s+return useToolLicenceGate\(lawyerOnlyAiTool\(pathname\), userType, enabled\);\n\}/);
  assert.match(notice, /void readToolStatus\(tool\)\.then/);
});
