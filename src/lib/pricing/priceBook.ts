/**
 * priceBook.ts — the one server price book (owner's pricing doc, 25 Oct 2026,
 * §2 rule 4: «وحدة مرجع السعر — Single PriceBook»).
 *
 * Every plan, library pass, top-up and membership sold online lives here, once, in SAR,
 * BEFORE VAT (§2 rule 5, answer ٢٥٨: every price on the platform is
 * VAT-exclusive; 15 % is added at checkout and on the receipt). Everything
 * else derives from it:
 *   - src/lib/payments/catalog.ts — what checkout charges (halalas);
 *   - src/lib/pricing/cardPrice.ts — what a /pricing card shows;
 *   - src/lib/pricing/plans.ts, /laws/subscribe, the /laws paywall, /pro and
 *     the admin pricing screen;
 *   - the subscription_plans seed (catalog.test.ts holds it to the book).
 *
 * B2C per-service estimates (ai-consult, video-full, …) are NOT here: their
 * truth is the admin_pricing_catalog table, read through /api/client-pricing
 * (docs/plans/2026-10-26-P1-price-book-design.md §1).
 *
 * Retire, never delete: an entry (or one cycle of it) that is no longer sold
 * is marked `retired`. Checkout refuses it; fulfilment, receipts, refunds,
 * admin views and the renewal lookup still resolve it, because orders and
 * subscriptions keep pointing at its id.
 *
 * Launch prices (`launchPrices`, owner ٣٠٣ of 30 Oct 2026 — it replaces ١٧٩
 * here): only an entry the revised pricing doc of 26 Oct gives a launch price
 * has one. While its campaign runs (LAUNCH_CAMPAIGNS, Riyadh days, both ends
 * included) checkout charges it and the card shows the listed price struck
 * through beside it; after the last day both go back to the listed price on
 * their own. The day is always the SERVER's (activeLaunchPrice is called with
 * the request's clock, never the browser's — the SSR cached-date trap).
 *
 * Pure: relative imports only, so `node --test` loads it directly.
 */

import { riyadhDay } from "./campaigns.ts";
import { LIBRARY_ELIGIBLE_USER_TYPES } from "../library/libraryPurchaseEligibility.ts";
import { LAWS_OFFER_ITEM_ID, type LawsOfferPaidStage } from "../campaigns/lawsOfferStage.ts";

/** A subscription cycle: 1, 3, 6 or 12 calendar months. */
export type Cycle = "monthly" | "quarterly" | "semiannual" | "yearly";
/** What an order is billed as: a cycle, or one payment. */
export type Billing = Cycle | "once";

export const CYCLES: readonly Cycle[] = Object.freeze(["monthly", "quarterly", "semiannual", "yearly"] as const);
export const BILLINGS: readonly Billing[] = Object.freeze([...CYCLES, "once"] as Billing[]);

export const CYCLE_MONTHS: Readonly<Record<Cycle, number>> = Object.freeze({
  monthly: 1,
  quarterly: 3,
  semiannual: 6,
  yearly: 12,
});

export function isBilling(value: unknown): value is Billing {
  return typeof value === "string" && (BILLINGS as readonly string[]).includes(value);
}

export function isCycle(value: unknown): value is Cycle {
  return typeof value === "string" && (CYCLES as readonly string[]).includes(value);
}

/** «شهري» / «ربع سنوي» / «نصف سنوي» / «سنوي» / «دفعة واحدة» */
export const BILLING_LABEL_AR: Readonly<Record<Billing, string>> = Object.freeze({
  monthly: "شهري",
  quarterly: "ربع سنوي",
  semiannual: "نصف سنوي",
  yearly: "سنوي",
  once: "دفعة واحدة",
});

export const BILLING_LABEL_EN: Readonly<Record<Billing, string>> = Object.freeze({
  monthly: "Monthly",
  quarterly: "Quarterly",
  semiannual: "Half-yearly",
  yearly: "Yearly",
  once: "One payment",
});

/**
 * The cycles an audience may be offered (§2 rule 1): lawyers, firms,
 * companies, establishments, NGOs and providers subscribe quarterly,
 * half-yearly or yearly only; individuals and families may also pay monthly.
 */
export const PROFESSIONAL_CYCLES: readonly Cycle[] = Object.freeze(["quarterly", "semiannual", "yearly"] as const);
export const INDIVIDUAL_CYCLES: readonly Cycle[] = CYCLES;

/**
 * `membership` (P3): a one-payment founder membership. It grants no tier and
 * no points: activation (founder_activate, 20261101_10) writes a seat,
 * credits, a library grant and the badge. Billed once, so no saved card.
 * `seats` (release 30, owner v9, 16 Dec 2026): named library seats an entity
 * buys for its lawyers or legal department (library-seats). It grants the
 * BUYER nothing: fulfilment writes unassigned seats (20270119_60) that the
 * manager names.
 */
export type BookItemKind = "plan" | "library" | "topup" | "membership" | "seats";

/** The paid tiers a plan grants — a subset of ServerTier in src/lib/access-control.ts. */
export type ServerTierLiteral = "ai" | "pro" | "max" | "corp" | "enterprise";

export type LibraryPlanRef = "lib-m1" | "lib-q1" | "lib-q2" | "lib-annual";

/** One listed price: whole SAR, before VAT. `retired` = no longer sold in this cycle. */
export interface BookPrice {
  readonly sar: number;
  readonly retired?: true;
}

/**
 * A dated launch campaign. `startsOn` / `endsOn` are Riyadh days
 * (`YYYY-MM-DD`), both included.
 */
export interface LaunchCampaign {
  readonly id: string;
  readonly startsOn: string;
  readonly endsOn: string;
}

/**
 * Owner ٣٠٣ (30 Oct 2026; pricing doc 26 Oct §13ج.6): launch prices run from
 * 25 Oct 2026 to 25 Jan 2027 and disappear by themselves after it.
 */
export const LAUNCH_CAMPAIGNS: Readonly<Record<string, LaunchCampaign>> = Object.freeze({
  "launch-2026": Object.freeze({ id: "launch-2026", startsOn: "2026-10-25", endsOn: "2027-01-25" }),
});

/** A campaign-bound price, charged and shown struck-through while its campaign runs (owner ٣٠٣). */
export interface LaunchPrice {
  readonly campaignId: string;
  readonly prices: Readonly<Partial<Record<Billing, number>>>;
}

export interface BookEntry {
  readonly id: string;
  readonly kind: BookItemKind;
  readonly labelAr: string;
  /**
   * The name receipts and order lists print for an order of this item, when
   * it differs from today's `labelAr`: the name the item was SOLD under
   * (ruling R3, owner ٤٢٠). Set only on a retired entry, whose every order is
   * historic (ind-litigation: «التأمين القانوني», the 399 plan).
   */
  readonly receiptLabelAr?: string;
  /**
   * The `profiles.user_type` values that may buy this item online, or "any".
   * Access is gated by tier rank and same-rank purchases stack, so a plan
   * sold to the wrong audience would buy another audience's access cheaper
   * (a lawyer taking ind-preventive's `pro` for 149 instead of lawyer-pro).
   */
  readonly buyers: readonly string[] | "any";
  /** SAR before VAT, per billing. A cycle that is not listed is not offered. */
  readonly prices: Readonly<Partial<Record<Billing, BookPrice>>>;
  readonly tier?: ServerTierLiteral;
  readonly libraryPlanRef?: LibraryPlanRef;
  readonly libraryDays?: number;
  readonly points?: number;
  readonly pointsValidityMonths?: number;
  /** Not for sale any more; still resolvable for existing orders and subscriptions. */
  readonly retired?: true;
  /** Priced but not launched: the price is stored, never shown or sold (owner L446). */
  readonly comingSoon?: true;
  readonly launchPrices?: readonly LaunchPrice[];
  /**
   * Batch l14 (owner 23 Nov 2026, §عاشرًا): a PLAN that also brings the
   * library — the combined «إدارة المكتب + المكتبة القانونية» bundle. Per
   * cycle, the library pass the order grants with the plan (the same grant a
   * lib-q1 / lib-q2 / lib-annual order makes, with its library-assistant
   * points). Absent on every other entry.
   */
  readonly libraryByCycle?: Readonly<Partial<Record<Cycle, LibraryPart>>>;
  /**
   * Batch l28 Track O: the /laws-offer welcome month's price per PAID stage
   * (whole SAR before VAT), on the one entry `laws-offer`. It lists no
   * billing in `prices`, so no generic path (pricing pages, admin coupons,
   * grantable plans, the site assistant, quote()) ever sells it; checkout
   * prices it only through catalog.quoteLawsOffer with the stage it read.
   */
  readonly stagePrices?: Readonly<Record<LawsOfferPaidStage, number>>;
  /**
   * Owner v9, 16 Dec 2026 (file 10 §2–3): a FOUNDER PLAN — sold for one year
   * with a numbered seat of this campaign (20270119_10), never without one.
   * The plan it activates is `grantsPlan`, so the account holds exactly what a
   * paid order of that plan gives; the seat brings the status. Only the two
   * founder plans have both fields (isFounderPlan).
   */
  readonly founderCampaign?: string;
  /** The `subscription_plans` id the order activates when it is not the entry's own id. */
  readonly grantsPlan?: string;
  /**
   * Owner v9, 16 Dec 2026 (decision 3 / OWN16-28): the NAMED library seats an
   * order of this plan brings the buyer's firm — 1 with five users, 2 with
   * fifteen — never the library for every user. Fulfilment writes them
   * unassigned for the period of the plan it activates (library_seat_fulfil,
   * 20270119_60); the manager names their holders. Only the firm bundles.
   */
  readonly namedLibrarySeats?: number;
  /**
   * Per cycle, the library pass a named seat matches: its library-assistant
   * points are the seat's (library_plan_points of that pass, per seat). The
   * firm bundles and the extra seat (yearly: lib-annual).
   */
  readonly seatLibraryByCycle?: Readonly<Partial<Record<Cycle, LibraryPart>>>;
}

/** The library half of a bundle cycle: the library plan it grants and for how many days. */
export interface LibraryPart {
  readonly planRef: LibraryPlanRef;
  readonly days: number;
}

function freezeEntry(entry: BookEntry): BookEntry {
  for (const p of Object.values(entry.prices)) if (p) Object.freeze(p);
  Object.freeze(entry.prices);
  if (entry.libraryByCycle) {
    for (const part of Object.values(entry.libraryByCycle)) if (part) Object.freeze(part);
    Object.freeze(entry.libraryByCycle);
  }
  if (entry.seatLibraryByCycle) {
    for (const part of Object.values(entry.seatLibraryByCycle)) if (part) Object.freeze(part);
    Object.freeze(entry.seatLibraryByCycle);
  }
  if (entry.stagePrices) Object.freeze(entry.stagePrices);
  if (Array.isArray(entry.buyers)) Object.freeze(entry.buyers);
  if (entry.launchPrices) {
    for (const lp of entry.launchPrices) {
      Object.freeze(lp.prices);
      Object.freeze(lp);
    }
    Object.freeze(entry.launchPrices);
  }
  return Object.freeze(entry);
}

function plan(
  id: string,
  labelAr: string,
  prices: Partial<Record<Cycle, number>>,
  tier: ServerTierLiteral,
  buyers: readonly string[],
  retiredCycles: readonly Cycle[] = [],
  launchPrices: readonly LaunchPrice[] = [],
): BookEntry {
  const listed: Partial<Record<Billing, BookPrice>> = {};
  for (const c of CYCLES) {
    if (prices[c] === undefined) continue;
    listed[c] = retiredCycles.includes(c) ? { sar: prices[c]!, retired: true } : { sar: prices[c]! };
  }
  return freezeEntry({
    id,
    kind: "plan",
    labelAr,
    prices: listed,
    tier,
    buyers: [...buyers],
    ...(launchPrices.length > 0 ? { launchPrices: launchPrices.map((lp) => ({ ...lp, prices: { ...lp.prices } })) } : {}),
  });
}

/**
 * A plan that also grants a library pass per cycle (batch l14: the combined
 * ERP + library bundle). Professionals only, so no monthly cycle.
 */
function bundle(
  id: string,
  labelAr: string,
  prices: Partial<Record<Exclude<Cycle, "monthly">, number>>,
  tier: ServerTierLiteral,
  buyers: readonly string[],
  libraryByCycle: Partial<Record<Exclude<Cycle, "monthly">, LibraryPart>>,
): BookEntry {
  const base = plan(id, labelAr, prices, tier, buyers);
  const parts: Partial<Record<Cycle, LibraryPart>> = {};
  for (const c of CYCLES) {
    if (c === "monthly") continue;
    const part = libraryByCycle[c];
    if (part) parts[c] = { planRef: part.planRef, days: part.days };
  }
  return freezeEntry({ ...base, prices: { ...base.prices }, buyers: [...(base.buyers as readonly string[])], libraryByCycle: parts });
}

/** The library half of a bundle cycle, for (entry, billing); null when the entry brings no library in it. */
export function bundleLibraryPart(entry: Pick<BookEntry, "libraryByCycle">, billing: string): LibraryPart | null {
  if (!entry.libraryByCycle || !isCycle(billing)) return null;
  return Object.hasOwn(entry.libraryByCycle, billing) ? (entry.libraryByCycle[billing] ?? null) : null;
}

/** An entry no longer sold at all (l12: topup-50); still resolvable for its orders. */
function retire(entry: BookEntry): BookEntry {
  return freezeEntry({ ...entry, retired: true });
}

/** A retired entry whose orders keep the name it was sold under (R3). */
function soldAs(entry: BookEntry, receiptLabelAr: string): BookEntry {
  return freezeEntry({ ...entry, receiptLabelAr });
}

/**
 * The `profiles.user_type` values of the professional audiences (pricing doc
 * §2 rule 1) and of individuals. Top-ups are split between them (owner ٣٠٢,
 * conflict ١١): 100 and 250 for individuals only, 500 and up for
 * professionals only.
 */
export const PROFESSIONAL_BUYERS: readonly string[] = Object.freeze([
  "lawyer",
  "firm",
  "corporate",
  "micro",
  "government",
  "ngo",
  "provider",
]);
export const INDIVIDUAL_BUYERS: readonly string[] = Object.freeze(["individual"]);
/** Batch l9: the 50-point pack's buyers (every account type). Retired in l12 (owner Q87). */
export const ALL_TOPUP_BUYERS: readonly string[] = Object.freeze([...PROFESSIONAL_BUYERS, ...INDIVIDUAL_BUYERS]);

function library(id: LibraryPlanRef, labelAr: string, sar: number, days: number): BookEntry {
  return freezeEntry({
    id,
    kind: "library",
    labelAr,
    prices: { once: { sar } },
    libraryPlanRef: id,
    libraryDays: days,
    // LIVE-F05: the library is sold to legal professionals only, so checkout
    // (buyerAllowed) refuses an individual who calls the API directly too.
    buyers: [...LIBRARY_ELIGIBLE_USER_TYPES],
  });
}

function topup(
  id: string,
  labelAr: string,
  sar: number,
  points: number,
  months: number,
  buyers: readonly string[],
): BookEntry {
  return freezeEntry({
    id,
    kind: "topup",
    labelAr,
    prices: { once: { sar } },
    points,
    pointsValidityMonths: months,
    buyers: [...buyers],
  });
}

/**
 * A one-payment membership (P3). The id is src/lib/membership/founderPlan.ts's
 * FOUNDER_PLAN_ID, written out here so the book imports nothing from it
 * (founderPlan.test.ts holds the two together).
 */
function membership(id: string, labelAr: string, sar: number, buyers: readonly string[]): BookEntry {
  return freezeEntry({
    id,
    kind: "membership",
    labelAr,
    prices: { once: { sar } },
    buyers: [...buyers],
  });
}

/**
 * A founder plan (owner v9, 16 Dec 2026): one yearly price, one campaign of
 * seats, and the plan its order activates. Every generic plan path (free-plan
 * codes, the coupon product picker, a tier grant) leaves it out through
 * isFounderPlan: without a seat it must never be granted.
 */
function founderPlan(
  id: string,
  labelAr: string,
  yearly: number,
  tier: ServerTierLiteral,
  buyers: readonly string[],
  grantsPlan: string,
): BookEntry {
  const base = plan(id, labelAr, { yearly }, tier, buyers);
  return freezeEntry({ ...base, prices: { ...base.prices }, buyers: [...buyers], founderCampaign: id, grantsPlan });
}

/** The library pass a named seat matches per professional cycle (the lawyer bundle's own parts). */
const SEAT_LIBRARY_PARTS: Readonly<Record<Exclude<Cycle, "monthly">, LibraryPart>> = Object.freeze({
  quarterly: Object.freeze({ planRef: "lib-q1", days: 90 }),
  semiannual: Object.freeze({ planRef: "lib-q2", days: 180 }),
  yearly: Object.freeze({ planRef: "lib-annual", days: 365 }),
});

/**
 * A firm bundle (owner v9, 16 Dec 2026, decision 3): the office plan
 * `grantsPlan` (firm-basic / firm-enterprise — its tier, its users, its
 * features: the order activates that very row) plus `seats` NAMED library
 * seats for the same period. No libraryByCycle: the firm account gets no
 * pass of its own.
 */
function firmBundle(
  id: string,
  labelAr: string,
  prices: Partial<Record<Exclude<Cycle, "monthly">, number>>,
  tier: ServerTierLiteral,
  grantsPlan: string,
  seats: number,
): BookEntry {
  const base = plan(id, labelAr, prices, tier, ["firm"]);
  const parts: Partial<Record<Cycle, LibraryPart>> = {};
  for (const c of PROFESSIONAL_CYCLES) {
    if (c === "monthly" || prices[c] === undefined) continue;
    parts[c] = { ...SEAT_LIBRARY_PARTS[c] };
  }
  return freezeEntry({
    ...base,
    prices: { ...base.prices },
    buyers: ["firm"],
    grantsPlan,
    namedLibrarySeats: seats,
    seatLibraryByCycle: parts,
  });
}

/** The extra named seat's item id (librarySeats.ts LIBRARY_SEAT_ITEM_ID holds it). */
const LIBRARY_SEATS_ID = "library-seats";

/**
 * The book. The professionals' MONTHLY cycle is retired (the owner confirmed
 * on 26 Oct 2026 that the 399 monthly plan is cancelled; professionals never
 * pay monthly — pricing doc §2 rule 1): checkout refuses it (410), while
 * monthly orders and subscriptions already made still resolve for
 * fulfilment, receipts, refunds, admin and renewal.
 *
 * Owner package of 30 Oct 2026 (answer ٢٩٩: the revised pricing doc of 26 Oct
 * is final; its 14 conflicts are settled in the 28-Oct handover §١/٣, which
 * wins where the two differ) — docs/audits/2026-10-30-owner-package-pricing.md:
 *   - the library (doc §4ج, conflict ٢, answer ٣٠٠): 1,050 / 1,920 / 3,490 —
 *     since batch l9 (owner register 14 item 1, 19 Nov 2026) 1,990 / 3,790 /
 *     6,990 before VAT;
 *   - ind-ai, the doc's «الباقة الذكية الذاتية» `ind-smart` (§7أ.2, answer
 *     ٣٠١): 29 / 79 / 149 / 249 a year, launch 199 a year (all but the
 *     yearly 249 retired on 1 Nov, below); the id stays ind-ai so orders
 *     and subscriptions keep resolving;
 *   - the firms' quarterly and half-yearly prices (§6أ) and their launch
 *     prices for the first year (8,415 / 12,665);
 *   - top-ups (§4هـ, conflict ١١, answer ٣٠٢): 100 and 250 for individuals
 *     only, 1 point a riyal, 3 months; 500 / 1,000 / 2,500 / 5,000 / 10,000
 *     for professionals only, valid 3 / 6 / 12 / 12 / 12 months. Owner ٤٢٢
 *     (3 Nov 2026) gave those five bonus balances; batch l12 (owner Q88a,
 *     20 Nov 2026) cancelled them: points = price, any bonus is the admin
 *     setting topup_bonus_pct (src/lib/payments/topupBonus.ts).
 * P3 (founder kit r7, 1 Nov 2026): the LAWYER founder membership
 * `lawyer-founder-2026` is in the book — 2,996 before VAT, one payment,
 * lawyers only (advocates only since 20261122_10). Its window (18 Nov → 17 Dec
 * 2026, Riyadh days, 20261122_10) and its 1,096 seats are
 * enforced at checkout and in SQL (founder_reserve_seat), not by a launch
 * price here. Owner v9, 16 Dec 2026 (file 10 §2–3) adds the CLIENT founder
 * plan (296, individuals, 496 seats: one year of ind-ai) and the COMPANY
 * founder plan (21,096, company accounts, 9 seats: one year of the
 * professional company plan biz-sm-pro, listed at 24,988); their seats,
 * window and pause live in SQL per campaign (20270119_10), never here.
 * Owner package of 1 Nov 2026 (§6.2.1, q329 — Wave 1 task 5): individuals
 * buy yearly only. ind-ai is sold yearly at 365 before VAT (owner, 13 Dec 2026), with no launch price;
 * ind-preventive and ind-litigation are retired in every cycle.
 * Batch l14 (owner 23 Nov 2026, package 01 §عاشرًا and §حادي عشر #1 / #2):
 *   - «إدارة المكتب» (the doc's ERP, `erp-q1` / `erp-q2` / `erp-annual`) IS
 *     lawyer-pro: since l12 (owner ٨٩) that plan is practice management only
 *     — no library, no points — and its yearly 3,990 is the doc's
 *     erp-annual. It keeps its id (orders and subscriptions point at it),
 *     takes the name «إدارة المكتب» and gains the doc's quarterly 1,200 and
 *     half-yearly 2,190.
 *   - the combined bundle `lawyer-bundle` («إدارة المكتب + المكتبة
 *     القانونية», the doc's bundle-q1 / q2 / annual): 15 % off the sum of
 *     the two — 3,190 → 2,711.5, rounded UP to 2,712 (the book holds whole
 *     riyals; the owner is told) / 5,980 → 5,083 / 10,980 → 9,333. Tier pro
 *     like lawyer-pro, plus the matching library pass (lib-q1 90 days /
 *     lib-q2 180 / lib-annual 365) with that pass's library-assistant points.
 *   The old bundle prices of 25 Oct (1,990 / 3,790 / 6,990) are void.
 * Release 30, track B (owner v9, 16 Dec 2026 — decision 3 / OWN16-28 and
 * file 08): the FIRM bundles «إدارة المكتب + المكتبة القانونية» (firm-bundle-5:
 * 3,562 / 6,707 / 12,495; firm-bundle-15: 6,367 / 12,062 / 22,865) activate
 * firm-basic / firm-enterprise and bring one / two NAMED library seats; the
 * extra named seat `library-seats` is priced by its position, or 1,990 each
 * for a firm on a running bundle (owner v10, 19 Dec 2026; librarySeats.ts).
 * Still waiting: consultant-independent (the consultant row of l14). The
 * 496-seat founder offer it once waited for is the client founder plan above
 * (owner v9, 16 Dec 2026), on the smart plan and not on a separate one.
 */
export const PRICE_BOOK: Readonly<Record<string, BookEntry>> = Object.freeze({
  "lawyer-pro": plan(
    "lawyer-pro",
    "إدارة المكتب",
    { monthly: 399, quarterly: 1200, semiannual: 2190, yearly: 3990 },
    "pro",
    ["lawyer"],
    ["monthly"],
  ),
  "lawyer-bundle": bundle(
    "lawyer-bundle",
    "إدارة المكتب + المكتبة القانونية",
    { quarterly: 2712, semiannual: 5083, yearly: 9333 },
    "pro",
    ["lawyer"],
    {
      quarterly: { planRef: "lib-q1", days: 90 },
      semiannual: { planRef: "lib-q2", days: 180 },
      yearly: { planRef: "lib-annual", days: 365 },
    },
  ),
  "consultant-independent": plan("consultant-independent", "المستشار القانوني المستقل", { monthly: 399, yearly: 3990 }, "pro", ["lawyer", "provider"], ["monthly"]),
  "firm-basic": plan(
    "firm-basic",
    "مكتب المحاماة",
    { monthly: 990, quarterly: 2990, semiannual: 5490, yearly: 9900 },
    "corp",
    ["firm"],
    ["monthly"],
    [{ campaignId: "launch-2026", prices: { yearly: 8415 } }],
  ),
  "firm-enterprise": plan(
    "firm-enterprise",
    "شركة المحاماة",
    { monthly: 1490, quarterly: 4490, semiannual: 8190, yearly: 14900 },
    "enterprise",
    ["firm"],
    ["monthly"],
    [{ campaignId: "launch-2026", prices: { yearly: 12665 } }],
  ),
  // Owner package of 1 Nov 2026 §6.2.1 (q329): individuals subscribe yearly
  // only. Owner, 13 Dec 2026: ind-ai is 365 SAR yearly BEFORE VAT.
  // Retired cycles stay resolvable for historical orders, but are not sold.
  "ind-ai": plan(
    "ind-ai",
    "الباقة الذكية",
    { monthly: 29, quarterly: 79, semiannual: 149, yearly: 365 },
    "ai",
    ["individual"],
    ["monthly", "quarterly", "semiannual"],
  ),
  // q329: the preventive plan (149 / 1,490) is cancelled, and the 399 / 3,990
  // legal insurance with it; its 365 replacement is a new id once the owner
  // settles ٤٢٠. Every cycle retired: still resolvable for orders, receipts
  // and the renewal lookup.
  "ind-preventive": plan("ind-preventive", "الباقة الوقائية", { monthly: 149, yearly: 1490 }, "pro", ["individual"], ["monthly", "yearly"]),
  // Owner ٤٢٠ / ٤٣٤: every current label says «عضوية الحماية القانونية»; the
  // 399 plan's receipts keep the name it was sold under (R3).
  "ind-litigation": soldAs(
    plan("ind-litigation", "عضوية الحماية القانونية", { monthly: 399, yearly: 3990 }, "max", ["individual"], ["monthly", "yearly"]),
    "التأمين القانوني",
  ),
  // Batch l9 (owner register 14 items 1 / 28, 19 Nov 2026): 1,990 / 3,790 /
  // 6,990 before VAT (was 1,050 / 1,920 / 3,490).
  // Batch l20 (LAWYER30 spec v3.4 §2.1, owner 28 Nov 2026): the monthly pass,
  // 1,199 before VAT for 30 days, billed once — the real price the LAWYER30
  // free month is anchored on (25 library-assistant points when bought).
  "lib-m1": library("lib-m1", "المكتبة القانونية — شهري", 1199, 30),
  "lib-q1": library("lib-q1", "المكتبة القانونية — ربع سنوي", 1990, 90),
  "lib-q2": library("lib-q2", "المكتبة القانونية — نصف سنوي", 3790, 180),
  "lib-annual": library("lib-annual", "المكتبة القانونية — سنوي", 6990, 365),
  // Batch l9 (owner register 14 items 7 / 48) sold a 50-point pack to every
  // account type. Batch l12 (owner Q87, 20 Nov 2026: «لا باقة بـ50 ريالاً …
  // وتُحذف المبنية»): RETIRED — checkout refuses it (410); orders already
  // made still resolve for receipts, refunds and admin. The minimum top-up is
  // the setting min_topup_by_account_type (individual 100, every other type
  // 500 — 20261202_10).
  "topup-50": retire(topup("topup-50", "شحن ٥٠ (٥٠ نقطة)", 50, 50, 3, ALL_TOPUP_BUYERS)),
  "topup-100": topup("topup-100", "شحن ١٠٠ (١٠٠ نقطة)", 100, 100, 3, INDIVIDUAL_BUYERS),
  "topup-250": topup("topup-250", "شحن ٢٥٠ (٢٥٠ نقطة)", 250, 250, 3, INDIVIDUAL_BUYERS),
  // Batch l12 (owner Q88a, 20 Nov 2026: «الجدول الحملي … ملغى الآن ويُحذف كل
  // أثر له»): owner ٤٢٢'s bonus balances (700 / 1,500 / 5,000 / 12,500 /
  // 30,000) are gone — every pack's own points are its price (1 point = 1 SAR
  // before VAT). The bonus he set on 16 Dec 2026 (owner v9, decision 12:
  // +20 % on 250, +40 % on 500, +50 % above) is the admin setting
  // topup_bonus_pct, read at checkout and frozen in the order
  // (src/lib/payments/topupBonus.ts) — never a number here.
  "topup-500": topup("topup-500", "شحن ٥٠٠ (٥٠٠ نقطة)", 500, 500, 3, PROFESSIONAL_BUYERS),
  "topup-1000": topup("topup-1000", "شحن ١٬٠٠٠ (١٬٠٠٠ نقطة)", 1000, 1000, 6, PROFESSIONAL_BUYERS),
  "topup-2500": topup("topup-2500", "شحن ٢٬٥٠٠ (٢٬٥٠٠ نقطة)", 2500, 2500, 12, PROFESSIONAL_BUYERS),
  "topup-5000": topup("topup-5000", "شحن ٥٬٠٠٠ (٥٬٠٠٠ نقطة)", 5000, 5000, 12, PROFESSIONAL_BUYERS),
  "topup-10000": topup("topup-10000", "شحن ١٠٬٠٠٠ (١٠٬٠٠٠ نقطة)", 10000, 10000, 12, PROFESSIONAL_BUYERS),
  "lawyer-founder-2026": membership("lawyer-founder-2026", "باقة المحامي المؤسس", 2996, ["lawyer"]),
  // Owner v9, 16 Dec 2026 (decision 3 / OWN16-28, file 08): «إدارة المكتب +
  // المكتبة القانونية» for firms, before VAT, with ONE named library seat (five
  // users) or TWO (fifteen) — never the library for every user.
  "firm-bundle-5": firmBundle(
    "firm-bundle-5",
    "إدارة المكتب + المكتبة القانونية — مكتب المحاماة (٥ مستخدمين، مقعد مكتبة واحد بالاسم)",
    { quarterly: 3562, semiannual: 6707, yearly: 12495 },
    "corp",
    "firm-basic",
    1,
  ),
  "firm-bundle-15": firmBundle(
    "firm-bundle-15",
    "إدارة المكتب + المكتبة القانونية — شركة المحاماة (١٥ مستخدماً، مقعدان للمكتبة بالاسم)",
    { quarterly: 6367, semiannual: 12062, yearly: 22865 },
    "enterprise",
    "firm-enterprise",
    2,
  ),
  // Owner v9 (OWN16-15 / file 08 «مقاعد المكتبة للشركات»): extra named seats,
  // yearly, priced by each seat's position in the entity (librarySeats.ts
  // ladder: 6,990 / 4,990 / 3,990, above 15 by quote; 1,990 each for a firm
  // on a running bundle — owner v10, 19 Dec 2026). No listed billing:
  // never on sale generically; checkout prices it from the seats the entity
  // already holds (quoteLibrarySeats), never from the browser.
  [LIBRARY_SEATS_ID]: freezeEntry({
    id: LIBRARY_SEATS_ID,
    kind: "seats",
    labelAr: "مقاعد المكتبة القانونية بالاسم — سنوي",
    prices: {},
    buyers: ["firm", "corporate", "government", "ngo"],
    seatLibraryByCycle: { yearly: { ...SEAT_LIBRARY_PARTS.yearly } },
  }),
  // Owner v9, 16 Dec 2026 (file 10 §2–3): before VAT, one year, one seat each.
  "client-founder-2026": founderPlan("client-founder-2026", "باقة العميل المؤسس — نظامي", 296, "ai", ["individual"], "ind-ai"),
  "business-founder-2026": founderPlan("business-founder-2026", "باقة الشركة المؤسسة — نظامي", 21096, "pro", ["corporate"], "biz-sm-pro"),
  // Batch l28 Track O (owner package 6 Dec 2026 §٥ + his 3-stage spec): the
  // /laws-offer welcome month once its free stage ends — 150 SAR before VAT
  // from day 10 to day 40 after the stored start, then 300 for good. The same
  // month as LAWYER30 (lib-m1, 30 days, billed once, no renewal), for a
  // practising lawyer only (Article 18; the SQL gate checks advocate, licence,
  // once, no running library). No listed billing: never on sale generically.
  [LAWS_OFFER_ITEM_ID]: freezeEntry({
    id: LAWS_OFFER_ITEM_ID,
    kind: "library",
    labelAr: "عرض المكتبة الترحيبي للمحامين — ٣٠ يومًا",
    prices: {},
    libraryPlanRef: "lib-m1",
    libraryDays: 30,
    buyers: ["lawyer"],
    stagePrices: { paid150: 150, paid300: 300 },
  }),
});

// ── lookups ─────────────────────────────────────────────────────────────────

/** The entry for an id (retired ones included), or undefined. Never an inherited key. */
export function bookEntry(id: string, book: Readonly<Record<string, BookEntry>> = PRICE_BOOK): BookEntry | undefined {
  return Object.hasOwn(book, id) ? book[id] : undefined;
}

/** True while the entry is on sale: not retired, not coming soon, and some billing still sold. */
export function isOnSale(entry: BookEntry): boolean {
  return !entry.retired && !entry.comingSoon && offeredBillings(entry).length > 0;
}

/** A founder plan (client / company): sold only with a seat of its campaign. The lawyer membership is not one. */
export function isFounderPlan(
  item: { readonly founderCampaign?: string } | null | undefined,
): boolean {
  return typeof item?.founderCampaign === "string" && item.founderCampaign !== "";
}

/**
 * Whether a pricing card may be shown (pricing.common.ts getPlanList): false
 * only when its id is a book entry that is not on sale (retired, coming
 * soon, every cycle retired). A card whose id is not in the book (pay per
 * piece, a top-up card of another audience's list) is not the book's to hide.
 */
export function bookCardOnSale(planId: string, book: Readonly<Record<string, BookEntry>> = PRICE_BOOK): boolean {
  const entry = bookEntry(planId, book);
  return entry === undefined || isOnSale(entry);
}

/** The billings the entry is SOLD in today, in book order (retired cycles left out). */
export function offeredBillings(entry: BookEntry): Billing[] {
  if (entry.retired || entry.comingSoon) return [];
  return BILLINGS.filter((b) => {
    const p = Object.hasOwn(entry.prices, b) ? entry.prices[b] : undefined;
    return p !== undefined && !p.retired;
  });
}

/** SAR before VAT for a billing the entry is sold in today, or null. */
export function offeredSar(entry: BookEntry, billing: Billing): number | null {
  return offeredBillings(entry).includes(billing) ? entry.prices[billing]!.sar : null;
}

/** An entry's launch price that runs on `now`, for a billing it is sold in today. */
export interface ActiveLaunchPrice {
  readonly campaignId: string;
  /** SAR before VAT: what checkout charges while the campaign runs. */
  readonly sar: number;
  /** SAR before VAT: the listed price, struck through beside it. */
  readonly listSar: number;
  /** The campaign's last Riyadh day (`YYYY-MM-DD`). */
  readonly endsOn: string;
}

/**
 * The launch price of (entry, billing) on `now`, or null: none listed, the
 * billing not sold today, the campaign unknown or outside its Riyadh days, or
 * the price not below the listed one. `now` is the server's request time —
 * never call this with a date baked into a cached page.
 */
export function activeLaunchPrice(
  entry: BookEntry,
  billing: Billing,
  now: Date,
  campaigns: Readonly<Record<string, LaunchCampaign>> = LAUNCH_CAMPAIGNS,
): ActiveLaunchPrice | null {
  return launchPriceOn(entry.launchPrices, offeredSar(entry, billing), billing, now, campaigns);
}

/**
 * The rule under activeLaunchPrice, for callers holding the launch prices and
 * the sold list price only (catalog.quote, in halalas' SAR).
 */
export function launchPriceOn(
  launchPrices: readonly LaunchPrice[] | undefined,
  listSar: number | null,
  billing: Billing,
  now: Date,
  campaigns: Readonly<Record<string, LaunchCampaign>> = LAUNCH_CAMPAIGNS,
): ActiveLaunchPrice | null {
  if (listSar === null || !launchPrices) return null;
  const day = riyadhDay(now);
  for (const lp of launchPrices) {
    const campaign = Object.hasOwn(campaigns, lp.campaignId) ? campaigns[lp.campaignId] : undefined;
    if (!campaign || day < campaign.startsOn || day > campaign.endsOn) continue;
    const sar = Object.hasOwn(lp.prices, billing) ? lp.prices[billing] : undefined;
    if (typeof sar !== "number" || !Number.isSafeInteger(sar) || sar <= 0 || sar >= listSar) continue;
    return { campaignId: campaign.id, sar, listSar, endsOn: campaign.endsOn };
  }
  return null;
}

/** Every launch price running on `now`, keyed `id:billing` (GET /api/v1/pricing/launch). */
export function activeLaunchPrices(
  now: Date,
  book: Readonly<Record<string, BookEntry>> = PRICE_BOOK,
): Record<string, ActiveLaunchPrice> {
  const out: Record<string, ActiveLaunchPrice> = {};
  for (const entry of Object.values(book)) {
    if (!entry.launchPrices) continue;
    for (const billing of offeredBillings(entry)) {
      const lp = activeLaunchPrice(entry, billing, now);
      if (lp) out[`${entry.id}:${billing}`] = lp;
    }
  }
  return out;
}

/**
 * What a renewal of (id, billing) would cost: `sold` at today's price,
 * `retired` with the last listed price (B2 notifies the holder instead of
 * silently renewing a plan or cycle that is no longer sold), or null when the
 * book never listed that billing for the id.
 */
export function renewalPrice(
  id: string,
  billing: string,
  book: Readonly<Record<string, BookEntry>> = PRICE_BOOK,
): { status: "sold"; sar: number } | { status: "retired"; sar: number } | null {
  const entry = bookEntry(id, book);
  if (!entry || !isBilling(billing)) return null;
  const listed = Object.hasOwn(entry.prices, billing) ? entry.prices[billing] : undefined;
  if (!listed) return null;
  const sold = offeredSar(entry, billing);
  return sold !== null ? { status: "sold", sar: sold } : { status: "retired", sar: listed.sar };
}

// ── display ─────────────────────────────────────────────────────────────────

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/** 3990 → «٣٬٩٩٠» (ar) or "3,990" (en). Whole SAR only. */
export function formatSarAmount(sar: number, lang: "ar" | "en"): string {
  if (!Number.isSafeInteger(sar) || sar < 0) {
    throw new RangeError(`formatSarAmount: expected a non-negative whole SAR amount, got ${sar}`);
  }
  const latin = String(sar).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  if (lang === "en") return latin;
  return latin.replace(/,/g, "٬").replace(/[0-9]/g, (d) => ARABIC_DIGITS[Number(d)]);
}

// ── top-up bonus (owner ٤٢٢, ruling R2) ────────────────────────────────────

/**
 * The bonus points of a top-up: points − price, since 1 point = 1 SAR (owner
 * ٤١٢). 0 for a pack without a bonus (topup-100 / topup-250) or a non-top-up.
 */
export function topupBonusPoints(entry: BookEntry): number {
  if (entry.kind !== "topup" || entry.points === undefined) return 0;
  const sar = Object.hasOwn(entry.prices, "once") ? entry.prices.once?.sar : undefined;
  return sar === undefined ? 0 : Math.max(0, entry.points - sar);
}

/**
 * What a top-up grants, as the cards and the label say it (ruling R2: no
 * per-point price): «٧٠٠ نقطة (منها ٢٠٠ نقطة مكافأة)» / "700 points (200
 * bonus)", or «١٠٠ نقطة» / "100 points" without a bonus.
 */
export function topupPointsText(entry: BookEntry, lang: "ar" | "en"): string {
  const points = entry.points ?? 0;
  const bonus = topupBonusPoints(entry);
  if (lang === "en") {
    const all = `${formatSarAmount(points, "en")} points`;
    return bonus > 0 ? `${all} (${formatSarAmount(bonus, "en")} bonus)` : all;
  }
  const all = `${formatSarAmount(points, "ar")} نقطة`;
  return bonus > 0 ? `${all} (منها ${formatSarAmount(bonus, "ar")} نقطة مكافأة)` : all;
}

/** A top-up's checkout / receipt label: «شحن ١٠٠ (١٠٠ نقطة)», or «شحن ٥٠٠ — ٧٠٠ نقطة (منها ٢٠٠ نقطة مكافأة)». */
export function topupLabelAr(entry: BookEntry): string {
  const sar = Object.hasOwn(entry.prices, "once") ? entry.prices.once?.sar ?? 0 : 0;
  const head = `شحن ${formatSarAmount(sar, "ar")}`;
  return topupBonusPoints(entry) > 0 ? `${head} — ${topupPointsText(entry, "ar")}` : `${head} (${topupPointsText(entry, "ar")})`;
}

/** The bonus pill of a top-up card, e.g. «+٢٠٠ نقطة مكافأة»; null without a bonus. */
export function topupBonusLabel(id: string, lang: "ar" | "en"): string | null {
  const entry = bookEntry(id);
  const bonus = entry ? topupBonusPoints(entry) : 0;
  if (bonus <= 0) return null;
  return lang === "ar" ? `+${formatSarAmount(bonus, "ar")} نقطة مكافأة` : `+${formatSarAmount(bonus, "en")} bonus points`;
}

/** topupPointsText by id; throws for an id that is not a top-up (cards run at module scope). */
export function topupPointsTextById(id: string, lang: "ar" | "en"): string {
  const entry = bookEntry(id);
  if (!entry || entry.kind !== "topup") throw new Error(`price book: ${id} is not a top-up`);
  return topupPointsText(entry, lang);
}

/**
 * The displayed amount of a book price sold today, e.g. («lawyer-pro»,
 * "yearly", "ar") → «٣٬٩٩٠». Throws for an id or billing the book does not
 * sell (retired, coming soon, never listed). Most callers run at module scope,
 * so such a page would fail to load: bookCallSites.test.ts lists every literal
 * call site and fails when one names a price the book no longer sells — the
 * phase that retires a price updates those pages in the same change.
 */
export function bookPriceText(id: string, billing: Billing, lang: "ar" | "en"): string {
  const entry = bookEntry(id);
  const sar = entry ? offeredSar(entry, billing) : null;
  if (sar === null) throw new Error(`price book: ${id} is not sold ${billing}`);
  return formatSarAmount(sar, lang);
}

/** SAR of a book price sold today (for pages that format numbers themselves). Throws like bookPriceText. */
export function bookSar(id: string, billing: Billing): number {
  const entry = bookEntry(id);
  const sar = entry ? offeredSar(entry, billing) : null;
  if (sar === null) throw new Error(`price book: ${id} is not sold ${billing}`);
  return sar;
}
