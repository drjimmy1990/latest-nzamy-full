/**
 * Release 30, track F (owner v9, 16 Dec 2026) — /pricing and /plans wiring,
 * read as source (the pages import the app, so node cannot load them):
 *
 *   - OWN15-06: on «محامون» the gold strip, then the ONE switch, then the
 *     three sections — every card of a section drawn in the switch's cycle;
 *   - OWN16-12: «باقتك الحالية» first, lower plans behind «عرض الكل», the
 *     same block on /plans;
 *   - file 10: the client / company founder card row; OWN16-15/28: the named
 *     seat card; no flicker of another family's plans while the session loads.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/pricing/pricingPage.wiring.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const read = (...p: string[]) => strip(readFileSync(join(import.meta.dirname, ...p), "utf8")).replace(/\r\n/g, "\n");

const page = read("..", "..", "app", "pricing", "page.tsx");
const plans = read("..", "..", "app", "plans", "page.tsx");
const hero = read("PricingHero.tsx");
const at = (needle: string | RegExp, src = page) => {
  const i = typeof needle === "string" ? src.indexOf(needle) : src.search(needle);
  assert.ok(i >= 0, `missing: ${needle}`);
  return i;
};

test("OWN15-06: strip above the switch, sections under it (PricingHero), the lawyers' library toggle gone", () => {
  assert.ok(at("{offerStrip}", hero) < at("showBillingToggle && (", hero), "strip right above the switch");
  assert.ok(at("showBillingToggle && (", hero) < at("{sections}", hero), "sections under the switch");
  assert.match(hero, /\(audience === "lawyers" \|\| audience === "firms"\) && !libraryLocked && !sections && \(/);
  assert.match(page, /offerStrip=\{plansPending \? null : <PricingOfferStrip audience=\{audience\} isAr=\{isAr\} founderOffers=\{founderOffers\} onFounderLine=\{\(\) => setLawyerSection\("all"\)\} \/>\}/);
  // the founder card (#founder-plan) is hidden in «المكتبة القانونية»: its strip line opens «كل الخدمات» first
  assert.match(read("PricingOfferStrip.tsx"), /onClick=\{line\.key === "founder" \? onFounderLine : undefined\}/);
  assert.match(page, /sections=\{lawyersTab && !plansPending \? \(\s*<LawyerSectionTabs/);
});

test("OWN15-06: the lawyers' cards are the section's, in the switch's cycle; the switch keeps the lawyer's cycles", () => {
  assert.match(page, /const cycles\s+= lawyersTab \? lawyerSwitchCycles\(lawyerFamily, !libraryLock\.locked\) : offeredCycles\(audience, cardPlanList\);/);
  assert.match(page, /const sectionPlans\s+= lawyersTab\s+\? lawyerSectionPlans\(shownSection, shownBilling, lawyerFamily, lawyerLibrary\)\s+: cardPlanList;/);
  assert.match(page, /const libraryMode = !libraryLock\.locked && \(audience === "lawyers" \? lawyerSection === "library" : libraryModeState && audience === "firms"\);/);
  // the consultant keeps his refusals and his own card in the section's family
  assert.match(page, /const lawyerFamily\s+= lawyersTab\s+\? withoutConsultantRefusedPlans\(/);
  assert.match(page, /hiddenByCycleNote\(/, "a card the cycle hides is named");
});

test("OWN16-12: «باقتك الحالية» before every card; lower plans only with «عرض الكل»", () => {
  assert.match(page, /const memberRead\s+= useMemberPlan\(\);/);
  assert.match(page, /const split\s+= splitMemberPlans\(sectionPlans, memberRead\);/);
  assert.match(page, /const cardsOnScreen\s+= showAllPlans \? sectionPlans : split\.shown;/);
  assert.match(page, /<PricingCards\s+planList=\{cardsOnScreen\}/);
  assert.ok(at("<MemberPlanBlock") < at("<FounderPlanOfferRow") && at("<FounderPlanOfferRow") < at("<PricingCards"));
  assert.match(page, /lowerCount=\{split\.lower\.length\}/);
  // the fitting top-ups stay one press away on the lawyers' tab (they live in «الشحن بالنقاط»)
  assert.match(page, /onTopups=\{lawyersTab && shownSection !== "points" \? \(\) => setLawyerSection\("points"\) : undefined\}/);
  // /plans: the same block, the same read
  assert.match(plans, /import \{ MemberPlanBlock \} from "@\/components\/pricing\/MemberPlanBlock";/);
  assert.match(plans, /<MemberPlanBlock read=\{memberRead\} isAr=\{ar\} \/>/);
  assert.ok(plans.indexOf("<MemberPlanBlock") < plans.indexOf("<Compare"), "first, above the plans");
});

test("no flicker: while the session (and a member's plan) resolves, the plan area keeps its space unseen", () => {
  assert.match(page, /const plansPending\s+= tabsView\.kind === "pending" \|\| \(isLoggedIn && memberRead\.kind === "loading"\);/);
  assert.match(page, /<div className=\{plansPending \? "invisible" : undefined\} aria-busy=\{plansPending\}>/);
  assert.match(page, /cycles=\{plansPending \? \[\] : cycles\}/);
  const wrapper = page.indexOf('<div className={plansPending ? "invisible" : undefined}');
  assert.ok(wrapper < at("<PricingCards") && wrapper < at("<FounderPlanOfferRow") && wrapper < at("<FounderPlanSection"));
});

test("file 10 / OWN16-15 / OWN16-28: the founder row and the named seat card on their tabs", () => {
  assert.match(page, /const founderOffers\s+= useFounderPlanOffers\(\);/);
  assert.match(page, /<FounderPlanOfferRow audience=\{audience\} isAr=\{isAr\} offers=\{founderOffers\} \/>/);
  assert.match(page, /\{librarySeatCardShown\(audience\) && <LibrarySeatsCard audience=\{audience\} isAr=\{isAr\} \/>\}/);
  assert.ok(at("<PricingCards") < at("<LibrarySeatsCard"), "the seats under the plans");
});
