/**
 * couponDestination.ts — L-31 owner update (owner package 12-11, 11 Dec):
 * where a code given at sign-up WITH NO PLAN goes once the account exists.
 * src/app/redeem/page.tsx reads the rows and calls this; the sign-up's code
 * box hands the code there (src/lib/pricing/plansStep.ts, REDEEM_PATH).
 *
 * The owner: «عند عدم الانطباق يشرح السبب ويعرض المنتج المؤهل بزر يواصل
 * الرحلة بنفس الكود والحساب، ولا يستهلكه». So, from the existing rules only
 * (no new coupon engine):
 *   - a free-month campaign's code → its plan's checkout with the code
 *     (couponWrongPlace.trialWrongPlaceReply — for the advocates' campaign
 *     this is LIBRARY_TRIAL_ACTIVATE_HREF, which waits for the licence);
 *   - an open grant code (free plan, points, library days, days + points;
 *     grantCodeOpen) → "activate": the page shows what it grants and a button
 *     that calls the existing POST /api/v1/coupons/redeem — on a click, never
 *     on arrival;
 *   - a discount code → evaluateCoupon over every (item, billing) the book
 *     sells this account type: exactly one → that checkout with the code;
 *     several → "pick" (what the code is, and those products, each a checkout
 *     link with the code); none → the sentence checkout gives (the one
 *     «invalid» sentence for a closed / used / other-audience code, so the
 *     page never tells which codes exist).
 * No after-discount price is shown here: the checkout's preview is the only
 * exact one (founder discount, upgrade credit, a full discount change it).
 *
 * Pure: relative imports only, no reads and no writes (couponDestination.test.ts).
 * Never names a code (couponCodeLiterals.test.ts).
 */
import { PAYABLE_ITEMS, buyerAllowed, formatHalalas, quote, type Billing, type PayableItem } from "./catalog.ts";
import { checkoutHref } from "./checkoutView.ts";
import { evaluateCoupon, grantCodeOpen, sarToHalalas, type CouponRow } from "./couponRules.ts";
import { grantablePlan, isGrantCouponType } from "./couponGrantRules.ts";
import { itemIsDiscounted } from "./couponServer.ts";
import { SERVICES_SCOPE, storedScope } from "./couponProducts.ts";
import { DISCOUNT_KIND_PLACES, trialWrongPlaceReply } from "./couponWrongPlace.ts";
import { PRICING_HREF, PRICING_LINK_AR } from "./accountCouponView.ts";
import type { LibraryTrialCampaignRow } from "../library/libraryTrialCore.ts";
import { BILLING_LABEL_AR, PRICE_BOOK, type BookEntry } from "../pricing/priceBook.ts";

/** A good code that discounts nothing this account type buys. */
export const CODE_FOR_NOTHING_HERE_AR = "هذا الكود لا ينطبق على أي باقة متاحة لنوع حسابك، ولم يُستهلك.";

/** The pick screen's line: the exact price after the code is the checkout's. */
export const PICK_PRICE_NOTE_AR = "السعر بعد الخصم يظهر في صفحة الدفع، قبل أي دفع. ولا يُستهلك الكود إلا بإتمام الدفع.";

/** The activation screen's line. */
export const ACTIVATE_NOTE_AR = "يُفعَّل الكود عند الضغط على «تفعيل الكود»، ولا يُستهلك قبل ذلك.";

export interface PickOption {
  itemId: string;
  billing: Billing;
  labelAr: string;
  billingAr: string;
  /** The price the book lists now (before VAT and before the code). */
  priceAr: string;
  /** The checkout, with the code. */
  href: string;
}

export type CodeDestination =
  | { kind: "go"; href: string }
  | { kind: "activate"; code: string; whatAr: string }
  | { kind: "pick"; code: string; whatAr: string; options: PickOption[]; services?: boolean }
  | { kind: "refused"; messageAr: string; href?: string; hrefLabel?: string };

export interface DestinationFacts {
  /** profiles.user_type of the signed-in account. */
  userType: string | null;
  now: Date;
  /** couponServer.alreadyUsed: a paid or refunded order of his carried this code. */
  alreadyUsed: boolean;
  /** couponServer.hasEarlierPaidOrder (read only for a first-order code). */
  hasEarlierPaidOrder: boolean;
  catalog?: Readonly<Record<string, PayableItem>>;
  book?: Readonly<Record<string, BookEntry>>;
}

/**
 * Merge review M-8: /redeem takes gift codes as well as discount codes, so its
 * «invalid» sentence names neither (checkout's COUPON_INVALID_AR says «كود الخصم»).
 */
export const CODE_INVALID_AR = "الكود غير صالح أو منتهي الصلاحية.";

const INVALID: CodeDestination = Object.freeze({ kind: "refused", messageAr: CODE_INVALID_AR });

function withCode(href: string, code: string): string {
  return `${href}&coupon=${encodeURIComponent(code)}`;
}

/** A free-month campaign's code: its plan's checkout with the code; the invalid sentence when that plan is not on sale. */
export function campaignCodeDestination(campaign: Pick<LibraryTrialCampaignRow, "coupon_code" | "plan_ref">): CodeDestination {
  const reply = trialWrongPlaceReply(campaign);
  return "href" in reply.body ? { kind: "go", href: reply.body.href } : INVALID;
}

/** What a grant code gives, in a line (the activation's own answer names the exact days / points). */
function grantWhatAr(row: CouponRow & { plan_granted?: unknown }, catalog: Readonly<Record<string, PayableItem>>): string {
  if (row.discount_type === "plan_upgrade") {
    const billing = row.metadata?.grant_billing;
    const plan = grantablePlan(row.plan_granted, billing, catalog);
    return plan && typeof billing === "string"
      ? `كود تفعيل مجاني: «${plan.labelAr}» — ${BILLING_LABEL_AR[billing as Billing] ?? ""}`.trim()
      : "كود تفعيل مجاني لباقة";
  }
  if (row.discount_type === "points_grant") return "كود هدية: نقاط تُضاف إلى رصيدك";
  if (row.discount_type === "library_days") return "كود هدية: أيام إضافية في المكتبة القانونية";
  return "كود هدية: أيام في المكتبة القانونية ونقاط";
}

/** «كود خصم ١٠٪ على المكتبة» — the row's value (a percentage within its cap, or an amount) and the kinds it was found for. */
function discountWhatAr(row: CouponRow, kinds: ReadonlySet<string>): string {
  const value = Number(row.discount_value);
  const capRaw = Number(row.max_discount_pct);
  const cap = Number.isFinite(capRaw) && capRaw > 0 ? Math.min(capRaw, 100) : 25;
  const amount =
    row.discount_type === "percentage"
      ? `${toArabicDigits(String(Math.min(value, cap)))}٪`
      : `بقيمة ${formatHalalas(sarToHalalas(value))}`;
  const places = (Object.keys(DISCOUNT_KIND_PLACES) as Array<keyof typeof DISCOUNT_KIND_PLACES>)
    .filter((k) => kinds.has(k))
    .map((k) => DISCOUNT_KIND_PLACES[k].labelAr);
  return `كود خصم ${amount}${places.length > 0 ? ` على ${places.join(" و")}` : ""}`;
}

function toArabicDigits(latin: string): string {
  return latin.replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]).replace(".", "٫");
}

/**
 * Where a coupon row's code goes for this account: "activate" for an open
 * grant code, "go" / "pick" / "refused" for a discount code (see the header).
 */
export function couponCodeDestination(row: (CouponRow & { plan_granted?: unknown }) | null, facts: DestinationFacts): CodeDestination {
  if (!row) return INVALID;
  const catalog = facts.catalog ?? PAYABLE_ITEMS;
  const book = facts.book ?? PRICE_BOOK;
  if (isGrantCouponType(row.discount_type)) {
    if (!grantCodeOpen(row, { userType: facts.userType, now: facts.now })) return INVALID;
    return { kind: "activate", code: row.code, whatAr: grantWhatAr(row, catalog) };
  }
  if (row.discount_type !== "fixed" && row.discount_type !== "percentage") return INVALID;

  const options: PickOption[] = [];
  const kinds = new Set<string>();
  let usable = false;
  for (const item of Object.values(catalog)) {
    if (!item.onSale || !buyerAllowed(item, facts.userType)) continue;
    for (const billing of Object.keys(item.prices) as Billing[]) {
      const q = quote(item.id, billing, catalog, facts.now);
      if (!q.ok) continue;
      const decision = evaluateCoupon(row, {
        netHalalas: q.netHalalas,
        kind: item.kind,
        userType: facts.userType,
        alreadyUsed: facts.alreadyUsed,
        itemDiscounted: itemIsDiscounted(item.id, billing, facts.now, book),
        hasEarlierPaidOrder: facts.hasEarlierPaidOrder,
        itemId: item.id,
        now: facts.now,
      });
      if (!decision.ok) {
        if (decision.reason !== "invalid") usable = true;
        continue;
      }
      const href = checkoutHref(item.id, billing, true, true);
      if (!href) continue;
      usable = true;
      kinds.add(item.kind);
      options.push({
        itemId: item.id,
        billing,
        labelAr: item.labelAr,
        billingAr: BILLING_LABEL_AR[billing] ?? "",
        priceAr: formatHalalas(q.netHalalas),
        href: withCode(href, row.code),
      });
    }
  }
  if (usable && storedScope(row.metadata)?.includes(SERVICES_SCOPE) && !row.excluded_kinds?.includes("service") && Number(row.max_discount_pct) < 100) {
    if (!options.length) return { kind: "go", href: DISCOUNT_KIND_PLACES.service.href };
    kinds.add("service");
    return { kind: "pick", code: row.code, whatAr: discountWhatAr(row, kinds), options, services: true };
  }
  if (options.length === 1) return { kind: "go", href: options[0].href };
  if (options.length > 1) return { kind: "pick", code: row.code, whatAr: discountWhatAr(row, kinds), options };
  // closed, used, another audience, first order taken: the one sentence (checkout's)
  if (!usable) return INVALID;
  return { kind: "refused", messageAr: CODE_FOR_NOTHING_HERE_AR, href: PRICING_HREF, hrefLabel: PRICING_LINK_AR };
}
