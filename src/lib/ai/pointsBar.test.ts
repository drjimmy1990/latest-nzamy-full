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
