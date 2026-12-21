/**
 * pointsBar.test.ts — the bar at the head of the AI screens (owner OWN18-04,
 * owner v10, 19 Dec 2026): the quota left, the points, the cost of this press
 * and «شحن النقاط». Every number is the server's; a failed read is never 0.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/pointsBar.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { barPriceRequest, barShort, parsePointsBarAnswer, pointsBarView, POINTS_BAR_FAILED_AR } from "./pointsBar.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("barPriceRequest: a flat price is asked as the run asks it; a price that depends on the press is not guessed", () => {
  assert.deepEqual(barPriceRequest("library-assistant", new URLSearchParams()), { input: {}, turn: 0 });
  assert.deepEqual(barPriceRequest("simple-contract", new URLSearchParams()), { input: {}, turn: 0 }, "the admin's setting is read by readRunPrice");
  assert.deepEqual(barPriceRequest("legal-drafter", new URLSearchParams("kind=claim")), { input: { kind: "claim" }, turn: 0 });
  assert.equal(barPriceRequest("legal-drafter", new URLSearchParams()), null, "no kind: the price depends on it");
  assert.equal(barPriceRequest("legal-drafter", new URLSearchParams("kind=nonsense")), null);
  assert.equal(barPriceRequest("sayegh-v2", new URLSearchParams("kind=__proto__")), null);
  assert.equal(barPriceRequest("case-brief", new URLSearchParams()), null, "priced by pages");
  assert.equal(barPriceRequest("wargaming", new URLSearchParams()), null, "priced by targets");
});

test("barShort: the server's comparison; never short when nothing is charged, inside the quota or unread", () => {
  assert.equal(barShort({ charged: true, available: 4 }, 5), true);
  assert.equal(barShort({ charged: true, available: 5 }, 5), false);
  assert.equal(barShort({ charged: false, available: null }, 5), false);
  assert.equal(barShort({ charged: true, available: null }, 5), false);
  assert.equal(barShort({ charged: true, available: 0 }, null), false);
  assert.equal(barShort({ charged: true, available: 0, planAllowance: { kind: "question", left: 3, limit: 60 } }, 5), false);
  assert.equal(barShort({ charged: true, available: 0, planAllowance: { kind: "question", left: 0, limit: 60 } }, 5), true);
});

test("parsePointsBarAnswer: the route's answer, or null when the read failed (never a 0)", () => {
  assert.deepEqual(parsePointsBarAnswer({ short: false, charged: true, available: 300, bar: { price: 5, short: false } }), {
    charged: true, available: 300, price: 5, short: false,
  });
  assert.deepEqual(parsePointsBarAnswer({ charged: false, available: null }), { charged: false, available: null, price: null, short: false });
  assert.deepEqual(parsePointsBarAnswer({ charged: true, available: 3, bar: { price: null, short: false } }), { charged: true, available: 3, price: null, short: false });
  for (const body of [null, {}, { short: false }, { charged: true, available: null }, { error: "x" }]) {
    assert.equal(parsePointsBarAnswer(body), null, JSON.stringify(body));
  }
  // a malformed price is dropped, not trusted
  assert.equal(parsePointsBarAnswer({ charged: true, available: 3, bar: { price: -2, short: true } })?.price, null);
});

test("pointsBarView: the four parts, and no price where the run is free", () => {
  const paid = pointsBarView({ charged: true, available: 300, price: 5, short: false }, {});
  assert.equal(paid.state, "ok");
  if (paid.state !== "ok") return;
  assert.equal(paid.quota, null);
  assert.equal(paid.balance, "رصيد النقاط المتاح: ٣٠٠ نقطة");
  assert.equal(paid.cost, "تكلفة هذه العملية: ٥ نقاط");
  assert.equal(paid.topup, true);

  const admin = pointsBarView({ charged: false, available: null, price: null, short: false }, {});
  assert.equal(admin.state, "ok");
  if (admin.state === "ok") {
    assert.equal(admin.cost, "لا تُخصم نقاط لهذه العملية");
    assert.equal(admin.balance, null);
    assert.equal(admin.topup, false);
    assert.doesNotMatch(JSON.stringify(admin), /[٠-٩]+ نق/);
  }

  const credit = pointsBarView({ charged: true, available: 40, price: 500, short: true }, { paidByCredit: true });
  if (credit.state === "ok") {
    assert.equal(credit.cost, "تُحتسب من رصيد باقة المؤسس — لا تُخصم نقاط");
    assert.equal(credit.short, false);
  }

  // the drafter charges once, on the analysis: after it the next press is paid, whatever is left
  const paidWork = pointsBarView({ charged: true, available: 0, price: 200, short: true }, { alreadyPaid: true });
  if (paidWork.state === "ok") {
    assert.equal(paidWork.cost, "مدفوعة ضمن هذا العمل — لا تُخصم نقاط أخرى");
    assert.equal(paidWork.short, false);
    assert.equal(paidWork.balance, "رصيد النقاط المتاح: ٠ نقطة");
  }

  const plan = pointsBarView({ charged: true, available: 0, price: 5, short: false, planAllowance: { kind: "question", left: 47, limit: 60 } }, {});
  if (plan.state === "ok") {
    assert.equal(plan.quota, "المتبقي من باقتك: ٤٧ من ٦٠ سؤالاً");
    assert.equal(plan.cost, "مشمولة ضمن حصتك — ٠ نقطة إضافية");
  }
  const planUsed = pointsBarView({ charged: true, available: 2, price: 5, short: true, planAllowance: { kind: "question", left: 0, limit: 60 } }, {});
  if (planUsed.state === "ok") {
    assert.equal(planUsed.quota, "المتبقي من باقتك: ٠ من ٦٠ سؤالاً");
    assert.equal(planUsed.cost, "انتهت حصتك؛ تكلفة هذه العملية: ٥ نقاط من رصيدك");
    assert.equal(planUsed.short, true);
  }

  const free = pointsBarView({ charged: true, available: 0, price: 5, short: true }, { free: { left: 3, total: 10 } });
  if (free.state === "ok") {
    assert.equal(free.quota, "أسئلتك المجانية المتبقية: ٣ من ١٠");
    assert.equal(free.cost, "مشمولة ضمن أسئلتك المجانية — ٠ نقطة إضافية");
    assert.equal(free.short, false);
  }

  const varies = pointsBarView({ charged: true, available: 9, price: null, short: false }, {});
  if (varies.state === "ok") assert.equal(varies.cost, "تظهر تكلفة العملية بجانب زر التشغيل");

  const hub = pointsBarView({ charged: true, available: 9, price: 5, short: false }, { showCost: false });
  if (hub.state === "ok") assert.equal(hub.cost, null);

  // the head of a wizard: the cost waits for the run button (a founder credit may pay), the rest is said now
  const later = pointsBarView({ charged: true, available: 9, price: 500, short: true }, { showCost: "later" });
  if (later.state === "ok") {
    assert.equal(later.cost, "تظهر تكلفة العملية بجانب زر التشغيل");
    assert.equal(later.short, false);
    assert.equal(later.balance, "رصيد النقاط المتاح: ٩ نقاط");
  }
  const laterAdmin = pointsBarView({ charged: false, available: null, price: null, short: false }, { showCost: "later" });
  if (laterAdmin.state === "ok") assert.equal(laterAdmin.cost, "لا تُخصم نقاط لهذه العملية");

  assert.deepEqual(pointsBarView(null, {}), { state: "failed", text: POINTS_BAR_FAILED_AR });
  assert.equal(POINTS_BAR_FAILED_AR, "تعذّر عرض الرصيد");
});

test("the route sends the bar's price only when asked, from readRunPrice, and never for a free run", () => {
  const route = read("../../app/api/v1/ai/points-standing/route.ts");
  assert.match(route, /searchParams\.get\("bar"\) === "1"/);
  assert.match(route, /readRunPrice\(admin, AI_TOOLS\[tool\], ask\.input, \{ pages: null, turn: ask\.turn \}\)/);
  assert.match(route, /if \(wantBar && points\?\.charged\)/);
  // the answers the old screens read are unchanged
  assert.match(route, /if \(state\.state === "unavailable"\) return NextResponse\.json\(\{ short: false \}, \{ headers: NO_STORE \}\);/);
});

test("the sixth screen: the legal opinion's automatic path carries the bar, no price on a founder credit", () => {
  const panel = read("../../app/ai/legal-opinion/_components/AiOpinionPanel.tsx");
  assert.match(panel, /<AiPointsBar tool=\{AI_OPINION_TOOL\[kind\]\} paidByCredit=\{useCredit\} recheck=\{run\.phase\} \/>/);
});

test("the drafter's step: no second price once the analysis is paid (the bar and the chip beside the price)", () => {
  const step = read("../../components/draft/steps/StepAiDraft.tsx");
  assert.match(step, /<AiPointsBar tool="legal-drafter" [^>]*alreadyPaid=\{edited !== null\}/);
  assert.match(step, /<ToolPointsAvailable tool="legal-drafter" price=\{edited \? null : kindPrice\}/);
});

test("the wizards carry the bar at their head too, one bar at a time, only where the tool may run", () => {
  const draft = read("../../app/ai/draft/page.tsx");
  assert.match(draft, /<AiPointsBar tool="legal-drafter" showCost="later" \/>/);
  assert.equal(draft.split("const drafterRole =").length - 1, 1, "declared once");
  assert.match(draft, /const drafterRole = toolRoleRefusal\(AI_TOOLS\["legal-drafter"\], \{ userType: user\.userType \?\? "", practiceKind: null \}\) === null/);
  // the pre-step and the wizard's header; the AI step has its own bar with the exact price
  assert.match(draft, /<DraftPreStep head=\{guide && <div className="space-y-3">\{guide\}\{headBar\}<\/div>\}/);
  assert.match(draft, /\{s\.step !== "submit" && !TEAM_ORDER_MODES\.includes\(s\.memoType\) && headBar\}/);
  const opinion = read("../../app/ai/legal-opinion/page.tsx");
  assert.match(opinion, /tool="legal-opinion-consult"/);
  assert.match(opinion, /currentStep === "submit" && selectedType === "consult"/);
  const letter = read("../../app/ai/legal-opinion/_components/LetterWorkflow.tsx");
  assert.match(letter, /\{letterUsable === true && letterStep < 4 && <AiPointsBar tool="legal-opinion-letter" showCost="later"/);
  // no price for a tool this account may not run yet
  assert.match(read("../../app/ai/draft/_BriefReviewTab.tsx"), /\{signedIn && access\?\.usable === true && <AiPointsBar tool="brief-check"/);
  assert.match(read("../../app/ai/contracts/page.tsx"), /showCost=\{s\.contractMode !== "review" && draftReserved === false\}/);
});

test("the bar says it is reading the balance while it waits, and keeps the last answer on a re-read", () => {
  const bar = read("../../components/ai/AiPointsBar.tsx");
  assert.match(bar, /جارٍ قراءة رصيدك…/);
  assert.match(bar, /if \(answer === "guest"\) return null;/);
  assert.doesNotMatch(bar, /setAnswer\("loading"\)/, "a re-read never blanks the numbers");
});

test("the bar component: the server's numbers, a retry on a failed read, a refresh after every answer, wraps at 390px", () => {
  const bar = read("../../components/ai/AiPointsBar.tsx");
  assert.match(bar, /\/api\/v1\/ai\/points-standing\?/);
  assert.match(bar, /params\.set\("bar", "1"\)/);
  assert.match(bar, /إعادة المحاولة/);
  assert.match(bar, /شحن النقاط/);
  assert.match(bar, /flex-wrap/);
  assert.match(bar, /\[tool, query, recheck, attempt\]/);
  assert.doesNotMatch(bar, /available - |price \* |< price/, "nothing computed in the browser");
  // an ind-ai subscriber (the server sent his quota) tops up from his wallet, like ToolPointsAvailable
  assert.match(bar, /individual \|\| answer\?\.planAllowance \? PLAN_ALLOWANCE_TOPUP_HREF : "\/pricing"/);
});

test("SIM-1: both simulator paths carry the bar at their head; the simulation's cost waits for its targets", () => {
  const full = read("../../app/ai/wargaming/page.tsx");
  assert.match(full, /\{aiUsable === true && <AiPointsBar tool="wargaming" showCost="later" paidByCredit=\{useCredit\} recheck=\{ai\.phase\} \/>\}/);
  const strength = read("../../app/ai/wargaming/_StrengthPath.tsx");
  assert.match(strength, /<AiPointsBar tool="analyze-strength" recheck=\{ai\.phase\} \/>/);
  const gate = strength.indexOf("<StrengthUsableGate");
  assert.ok(gate > 0 && gate < strength.indexOf("<AiPointsBar"), "only where the tool is open to the account");
});
