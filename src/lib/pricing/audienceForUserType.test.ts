import assert from "node:assert/strict";
import test from "node:test";
import { USER_TYPE_TO_AUDIENCE, audienceForUserType, audienceTabsView, extraPlanIdsFor, withExtraPlans } from "./audienceForUserType.ts";

const MAPPED = [
  ["lawyer", "lawyers"],
  ["firm", "firms"],
  ["individual", "individuals"],
  ["corporate", "companies"],
  ["micro", "micro"],
  ["government", "government"],
  ["ngo", "ngo"],
  ["provider", "providers"],
] as const;

test("every account type but admin has its own pricing tab", () => {
  for (const [userType, audience] of MAPPED) {
    assert.equal(audienceForUserType(userType), audience, userType);
  }
  assert.equal(Object.keys(USER_TYPE_TO_AUDIENCE).length, MAPPED.length);
  assert.equal(audienceForUserType("admin"), null);
  assert.equal(audienceForUserType(null), null);
  assert.equal(audienceForUserType(undefined), null);
});

test("while the session resolves, no tab bar is shown — guest or member", () => {
  assert.deepEqual(audienceTabsView({ loading: true, isLoggedIn: false, userType: null }), { kind: "pending" });
  assert.deepEqual(audienceTabsView({ loading: true, isLoggedIn: true, userType: "lawyer" }), { kind: "pending" });
});

test("a guest sees every family", () => {
  assert.deepEqual(audienceTabsView({ loading: false, isLoggedIn: false, userType: null }), { kind: "all" });
});

test("a member is locked to their own family", () => {
  for (const [userType, audience] of MAPPED) {
    assert.deepEqual(
      audienceTabsView({ loading: false, isLoggedIn: true, userType }),
      { kind: "locked", audience },
      userType,
    );
  }
});

test("a signed-in type with no family (admin, or no profile yet) keeps the full bar", () => {
  assert.deepEqual(audienceTabsView({ loading: false, isLoggedIn: true, userType: "admin" }), { kind: "all" });
  assert.deepEqual(audienceTabsView({ loading: false, isLoggedIn: true, userType: null }), { kind: "all" });
});

test("an independent consultant also sees the consultant card; an advocate the lawyers family only", () => {
  assert.deepEqual(extraPlanIdsFor("lawyer", "consultant", false), ["consultant-independent"]);
  assert.deepEqual(extraPlanIdsFor("lawyer", "advocate", false), []);
  // Library mode lists the library plans only.
  assert.deepEqual(extraPlanIdsFor("lawyer", "consultant", true), []);
  // A provider already has the card in its own family; other types never get it.
  for (const userType of ["provider", "firm", "individual", "corporate", "admin", null, undefined] as const) {
    assert.deepEqual(extraPlanIdsFor(userType, "consultant", false), [], String(userType));
  }
});

test("withExtraPlans appends the extra plans once, in source order, keeping the family's own", () => {
  const family = [{ id: "lawyer-pro" }, { id: "topup-100" }];
  const source = [{ id: "provider-free" }, { id: "consultant-independent" }];
  assert.deepEqual(
    withExtraPlans(family, ["consultant-independent"], source).map((p) => p.id),
    ["lawyer-pro", "topup-100", "consultant-independent"],
  );
  assert.equal(withExtraPlans(family, [], source), family, "no extras: the same list");
  // Already in the list, or missing from the source: nothing added.
  assert.deepEqual(
    withExtraPlans([...family, { id: "consultant-independent" }], ["consultant-independent"], source).map((p) => p.id),
    ["lawyer-pro", "topup-100", "consultant-independent"],
  );
  assert.deepEqual(withExtraPlans(family, ["nope"], source).map((p) => p.id), ["lawyer-pro", "topup-100"]);
});

test("l16 A-15: an independent consultant's cards lose «إدارة المكتب» and the bundle; nobody else's change", async () => {
  const { withoutConsultantRefusedPlans, CONSULTANT_REFUSED_PLAN_ID_LIST } = await import("./audienceForUserType.ts");
  const list = [{ id: "lawyer-pro" }, { id: "lawyer-bundle" }, { id: "lib-q1" }, { id: "consultant-independent" }];
  assert.deepEqual(withoutConsultantRefusedPlans(list, true).map((p) => p.id), ["lib-q1", "consultant-independent"]);
  assert.equal(withoutConsultantRefusedPlans(list, false), list);
  const { CONSULTANT_REFUSED_PLAN_IDS } = await import("../payments/checkoutCore.ts");
  assert.deepEqual([...CONSULTANT_REFUSED_PLAN_IDS].sort(), [...CONSULTANT_REFUSED_PLAN_ID_LIST].sort(), "checkout refuses exactly what the cards hide");
  const { readFileSync } = await import("node:fs");
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
  assert.match(read("../../app/pricing/page.tsx"), /withoutConsultantRefusedPlans\(/);
  assert.match(read("../../app/settings/components/tabs/SubscriptionTab.tsx"), /withoutConsultantRefusedPlans\(/);
});

// l26 (owner package 4 Dec 2026, B5 §3): the «محامون» tab had no way to the
// library plans nor to the Article 18 consultant's plan (on «مقدمو الخدمات»).
// Negative control: on d4958a11 none of these exports exist.
test("l26: the lawyers tab links the library plans and the Article 18 consultant's plan, which opens the providers tab", async () => {
  const { LAWYERS_TAB_CONSULTANT_LINK, LAWYERS_TAB_LIBRARY_LINK, lawyersTabLinks } = await import("./audienceForUserType.ts");
  const { pricingAudienceFromParams } = await import("./pricingFounderSurface.ts");
  const { LAWS_CTA_PLANS } = await import("../marketing/libraryCounter.ts");
  assert.equal(LAWYERS_TAB_CONSULTANT_LINK.ar, "المستشار القانوني المستقل (م/١٨)");
  assert.equal(LAWYERS_TAB_CONSULTANT_LINK.href, "/pricing?tab=providers");
  const url = new URL(LAWYERS_TAB_CONSULTANT_LINK.href, "https://example.invalid");
  assert.equal(pricingAudienceFromParams(url.searchParams.get("audience"), url.searchParams.get("tab")), "providers");
  assert.equal(LAWYERS_TAB_LIBRARY_LINK.href, LAWS_CTA_PLANS.href, "the library's own plans page");
  for (const link of [LAWYERS_TAB_LIBRARY_LINK, LAWYERS_TAB_CONSULTANT_LINK]) {
    assert.doesNotMatch(link.ar + link.en, /ر\.س|SAR|[0-9٠-٩]{3,}/, "no typed price");
  }

  // A guest or an admin (the tab bar open) sees both.
  assert.deepEqual(lawyersTabLinks({ kind: "all" }, false), [LAWYERS_TAB_LIBRARY_LINK, LAWYERS_TAB_CONSULTANT_LINK]);
  // A signed-in lawyer is locked to his family: the providers tab would not
  // open (a consultant already has the card there, extraPlanIdsFor).
  assert.deepEqual(lawyersTabLinks({ kind: "locked", audience: "lawyers" }, false), [LAWYERS_TAB_LIBRARY_LINK]);
  assert.deepEqual(lawyersTabLinks({ kind: "pending" }, false), [LAWYERS_TAB_LIBRARY_LINK]);
  // An account whose library is locked sees no library plans (owner item 9).
  assert.deepEqual(lawyersTabLinks({ kind: "all" }, true), [LAWYERS_TAB_CONSULTANT_LINK]);
  assert.deepEqual(lawyersTabLinks({ kind: "locked", audience: "lawyers" }, true), []);

  // The lawyers layout draws them as plain <a>: a full load, because a tab the
  // visitor clicked outranks `?tab=` on a soft navigation (pricing/page.tsx).
  const { readFileSync } = await import("node:fs");
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const cards = read("../../components/pricing/PricingCards.tsx");
  const layout = cards.slice(cards.indexOf("function LawyerCreditsLayout("), cards.indexOf("function LawyerServicesTable("));
  assert.match(layout, /\{links\.map\(\(link\) => \(\s*<a key=\{link\.href\} href=\{link\.href\}/);
  assert.doesNotMatch(layout, /<Link\b/);
  assert.match(cards, /lawyersTabLinks\(audienceTabsView\(\{ loading: sessionLoading, isLoggedIn, userType \}\), libraryLocked\)/);
  assert.match(read("../../app/pricing/page.tsx"), /<PricingCards[\s\S]*?libraryLocked=\{libraryLock\.locked\}[\s\S]*?\/>/);
});
