/**
 * N2 (owner F02 §5 #63, batch l12): the admin sees every AI tool open, the
 * drafter then محترف العقود first, untagged — display only. A switched-off tool
 * still refuses his run before any charge; only «staff» or «live» spends cost.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/adminAiTools.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { adminAiOrder, adminAiSidebarGroup, adminToolsShown, withAdminAiGroup, ADMIN_AI_FIRST } from "./adminAiTools.ts";
import { toolAvailability, toolAccessFor } from "./aiToolsConfig.ts";
import { AI_TOOLS } from "./tools.ts";
import { LAWYER_AI_TOOLS } from "../../constants/lawyerAiCatalog.ts";
import { allowedHubTools, hubCardsFor, LEGACY_AI_TOOLS } from "../../app/ai/_hub/hubCards.ts";
import { getPermissions } from "../../hooks/userPermissions.ts";
import { CONSULTANT_BLOCKED_PREFIXES, isConsultantBlockedPath } from "../auth/practiceKind.ts";

const src = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");

test("owner ١٥٦ (أ): the admin runs every tool, «off» included, exempt from the charge; «off»/«staff» still refuse everyone else", () => {
  assert.equal(toolAvailability("off", true), "ok");
  assert.equal(toolAvailability("staff", true), "ok");
  assert.equal(toolAvailability("live", true), "ok");
  assert.equal(toolAvailability("off", false), "tool_off");
  assert.equal(toolAvailability("staff", false), "tool_off");
  assert.equal(toolAccessFor(AI_TOOLS["legal-drafter"], { userType: "admin", practiceKind: null }, { mode: "off" }), "ok");
  assert.equal(toolAccessFor(AI_TOOLS["legal-drafter"], { userType: "lawyer", practiceKind: "advocate" }, { mode: "off" }), "tool_off");
  // One rule for the run path and tool-status (R5); the refusal still comes before any charge.
  // l21 (staging/sayegh-v2): the one exception is a sayegh-v2 credit run while sayegh_v2_enabled
  // (staffCreditRun, pinned in runCoreSayeghV2.test.ts); every other non-admin is still refused here.
  assert.match(src("lib/ai/runCore.ts"), /if \(toolAvailability\(runtime\.mode, isAdmin\) === "tool_off" && !staffCreditRun\) \{\n?\r?\n?\s*return \{ status: 423/);
  // l23 (owner س١٢): behind SAYEGH_V2_LAWYER_PATH_BUILT (false in this build, sayeghV2Gate.test.ts G2).
  assert.match(src("lib/ai/runCore.ts"), /const staffCreditRun =\s*SAYEGH_V2_LAWYER_PATH_BUILT &&\s*spec\.id === SAYEGH_V2_TOOL && runtime\.mode === "staff" && !isAdmin && req\.useCredit === true && \(await readSayeghV2Enabled\(admin\)\) &&/);
  // The admin is never debited: ai_start_run gets p_exempt for him.
  assert.match(src("lib/ai/runCore.ts"), /p_exempt: isAdmin,/);
});

test("the admin display: a real admin, not previewing a role's limits, in the lawyer or firm workspace", () => {
  assert.equal(adminToolsShown(true, true, "lawyer"), true);
  assert.equal(adminToolsShown(true, true, "firm"), true);
  assert.equal(adminToolsShown(true, false, "lawyer"), false, "«محاكاة القيود»: he sees what the role sees");
  assert.equal(adminToolsShown(false, true, "lawyer"), false);
  for (const v of ["individual", "corporate", "admin", null, undefined]) assert.equal(adminToolsShown(true, true, v), false, String(v));
  const hook = src("hooks/useAdminToolsView.ts");
  assert.match(hook, /const bypass = isRealAdmin && adminBypassesUiGates\(userType, adminSim\);/);
  assert.match(hook, /adminSimulatesConsultant\(userType, adminSim, drawnView\)/);
  const gate = src("components/ai/ConsultantReservedGate.tsx");
  assert.match(gate, /if \(simulatesConsultant\) return <ReservedLock \/>;/);
  assert.match(gate, /if \(simulatesConsultant\) return true;/);
});

test("the order: the drafter, then محترف العقود, then the rest as listed (stable)", () => {
  assert.deepEqual([...ADMIN_AI_FIRST], ["/ai/draft", "/ai/contracts"]);
  const ordered = adminAiOrder([{ href: "/ai/x" }, { href: "/ai/contracts" }, { href: "/ai/y" }, { href: "/ai/draft" }]);
  assert.deepEqual(ordered.map((t) => t.href), ["/ai/draft", "/ai/contracts", "/ai/x", "/ai/y"]);
});

test("the admin's AI group: every catalog tool and the negotiator, his order, no badge", () => {
  const g = adminAiSidebarGroup();
  const hrefs = g.items.map((i) => i.href);
  assert.deepEqual(hrefs.slice(0, 2), ["/ai/draft", "/ai/contracts"]);
  for (const t of LAWYER_AI_TOOLS) assert.ok(hrefs.includes(t.href), t.href);
  // l28 item D (owner ٩): «مفاوض العقود» is deleted (308 to /ai/contracts?mode=review).
  assert.ok(!hrefs.some((h) => h.startsWith("/ai/contract-negotiator")));
  assert.equal(new Set(hrefs).size, hrefs.length, "no duplicate row");
  for (const i of g.items) {
    assert.equal(i.badge, undefined, i.href);
    assert.notEqual(i.icon, "Scales", `${i.href}: no cross-like icon`);
  }
});

test("the group goes in for a real admin in a working view only", () => {
  const base = [{ items: [{ label: "لوحة التحكم", labelEn: "Dashboard", href: "/dashboard/lawyer", icon: "SquaresFour" }] }, { title: "x", items: [] }];
  assert.equal(withAdminAiGroup(base, false, "lawyer"), base);
  assert.equal(withAdminAiGroup(base, true, "admin"), base, "the admin console keeps its own menu");
  assert.equal(withAdminAiGroup(base, true, "individual"), base, "another account type's dashboard keeps its menu");
  const shown = withAdminAiGroup(base, true, "lawyer");
  assert.equal(shown.length, 3);
  assert.equal(shown[1].title, "كل أدوات الذكاء (للإدارة)");
});

test("wiring: hub, sidebar, the screen gate and the /ai notice", () => {
  const hub = src("app/ai/_hub/AiHub.tsx");
  assert.match(hub, /const \{ showAll: adminTools, simulatesConsultant \} = useAdminToolsView\(\);/);
  // l26 (owner, 4 Dec 2026): the all-tools view goes through hubCardsFor, dead cards out (reverses l24).
  // l28 D removed negotiatorLive with the negotiator's card; l28 fix round 1 (M6) brings it
  // back, as the review card's rule for an account without ai:contracts (the base line again).
  assert.match(hub, /const shownTools = hubCardsFor\(hubUser, simpleContractLive, \{ adminShowAll: adminTools, negotiatorLive \}\);/);
  const cards = src("app/ai/_hub/hubCards.ts");
  assert.match(cards, /return adminAiOrder\(withoutDeadHubCards\(cards, "admin"\)\)\.map\(\(t\) => \(\{ \.\.\.t, badge: undefined, badgeAr: undefined, badgeEn: undefined \}\)\);/);
  assert.match(src("components/dashboard/SharedSidebar.tsx"), /const groups = withAdminAiGroup\(lockedGroups, isRealAdmin && adminBypassesUiGates\(sessionUserType, adminSim\), userType\);/);
  const hook = src("hooks/useToolUsable.ts");
  assert.match(hook, /const admin = useAdminToolsView\(\)\.showAll;/);
  assert.match(hook, /return admin \? true : usable;/);
  // Owner ١٥٦ (أ): the notice says the tools really run for him, free of points, at a real provider cost.
  const notice = src("components/ai/AdminToolsNotice.tsx");
  assert.match(notice, /أدوات الذكاء كلها تعمل لك فعلاً، حتى المتوقفة للمستخدمين/);
  assert.match(notice, /تكلفة حقيقية لدى مزوّد الذكاء/);
  assert.doesNotMatch(notice, /الأداة المتوقفة لا تعمل/);
});

test("l26: the admin's «مستشار (م ١٨)» preview is drawn the /ai hub of a real consultant — no pleading card", () => {
  // l28 item C (owner ٩): /ai/analyze-strength has no card of its own (a path of /ai/wargaming).
  // l28 item F (owner ٩): the brief check's card opens the review tab of /ai/draft, a court
  // tool's link by CONSULTANT_BLOCKED_TABS (the page /ai/draft itself stays a consultant's).
  const PLEADING = ["/ai/draft?tab=review", "/ai/wargaming", "/ai/najiz-optimizer"];
  for (const href of PLEADING) assert.ok(isConsultantBlockedPath(href), href);
  assert.ok(!CONSULTANT_BLOCKED_PREFIXES.includes("/ai/draft" as never), "the drafter's page is not a court page");
  const admin = { userType: "admin", practiceKind: "advocate", country: "SA", permissions: getPermissions("admin", "max") };
  const consultant = { userType: "lawyer", practiceKind: "consultant", country: "SA", permissions: getPermissions("lawyer", "max") };
  const hrefs = (u: typeof admin) => hubCardsFor(u, true).map((c) => c.href);
  // Not vacuous: the four are live cards for the admin out of the preview (and for an advocate).
  for (const href of PLEADING) {
    assert.ok(hrefs(admin).includes(href), `${href} is not drawn for the admin at all`);
    assert.ok(hrefs({ ...consultant, practiceKind: "advocate" }).includes(href), `${href} is not drawn for an advocate`);
  }
  // The preview, as AiHub passes it: the admin with practiceKind "consultant".
  const preview = hrefs({ ...admin, practiceKind: "consultant" });
  const real = hrefs(consultant);
  for (const href of PLEADING) {
    assert.ok(!real.includes(href), `${href}: a real consultant`);
    assert.ok(!preview.includes(href), `${href}: the admin's consultant preview`);
  }
  const hub = src("app/ai/_hub/AiHub.tsx");
  assert.match(hub, /const hubUser = simulatesConsultant \? \{ \.\.\.user, practiceKind: "consultant" as const \} : user;/);
  assert.match(hub, /const allowedTools = allowedHubTools\(hubUser\);/);
});

test("l26 م/١٨: the independent consultant's /ai/analyze card is the client's — /ai/analyze draws him the client analyzer", () => {
  const advocate = { userType: "lawyer", practiceKind: "advocate", country: "SA", permissions: getPermissions("lawyer", "max") };
  const consultant = { ...advocate, practiceKind: "consultant" };
  const admin = { userType: "admin", practiceKind: null, country: "SA", permissions: getPermissions("admin", "max") };
  const analyzeCard = (u: Parameters<typeof allowedHubTools>[0]) => allowedHubTools(u).find((c) => c.href === "/ai/analyze");
  const clientCard = LEGACY_AI_TOOLS.find((t) => t.id === "ai:analyze")!;
  const lawyerTitle = LAWYER_AI_TOOLS.find((t) => t.permission === "ai:analyze")!.titleAr;
  assert.notEqual(clientCard.titleAr, lawyerTitle, "two different cards");

  // An advocate keeps the lawyer card (the case-brief studio), as does the admin out of the preview.
  for (const u of [advocate, admin]) {
    const card = analyzeCard(u);
    assert.ok(card, `${u.userType}: the analyzer is offered`);
    assert.equal(card.titleAr, lawyerTitle, u.userType);
  }
  // The independent consultant, and the admin's preview of him (AiHub passes practiceKind "consultant"):
  // the client's card, the same title and description.
  for (const [who, u] of [["real", consultant], ["preview", { ...admin, practiceKind: "consultant" }]] as const) {
    assert.deepEqual(analyzeCard(u), clientCard, who);
    assert.ok(!hubCardsFor(u, true).some((c) => c.titleAr === lawyerTitle), `${who}: no lawyer analyzer card on the hub`);
  }
  // A consultant who is an active firm member is not the independent one: /ai/analyze gives him
  // the studio (isIndependentConsultantSession), so the hub keeps the lawyer card for him.
  assert.equal(analyzeCard({ ...consultant, firmMembership: { firmId: "firm-1", role: "lawyer" } })?.titleAr, lawyerTitle);
  // Same rule as the page.
  const hubSrc = src("app/ai/_hub/hubCards.ts");
  assert.match(hubSrc, /isIndependentConsultantSession\(user\.userType, user\.practiceKind, !!user\.firmMembership\)/);
});
