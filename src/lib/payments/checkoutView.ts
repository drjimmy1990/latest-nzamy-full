/**
 * checkoutView.ts — the pure half of the /checkout screen and of the buy
 * buttons that lead to it (Moyasar payments B1, Task 7).
 *
 *   - checkoutHref: where a buy button goes. A signed-in buyer with the
 *     Moyasar gateway on goes to /checkout for an item PAYABLE_ITEMS sells;
 *     otherwise null, and the button keeps today's request flow (owner ٢٤٦).
 *   - what the screen says about an item: the VAT sentence, the points and
 *     their validity for a top-up, the library's access length, and the
 *     founder membership's grants. Firm plans promise no seats.
 *   - moyasarInitConfig: the Moyasar.init config. The intent is created by
 *     POST /api/v1/payments/checkout (src/lib/payments/checkoutCore.ts);
 *     on_initiating hands Moyasar that intent AND the order id as the
 *     payment's metadata.order_id — without it fulfilment rejects the payment
 *     as order_mismatch.
 *
 * Pure: relative imports only, so `node --test` loads it
 * (checkoutView.test.ts).
 */

import { formatHalalas, resolveItem, sellableItem, type Billing, type PayableItem, type VatMode } from "./catalog.ts";
import type { CheckoutResponse } from "./checkoutRules.ts";
import { VAT_NOTICE, VAT_UNREGISTERED_NOTICE } from "../pricing/vatNotice.ts";
import { BILLING_LABEL_AR, isBilling, isFounderPlan } from "../pricing/priceBook.ts";
import { FOUNDER_CREDITS, FOUNDER_LIBRARY_DAYS, FOUNDER_MEMBERSHIP_MONTHS } from "../membership/founderPlan.ts";
import { libraryExpiryLockLineAr } from "../points/pointsExpiryNotice.ts";
import { libraryPlanCheckoutGateLineAr } from "../library/pointsGate.ts";
import { DEFAULT_LIBRARY_PLAN_POINTS } from "../points/pointsSettings.ts";
import { TOPUP_SPEND_REFUND_LINE_AR } from "./billingView.ts";
import { freeMemoRangeAr } from "../membership/freeMemo.ts";
import { LAWS_OFFER_ITEM_ID } from "../campaigns/lawsOfferStage.ts";
import { LAWS_OFFER_CHECKOUT_NOTES_AR } from "../campaigns/lawsOfferCheckout.ts";

// ── the buy buttons ─────────────────────────────────────────────────────────

/**
 * The billing an item is bought with from a /pricing toggle value: plans keep
 * monthly / yearly; top-ups and library plans are a single payment ("once")
 * whatever the toggle says. Null when the item offers nothing that fits.
 */
export function checkoutBillingFor(item: Pick<PayableItem, "prices">, billing: Billing): Billing | null {
  if (Object.hasOwn(item.prices, billing)) return billing;
  if (billing !== "once" && Object.hasOwn(item.prices, "once")) return "once";
  return null;
}

/**
 * `/checkout?item=<id>&billing=<b>` for a signed-in buyer while the gateway is
 * on, for an item sold online; null keeps the existing request flow (guests,
 * gateway off, every plan that is not sold online — /contact CTAs, the firm
 * library, provider tiers… — and a retired item, which still resolves for old
 * orders but is never sold).
 */
export function checkoutHref(
  planId: string,
  billing: Billing,
  gatewayEnabled: boolean,
  signedIn: boolean,
): string | null {
  if (!gatewayEnabled || !signedIn) return null;
  const item = sellableItem(planId);
  if (!item) return null;
  const chosen = checkoutBillingFor(item, billing);
  if (!chosen) return null;
  return `/checkout?item=${encodeURIComponent(planId)}&billing=${chosen}`;
}

/**
 * GET /api/v1/payments/status as usePaymentsStatus returns it. Only the
 * Moyasar provider can take a checkout: the stub gateway (local / staging)
 * reports disabled:false, but POST /api/v1/payments/checkout answers 503 for
 * it. While the status is still loading the gateway counts as off.
 */
export function gatewayAllowsCheckout(status: {
  disabled: boolean;
  provider: string | null;
  loading?: boolean;
}): boolean {
  return status.loading !== true && status.disabled === false && status.provider === "moyasar";
}

/**
 * Batch l8 (owner 18 Nov, item 1.1 / test ج5): while online payment is not
 * switched on for this viewer, the founder campaign and the buy buttons say
 * «البيع متوقف مؤقتاً» with a short reason — never a dead button without an
 * explanation. Read from the runtime payments_gateway flag (the viewer's
 * GET /api/v1/payments/status: test mode is "off" for the public).
 */
export const SALE_PAUSED_AR = "البيع متوقف مؤقتاً";
export const SALE_PAUSED_REASON_AR = "لم يُفعَّل الدفع الإلكتروني بعد، ويُفتح الشراء فور تفعيله";
export const SALE_PAUSED_LINE_AR = `${SALE_PAUSED_AR} — ${SALE_PAUSED_REASON_AR}`;
/** The /pricing and library buy buttons still send a request while sale is paused (owner ٢٤٦) — said plainly. */
export const SALE_PAUSED_REQUEST_NOTE_AR = `${SALE_PAUSED_LINE_AR}. زر الاشتراك يرسل طلبك إلى فريق نظامي ليتواصل معك، ولا يُخصم أي مبلغ.`;

/** True once the status has loaded and it cannot take a checkout (off, test mode for the public, the stub). */
export function saleGatewayPaused(status: { disabled: boolean; provider: string | null; loading?: boolean }): boolean {
  return status.loading !== true && !gatewayAllowsCheckout(status);
}

export type BuyAction = { kind: "checkout"; href: string } | { kind: "wait" } | { kind: "request" };

/**
 * What a signed-in buy button does: "checkout" → /checkout; "request" →
 * today's entitlement request; "wait" → nothing yet, because the item is sold
 * online but the gateway status has not loaded — a click then must not file a
 * request the payer did not mean (it would be a request instead of a payment).
 * Items not sold online never wait: the gateway does not concern them.
 */
export function buyButtonAction(
  planId: string,
  billing: Billing,
  status: { disabled: boolean; provider: string | null; loading?: boolean },
  signedIn: boolean,
): BuyAction {
  if (!signedIn || checkoutHref(planId, billing, true, true) === null) return { kind: "request" };
  if (status.loading === true) return { kind: "wait" };
  const href = checkoutHref(planId, billing, gatewayAllowsCheckout(status), signedIn);
  return href ? { kind: "checkout", href } : { kind: "request" };
}

// ── the query string ────────────────────────────────────────────────────────

function first(v: string | readonly string[] | undefined): string | null {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === "string" && s.length > 0 && s.length <= 64 ? s : null;
}

/**
 * `?item=&billing=` of /checkout: an item on sale, with a billing it is sold
 * in. A refusal says `notForSale` when the book knows the item and either it
 * is retired or this billing is a retired cycle of it (lawyer-pro monthly):
 * the page then says «لم يعد هذا المنتج متاحاً للشراء», as the POST's 410.
 */
export function parseCheckoutQuery(
  item: string | readonly string[] | undefined,
  billing: string | readonly string[] | undefined,
): { ok: true; itemId: string; billing: Billing } | { ok: false; notForSale?: true } {
  const itemId = first(item);
  const b = first(billing);
  if (!itemId || !b || !isBilling(b)) return { ok: false };
  // l28 Track O: the paid welcome month is not on sale generically; billed once, the page asks its gate
  if (itemId === LAWS_OFFER_ITEM_ID) return b === "once" && resolveItem(itemId) ? { ok: true, itemId, billing: b } : { ok: false };
  // release 30 (track B): extra named library seats are priced by the page from the entity's positions; yearly only
  if (itemId === "library-seats") return b === "yearly" && resolveItem(itemId) ? { ok: true, itemId, billing: b } : { ok: false };
  const sold = sellableItem(itemId);
  if (sold && Object.hasOwn(sold.prices, b)) return { ok: true, itemId, billing: b };
  const known = resolveItem(itemId);
  if (known && Object.hasOwn(known.listedPrices, b)) return { ok: false, notForSale: true };
  return { ok: false };
}

// ── what the screen says ────────────────────────────────────────────────────

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/** 1500 → «١٬٥٠٠» */
function arabicNumber(n: number): string {
  return String(n)
    .replace(/\B(?=(\d{3})+(?!\d))/g, "٬")
    .replace(/[0-9]/g, (d) => ARABIC_DIGITS[Number(d)]);
}

/** 3 → «٣ أشهر», 12 → «١٢ شهراً» (the wording of the top-up cards). */
function monthsAr(n: number): string {
  if (n === 1) return "شهر واحد";
  if (n === 2) return "شهران";
  return n <= 10 ? `${arabicNumber(n)} أشهر` : `${arabicNumber(n)} شهراً`;
}

/** A plan cycle's length, as the bundle's checkout line says it. */
const CYCLE_TEXT_AR: Partial<Record<Billing, string>> = {
  quarterly: "٣ أشهر",
  semiannual: "٦ أشهر",
  yearly: "سنة",
};

/** 90 → «٩٠ يوماً», 7 → «٧ أيام» */
function daysAr(n: number): string {
  if (n === 1) return "يوم واحد";
  if (n === 2) return "يومان";
  return n <= 10 ? `${arabicNumber(n)} أيام` : `${arabicNumber(n)} يوماً`;
}

/** 100 → «١٠٠ نقطة», 5 → «٥ نقاط» */
function pointsAr(n: number): string {
  if (n === 1) return "نقطة واحدة";
  if (n === 2) return "نقطتان";
  return n <= 10 ? `${arabicNumber(n)} نقاط` : `${arabicNumber(n)} نقطة`;
}

/**
 * l12 (owner Q87, RAW[61][76]): «النقطة = ريال واحد قبل الضريبة» — shown on
 * the top-up popup and checkout, and in /terms (section ٦). Prices are
 * VAT-exclusive (answer ٢٥٨), so a point is one riyal before the 15 %.
 */
export const POINT_VALUE_LINE_AR = "النقطة = ريال سعودي واحد قبل ضريبة القيمة المضافة";

/**
 * The lines the screen shows under the item's name: what the catalog grants
 * and nothing more. Firm plans get no line — their seats are not sold here.
 */
export function checkoutItemNotes(
  item: PayableItem,
  ctx: { libraryMinPoints?: number | null; libraryQuestionPoints?: number | null; billing?: Billing } = {},
): string[] {
  // l28 Track O: the paid welcome month says what its own grant gives
  if (item.id === LAWS_OFFER_ITEM_ID) return [...LAWS_OFFER_CHECKOUT_NOTES_AR];
  if (item.kind === "topup") {
    const notes: string[] = [];
    // The label already names the points («شحن ٢٥٠ (٣٠٠ نقطة)»): no second line.
    if (typeof item.points === "number" && !item.labelAr.includes(pointsAr(item.points))) {
      notes.push(pointsAr(item.points));
    }
    if (typeof item.pointsValidityMonths === "number") {
      notes.push(`صالحة ${monthsAr(item.pointsValidityMonths)} من تاريخ الشراء`);
    }
    // l12 (owner Q87, RAW[61]): the point's value, on every top-up screen
    notes.push(POINT_VALUE_LINE_AR);
    // Owner ٢٠٦ (batch l14): the spend order and what it means for a refund
    notes.push(TOPUP_SPEND_REFUND_LINE_AR);
    if (typeof item.pointsValidityMonths === "number") {
      // l11 O7 (register 49, founder terms ١٢): only for a holder of a gated
      // library plan — the page passes the minimum then (0 = gate off: no line)
      const lock = libraryExpiryLockLineAr(ctx.libraryMinPoints, "this_topup");
      if (lock) notes.push(lock);
    }
    return notes;
  }
  if (item.kind === "library" && typeof item.libraryDays === "number") {
    const notes = [`وصول إلى المكتبة القانونية لمدة ${daysAr(item.libraryDays)}`];
    // Owner 06 ج6 + ٩٣ (batch l12): the 50-point rule, said before paying —
    // and, for the quarterly plan whose points equal the minimum, that the
    // first assistant question locks the full text. Only when the page
    // passed the minimum (0 = gate off: no line).
    const gate = libraryPlanCheckoutGateLineAr(
      DEFAULT_LIBRARY_PLAN_POINTS[item.id] ?? null,
      ctx.libraryMinPoints ?? null,
      ctx.libraryQuestionPoints ?? null,
    );
    if (gate) notes.push(gate);
    return notes;
  }
  // Owner v9 (16 Dec 2026, file 10 §2–3): what the year and the seat give
  if (isFounderPlan(item)) {
    return [
      item.grantsPlan === "ind-ai"
        ? "الباقة الذكية لمدة سنة: ٦٠ سؤالاً و٥ عقود مبسّطة (قيد التفعيل) في سنة الاشتراك"
        : "باقة الشركات الاحترافية لمدة سنة، لخمسة مستخدمين",
      item.grantsPlan === "ind-ai" ? FOUNDER_PLAN_DISCOUNT_LINE_AR : FOUNDER_BUSINESS_DISCOUNT_LINE_AR,
      FOUNDER_PLAN_FIRST_YEAR_LINE_AR,
    ];
  }
  if (item.kind === "plan" && ctx.billing && item.libraryByBilling) {
    // Batch l14: the ERP + library bundle — the library pass this cycle
    // brings, and the 50-point rule that comes with any library grant.
    const part = Object.hasOwn(item.libraryByBilling, ctx.billing) ? item.libraryByBilling[ctx.billing] : undefined;
    if (!part) return [];
    const notes = [
      `إدارة المكتب لمدة ${CYCLE_TEXT_AR[ctx.billing] ?? "الدورة المختارة"}`,
      `وصول إلى المكتبة القانونية لمدة ${daysAr(part.days)}`,
    ];
    const gate = libraryPlanCheckoutGateLineAr(
      DEFAULT_LIBRARY_PLAN_POINTS[part.planRef] ?? null,
      ctx.libraryMinPoints ?? null,
      ctx.libraryQuestionPoints ?? null,
    );
    if (gate) notes.push(gate);
    return notes;
  }
  if (item.kind === "membership") {
    // P3 founder membership: what founder_activate (20261101_10) grants, nothing more
    return [
      `عضوية لمدة ${monthsAr(FOUNDER_MEMBERSHIP_MONTHS)} من تاريخ التفعيل`,
      `${arabicNumber(FOUNDER_CREDITS.drafting_work)} أعمال بالصائغ القانوني`,
      `وصول إلى المكتبة القانونية لمدة ${daysAr(FOUNDER_LIBRARY_DAYS)}`,
    ];
  }
  return [];
}

/** Owner v9 (file 10 §2–3): the client founder's continuing 15 %. */
export const FOUNDER_PLAN_DISCOUNT_LINE_AR =
  "خصم ١٥٪ قبل الضريبة على شحن النقاط والخدمات الإضافية التي تبيعها المنصة نفسها، ما دام اشتراكك السنوي مستمراً؛ وإن وُجد عرض عام أكبر فالأقل سعراً وحده، ولا يُجمع خصمان";
/** Owner v10 (19 Dec 2026, R30 Q6): the company founder's 15 % comes with the pack's bonus points (topupDiscountKeepsBonus). */
export const FOUNDER_BUSINESS_DISCOUNT_LINE_AR =
  "خصم ١٥٪ قبل الضريبة على شحن النقاط مع نقاط المكافأة معاً، وعلى الخدمات الإضافية التي تبيعها المنصة نفسها، ما دام اشتراكك السنوي مستمراً؛ وإن وُجد عرض عام أكبر فالأقل سعراً وحده، ولا يُجمع خصمان";
export const FOUNDER_PLAN_FIRST_YEAR_LINE_AR =
  "هذا السعر للسنة الأولى وحدها، ولا تُخصم أي دفعة تلقائياً عند انتهائها";

/**
 * l11 O7: the in-tool top-up modal reads no account data before the pack is
 * chosen, so it says the rule for library subscribers in general.
 */
export const TOPUP_LIBRARY_EXPIRY_GENERIC_AR =
  "لمشتركي المكتبة: فتح المكتبة مشروط ببقاء رصيدك فوق الحد الأدنى من النقاط، فانتهاء صلاحية الشحنة قد يُقفل التصفح حتى تشحن من جديد.";

/** «اشتراك شهري» / «اشتراك ربع سنوي» / «اشتراك نصف سنوي» / «اشتراك سنوي» / «دفعة واحدة» */
export function billingLabelAr(billing: Billing): string {
  return billing === "once" ? BILLING_LABEL_AR.once : `اشتراك ${BILLING_LABEL_AR[billing]}`;
}

/**
 * The VAT sentence beside the listed price, before the server has quoted:
 * the one notice (٢٥٨) — every price is VAT-exclusive, whoever buys.
 */
export function listedVatNotice(item: PayableItem, vatRegistered: boolean | null = true): string | null {
  void item;
  // l16 (A-01): no 15 % before the platform's VAT number is saved; nothing while unknown
  if (vatRegistered === null) return null;
  return vatRegistered ? VAT_NOTICE.exclusive.ar : VAT_UNREGISTERED_NOTICE.ar;
}

/**
 * The VAT sentence for the quote POST /api/v1/payments/checkout returned
 * (always exclusive since ٢٥٨). l16 (A-01): a quote with no VAT (0 halalas —
 * no VAT number saved yet) says so in the owner's words, never «0 %».
 */
export function quoteVatNotice(mode: VatMode, vatHalalas?: number): string {
  void mode;
  return vatHalalas === 0 ? VAT_UNREGISTERED_NOTICE.ar : VAT_NOTICE.exclusive.ar;
}

// ── the checkout answer ─────────────────────────────────────────────────────

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const isText = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/**
 * A 200 body of POST /api/v1/payments/checkout, checked before the form is
 * built from it; anything malformed is null (the screen says the payment
 * could not start). Moyasar refuses amounts under 100 halalas. The callback
 * URL must be the server's http(s) result URL for this very order.
 */
export function parseCheckoutResponse(body: unknown): CheckoutResponse | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const q = b.quote as Record<string, unknown> | null | undefined;
  if (!isText(b.orderId) || !isText(b.intentId) || !isText(b.clientSecret)) return null;
  if (!isText(b.publishableKey) || !/^pk_(test|live)_/.test(b.publishableKey)) return null;
  if (!isInt(b.amountHalalas) || b.amountHalalas < 100 || !isText(b.descriptionAr)) return null;
  if (typeof b.saveCard !== "boolean") return null;
  if (typeof q !== "object" || q === null || !isInt(q.net) || !isInt(q.vat) || !isInt(q.total)) return null;
  // ٢٥٨: the server quotes every item VAT-exclusive; anything else is not this server's answer.
  if (q.vatMode !== "exclusive") return null;
  if (q.total !== b.amountHalalas) return null;
  if (!isText(b.callbackUrl) || !/^https?:\/\/[^/?#]+\/payments\/result\?order=/.test(b.callbackUrl)) return null;
  if (!b.callbackUrl.endsWith(`?order=${encodeURIComponent(b.orderId)}`)) return null;
  const expiresAt = b.expiresAt === undefined || b.expiresAt === null ? null : b.expiresAt;
  if (expiresAt !== null && !isText(expiresAt)) return null;
  // review H1: a seat hold is a whole number of milliseconds up to an hour, or absent
  if (b.seatHoldMs !== undefined && (!isInt(b.seatHoldMs) || b.seatHoldMs < 1 || b.seatHoldMs > 60 * 60 * 1000)) return null;
  // P7: a couponed quote carries listNet / discount / couponCode, all three,
  // and listNet − discount must be the charged net.
  const hasCoupon = q.discount !== undefined || q.couponCode !== undefined;
  if (hasCoupon) {
    if (!isInt(q.listNet) || !isInt(q.discount) || !isText(q.couponCode)) return null;
    if (q.discount <= 0 || q.listNet - q.discount !== q.net) return null;
  }
  // l12: the server's other optional figures (checkoutCore step 8) were
  // dropped here, and a founder / upgrade quote — listNet without a coupon —
  // was refused outright, so its checkout never opened. Each is now kept when
  // it is a whole non-negative number; listNet alone (no coupon) needs the
  // founder discount, the yearly subscriber's or the upgrade credit beside it.
  const founderDiscount = q.founderDiscount;
  const annualDiscount = q.annualDiscount;
  const prorationCredit = q.prorationCredit;
  for (const v of [founderDiscount, annualDiscount, prorationCredit, q.launchListNet, q.topupPoints, q.bonusPoints]) {
    if (v !== undefined && !isInt(v)) return null;
  }
  if (!hasCoupon && q.listNet !== undefined) {
    if (!isInt(q.listNet) || (founderDiscount === undefined && annualDiscount === undefined && prorationCredit === undefined)) return null;
  }
  // r29: the subscriber's discount stands alone and must add up to the charged net
  if (isInt(annualDiscount) && annualDiscount > 0 && (!isInt(q.listNet) || q.listNet - annualDiscount !== q.net)) return null;
  const extras = {
    ...(!hasCoupon && isInt(q.listNet) ? { listNet: q.listNet } : {}),
    ...(isInt(founderDiscount) && founderDiscount > 0 ? { founderDiscount } : {}),
    ...(isInt(annualDiscount) && annualDiscount > 0 ? { annualDiscount } : {}),
    ...(isInt(prorationCredit) && prorationCredit > 0 ? { prorationCredit } : {}),
    ...(isInt(q.launchListNet) ? { launchListNet: q.launchListNet } : {}),
    ...(isInt(q.topupPoints) ? { topupPoints: q.topupPoints } : {}),
    ...(isInt(q.bonusPoints) ? { bonusPoints: q.bonusPoints } : {}),
  };
  return {
    orderId: b.orderId,
    intentId: b.intentId,
    clientSecret: b.clientSecret,
    publishableKey: b.publishableKey,
    amountHalalas: b.amountHalalas,
    descriptionAr: b.descriptionAr,
    saveCard: b.saveCard,
    quote: hasCoupon
      ? {
          net: q.net,
          vat: q.vat,
          total: q.total,
          vatMode: q.vatMode,
          listNet: q.listNet as number,
          discount: q.discount as number,
          couponCode: q.couponCode as string,
          ...extras,
        }
      : { net: q.net, vat: q.vat, total: q.total, vatMode: q.vatMode, ...extras },
    callbackUrl: b.callbackUrl,
    expiresAt,
    ...(isInt(b.seatHoldMs) ? { seatHoldMs: b.seatHoldMs } : {}),
  };
}

// ── the held intent ─────────────────────────────────────────────────────────

/**
 * An intent lives one hour from creation (checkoutRules.ts). Without an
 * expires_at, a payer who presses pay later than this after «متابعة الدفع»
 * gets a new intent first.
 */
export const INTENT_REFRESH_MS = 50 * 60 * 1000;

/** With an expires_at, the intent is replaced this long before it lapses. */
export const INTENT_EXPIRY_MARGIN_MS = 10 * 60 * 1000;

/**
 * Release 30 (review H1): an order holding a founder seat is renewed when
 * less than this is left of the hold, so a 3-D Secure step started now
 * still ends inside it. The new checkout re-reserves (founder_plan_reserve
 * moves a live hold to the new order with 15 fresh minutes); with no seat
 * left it refuses, and nothing is charged.
 */
export const SEAT_HOLD_MARGIN_MS = 8 * 60 * 1000;

/**
 * True when the held intent must be replaced before paying: within
 * INTENT_EXPIRY_MARGIN_MS of its expires_at, or — when Moyasar sent none or
 * an unreadable one — INTENT_REFRESH_MS after it was received.
 */
export function intentNeedsRefresh(
  resp: Pick<CheckoutResponse, "expiresAt" | "seatHoldMs">,
  receivedAt: number,
  now: number,
): boolean {
  // measured on the payer's own clock from when the answer arrived, so a wrong device clock cannot skip it
  if (typeof resp.seatHoldMs === "number" && now - receivedAt >= resp.seatHoldMs - SEAT_HOLD_MARGIN_MS) return true;
  const expires = resp.expiresAt ? Date.parse(resp.expiresAt) : Number.NaN;
  if (Number.isFinite(expires)) return now >= expires - INTENT_EXPIRY_MARGIN_MS;
  return now - receivedAt >= INTENT_REFRESH_MS;
}

/**
 * After a refresh: "proceed" pays with the new intent when it charges exactly
 * what the payer was shown; "confirm" stops the payment so the screen shows
 * the new figures first (a price or VAT rule changed in between).
 */
export function refreshDecision(
  shown: Pick<CheckoutResponse, "amountHalalas" | "quote">,
  fresh: Pick<CheckoutResponse, "amountHalalas" | "quote">,
): "proceed" | "confirm" {
  const same =
    shown.amountHalalas === fresh.amountHalalas &&
    shown.quote.net === fresh.quote.net &&
    shown.quote.vat === fresh.quote.vat &&
    shown.quote.total === fresh.quote.total &&
    shown.quote.vatMode === fresh.quote.vatMode;
  return same ? "proceed" : "confirm";
}

/**
 * True for every report the Moyasar form passes to on_failure: the next
 * attempt needs a new checkout (order + intent). Moyasar documents on_failure
 * as receiving a STRING message, and the form also passes objects (a failed
 * payment, since a declined card consumes the intent; Moyasar's
 * intent_not_fulfillable; an API or network error). The shape cannot reliably
 * tell a used-up intent apart, so any on_failure call drops the held intent
 * (B1 final review); the server supersedes the earlier order.
 * Batch l18 (LIVE-14): the report itself is no longer dropped — on_failure
 * hands it to onNeedsNewCheckout, and /checkout shows its reason in Arabic
 * (gatewayErrorAr.ts) above «متابعة الدفع».
 */
export function needsNewCheckout(reported: unknown): boolean {
  void reported;
  return true;
}

// ── the Moyasar form ────────────────────────────────────────────────────────

export type MoyasarMethod = "creditcard" | "applepay";

/**
 * Apple Pay only with a publishable key AND NEXT_PUBLIC_APPLE_PAY_ENABLED set
 * to exactly "true" (the domain must be registered with Moyasar first).
 */
export function moyasarMethods(publishableKey: string, applePayFlag: string | undefined): MoyasarMethod[] {
  return publishableKey && applePayFlag === "true" ? ["creditcard", "applepay"] : ["creditcard"];
}

/** What on_initiating returns: only keys Moyasar lets it change. */
export interface InitiatingResult {
  payment_intent: { id: string; client_secret: string };
  amount: number;
  metadata: { order_id: string };
  callback_url: string;
}

export function initiatingResult(resp: CheckoutResponse): InitiatingResult {
  return {
    payment_intent: { id: resp.intentId, client_secret: resp.clientSecret },
    amount: resp.amountHalalas,
    metadata: { order_id: resp.orderId },
    callback_url: resp.callbackUrl,
  };
}

export interface MoyasarInitConfig {
  element: string;
  amount: number;
  currency: "SAR";
  description: string;
  publishable_api_key: string;
  callback_url: string;
  metadata: { order_id: string };
  methods: MoyasarMethod[];
  supported_networks: ("mada" | "visa" | "mastercard")[];
  language: "ar";
  use_payment_intent: true;
  on_initiating: () => Promise<InitiatingResult | false>;
  on_failure: (reported: unknown) => Promise<void>;
  credit_card: { save_card: boolean };
  apple_pay: { country: "SA"; label: "NEZAMY"; validate_merchant_url: string };
}

/**
 * The Moyasar.init config for one checkout response.
 *
 * `callback_url` is the server's (resp.callbackUrl, built from
 * NEXT_PUBLIC_SITE_URL — the intent's own); the form requires one although
 * Moyasar uses the intent's. `initiate` returns the intent to pay with — the
 * one held, or a new one near expiry — or null, which makes on_initiating
 * answer false (no payment). `onNeedsNewCheckout` runs on every on_failure
 * report, a string message or an object (needsNewCheckout).
 *
 * moyasar-payment-form 2.3.0 accepts on_initiating / on_failure only as async
 * functions (it checks the constructor name), so both are `async`.
 *
 * metadata.order_id is set twice on purpose: the form builds the fulfil body
 * as {amount, currency, description, publishable_api_key, metadata (from
 * init)} overlaid with the data and then with on_initiating's result, so the
 * init value is the floor and on_initiating's (which names a refreshed order)
 * wins.
 */
export function moyasarInitConfig(
  resp: CheckoutResponse,
  opts: {
    element: string;
    applePayFlag: string | undefined;
    initiate: () => Promise<CheckoutResponse | null>;
    /** l18 (LIVE-14): handed the form's report, so the screen can say why the payment was refused. */
    onNeedsNewCheckout: (reported: unknown) => void;
  },
): MoyasarInitConfig {
  return {
    element: opts.element,
    amount: resp.amountHalalas,
    currency: "SAR",
    description: resp.descriptionAr,
    publishable_api_key: resp.publishableKey,
    callback_url: resp.callbackUrl,
    metadata: { order_id: resp.orderId },
    methods: moyasarMethods(resp.publishableKey, opts.applePayFlag),
    supported_networks: ["mada", "visa", "mastercard"],
    language: "ar",
    use_payment_intent: true,
    on_initiating: async () => {
      const current = await opts.initiate();
      if (!current) return false;
      return initiatingResult(current);
    },
    on_failure: async (reported: unknown) => {
      if (needsNewCheckout(reported)) opts.onNeedsNewCheckout(reported);
    },
    credit_card: { save_card: resp.saveCard },
    apple_pay: {
      country: "SA",
      label: "NEZAMY",
      validate_merchant_url: "https://api.moyasar.com/v1/applepay/initiate",
    },
  };
}

// ── the coupon field (P7) ───────────────────────────────────────────────────

/** What POST /api/v1/coupons/validate answers (halalas), checked like the checkout response. */
export interface CouponPreview {
  code: string;
  listNet: number;
  discount: number;
  net: number;
  vat: number;
  total: number;
  /**
   * l11 O8: the server answered `source: "founder"` — the founder member's
   * discount is larger than the coupon, so the figures are the founder
   * discount's and the coupon is NOT sent with the payment (checkout would
   * drop it anyway). Absent for a plain coupon preview.
   */
  founderWins?: true;
  /**
   * l11 O8: the buyer is an active founder member and this coupon saves more
   * than his founder discount — the coupon replaces the founder discount
   * shown above the form (never both).
   */
  replacesFounder?: true;
  /**
   * l18 (owner ق٢٦-١١): the code covers the whole price — «متابعة الدفع»
   * becomes «تفعيل مجاني الآن (٠ ر.س)» and the checkout activates it with no
   * card and no payment form (the figures: listNet → 100 % → 0).
   */
  freeActivation?: true;
  /**
   * l20 (LAWYER30 v3.4): the code is a free library month campaign's
   * (libraryTrialCore.ts) — the same 0 SAR figures, its own note, and the
   * checkout answers {trialActivation} (parseTrialActivation).
   */
  trial?: true;
}

/** l11 O8: the line under the figures when the founder discount beats the coupon. */
export const FOUNDER_BEATS_COUPON_AR = "خصم العضو المؤسس أكبر من هذا الكود، فيُطبَّق خصم المؤسس وحده ولا يُستعمل الكود";
/** l11 O8: the line when the coupon beats the founder discount shown above the form. */
export const COUPON_REPLACES_FOUNDER_AR = "هذا الكود أكبر من خصم العضو المؤسس، فيُطبَّق الكود وحده بدل خصم المؤسس ولا يجتمع الخصمان";

export function parseCouponPreview(body: unknown): CouponPreview | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const q = b.quote as Record<string, unknown> | null | undefined;
  if (!isText(b.code) || typeof q !== "object" || q === null) return null;
  if (!isInt(q.listNet) || !isInt(q.discount) || !isInt(q.net) || !isInt(q.vat) || !isInt(q.total)) return null;
  if (q.discount <= 0 || q.listNet - q.discount !== q.net || q.net + q.vat !== q.total) return null;
  const preview: CouponPreview = { code: b.code, listNet: q.listNet, discount: q.discount, net: q.net, vat: q.vat, total: q.total };
  if (b.source === "founder") preview.founderWins = true;
  else if (b.replacesFounder === true) preview.replacesFounder = true;
  // l18: a free activation is exactly listNet → 100 % → 0, nothing else
  if (b.freeActivation === true) {
    if (q.total !== 0 || q.net !== 0 || q.vat !== 0 || q.discount !== q.listNet || preview.founderWins) return null;
    preview.freeActivation = true;
    if (b.trial === true) preview.trial = true;
  }
  return preview;
}

// ── the free library month (l20, LAWYER30 v3.4 — libraryTrialCore.ts) ───────

/** What POST /api/v1/payments/checkout answers for the free month's code. */
export interface TrialActivationDone {
  redemptionId: string;
  labelAr: string;
  couponCode: string;
  trialDays: number;
  endsAt: string;
  listNet: number;
  freeQuestionsLeft: number;
  fallbackPoints: number;
  /** l21: the LAWYER30 free memo was added with the month (absent = false). */
  freeMemo?: boolean;
}

/** l21 (owner v4.5 file 03 §2): the line under the free month when the free memo came with it. */
export const TRIAL_FREE_MEMO_LINE_AR =
  "وأُضيفت إلى حسابك مذكرة قانونية مجانية واحدة لأي نوع من المذكرات، استخدمها خلال ٣٠ يوماً من «الصائغ القانوني».";

/** The free-month answer, checked; null for anything else. */
export function parseTrialActivation(body: unknown): TrialActivationDone | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const t = (body as Record<string, unknown>).trialActivation as Record<string, unknown> | null | undefined;
  if (typeof t !== "object" || t === null) return null;
  if (!isText(t.redemptionId) || !/^[0-9a-f-]{36}$/i.test(t.redemptionId)) return null;
  if (!isText(t.labelAr) || !isText(t.endsAt) || !Number.isFinite(Date.parse(t.endsAt))) return null;
  if (!isInt(t.trialDays) || t.trialDays <= 0 || !isInt(t.listNet) || t.listNet <= 0) return null;
  const free = isInt(t.freeQuestionsLeft) && t.freeQuestionsLeft >= 0 ? t.freeQuestionsLeft : 0;
  const points = isInt(t.fallbackPoints) && t.fallbackPoints >= 0 ? t.fallbackPoints : 0;
  return {
    redemptionId: t.redemptionId,
    labelAr: t.labelAr,
    couponCode: isText(t.couponCode) ? t.couponCode : "",
    trialDays: t.trialDays,
    endsAt: t.endsAt,
    listNet: t.listNet,
    freeQuestionsLeft: free,
    fallbackPoints: points,
    ...(t.freeMemo === true ? { freeMemo: true } : {}),
  };
}

/** l24 (owner item ١١ place ٣): the first words of the free month's done card, for every lawyer (the month itself is 0 SAR). */
export const TRIAL_DONE_FREE_LEAD_AR = "تم التفعيل مجاناً بالكامل (٠ ر.س)";

/**
 * «تم التفعيل مجاناً بالكامل (٠ ر.س)…» — the end date (Riyadh), what was
 * saved, and what the assistant has. l24 (owner item ١١ place ٣): the free
 * words lead the first (bold) line for everyone; when the free memo came with
 * the month (done.freeMemo — never for a founder-seat holder, 20261220_20)
 * the saving line names the memo's value too (the seven kinds' range from
 * the drafter's prices, freeMemoRangeAr), not lib-m1's «وفّرت ١٬١٩٩ ر.س» alone.
 */
export function trialActivationDoneAr(done: TrialActivationDone): string[] {
  const end = new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-arab", { timeZone: "Asia/Riyadh", day: "numeric", month: "long", year: "numeric" })
    .format(new Date(done.endsAt));
  const lines = [
    `${TRIAL_DONE_FREE_LEAD_AR}: «${done.labelAr}» لمدة ${daysAr(done.trialDays)}، حتى ${end}، دون بطاقة ودون أي تجديد تلقائي.`,
    done.freeMemo === true
      ? `وفّرت ${formatHalalas(done.listNet)} قبل الضريبة لشهر المكتبة، ومعه مذكرة قانونية مجانية قيمتها ${freeMemoRangeAr()} ر.س بحسب نوعها.`
      : `وفّرت ${formatHalalas(done.listNet)} قبل الضريبة.`,
  ];
  if (done.fallbackPoints > 0) lines.push(`وأُضيف إلى رصيدك ${arabicNumber(done.fallbackPoints)} نقطة لمساعد المكتبة الذكي تنتهي بانتهاء الشهر المجاني.`);
  else if (done.freeQuestionsLeft > 0) {
    const q = done.freeQuestionsLeft;
    const word = q === 1 ? "سؤال ترحيبي مجاني واحد" : q === 2 ? "سؤالان ترحيبيان مجانيان" : q <= 10 ? `${arabicNumber(q)} أسئلة ترحيبية مجانية` : `${arabicNumber(q)} سؤالاً ترحيبياً مجانياً`;
    lines.push(`ولديك ${word} لمساعد المكتبة الذكي.`);
  }
  if (done.freeMemo === true) lines.push(TRIAL_FREE_MEMO_LINE_AR);
  return lines;
}

// ── the 0 SAR activation (l18, owner ق٢٦-١١) ────────────────────────────────

/** What POST /api/v1/payments/checkout answers for a code that covers the whole price (freeActivationCore.ts). */
export interface FreeActivationDone {
  redemptionId: string;
  receiptNumber: string;
  itemId: string;
  labelAr: string;
  billing: Billing;
  couponCode: string;
  listNet: number;
}

/** The free-activation answer, checked; null for anything else (a Moyasar checkout is parsed by parseCheckoutResponse). */
export function parseFreeActivation(body: unknown): FreeActivationDone | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const f = (body as Record<string, unknown>).freeActivation as Record<string, unknown> | null | undefined;
  if (typeof f !== "object" || f === null) return null;
  if (!isText(f.redemptionId) || !/^[0-9a-f-]{36}$/i.test(f.redemptionId)) return null;
  if (!isText(f.receiptNumber) || !isText(f.itemId) || !isText(f.labelAr) || !isText(f.couponCode) || !isText(f.billing) || !isBilling(f.billing)) return null;
  if (!isInt(f.listNet) || f.listNet <= 0) return null;
  return {
    redemptionId: f.redemptionId,
    receiptNumber: f.receiptNumber,
    itemId: f.itemId,
    labelAr: f.labelAr,
    billing: f.billing as Billing,
    couponCode: f.couponCode,
    listNet: f.listNet,
  };
}

/** The free-activation receipt (the three lines: full price, 100 % discount, 0). */
export function freeActivationReceiptHref(redemptionId: string): string {
  return `/dashboard/billing/activation/${encodeURIComponent(redemptionId)}`;
}

// ─── D1 (owner emergency package 2026-12-07): the success state ─────────────
// After ANY free activation on /checkout (a 100 % code, the LAWYER30 month, a
// grant code redeemed from the checkout's own box) the card is this and only
// this: no price summary, no payment form, no further checkout.

export const ACTIVATION_SUCCESS_TITLE_AR = "تم تفعيل الباقة بنجاح";
export const ACTIVATION_RECEIPT_LINK_AR = "عرض الإيصال";
export const ENTER_LIBRARY_LINK_AR = "دخول المكتبة";
export const GO_DASHBOARD_LINK_AR = "الانتقال إلى لوحة التحكم";
const BILLING_PAGE_LINK_AR = "صفحة الاشتراك والفوترة";

export interface ActivationSuccess {
  titleAr: string;
  /** What was activated, in the existing copy. */
  lines: string[];
  receiptNumber: string | null;
  receiptHref: string | null;
  destination: { href: string; labelAr: string };
}

/** Where the user goes next: the library for a library pass, the dashboard for a plan, else billing. */
export function activationDestination(itemId: string | null | undefined): { href: string; labelAr: string } {
  const item = typeof itemId === "string" ? resolveItem(itemId) : undefined;
  if (item?.kind === "library") return { href: "/laws", labelAr: ENTER_LIBRARY_LINK_AR };
  if (item?.kind === "plan") return { href: "/dashboard", labelAr: GO_DASHBOARD_LINK_AR };
  return { href: "/dashboard/billing", labelAr: BILLING_PAGE_LINK_AR };
}

const LIBRARY_DESTINATION = { href: "/laws", labelAr: ENTER_LIBRARY_LINK_AR } as const;
const isUuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

/** A 100 % code activated by checkout itself (step 3f). */
export function freeActivationSuccess(done: FreeActivationDone): ActivationSuccess {
  return {
    titleAr: ACTIVATION_SUCCESS_TITLE_AR,
    lines: [`تم تفعيل «${done.labelAr}» مجانًا بالكود ${done.couponCode}، دون دفع.`],
    receiptNumber: done.receiptNumber,
    receiptHref: freeActivationReceiptHref(done.redemptionId),
    destination: activationDestination(done.itemId),
  };
}

/** The LAWYER30 free month (step 2t): no receipt exists for it. */
export function trialActivationSuccess(done: TrialActivationDone): ActivationSuccess {
  return {
    titleAr: ACTIVATION_SUCCESS_TITLE_AR,
    lines: trialActivationDoneAr(done),
    receiptNumber: null,
    receiptHref: null,
    destination: { ...LIBRARY_DESTINATION },
  };
}

/**
 * A code redeemed from the checkout's box (POST /api/v1/coupons/redeem's 200
 * body) with `message` its sentence: the success state when it granted an
 * item (a plan or library pass, library days, a bundle, the free month);
 * null for points (the item is still to be bought) or a discount code.
 */
export function redeemActivationSuccess(body: unknown, message: string): ActivationSuccess | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  const receiptNumber = isText(b.receiptNumber) ? b.receiptNumber : null;
  const receiptHref = isUuid(b.redemptionId) ? freeActivationReceiptHref(b.redemptionId) : null;
  const base = { titleAr: ACTIVATION_SUCCESS_TITLE_AR, lines: message ? [message] : [], receiptNumber, receiptHref };
  if (b.kind === "plan") return { ...base, destination: activationDestination(isText(b.itemId) ? b.itemId : null) };
  if (b.kind === "library_days" || b.kind === "bundle") return { ...base, destination: { ...LIBRARY_DESTINATION } };
  if (b.kind === "library_trial") return { ...base, receiptNumber: null, receiptHref: null, destination: { ...LIBRARY_DESTINATION } };
  return null;
}

/** «متابعة الدفع» for a code that covers the whole price. */
export const FREE_ACTIVATION_BUTTON_AR = "تفعيل مجاني الآن (٠ ر.س)";
/** Under the figures of such a code. */
export const FREE_ACTIVATION_NOTE_AR = "هذا الكود يغطي المبلغ كاملًا: يُفعَّل فورًا دون بطاقة ودون دفع، ويصدر لك إيصال تفعيل مجاني.";

/**
 * Whether /checkout shows the coupon field: once 20261026_20 has run
 * (couponServer.couponsAvailable), never for a point top-up (no coupon
 * ever applies to one — owner, pricing doc §13أ.3) and never for the founder
 * membership or a founder plan (the price is already discounted; nothing stacks).
 */
export function couponFieldShown(item: Pick<PayableItem, "kind" | "founderCampaign"> & { id?: string }, couponsReady: boolean): boolean {
  // l28 Track O: no code of any kind on the paid welcome month (checkoutCore 2L refuses one)
  // release 30 (track B): nor on extra named library seats (checkoutCore 0s refuses one)
  return couponsReady && item.kind !== "topup" && item.kind !== "membership" && item.kind !== "seats" && !isFounderPlan(item) && item.id !== LAWS_OFFER_ITEM_ID;
}

// ── the checkout request ────────────────────────────────────────────────────

/**
 * The body MoyasarCheckout POSTs: `{ itemId, billing }`, the coupon code when
 * one is applied (P7), and — for the founder membership, once its terms
 * checkbox is ticked (owner ١٦) — `acceptFounderTerms: true` with the
 * version of the terms the buyer was shown. Both the first checkout and the
 * near-expiry refresh send the same body, so a refresh never loses the
 * consent (the server refuses a founder order without it).
 * S6b: the founder membership also sends this attempt's Cloudflare Turnstile
 * token (`turnstileToken`) — a fresh one for every POST, the refresh
 * included (a token is single-use; the server verifies it before the seat).
 */
export function checkoutRequestBody(
  itemId: string,
  billing: Billing,
  couponCode: string | null,
  founderTermsVersion: string | null,
  turnstileToken: string | null = null,
  seatCount: number | null = null,
  renewSeatId: string | null = null,
): Record<string, unknown> {
  return {
    itemId,
    billing,
    // release 30 (track B): the count of extra named library seats; the server prices them
    ...(seatCount ? { seatCount } : {}),
    // release 33: the extra seat this order renews
    ...(renewSeatId ? { renewSeatId } : {}),
    ...(couponCode ? { couponCode } : {}),
    ...(founderTermsVersion ? { acceptFounderTerms: true, founderTermsVersion } : {}),
    ...(turnstileToken ? { turnstileToken } : {}),
  };
}
