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
  assert.ok(hrefs.includes("/ai/contract-negotiator"));
  assert.equal(new Set(hrefs).size, hrefs.length, "no duplicate row");
  for (const i of g.items) {
    assert.equal(i.badge, undefined, i.href);
    assert.notEqual(i.icon, "Scales", `${i.href}: no cross-like icon`);
  }
});

test("the group goes in for a real admin in a working view only", () => {
  const base = [{ items: [{ label: "نظرة عامة", labelEn: "Overview", href: "/dashboard/lawyer", icon: "SquaresFour" }] }, { title: "x", items: [] }];
  assert.equal(withAdminAiGroup(base, false, "lawyer"), base);
  assert.equal(withAdminAiGroup(base, true, "admin"), base, "the admin console keeps its own menu");
  assert.equal(withAdminAiGroup(base, true, "individual"), base, "another account type's dashboard keeps its menu");
  const shown = withAdminAiGroup(base, true, "lawyer");
  assert.equal(shown.length, 3);
  assert.equal(shown[1].title, "كل أدوات الذكاء (للإدارة)");
});

test("wiring: hub, sidebar, the screen gate and the /ai notice", () => {
  const hub = src("app/ai/_hub/AiHub.tsx");
  assert.match(hub, /const adminTools = useAdminToolsView\(\)\.showAll;/);
  assert.match(hub, /const shownTools = adminTools\s*\? adminAiOrder\(withSimpleBadge\)\.map\(\(t\) => \(\{ \.\.\.t, badge: undefined, badgeAr: undefined, badgeEn: undefined \}\)\)/);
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
