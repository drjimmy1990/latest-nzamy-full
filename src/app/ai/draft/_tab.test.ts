/**
 * l28 Track M item F (owner ٩): «فحص المذكرة» is the second tab of «الصائغ القانوني».
 * /ai/draft has two tabs, «صياغة مذكرة جديدة» (the drafter, unchanged) and «مراجعة
 * وفحص ثغرات مذكرة PDF» (the whole /ai/brief-check body: the brief-check report and
 * the team's memo-review order). ?tab=review opens the second; /ai/brief-check is a
 * 308 to it (proxyRedirects.test.ts). The tool id brief-check is kept everywhere.
 *
 * The page /ai/draft is open to every account, so what made /ai/brief-check the
 * lawyer's and the firm's (owner ٤١٧ / ٤٤٣) and closed to a consultant (Art. 18)
 * now lives in three places: the links (the query names the tab), the tab itself,
 * and the order route on the server.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/ai/draft/_tab.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { BRIEF_REVIEW_HREF, DRAFT_TABS, DRAFT_TAB_LABELS_AR, draftTabFor, draftTabHref } from "./_tab.ts";
import { AI_TOOL_PAGES } from "../../../lib/ai/toolLabels.ts";
import { LAWYER_ONLY_AI_PAGES, canSeeLawyerTools, isLawyerOnlyAiHref, lawyerOnlyAiTool } from "../../../lib/ai/lawyerOnlyTools.ts";
import { CONSULTANT_BLOCKED_PREFIXES, isConsultantBlockedPath } from "../../../lib/auth/practiceKind.ts";
import {
  BRIEF_REVIEW_ROLE_REFUSAL_AR,
  BRIEF_REVIEW_SOURCE_PATH,
  briefReviewOrderAllowed,
} from "../../../lib/services/briefReviewOrder.ts";
import { hubCardsFor, type HubUser } from "../_hub/hubCards.ts";
import { getPermissions } from "../../../hooks/userPermissions.ts";
import type { UserTier, UserType } from "../../../hooks/useUser.ts";
import { LAWYER_QUICK_TOOLS, quickToolsForPracticeKind } from "../../../lib/lawyerQuickTools.ts";
import { LAWYER_AI_TOOLS } from "../../../constants/lawyerAiCatalog.ts";

const SRC = join(process.cwd(), "src");
const read = (rel: string) => readFileSync(join(SRC, rel), "utf8").replace(/\r\n/g, "\n");

test("the two tabs, in the owner's words; only ?tab=review opens the second", () => {
  assert.deepEqual([...DRAFT_TABS], ["draft", "review"]);
  assert.equal(DRAFT_TAB_LABELS_AR.draft, "صياغة مذكرة جديدة");
  assert.equal(DRAFT_TAB_LABELS_AR.review, "مراجعة وفحص ثغرات مذكرة PDF");
  assert.equal(BRIEF_REVIEW_HREF, "/ai/draft?tab=review");
  assert.equal(draftTabFor("review"), "review");
  for (const v of [null, undefined, "", "draft", "Review", "x"]) assert.equal(draftTabFor(v), "draft", String(v));
});

test("switching tabs keeps the rest of the query (?mode=, ?from=, ?use=)", () => {
  assert.equal(draftTabHref("review", ""), "/ai/draft?tab=review");
  assert.equal(draftTabHref("draft", "tab=review"), "/ai/draft");
  assert.equal(draftTabHref("review", "mode=arbitration"), "/ai/draft?mode=arbitration&tab=review");
  assert.equal(draftTabHref("draft", "mode=arbitration&tab=review"), "/ai/draft?mode=arbitration");
  assert.equal(draftTabHref("draft", "?use=free-memo&tab=review"), "/ai/draft?use=free-memo");
});

test("the tool id stays brief-check: its page, the order's sourcePath and the external clients", () => {
  assert.equal(AI_TOOL_PAGES["brief-check"], BRIEF_REVIEW_HREF);
  assert.equal(BRIEF_REVIEW_SOURCE_PATH, BRIEF_REVIEW_HREF, "new orders name the new address; old rows are untouched");
  assert.ok(read("lib/ext/extRuns.ts").includes('new Set(["brief-check"])'));
  assert.ok(readFileSync(join(process.cwd(), "mcp/nezamy-client/src/schemas.ts"), "utf8").includes('"brief-check"'));
});

test("a link to the review tab is a lawyer tool's link and a court tool's link; the drafter's is neither", () => {
  for (const href of [BRIEF_REVIEW_HREF, "/ai/draft?mode=arbitration&tab=review", "/ai/draft/?tab=review", "/ai/draft?tab=review#x"]) {
    assert.equal(lawyerOnlyAiTool(href), "brief-check", href);
    assert.equal(isConsultantBlockedPath(href), true, href);
  }
  for (const href of ["/ai/draft", "/ai/draft?tab=draft", "/ai/draft?mode=review", "/ai/draft?from=transcript", "/ai/draftx?tab=review"]) {
    assert.equal(isLawyerOnlyAiHref(href), false, href);
    assert.equal(isConsultantBlockedPath(href), false, href);
  }
  // The edge reads a pathname only: /ai/draft stays open to every account, and
  // /ai/brief-check (a redirect now) leaves the edge's lawyer map. The Art. 18
  // floor keeps its prefix, so a consultant stays refused even without the redirect.
  assert.equal(Object.prototype.hasOwnProperty.call(LAWYER_ONLY_AI_PAGES, "/ai/brief-check"), false);
  assert.equal(isLawyerOnlyAiHref("/ai/draft"), false);
  assert.ok((CONSULTANT_BLOCKED_PREFIXES as readonly string[]).includes("/ai/brief-check"));
});

const TYPES: UserType[] = ["individual", "corporate", "micro", "lawyer", "firm", "admin", "provider", "government", "ngo"];
const TIERS: UserTier[] = ["free", "shield", "ai", "pro", "max", "corp", "enterprise"];

test("the hub's review card is drawn for exactly the accounts /ai/brief-check's card was", () => {
  // Before: the card was lawyer-only (isLawyerOnlyAiHref("/ai/brief-check")), closed to a
  // consultant (CONSULTANT_BLOCKED_PREFIXES) and asked the plan's ai:brief-check. A
  // provider's plan lists ai:brief-check: he never had the card and must not get it.
  let drawn = 0;
  for (const userType of TYPES) {
    for (const tier of TIERS) {
      for (const practiceKind of [null, "advocate", "consultant"]) {
        for (const adminShowAll of userType === "admin" ? [false, true] : [false]) {
          const user: HubUser = { userType, practiceKind, country: "SA", permissions: getPermissions(userType, tier) };
          const cards = hubCardsFor(user, true, { adminShowAll });
          const has = cards.some((c) => c.href === BRIEF_REVIEW_HREF);
          const before = canSeeLawyerTools(userType) && practiceKind !== "consultant" && (adminShowAll || user.permissions.includes("ai:brief-check"));
          assert.equal(has, before, `${userType}/${tier}/${practiceKind}${adminShowAll ? " (all-tools view)" : ""}`);
          if (has) drawn += 1;
          assert.ok(!cards.some((c) => c.href.startsWith("/ai/brief-check")), "no card to the old address");
        }
      }
    }
  }
  assert.ok(drawn > 10, "not vacuous");
  const row = LAWYER_AI_TOOLS.find((t) => t.permission === "ai:brief-check");
  assert.equal(row?.href, BRIEF_REVIEW_HREF);
  assert.equal(row?.mergedInto, undefined, "its own card: a merge would draw the drafter for the provider's ai:brief-check");
});

test("the quick tools: the review tile opens the tab, and a consultant's list drops it", () => {
  const tile = LAWYER_QUICK_TOOLS.find((t) => t.id === "brief-check");
  assert.equal(tile?.href, BRIEF_REVIEW_HREF);
  assert.ok(quickToolsForPracticeKind(LAWYER_QUICK_TOOLS, "advocate").some((t) => t.id === "brief-check"));
  assert.ok(!quickToolsForPracticeKind(LAWYER_QUICK_TOOLS, "consultant").some((t) => t.id === "brief-check"));
});

test("the order route holds the rule itself: lawyer, firm or admin by profiles.user_type, and never a consultant", () => {
  for (const t of ["lawyer", "firm", "admin"]) assert.equal(briefReviewOrderAllowed(t), true, t);
  for (const t of ["individual", "corporate", "micro", "provider", "government", "ngo", "", null, undefined]) {
    assert.equal(briefReviewOrderAllowed(t), false, String(t));
  }
  assert.match(BRIEF_REVIEW_ROLE_REFUSAL_AR, /[؀-ۿ]/, "Arabic, so the page shows it as it is");
  const route = read("app/api/v1/service-requests/route.ts");
  const at = route.indexOf("intakeCheck.service === BRIEF_REVIEW_SERVICE");
  assert.ok(at > 0, "the route checks a memo review");
  const block = route.slice(at, at + 1200);
  assert.ok(block.includes("briefReviewOrderAllowed("), "the account type");
  assert.match(block, /const (\w+) = await assertCourtPractice\(supabase, user\.id\);\s*if \(\1\) return \1;/, "Art. 18");
  assert.ok(route.indexOf("const actorProfile = ") < at, "after the profile is read");
  assert.ok(at < route.indexOf(".insert("), "before the row is written");
});

test("the page: two tabs from the URL, the drafter kept mounted, the review body behind its own gates", () => {
  assert.equal(existsSync(join(SRC, "app/ai/brief-check")), false, "the old page is gone");
  const page = read("app/ai/draft/page.tsx");
  assert.ok(page.includes('const tab = draftTabFor(searchParams.get("tab"));'));
  assert.ok(page.includes("{DRAFT_TAB_LABELS_AR[t]}"));
  assert.ok(page.includes("router.replace(draftTabHref(next, searchParams.toString()), { scroll: false })"));
  assert.ok(page.includes("<BriefReviewTab />"));
  assert.ok(page.includes('className={tab === "draft" ? undefined : "hidden"}'), "the drafter stays mounted: a wizard or a run in progress is not lost");
  assert.ok(page.includes("onOpenReview={reviewOffered ? () => selectTab(\"review\") : undefined}"));
  // The drafter tab's access is unchanged: no lawyer or consultant gate around it.
  assert.ok(!page.includes("<ConsultantGate"));

  const tab = read("app/ai/draft/_BriefReviewTab.tsx");
  assert.ok(tab.indexOf("<ConsultantGate>") < tab.indexOf("function AIBriefCheckPage"), "inside the consultant lock");
  assert.ok(tab.includes("<LawyerOnlyToolNotice userType={user.userType} />"));
  assert.ok(tab.includes("useLicenceGate(BRIEF_REVIEW_HREF, user.userType,"));
  assert.ok(tab.includes('useToolDraft("brief-check"'));
  assert.ok(tab.includes('ai.start("brief-check"'));
  assert.ok(tab.includes('<AiHistoryList isDark={isDark} tool="brief-check" recent />'));
  // Owner package v3 (memo review): the AI review only — the team order is gone from the tab.
  assert.ok(!tab.includes("buildBriefReviewOrderBody("), "no team order");

  // «مراجعة وتدقيق مذكرة» on the chooser switches tabs, for the same accounts as before.
  const pre = read("components/draft/DraftPreStep.tsx");
  assert.ok(!pre.includes('"/ai/brief-check"'));
  assert.ok(!pre.includes("LawyerToolLink"));
  assert.ok(pre.includes("{onOpenReview && ("));
  assert.ok(pre.includes("onClick={onOpenReview}"));
  assert.ok(page.includes("const reviewOffered = !user.loading && canSeeLawyerTools(user.userType) && user.practiceKind !== \"consultant\" && !simulatesConsultant;"));
});

test("the case brief's next step opens the review tab", () => {
  const studio = read("components/ai/caseBrief/CaseBriefStudio.tsx");
  assert.ok(studio.includes(`href: "${BRIEF_REVIEW_HREF}"`));
});
