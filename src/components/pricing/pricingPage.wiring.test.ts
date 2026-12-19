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
  // review L1: the old «كافة الخدمات / المكتبة القانونية» toggle is the firms' only — it never flashes on «محامون»
  assert.match(hero, /\{audience === "firms" && !libraryLocked && \(/);
  assert.doesNotMatch(hero, /audience === "lawyers" \|\| audience === "firms"/);
  assert.match(page, /offerStrip=\{plansPending \? null : <PricingOfferStrip audience=\{audience\} isAr=\{isAr\} founderOffers=\{founderOffers\} nowMs=\{founderNow\} onFounderLine=\{\(\) => setLawyerSection\("all"\)\} \/>\}/);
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
  assert.match(page, /const memberView\s+= useMemberPlan\(\);/);
  assert.match(page, /const split\s+= splitMemberPlans\(sectionPlans, memberView\.plan\);/);
  assert.match(page, /const cardsOnScreen\s+= \(showAllPlans \? sectionPlans : split\.shown\)\.map\(\(p\) => \(\{ \.\.\.p, \.\.\.memberCardMark\(p\.id, memberView, seatSale\) \}\)\);/);
  assert.match(page, /<PricingCards\s+planList=\{cardsOnScreen\}/);
  // review M1: a section with every card below the plan says so, with «عرض الكل» right there
  assert.match(page, /const coveredLine\s+= showAllPlans \? null : sectionCoveredLineAr\(memberView\.plan, split\.shown, split\.lower\);/);
  assert.ok(at("{coveredLine && (") < at("<PricingCards"));
  assert.ok(at("<MemberPlanBlock") < at("<FounderPlanOfferRow") && at("<FounderPlanOfferRow") < at("<PricingCards"));
  assert.match(page, /lowerCount=\{split\.lower\.length\}/);
  // the fitting top-ups stay one press away on the lawyers' tab (they live in «الشحن بالنقاط»)
  assert.match(page, /onTopups=\{lawyersTab && shownSection !== "points" \? \(\) => setLawyerSection\("points"\) : undefined\}/);
  // /plans: the same block, the same read
  assert.match(plans, /import \{ MemberPlanBlock \} from "@\/components\/pricing\/MemberPlanBlock";/);
  assert.match(plans, /<MemberPlanBlock view=\{memberView\} isAr=\{ar\} \/>/);
  assert.ok(plans.indexOf("<MemberPlanBlock") < plans.indexOf("<Compare"), "first, above the plans");
});

test("no flicker for a member, the server-drawn cards for a guest (review M3; src/app/pricing/_firstPaint)", () => {
  assert.match(page, /const plansPending\s+= sessionPending \|\| memberPending;/);
  assert.match(page, /cycles=\{plansPending \? \[\] : cycles\}/);
  const wrapper = at('{...{ [PRICING_PLANS_ATTR]: "" }}');
  assert.ok(wrapper < at("<PricingCards") && wrapper < at("<FounderPlanOfferRow") && wrapper < at("<FounderPlanSection"));
});

test("file 10 / OWN16-15 / OWN16-28: the founder row and the named seat card on their tabs", () => {
  assert.match(page, /const founderOffers\s+= useFounderPlanOffers\(\);/);
  assert.match(page, /<FounderPlanOfferRow audience=\{audience\} isAr=\{isAr\} offers=\{founderOffers\} nowMs=\{founderNow\} \/>/);
  // review L4: the page re-renders at the sale's end (Riyadh), so the card and the strip line go by themselves
  assert.match(page, /const founderNow\s+= useDeadlineClock\(FOUNDER_PLAN_CAMPAIGN_IDS\.map\(\(id\) => founderSaleEndMs\(founderOffers\?\.\[id\]\?\.endsOn\)\)\);/);
  assert.match(read("FounderPlanOfferRow.tsx"), /!founderPlanCardShown\(offer, nowMs\)/);
  assert.match(read("PricingOfferStrip.tsx"), /founderPlanStripLine\(id, founderOffers \? founderOffers\[id\] : null, nowMs\)/);
  // review L3: the seat card and the bundle cards follow the seats API (the same 503 checkout answers)
  // owner v10, 19 Dec 2026: the same reply says whether this firm is on a running bundle (1,990 a seat)
  assert.match(page, /const \{ sale: seatSale, bundleFirm \} = useLibrarySeats\(isLoggedIn && !userLoading && librarySeatCardShown\(audience\)\);/);
  assert.match(page, /\{librarySeatCardShown\(audience\) && <LibrarySeatsCard audience=\{audience\} isAr=\{isAr\} sale=\{seatSale\} bundleFirm=\{bundleFirm\} \/>\}/);
  assert.ok(at("<PricingCards") < at("<LibrarySeatsCard"), "the seats under the plans");
});

test("review L2 / L3 / L5: a disabled button with its reason, the member's line above it, no request for seats while paused", () => {
  const cards = read("PricingCards.tsx");
  assert.match(cards, /const ask = pausedRequestKind\(plan\.id, !!libraryMode\);/);
  assert.match(cards, /if \(ask === "none"\) \{/);
  assert.match(cards, /requestEntitlement\(\{ \.\.\.planEntitlementRequest\(plan, \{ libraryMode: ask === "library" \}\),/);
  assert.match(cards, /\{comingSoon \|\| plan\.unavailableLabel \? \(/);
  assert.match(cards, /\{comingSoon \? soonText : plan\.unavailableLabel\}/);
  assert.match(cards, /\{plan\.memberNote && \(/);
  const types = read("..", "..", "constants", "pricing", "pricing.types.ts");
  assert.match(types, /memberNote\?: string;/);
  assert.match(types, /unavailableLabel\?: string;/);
  const seats = read("LibrarySeatsCard.tsx");
  assert.match(seats, /sale === "unavailable" \? \(/);
  assert.match(seats, /NOT_YET_AVAILABLE_AR/);
});

test("review L6: /plans refuses before the click what /pricing refuses — a held plan, seats checkout cannot sell yet", () => {
  assert.match(plans, /const seatSale = useLibrarySeatSale\(category === "firm"\);/);
  assert.match(plans, /<Compare key=\{userId \+ category\} category=\{category\} ar=\{ar\} view=\{memberView\} seatSale=\{seatSale\} \/>/);
  assert.match(plans, /const blocked = choice\.option \? memberCardMark\(choice\.option\.itemId, view, seatSale\) : \{\};/);
  assert.match(plans, /\{href && name && \(blocked\.unavailableLabel/);
});
