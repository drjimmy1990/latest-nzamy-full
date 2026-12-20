/**
 * checkoutCore.ts — the steps of POST /api/v1/payments/checkout after the
 * session, the body, the gateway switch and the callback origin have been
 * checked (Moyasar payments B1, Task 6, fix round 1). The route
 * (src/app/api/v1/payments/checkout/route.ts) builds the clients and calls
 * startCheckoutWith; the tests drive it with a fake service client and a fake
 * Moyasar client.
 *
 *   1. profiles.user_type through the service role. A read error OR a missing
 *      row → 503: the type decides who may buy (buyerAllowed), and a guess
 *      could sell a plan to the wrong audience.
 *   2. buyerAllowed(item, userType) BEFORE quoting → 403
 *      «هذه الباقة غير متاحة لنوع حسابك». Access is gated by tier rank and
 *      same-rank purchases stack, so a plan sold outside its audience would
 *      buy that audience's access cheaper.
 *   3. quote(itemId, billing) — the price book's price, VAT-exclusive (٢٥٨),
 *      never the browser's. Unknown item, or a billing the book never listed
 *      for it → 400; a retired item, or a retired cycle of one (lawyer-pro
 *      monthly — still resolvable for old orders, never sold) → 410
 *      «لم يعد هذا المنتج متاحاً للشراء».
 *   3b. A coupon code, when sent (P7, couponServer.priceWithCoupon): applied
 *      to the quote's net before VAT, VAT recomputed on the discounted net.
 *      Refused (unknown / used / below the minimum / not for this item) →
 *      400 with the Arabic reason, nothing written; coupons not available
 *      yet (20261026_20 not run) or unreadable → 503 — never the full price
 *      to a buyer who expected a discount. The order stores the DISCOUNTED
 *      net / VAT / total and metadata.coupon {id, code, discount_halalas,
 *      list_net_halalas}; the intent charges that total, so fulfilment's
 *      paid-vs-stored check and refunds need nothing new.
 *      The buyer's OTHER open orders carrying the same code (P7 review,
 *      finding 1; couponServer.priceWithCoupon): a payable one for another
 *      item, or one a payment reached → 400 «هذا الكود مستخدم في طلب آخر قيد
 *      الدفع — أكمل ذلك الطلب أو ألغِه»; one whose intent expired is closed
 *      here once Moyasar lists no payment for it beyond a failed one (503 when
 *      Moyasar cannot be asked). The database backstop
 *      payment_orders_coupon_once_key (20261026_20) turns a race between two
 *      tabs into the same 400 at step 5.
 *      Coupon tries are budgeted per buyer (couponAttempts.ts, finding 4):
 *      a spent budget answers 429 before anything is read, and every coupon
 *      refusal here spends one try — the same budget as the preview route.
 *   4. The buyer's earlier open orders for the same item that no payment has
 *      reached (last SUPERSEDE_WINDOW_MS): the intent is cancelled at Moyasar
 *      first and the order closed only when that worked, or when it never had
 *      an intent (checkoutRules.ts says why). Best-effort.
 *   5. A new payment_orders row: status 'created', the quote's amounts,
 *      metadata {user_email} (user_id is set null if the account is deleted),
 *      user_email through realEmailOrNull: null for an e-mail-less account
 *      (release 18 — its session e-mail is the no-email placeholder),
 *      plus metadata.attribution when the buyer's browser carries the F13
 *      first-touch utm cookie (any item; the route reads and re-validates it).
 *   6. The intent: the quote's total, «NEZAMY — <labelAr>», callback
 *      <origin>/payments/result?order=<id>. Refused → the order is closed, 503.
 *   7. The stamp: moyasar_intent_id + 'initiated', only while still 'created',
 *      returning the row. Zero rows (a concurrent checkout of the same item
 *      superseded it meanwhile) or an error → the intent is cancelled, the
 *      order closed, 503 — the client secret never goes out for a closed
 *      order.
 *   8. 200 CheckoutResponse, with the intent's callback URL and expiry.
 *
 * l6-pay (batch 6, 18 Nov 2026) — never on the founder membership:
 *   3a. A PLAN (deps.ranks given — the route passes TIER_RANK): the buyer's
 *       active plans (upgradeProration.readUpgrade). A running higher tier,
 *       or an open-ended row of the same tier → 409 before any order (it
 *       would be paid and grant nothing). An upgrade from a lower PAID plan —
 *       and, owner v10 (19 Dec 2026), from a firm's plain plan to the bundle
 *       of that same plan — → the pro-rata credit; a coupon with it → 400 UPGRADE_NO_COUPON_AR. A
 *       failed read → 503.
 *   3c. A TOP-UP of a founder member (F12, founderDiscount.ts; the rate is
 *       founder_topup_discount_bps, and since l8 the discount runs only for
 *       founder_topup_discount_expires — the membership year from
 *       activation, never lifetime): 15 % by default off the net,
 *       or the coupon if it is larger (never both). A failed
 *       founder read → 503. metadata.founder_discount; quote.founderDiscount.
 *   3e. A TOP-UP's points and the yearly subscriber's price (owner v9, 16 Dec
 *       2026, decision 12; annualTopupDiscount.ts): the pack's bonus
 *       (topup_bonus_pct) and, for a yearly subscriber of a plan the setting
 *       annual_topup_discount_pct lists, a percent off the net. Never beside
 *       the founder discount (the lower price wins). A failed read of his
 *       plans or of one of the settings → 503. metadata.topup / .annual_discount; quote.annualDiscount.
 *   3d. The credit off the net before VAT (VAT recomputed); less than 1 SAR
 *       left → 409 UPGRADE_CREDIT_TOO_BIG_AR (a firm's bundle on its own
 *       plain plan: no credit, full price, it waits). metadata.proration;
 *       quote.prorationCredit. A second open / paid order crediting the same
 *       plans hits payment_orders_proration_once_key → 409 UPGRADE_PENDING_AR.
 *   3f. (batch l14) A coupon that leaves less than 1 SAR to pay (a full
 *       discount, fullDiscount.ts) → was 409 card_required /
 *       full_discount_pending. Batch l18 (owner ق٢٦-١١, س٢٢٤ settled): it is
 *       activated at once at 0 SAR, no card, no intent, no payment_orders
 *       row (freeActivationCore.activateFullDiscountWith) → 201
 *       {freeActivation}.
 *   2d. (batch l18, owner ٢٣٩) The founder plan and the professional plans:
 *       a pending licence may pay (held until the admin approves — the plan
 *       at fulfilment, the founder seat in pending_verification); an
 *       unverified one → 403 code licence_not_verified, nothing written
 *       (deps.licenceFacts, licenceGate.ts). A 0 SAR activation needs a
 *       verified licence.
 *   5c. A LIMITED coupon (max_uses) is reserved for the order (the
 *       coupon_reserve RPC, 20261126_60) before any intent: exhausted → 400
 *       (the generic sentence), an RPC error → 503; the order is cancelled
 *       either way. The reservation lapses by itself when the order fails,
 *       is cancelled or its hold expires.
 *
 * The founder membership (P3, kind "membership" — lawyer-founder-2026) adds,
 * for that kind only (every other item is untouched):
 *   0.  The sale switch (deps.onSale, FOUNDER_MEMBERSHIP_ON_SALE by default)
 *       off → 410 «باب الاشتراك مغلق حاليًا» before anything is read or
 *       written, so a partial deploy can never take money (Task 11 flips it).
 *   0b. A coupon code → 400 «لا تُطبَّق القسائم على باقة المؤسس»: the
 *       first-year price is already the discount and nothing stacks. No
 *       coupon is read and no try is spent (couponRules refuses the kind too,
 *       for the preview route).
 *   0c. The founder terms consent (owner ١٦, founderConsent.ts): the body
 *       must carry acceptFounderTerms: true and the current
 *       founderTermsVersion, else 400 (FOUNDER_TERMS_REQUIRED_AR /
 *       FOUNDER_TERMS_STALE_AR) before anything is read or written; terms
 *       not published → 410. The order's metadata records
 *       founder_terms_version and founder_terms_accepted_at (this request's
 *       server clock, deps.now, ISO).
 *   0d. S6b: the Turnstile check (deps.verifyHuman, the route's
 *       checkoutCaptchaPasses — checkoutCaptcha.ts). False or a throw → 403
 *       {error: CHECKOUT_CAPTCHA_REFUSED_AR, code: "captcha"} before
 *       anything is read or written: no order, no seat, no intent. The
 *       browser shows it with a retry, never as a final refusal. Absent →
 *       not checked (the route always passes it; route.test.ts pins that).
 *   5b. After the order row, the seat: deps.reserveFounderSeat (the route's
 *       founder_reserve_seat RPC, 20261101_10). Anything but 'reserved'
 *       cancels the order (still 'created', no intent yet) and answers:
 *       not_verified / not_advocate 403, already_member / full 409, closed / paused 410; an
 *       RPC error (22023: the order already holds a seat), a throw, an
 *       unknown answer or a missing dependency → 503 CHECKOUT_FAILED_AR.
 *       Never a 500, never an intent without a reserved seat.
 *   5c. (Task 5, ruling R13) Once the seat may be held, an order cancelled on
 *       the way — Moyasar refused the intent (6), the stamp failed (7), or
 *       the reserve RPC threw (a transport error after the database may have
 *       reserved) — frees it at once: deps.releaseFounderSeat (the route's
 *       founder_release_order RPC). Best-effort: a failure is logged and the
 *       reply is unchanged (the sweep's founder_release_expired catches it).
 *       A refusal answer reserved nothing, so it releases nothing.
 *
 * A FOUNDER PLAN (owner v9, 16 Dec 2026 — client-founder-2026 and
 * business-founder-2026, kind "plan" with `founderCampaign`) takes the plan's
 * path above plus the seat's:
 *   0b / 0d apply (no coupon; Turnstile). 0 and 0c do not: its sale is its own
 *       campaign setting, and it has no separate terms document.
 *   2f. founder_plan_seats() (20270119_10): closed, not started, ended or
 *       paused → 410 before any order; the function missing (the SQL has not
 *       run) → the same 410; any other error → 503. «full» goes on: only the
 *       database knows whether the last hold is this buyer's own (5b).
 *   3a  compares against the plan it ACTIVATES (grantedPlanId).
 *   5b / 5c as above; 'not_eligible' (the account type changed) → 403.
 * A missing B1 table (isMissingPaymentsObject) → 503 with the Arabic copy,
 * logged once; never 500.
 *
 * Pure: relative imports only (type-only for Supabase), so `node --test`
 * loads it.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { MoyasarClient } from "./moyasarClient.ts";
import { buyerAllowed, grantedPlanId, PAYABLE_ITEMS, quote, quoteLawsOffer, resolveItem, type Billing, type PayableItem } from "./catalog.ts";
import { LAWS_OFFER_ITEM_ID, isPaidStage, type LawsOfferPaidStage } from "../campaigns/lawsOfferStage.ts";
import {
  LAWS_OFFER_CODES,
  LAWS_OFFER_FREE_NOW_AR,
  LAWS_OFFER_NO_COUPON_AR,
  LAWS_OFFER_UNAVAILABLE_AR,
  lawsOfferGateRefusal,
  type LawsOfferGate,
} from "../campaigns/lawsOfferCheckout.ts";
import { checkMinTopup } from "./minTopup.ts";
import { readConsultantStanding } from "../auth/consultantScopeServer.ts";
import { realEmailOrNull } from "../auth/noEmail.ts";
import { CONSULTANT_REFUSED_PLAN_ID_LIST } from "../pricing/audienceForUserType.ts";
import { LIBRARY_ACCOUNT_LOCKED_CODE, libraryAccountLockedMessageForUserType } from "../library/accountAccess.ts";
import { isMissingPaymentsObject } from "./fulfillDecision.ts";
import { MOYASAR_DISABLED_MESSAGE_AR } from "./moyasarConfig.ts";
import {
  COUPON_PENDING_AR,
  isCouponOrderConflict,
  priceWithCoupon,
  pricingFailureBody,
  sortOpenCouponOrders,
  staleOrderClosable,
  type OpenCouponOrderRow,
} from "./couponServer.ts";
import { applyDiscount, COUPON_INVALID_AR, COUPONS_UNAVAILABLE_AR } from "./couponRules.ts";
import { isFullDiscount } from "./fullDiscount.ts";
import { trialWrongPlaceReply } from "./couponWrongPlace.ts";
import { ALREADY_ENTITLED_CODE, alreadyEntitledPlanAr, grantedPlanHeld } from "./alreadyEntitled.ts";
import { activateFullDiscountWith, testAccountActivationRefusal, type FreeActivationResponse } from "./freeActivationCore.ts";
import {
  findLibraryTrialCampaign,
  LIBRARY_TRIAL_BILLING,
  LIBRARY_TRIAL_UNAVAILABLE_AR,
  libraryTrialArticle18Reply,
  redeemLibraryTrialWith,
  type LibraryTrialActivation,
} from "../library/libraryTrialCore.ts";
import {
  earlierCreditedIds,
  isProrationOrderConflict,
  creditAtPrice,
  prorationMetadata,
  readHeldPlans,
  UPGRADE_CREDIT_TOO_BIG_AR,
  UPGRADE_FAILED_AR,
  UPGRADE_NO_COUPON_AR,
  UPGRADE_PENDING_AR,
  type UpgradeDecision,
} from "./upgradeProration.ts";
import {
  bestDiscount,
  FOUNDER_DISCOUNT_FAILED_AR,
  founderDiscountApplies,
  founderDiscountBps,
  founderDiscountHalalas,
  founderDiscountMetadata,
  founderDiscountDue,
} from "./founderDiscount.ts";
import type { TopupGrantMeta } from "./topupBonus.ts";
import { TOPUP_TERMS_FAILED_AR, annualTopupDiscountMetadata, readTopupTerms } from "./annualTopupDiscount.ts";
import type { TierRankTable } from "../entitlementGrantRules.ts";
import { COUPON_ATTEMPTS, RATE_LIMITED_AR, type CouponAttemptBudget } from "./couponAttempts.ts";
import { isFounderPlan, type BookEntry } from "../pricing/priceBook.ts";
import { FOUNDER_MEMBERSHIP_ON_SALE } from "../pricing/campaigns.ts";
import { isFounderPlanCampaignId } from "../membership/founderCampaigns.ts";
import { founderPlanCheckoutOpen, readFounderPlanSeats } from "../membership/founderPlanSale.ts";
import { checkFounderConsent, type FounderConsent, type FounderTermsState } from "./founderConsent.ts";
import {
  itemMakesSeats,
  LIBRARY_SEATS_BAD_COUNT_AR,
  LIBRARY_SEATS_FREE_REFUSED_AR,
  LIBRARY_SEATS_NO_COUPON_AR,
  LIBRARY_SEATS_NO_ENTITY_AR,
  LIBRARY_SEATS_READ_FAILED_AR,
  LIBRARY_SEATS_UNAVAILABLE_AR,
  quoteLibrarySeatsOrder,
  readFirmOnRunningBundle,
  readSeatEntity,
  readSeatsHeld,
  reserveSeatPositions,
  seatOrderLabelAr,
} from "./librarySeatCheckout.ts";
import { SEAT_RENEWAL_UNAVAILABLE_AR, quoteSeatRenewal, readSeatRenewals } from "./librarySeatRenewal.ts";
import { librarySeatAboveMaxAr } from "../pricing/librarySeats.ts";
import { CHECKOUT_CAPTCHA_CODE, CHECKOUT_CAPTCHA_REFUSED_AR } from "./checkoutCaptcha.ts";
import type { Attribution } from "../attribution/utmAttribution.ts";
import type { OrderAnalytics } from "../analytics/analytics.ts";
import { DEMO_NO_PAYMENT_AR, demoRefusal } from "../api/dbErrorCore.ts";
import { licenceCheckoutDecision, licenceFreeCodeDecision, licenceGatedPurchase } from "./licenceGate.ts";
import type { LicenceFacts } from "./licenceGate.ts";
import {
  callbackUrlFor,
  cancelOrderAfterIntentCancel,
  FOUNDER_SEAT_HOLD_MS,
  intentDescription,
  NOT_FOR_SALE_AR,
  ordersToSupersede,
  SUPERSEDE_WINDOW_MS,
  type CheckoutResponse,
  type SupersedeCandidateRow,
} from "./checkoutRules.ts";

export const CHECKOUT_FAILED_AR = "تعذّر بدء عملية الدفع، حاول مرة أخرى بعد قليل";
export const AUDIENCE_REFUSED_AR = "هذه الباقة غير متاحة لنوع حسابك";
/** l14: an independent consultant's account is library-only (owner, 23 Nov). */
export const CONSULTANT_PLAN_REFUSED_AR = "حساب المستشار القانوني المستقل للمكتبة وحدها، فلا تُشترى له «إدارة المكتب». وتبقى باقات المكتبة متاحة لك.";
/** l16 (A-17): the consultant check could not be read — the office plans are never sold on a guess. */
export const CONSULTANT_CHECK_FAILED_AR = "تعذّر التحقق من صلاحية الحساب الآن، حاول مرة أخرى بعد قليل";
/** The plans an independent consultant may not buy (also read by the /checkout page pre-check and the pricing cards). */
export const CONSULTANT_REFUSED_PLAN_IDS: ReadonlySet<string> = new Set(CONSULTANT_REFUSED_PLAN_ID_LIST);
export const UNKNOWN_ITEM_AR = "هذا المنتج غير متاح للدفع الإلكتروني";
export const BILLING_NOT_OFFERED_AR = "مدة الاشتراك هذه غير متاحة لهذا المنتج";
export { NOT_FOR_SALE_AR };

// P3: the founder membership's refusals (task 4 brief, verbatim)
export const FOUNDER_CLOSED_AR = "باب الاشتراك مغلق حاليًا";
export const FOUNDER_NO_COUPON_AR = "لا تُطبَّق القسائم على باقة المؤسس";
export const FOUNDER_NOT_VERIFIED_AR = "يُتاح اشتراك المؤسس بعد توثيق رخصتك المهنية";
export const FOUNDER_ALREADY_MEMBER_AR = "أنت عضو مؤسس بالفعل";
export const FOUNDER_FULL_AR = "اكتملت مقاعد المؤسسين";
/**
 * 20261122_10 (owner, 17 Nov): the founder plan is for a licensed advocate
 * only. Batch l9 (owner file 15 row 63, file 09 أ-9 / ب-4): the corrected
 * wording «للمحامي المرخص فقط» — the same sentence the /founder button shows
 * a consultant (joinButton.ts JOIN_LABELS.advocate_only), never «للترافع».
 */
export const FOUNDER_NOT_ADVOCATE_AR = "هذه الباقة للمحامي المرخص فقط";

/** founder_reserve_seat's refusals (20261101_10) → the checkout's reply. 'reserved' goes on; any other answer is a 503. */
const SEAT_REFUSALS: Readonly<Record<string, { status: 403 | 409 | 410; error: string }>> = {
  not_verified: { status: 403, error: FOUNDER_NOT_VERIFIED_AR },
  not_advocate: { status: 403, error: FOUNDER_NOT_ADVOCATE_AR },
  // 20261125_50 (S3): a demo account never reserves a founder seat
  demo_account: { status: 403, error: DEMO_NO_PAYMENT_AR },
  already_member: { status: 409, error: FOUNDER_ALREADY_MEMBER_AR },
  full: { status: 409, error: FOUNDER_FULL_AR },
  closed: { status: 410, error: FOUNDER_CLOSED_AR },
  paused: { status: 410, error: FOUNDER_CLOSED_AR },
  // owner v9: a founder plan's seat is for its own account type (20270119_10)
  not_eligible: { status: 403, error: AUDIENCE_REFUSED_AR },
};

export interface CheckoutDeps {
  admin: SupabaseClient;
  client: Pick<MoyasarClient, "createIntent" | "cancelIntent" | "listPaymentsByOrder">;
  /** The per-buyer coupon try budget (couponAttempts.ts); the shared one unless a test passes its own. */
  attempts?: CouponAttemptBudget;
  /** The clock (tests pin it). */
  now?: () => Date;
  /** The halala catalogue; PAYABLE_ITEMS unless a test passes a fixture (e.g. a retired item). */
  catalog?: Readonly<Record<string, PayableItem>>;
  /** The price book behind the catalogue (the "already discounted" check); PRICE_BOOK unless a test passes one. */
  book?: Readonly<Record<string, BookEntry>>;
  /** P3: whether the founder membership is on sale; FOUNDER_MEMBERSHIP_ON_SALE unless a test passes its own. */
  onSale?: boolean;
  /** Owner ١٦: the founder terms (published + version); CURRENT_FOUNDER_TERMS unless a test passes its own. */
  founderTerms?: FounderTermsState;
  /**
   * P3: reserves a founder seat for this membership order — the route's
   * founder_reserve_seat RPC. Answers reserved | already_member | full |
   * closed | paused | not_verified | not_advocate; throws on an RPC error. Missing → a
   * membership checkout fails closed (503).
   */
  reserveFounderSeat?: (userId: string, orderId: string) => Promise<string>;
  /**
   * P3 (R13): frees the founder seat of a membership order this checkout
   * cancels after reserving it — the route's founder_release_order RPC.
   * Best-effort; never called for any other kind.
   */
  releaseFounderSeat?: (orderId: string) => Promise<void>;
  /**
   * S6b: the Turnstile check for a founder membership checkout (step 0d) —
   * true to go on. Never called for any other kind. A throw is a refusal.
   */
  verifyHuman?: () => Promise<boolean>;
  /**
   * l6-pay (Q511): TIER_RANK (src/lib/access-control.ts) — the route passes
   * it. With it a PLAN checkout reads what the buyer holds (step 3a): a
   * downgrade is refused, an upgrade carries the pro-rata credit. Absent →
   * not read (the plan is priced as before). Never used for any other kind.
   */
  ranks?: TierRankTable;
  /**
   * Owner item 9 (batch l8): may this account use the library
   * (library_access_by_account_type and its exceptions —
   * src/lib/library/accountAccessServer.ts)? Asked only for a library plan
   * (step 2b); false → 403 with the owner's message, nothing written. A throw
   * is a refusal. Absent → not asked.
   */
  libraryAccountAllowed?: (userId: string) => Promise<boolean>;
  /**
   * Batch l18 (owner ٢٣٩, licenceGate.ts): the verification facts of a lawyer
   * or firm buying the founder plan or a professional plan (step 2d) — the
   * route's readLicenceFacts. A PENDING licence may pay (the plan is held at
   * fulfilment until the admin approves); an unverified one (rejected,
   * suspended, none) is refused 403; a failed read / throw → 503; a 0 SAR
   * activation (3f) needs a verified licence. Absent → not asked.
   */
  licenceFacts?: (userId: string, userType: string) => Promise<LicenceFacts | null>;
  /**
   * Batch l28 Track O (lawsOfferCheckout.ts): the paid /laws-offer welcome
   * month's gates and stage — the route's laws_offer_paid_check RPC, parsed
   * (null when unreadable). Asked only for the item `laws-offer` (step 2L).
   * Absent, a throw or null → 503, nothing written.
   */
  lawsOfferGate?: (userId: string) => Promise<LawsOfferGate | null>;
}

export interface CheckoutInput {
  user: { id: string; email?: string | null };
  itemId: string;
  billing: Billing;
  /** resolveCallbackOrigin(NEXT_PUBLIC_SITE_URL, mode).origin */
  origin: string;
  publishableKey: string;
  /** A normalised coupon code (parseCheckoutBody), or null / absent for none. */
  couponCode?: string | null;
  /** Release 30 (track B): how many extra named library seats (parseCheckoutBody); read for `library-seats` only. */
  seatCount?: number | null;
  /** Release 33 (owner v10, R30 Q9): the extra seat this order renews (parseCheckoutBody); read for `library-seats` only. */
  renewSeatId?: string | null;
  /** Owner ١٦: the founder terms consent (parseFounderConsent); read for the founder membership only. */
  founderConsent?: FounderConsent | null;
  /** F13: the first-touch utm cookie (utmAttribution.ts), stored as metadata.attribution; null / absent → nothing stored. */
  attribution?: Attribution | null;
  /** l7-analytics: the consented GA client id (orderAnalyticsFromCookies), stored as metadata.analytics for the server purchase event; null / absent → nothing stored, no event. */
  analytics?: OrderAnalytics | null;
  /**
   * l7 decision 3 (20261127_80): the gateway mode of this checkout, stored as
   * metadata.gateway_mode. The database accepts a TEST ACCOUNT's order only
   * when it says 'test' ('demo_account:live_payment' otherwise, mapped by
   * demoRefusal below). Absent → not stored.
   */
  gatewayMode?: "test" | "live";
  /**
   * l16 (A-01): the VAT rate of this checkout — catalog.vatPercentFor(the
   * route's checkoutVatRegistered): 15 once billing_company holds the VAT
   * number (always in live mode), 0 before it. Every price step uses it.
   */
  vatPercent: number;
}

export type CheckoutReply =
  | { status: 200; body: CheckoutResponse }
  // l18 (ق٢٦-١١): a code that covers the whole price — activated at 0 SAR, no intent
  | { status: 201; body: FreeActivationResponse }
  // l20 (LAWYER30 v3.4): the free library month — activated at 0 SAR, no intent (libraryTrialCore.ts)
  | { status: 201; body: { trialActivation: LibraryTrialActivation } }
  | { status: 400 | 403 | 409 | 410 | 429 | 503; body: { error: string; code?: string; verifyHref?: string | null; pricingHref?: string; already_entitled?: true; href?: string; hrefLabel?: string } };

/** D2: the account already holds this product through a free activation (alreadyEntitled.ts). */
function alreadyEntitledReply(error: string): CheckoutReply {
  return { status: 409, body: { error, code: ALREADY_ENTITLED_CODE, already_entitled: true } };
}

const OPEN = ["created", "initiated"];

const missingLogged = new Set<string>();

function logMissingOnce(step: string, code: string | undefined): void {
  if (missingLogged.has(step)) return;
  missingLogged.add(step);
  console.warn(`[payments/checkout] ${step}: a B1 migration is not applied yet (${code ?? "?"}); answering 503`);
}

const fail = (status: 400 | 403 | 409 | 410 | 429 | 503, error: string): CheckoutReply => ({ status, body: { error } });

/** Step 4 — best-effort: a failure here never blocks the new checkout. */
async function supersedeEarlierOrders(
  deps: CheckoutDeps,
  userId: string,
  itemId: string,
): Promise<{ missing: boolean; code?: string }> {
  const { admin, client } = deps;
  const since = new Date((deps.now?.() ?? new Date()).getTime() - SUPERSEDE_WINDOW_MS).toISOString();
  const { data, error } = await admin
    .from("payment_orders")
    .select("id, item_id, status, moyasar_intent_id, moyasar_payment_id")
    .eq("user_id", userId)
    .eq("item_id", itemId)
    .in("status", OPEN)
    .is("moyasar_payment_id", null)
    .gt("created_at", since)
    .limit(10);
  if (error) return { missing: isMissingPaymentsObject(error.code), code: error.code };

  const targets = ordersToSupersede(data as SupersedeCandidateRow[] | null, itemId);
  await Promise.all(
    targets.map(async (target) => {
      const cancelled = target.intentId ? await client.cancelIntent(target.intentId) : null;
      if (!cancelOrderAfterIntentCancel(target, cancelled)) return;
      const { error: closeErr } = await admin
        .from("payment_orders")
        .update({ status: "cancelled" })
        .eq("id", target.id)
        .eq("user_id", userId)
        .in("status", OPEN)
        .is("moyasar_payment_id", null);
      if (closeErr) console.warn("[payments/checkout] closing a superseded order failed:", target.id, closeErr.code);
    }),
  );
  return { missing: false };
}

/** Step 5c — best-effort: a failed release is logged and never changes the reply. */
async function releaseSeat(deps: CheckoutDeps, orderId: string): Promise<void> {
  if (!deps.releaseFounderSeat) return;
  try {
    await deps.releaseFounderSeat(orderId);
  } catch (err) {
    console.warn("[payments/checkout] freeing the founder seat failed (the sweep frees it):", orderId, err instanceof Error ? err.message : "unknown");
  }
}

/**
 * Step 5 (l6-pay) — the buyer's OPEN orders carrying this proration key:
 * "pending" while one may still be paid (younger than the intent lifetime,
 * or a payment reached it within the sweep's lookback), "cleared" once every
 * stale one is closed (couponServer.staleOrderClosable: Moyasar lists nothing
 * for it but failed payments), "unknown" on a failed read / listing / close.
 * No open order (the conflict is a PAID one) → `whenNone`, "pending" by default.
 */
async function closeStaleProrationOrders(
  deps: CheckoutDeps,
  userId: string,
  key: string,
  now: Date,
  whenNone: "pending" | "cleared" = "pending",
): Promise<"cleared" | "pending" | "unknown"> {
  const { admin, client } = deps;
  const { data, error } = await admin
    .from("payment_orders")
    .select("id, item_id, status, created_at, moyasar_intent_id, moyasar_payment_id")
    .eq("user_id", userId)
    .in("status", OPEN)
    .eq("metadata->proration->>key", key)
    .limit(10);
  if (error) {
    console.error("[payments/checkout] reading the open upgrade orders failed:", error.code);
    return "unknown";
  }
  const rows = (data as OpenCouponOrderRow[] | null) ?? [];
  if (rows.length === 0) return whenNone;
  // no item matches: every fresh open order blocks
  const { blocking, stale } = sortOpenCouponOrders(rows, "(no item)", now.getTime());
  if (blocking.length > 0 || stale.length === 0) return "pending";
  for (const row of stale) {
    let listed: Array<{ status: string }> | null = null;
    if (!(row.status === "created" && !row.moyasar_intent_id && !row.moyasar_payment_id)) {
      const r = await client.listPaymentsByOrder(row.id);
      if (!r.ok) return "unknown";
      listed = r.data;
    }
    if (!staleOrderClosable(row, listed, now.getTime())) return "pending";
    const close = admin.from("payment_orders").update({ status: "cancelled" }).eq("id", row.id).eq("user_id", userId).in("status", OPEN);
    const { error: closeErr } = row.moyasar_payment_id
      ? await close.eq("moyasar_payment_id", row.moyasar_payment_id)
      : await close.is("moyasar_payment_id", null);
    if (closeErr) return "unknown";
    console.info("[payments/checkout] closed an abandoned upgrade order:", row.id);
  }
  return "cleared";
}

/** The coupon_reserve RPC's name (20261126_60). */
export const COUPON_RESERVE_RPC = "coupon_reserve";

/** Step 5c — null when the coupon's use is held for this order, else the reply (the caller cancels the order). */
async function reserveCoupon(admin: SupabaseClient, couponId: string, orderId: string, userId: string): Promise<CheckoutReply | null> {
  let answer: unknown;
  try {
    const { data, error } = await admin.rpc(COUPON_RESERVE_RPC, { p_coupon: couponId, p_order: orderId, p_user: userId });
    if (error) {
      if (isMissingPaymentsObject(error.code)) logMissingOnce("coupon_reserve", error.code);
      else console.error("[payments/checkout] reserving the coupon failed:", orderId, error.code);
      return fail(503, COUPONS_UNAVAILABLE_AR);
    }
    answer = data;
  } catch (err) {
    console.error("[payments/checkout] reserving the coupon threw:", orderId, err instanceof Error ? err.message : "unknown");
    return fail(503, COUPONS_UNAVAILABLE_AR);
  }
  if (answer === "reserved" || answer === "unlimited") return null;
  if (answer === "exhausted") return fail(400, COUPON_INVALID_AR);
  console.error("[payments/checkout] coupon_reserve gave an unexpected answer:", orderId, String(answer).slice(0, 40));
  return fail(503, COUPONS_UNAVAILABLE_AR);
}

/** Step 5b — null when the seat is reserved, else the reply (the caller cancels the order). */
async function reserveSeat(deps: CheckoutDeps, userId: string, orderId: string): Promise<CheckoutReply | null> {
  if (!deps.reserveFounderSeat) {
    console.error("[payments/checkout] a membership checkout without reserveFounderSeat:", orderId);
    return fail(503, CHECKOUT_FAILED_AR);
  }
  let answer: unknown;
  try {
    answer = await deps.reserveFounderSeat(userId, orderId);
  } catch (err) {
    console.error("[payments/checkout] reserving a founder seat failed:", orderId, err instanceof Error ? err.message : "unknown");
    // the RPC may have reserved before the transport failed (5c)
    await releaseSeat(deps, orderId);
    return fail(503, CHECKOUT_FAILED_AR);
  }
  if (answer === "reserved") return null;
  const refusal = typeof answer === "string" && Object.prototype.hasOwnProperty.call(SEAT_REFUSALS, answer) ? SEAT_REFUSALS[answer] : null;
  if (refusal) return fail(refusal.status, refusal.error);
  console.error("[payments/checkout] founder_reserve_seat gave an unknown answer:", orderId, String(answer).slice(0, 40));
  return fail(503, CHECKOUT_FAILED_AR);
}

/** Step 2f — null when a founder plan's own sale lets the checkout go on, else the reply. */
async function founderPlanSaleRefusal(admin: SupabaseClient, campaignId: string | undefined): Promise<CheckoutReply | null> {
  if (!isFounderPlanCampaignId(campaignId)) return fail(410, FOUNDER_CLOSED_AR);
  const read = await readFounderPlanSeats(admin);
  if (read.ok) return founderPlanCheckoutOpen(read.seats[campaignId].state) ? null : fail(410, FOUNDER_CLOSED_AR);
  return read.missing ? fail(410, FOUNDER_CLOSED_AR) : fail(503, CHECKOUT_FAILED_AR);
}

export async function startCheckoutWith(deps: CheckoutDeps, input: CheckoutInput): Promise<CheckoutReply> {
  const { admin, client } = deps;
  const { user } = input;
  const attempts = deps.attempts ?? COUPON_ATTEMPTS;
  const catalog = deps.catalog ?? PAYABLE_ITEMS;

  // 0 (P3). the founder membership: the sale switch, then no coupon, then the
  // terms consent (owner ١٦) — before any read
  const asked = resolveItem(input.itemId, catalog);
  const isMembership = asked?.kind === "membership";
  // owner v9: a client or company founder plan — a plan that needs a seat
  const founderPlan = isFounderPlan(asked);
  const needsSeat = isMembership || founderPlan;
  let consentMeta: Record<string, string> | null = null;
  if (needsSeat) {
    if (isMembership && !(deps.onSale ?? FOUNDER_MEMBERSHIP_ON_SALE)) return fail(410, FOUNDER_CLOSED_AR);
    if (input.couponCode) return fail(400, FOUNDER_NO_COUPON_AR);
    if (isMembership) {
      const consent = checkFounderConsent(input.founderConsent, deps.now?.() ?? new Date(), deps.founderTerms);
      if (!consent.ok) return fail(consent.status, consent.error);
      consentMeta = consent.metadata;
    }
    // 0d (S6b). the Turnstile check — before any read, so a refusal writes nothing
    if (deps.verifyHuman) {
      let human = false;
      try {
        human = (await deps.verifyHuman()) === true;
      } catch {
        human = false;
      }
      if (!human) return { status: 403, body: { error: CHECKOUT_CAPTCHA_REFUSED_AR, code: CHECKOUT_CAPTCHA_CODE } };
    }
  }

  // 0s (release 30, track B). extra named library seats: yearly, no coupon, a count — before any read
  if (asked?.kind === "seats") {
    if (input.couponCode) return fail(400, LIBRARY_SEATS_NO_COUPON_AR);
    if (input.billing !== "yearly") return fail(400, BILLING_NOT_OFFERED_AR);
    if (typeof input.seatCount !== "number" || !Number.isSafeInteger(input.seatCount) || input.seatCount < 1) return fail(400, LIBRARY_SEATS_BAD_COUNT_AR);
    if (input.renewSeatId && input.seatCount !== 1) return fail(400, LIBRARY_SEATS_BAD_COUNT_AR);
  }

  // 0. a buyer who spent his coupon tries is answered before any read
  if (input.couponCode && !attempts.check(user.id).ok) return fail(429, RATE_LIMITED_AR);

  // 1. the buyer's account type
  const { data: profile, error: profileErr } = await admin
    .from("profiles")
    .select("user_type")
    .eq("id", user.id)
    .maybeSingle();
  if (profileErr) {
    console.error("[payments/checkout] reading the buyer's profile failed:", profileErr.code);
    return fail(503, CHECKOUT_FAILED_AR);
  }
  if (!profile) {
    console.error("[payments/checkout] the buyer has no profile row:", user.id);
    return fail(503, CHECKOUT_FAILED_AR);
  }
  const rawType = (profile as { user_type?: unknown }).user_type;
  const userType = typeof rawType === "string" ? rawType : null;

  // 2. the audience, before any price
  const known = resolveItem(input.itemId, catalog);
  if (!known) return fail(400, UNKNOWN_ITEM_AR);
  // 2L (batch l28 Track O — lawsOfferCheckout.ts). The /laws-offer welcome
  // month, sold only in a PAID stage: no coupon of any kind (LAWYER30 is the
  // free stage's path), billed once, Article 18 for anything but a lawyer
  // account, then the SQL gates in the free path's order (advocate, verified
  // licence, never claimed, no running library) and the stage on the
  // database clock — free → «use LAWYER30», legacy → not for sale. Priced at
  // step 3 from that stage; never a founder discount (3c). No order written
  // on a refusal.
  // Fix round 1 (review I2a): the SQL also refuses while an earlier laws-offer
  // order is pending (paid and not granted yet, or created / initiated within
  // the intent's life) → 409 order_pending, so a lawyer is never charged
  // twice. His OWN open order — a reload, the 50-minute intent refresh, a new
  // try after a failed session — is superseded FIRST (step 4's rule: closed
  // only when Moyasar cancels its intent), so the gate sees only an order whose
  // intent could not be cancelled (paid with the callback lost, or in flight).
  let lawsOfferStage: LawsOfferPaidStage | null = null;
  if (known.id === LAWS_OFFER_ITEM_ID) {
    if (input.couponCode) return { status: 400, body: { error: LAWS_OFFER_NO_COUPON_AR, code: LAWS_OFFER_CODES.noCoupon } };
    if (input.billing !== "once") return fail(400, BILLING_NOT_OFFERED_AR);
    if (userType !== "lawyer") return libraryTrialArticle18Reply(userType);
    const supersededOffer = await supersedeEarlierOrders(deps, user.id, known.id);
    if (supersededOffer.code) console.warn("[payments/checkout] reading earlier open orders failed:", supersededOffer.code);
    let gate: LawsOfferGate | null = null;
    try {
      gate = deps.lawsOfferGate ? await deps.lawsOfferGate(user.id) : null;
    } catch {
      gate = null;
    }
    if (!gate) return fail(503, LAWS_OFFER_UNAVAILABLE_AR);
    if (!gate.ok) return lawsOfferGateRefusal(gate, userType);
    if (gate.stage === "free") return { status: 410, body: { error: LAWS_OFFER_FREE_NOW_AR, code: LAWS_OFFER_CODES.freeNow } };
    if (!isPaidStage(gate.stage)) return fail(410, NOT_FOR_SALE_AR);
    lawsOfferStage = gate.stage;
  }
  // 2t (batch l20, LAWYER30 spec v3.4 — libraryTrialCore.ts). A code that is
  // a free-month campaign's (read from verified_library_trial_campaign, never
  // from code) is answered here and never reaches the ordinary coupons
  // (couponRules / max_discount_pct stay as they are): only on the campaign's
  // plan billed once (else «لا ينطبق على هذا المنتج», T-LIB30-04); Article 18
  // for anything but a lawyer account (T-LIB30-03); the account-type library
  // lock as 2b; then the SQL redeems it (window, practising + verified, once,
  // no running library) → 201 {trialActivation} at 0 SAR: no order, no
  // Moyasar, no card — and only then any open order of the item is closed
  // (as 3f; l20 fixer, review L-2: a refused trial closes nothing).
  // A missing campaign table (20261215_10 not run) → the ordinary path.
  if (input.couponCode) {
    const trial = await findLibraryTrialCampaign(admin, input.couponCode);
    if (trial.failed) return fail(503, LIBRARY_TRIAL_UNAVAILABLE_AR);
    if (trial.row) {
      // L-23 (owner package 12-10): name the campaign's plan and link to it — nothing redeemed
      if (known.id !== trial.row.plan_ref || input.billing !== LIBRARY_TRIAL_BILLING) return trialWrongPlaceReply(trial.row);
      if (userType !== "lawyer") return libraryTrialArticle18Reply(userType);
      if (deps.libraryAccountAllowed) {
        let open = false;
        try {
          open = (await deps.libraryAccountAllowed(user.id)) === true;
        } catch {
          open = false;
        }
        if (!open) return { status: 403, body: { error: libraryAccountLockedMessageForUserType(userType), code: LIBRARY_ACCOUNT_LOCKED_CODE } };
      }
      // the listed net it is worth (no launch price exists on a library pass; nothing is charged)
      if (!known.onSale) return fail(410, NOT_FOR_SALE_AR);
      const trialListNet = Object.hasOwn(known.prices, input.billing) ? known.prices[input.billing] : undefined;
      if (typeof trialListNet !== "number" || trialListNet <= 0) return fail(400, BILLING_NOT_OFFERED_AR);
      const trialReply = await redeemLibraryTrialWith(
        { admin, testAccountRefusal: (id) => testAccountActivationRefusal(admin, id, input.gatewayMode) },
        {
          userId: user.id,
          userType,
          code: input.couponCode,
          campaign: trial.row,
          labelAr: known.labelAr,
          listNet: trialListNet,
          attribution: { utmSource: input.attribution?.utm_source ?? null, utmCampaign: input.attribution?.utm_campaign ?? null },
        },
      );
      // l20 fixer (review L-2): his open orders of the item are closed only
      // once the free month is granted — a refused trial leaves them as they were
      if (trialReply.status === 201) {
        const supersededTrial = await supersedeEarlierOrders(deps, user.id, known.id);
        if (supersededTrial.code) console.warn("[payments/checkout] reading earlier open orders failed:", supersededTrial.code);
      }
      return trialReply;
    }
  }

  // 2a (l7 decision 5). a top-up below the account type's minimum (setting
  // min_topup_by_account_type, on the BASE price) — before the audience check,
  // so a lawyer sent to a 100 pack is told the limit; audited (minTopup.ts)
  if (known.kind === "topup" && typeof known.listedPrices[input.billing] === "number") {
    const min = await checkMinTopup(admin, { userId: user.id, userType, itemId: known.id, baseNetHalalas: known.listedPrices[input.billing] as number });
    if (!min.ok) return { status: min.status, body: { error: min.error, code: min.code } };
  }
  // 2b (l8, owner item 9). a library plan (and the library-assistant points it
  // carries) for an account whose library is locked for its type: the owner's
  // message, before the audience check, before any price — nothing written
  // Batch l14: the ERP + library bundle carries a library pass, so the same lock.
  if ((known.kind === "library" || known.libraryByBilling) && deps.libraryAccountAllowed) {
    let open = false;
    try {
      open = (await deps.libraryAccountAllowed(user.id)) === true;
    } catch {
      open = false;
    }
    if (!open) return { status: 403, body: { error: libraryAccountLockedMessageForUserType(userType), code: LIBRARY_ACCOUNT_LOCKED_CODE } };
  }
  if (!buyerAllowed(known, userType)) return fail(403, AUDIENCE_REFUSED_AR);
  // 2c (l14 integration, owner 23 Nov: «المستشار المستقل = المكتبة فقط»). An
  // independent consultant (practice_kind 'consultant', no active firm
  // membership — readConsultantStanding, the proxy's rule) cannot buy «إدارة
  // المكتب» or the office + library bundle; the library itself stays open to
  // him. Batch l16 (A-17 / E-06, owner 25 Nov «Fail-Closed»): a practice_kind
  // read that fails is NOT an advocate here — 503, nothing written, the same
  // rule as the proxy's API branch. (Elsewhere a blip still reads as an
  // advocate, so a real lawyer is never locked out of his workspace.)
  if (userType === "lawyer" && CONSULTANT_REFUSED_PLAN_IDS.has(known.id)) {
    const standing = await readConsultantStanding(admin, user.id);
    if (standing.readFailed) return fail(503, CONSULTANT_CHECK_FAILED_AR);
    if (standing.scopeKind === "consultant") return fail(403, CONSULTANT_PLAN_REFUSED_AR);
  }
  // 2d (batch l18, owner ٢٣٩ — licenceGate.ts). The founder plan and the
  // professional plans: a PENDING licence may pay — the plan is held at
  // fulfilment and activated on the admin's approval (the founder seat waits
  // in pending_verification, 20261127_10); an unverified one (rejected,
  // suspended, none submitted) is refused before any price or write, since
  // no approval would ever release it. The facts are kept for step 3f.
  let licenceFacts: LicenceFacts | null | undefined;
  const licenceGated = !!deps.licenceFacts && licenceGatedPurchase(known, userType);
  if (licenceGated && deps.licenceFacts) {
    try {
      licenceFacts = await deps.licenceFacts(user.id, userType as string);
    } catch {
      licenceFacts = null;
    }
    const decision = licenceCheckoutDecision(userType as string, licenceFacts ?? null, { itemKind: known.kind });
    if (decision.ok === false) {
      return {
        status: decision.status,
        body: { error: decision.error, ...(decision.code ? { code: decision.code } : {}), ...(decision.verifyHref !== undefined ? { verifyHref: decision.verifyHref } : {}) },
      };
    }
  }

  // 2f (owner v9). a founder plan's own sale, before any price or write
  if (founderPlan) {
    const refused = await founderPlanSaleRefusal(admin, known.founderCampaign);
    if (refused) return refused;
  }

  // 2s (release 30, track B — librarySeatCheckout.ts). Named library seats are
  // the entity's: its profile must exist, and the extra seats are priced from
  // the positions it holds now (the browser sends only the count). The SQL not
  // run yet → «not available yet», nothing written. Owner v10 (19 Dec 2026): a
  // firm on a running bundle pays 1,990 a seat; when that cannot be read there
  // is no price at all — the ladder is never charged on a guess.
  let seatMeta: Record<string, unknown> | null = null;
  let seatQuote: Extract<ReturnType<typeof quoteLibrarySeatsOrder>, { ok: true }> | null = null;
  if (itemMakesSeats(known)) {
    const read = await readSeatEntity(admin, user.id);
    if (!read.ok) return fail(503, read.missing ? LIBRARY_SEATS_UNAVAILABLE_AR : CHECKOUT_FAILED_AR);
    const entity = read.entity;
    if (!entity || (known.kind !== "seats" && entity.kind !== "firm")) return fail(403, LIBRARY_SEATS_NO_ENTITY_AR);
    if (known.kind === "seats" && input.renewSeatId) {
      // release 33 (owner v10, R30 Q9): the named seat's next year at the price it was bought at
      const renewals = await readSeatRenewals(admin, entity);
      if (!renewals.ok) return fail(503, renewals.missing ? SEAT_RENEWAL_UNAVAILABLE_AR : LIBRARY_SEATS_READ_FAILED_AR);
      const onBundle = await readFirmOnRunningBundle(admin, entity, { testMode: input.gatewayMode === "test", now: deps.now?.() });
      if (onBundle === null) return fail(503, LIBRARY_SEATS_READ_FAILED_AR);
      const rq = quoteSeatRenewal(renewals.seats, input.renewSeatId, { onBundle, vatPercent: input.vatPercent, catalog });
      if (!rq.ok) return fail(409, rq.error);
      seatQuote = rq;
      seatMeta = {
        entity_kind: entity.kind, entity_id: entity.id, count: rq.count,
        first_position: rq.firstPosition, last_position: rq.lastPosition, lines: rq.lines, ...rq.meta,
      };
    } else if (known.kind === "seats") {
      const held = await readSeatsHeld(admin, entity);
      if (held === null) return fail(503, CHECKOUT_FAILED_AR);
      const onBundle = await readFirmOnRunningBundle(admin, entity, { testMode: input.gatewayMode === "test", now: deps.now?.() });
      if (onBundle === null) return fail(503, LIBRARY_SEATS_READ_FAILED_AR);
      const rate = onBundle ? "firm_bundle" : "ladder";
      const sq = quoteLibrarySeatsOrder(held, input.seatCount, catalog, input.vatPercent, rate);
      if (!sq.ok) {
        if (sq.reason === "above_online_max") return fail(409, librarySeatAboveMaxAr(rate));
        return fail(400, sq.reason === "bad_count" ? LIBRARY_SEATS_BAD_COUNT_AR : UNKNOWN_ITEM_AR);
      }
      seatQuote = sq;
      seatMeta = {
        entity_kind: entity.kind, entity_id: entity.id, count: sq.count,
        first_position: sq.firstPosition, last_position: sq.lastPosition, lines: sq.lines,
        ...(onBundle ? { rate } : {}),
      };
    } else {
      seatMeta = { entity_kind: entity.kind, entity_id: entity.id, count: known.namedLibrarySeats };
    }
  }

  // 2e — removed (D2, owner decisions of 2026-12-11, 1 and 2 —
  // alreadyEntitled.ts). A library pass of ANY length (shorter, the same or
  // longer) is sold while a library grant runs, with no 7-day condition; it
  // starts when the latest grant ends (library_grant_access stacks it) and
  // /checkout states its start and end before paying. Kept: the same free
  // code twice (3b already_redeemed, and the box), the supersede after a box
  // activation, and the PLAN rule at 3a (grantedPlanHeld).

  // 3. the price — on the request's clock, so a launch price (owner ٣٠٣) is
  // charged while its campaign runs and never after
  const now = deps.now?.() ?? new Date();
  const vatPct = input.vatPercent;
  // l28 Track O: the welcome month at the stage the gate read (never the generic quote, which refuses it)
  // release 30: the extra seats at the price 2s read from the positions held
  const q = lawsOfferStage
    ? quoteLawsOffer(lawsOfferStage, catalog, vatPct)
    : seatQuote
      ? seatQuote.quote
      : quote(input.itemId, input.billing, catalog, now, vatPct);
  if (!q.ok) {
    if (q.error === "not_for_sale") return fail(410, NOT_FOR_SALE_AR);
    return fail(400, q.error === "unknown_item" ? UNKNOWN_ITEM_AR : BILLING_NOT_OFFERED_AR);
  }

  // 3a (l6-pay, Q511). a plan: what the buyer already holds — a downgrade is
  // refused before any order (it would be paid and grant nothing); an upgrade
  // from a lower PAID plan carries the pro-rata credit (upgradeProration.ts),
  // which is never combined with a coupon. Owner v10 (19 Dec 2026, R30 Q10): a
  // firm's bundle bought on its own plain plan is such an upgrade too
  let upgrade: Extract<UpgradeDecision, { kind: "credit" }> | null = null;
  if (q.item.kind === "plan" && q.item.tier && deps.ranks) {
    const heldPlans = await readHeldPlans(admin, { userId: user.id, tier: q.item.tier, itemId: q.item.id, now, ranks: deps.ranks });
    if (!heldPlans) return fail(503, UPGRADE_FAILED_AR);
    const held = heldPlans.decision;
    if (held.kind === "refused") return fail(409, held.error);
    // D2 + decision 3 (2026-12-08): the same plan a code, the admin or an
    // invite granted (no order bought it), more than 7 days from its end
    const grantedHeld = grantedPlanHeld(heldPlans.rows, { id: grantedPlanId(q.item), tier: q.item.tier }, deps.ranks, now);
    if (grantedHeld) return alreadyEntitledReply(alreadyEntitledPlanAr(grantedHeld.endsAt));
    // a bundle whose own plain plan covers its whole price: no credit, full price, it starts after that plan
    if (held.kind === "credit" && creditAtPrice(held, q.netHalalas) !== "waits") {
      if (input.couponCode) return fail(400, UPGRADE_NO_COUPON_AR);
      upgrade = held;
    }
  }

  // 3b. the coupon, on the net before VAT
  let net = q.netHalalas;
  let vat = q.vatHalalas;
  let total = q.totalHalalas;
  let couponMeta: Record<string, unknown> | null = null;
  let couponQuote: { listNet: number; discount: number; couponCode: string } | null = null;
  let couponLimited = false;
  if (input.couponCode) {
    const priced = await priceWithCoupon(admin, {
      code: input.couponCode,
      userId: user.id,
      userType,
      item: q.item,
      billing: input.billing,
      netHalalas: q.netHalalas,
      now,
      book: deps.book,
      gateway: client,
      vatPercent: vatPct,
    });
    if (!priced.ok) {
      if (priced.status === 400) attempts.spend(user.id);
      return { status: priced.status, body: pricingFailureBody(priced) };
    }
    ({ netHalalas: net, vatHalalas: vat, totalHalalas: total } = priced.quote);
    couponMeta = {
      id: priced.coupon.id,
      code: priced.coupon.code,
      discount_halalas: priced.quote.discountHalalas,
      list_net_halalas: priced.quote.listNetHalalas,
    };
    couponQuote = { listNet: priced.quote.listNetHalalas, discount: priced.quote.discountHalalas, couponCode: priced.coupon.code };
    couponLimited = priced.coupon.limited === true;
  }

  // 3c (l6-pay, F12; l9 register 14 items 29 / 32 / 55). a founder member:
  // 15 % (the setting) off a top-up AND off any plan or library subscription
  // (never the founder membership itself — founderDiscountApplies), never
  // combined with another discount. It is taken off the LISTED price and
  // compared with what the other path saves (a launch price's saving plus
  // any coupon on it): the larger wins, a tie goes to the founder discount
  // (the coupon stays unused). An upgrade credit (3d) is not a discount —
  // it is what the buyer already paid — and still comes off after.
  let founderMeta: Record<string, unknown> | null = null;
  let founderQuote: { listNet: number; founderDiscount: number } | null = null;
  // Owner v9 (16 Dec 2026): a client or company founder too, on top-ups and
  // library passes (founderDiscountDue); never on a founder plan itself.
  if (!lawsOfferStage && !founderPlan && founderDiscountApplies(q.item.kind)) {
    const founder = await founderDiscountDue(admin, user.id, q.item.kind, now);
    if (founder === null) return fail(503, FOUNDER_DISCOUNT_FAILED_AR);
    if (founder) {
      // l7 (decision 4): the rate is the founder_topup_discount_bps setting (default 1500)
      const bps = await founderDiscountBps(admin);
      const listNet = q.launch ? q.launch.listNetHalalas : q.netHalalas;
      const fd = founderDiscountHalalas(listNet, bps);
      const otherSaving = listNet - q.netHalalas + (couponQuote?.discount ?? 0);
      if (bestDiscount(otherSaving, fd).source === "founder") {
        const d = applyDiscount(listNet, fd, vatPct);
        ({ netHalalas: net, vatHalalas: vat, totalHalalas: total } = d);
        couponMeta = null;
        couponQuote = null;
        couponLimited = false;
        founderMeta = founderDiscountMetadata(listNet, d.discountHalalas, bps);
        founderQuote = { listNet, founderDiscount: d.discountHalalas };
      }
    }
  }

  // 3e (l12, owner Q88a / ١٥٢). a top-up's points: its own (1 point = 1 SAR)
  // plus the admin-set bonus (topup_bonus_pct), frozen in the order
  // (metadata.topup) so the grant credits exactly what the buyer was shown. A
  // founder member with both a discount and a bonus gets the larger one only
  // (founder_bonus_rule, default "higher_only"; a tie keeps the discount);
  // a company founder keeps both (owner v10, 19 Dec 2026, R30 Q6).
  // Owner v9 (16 Dec 2026, decision 12): a yearly subscriber's percent off the
  // pack's price, with the bonus, and never beside the founder discount
  // (readTopupTerms). Top-ups take no coupon (couponRules) and have no launch
  // price, so a dropped founder discount goes back to the listed price.
  let topupMeta: TopupGrantMeta | null = null;
  let annualMeta: Record<string, unknown> | null = null;
  let annualQuote: { listNet: number; annualDiscount: number } | null = null;
  if (q.item.kind === "topup" && typeof q.item.points === "number") {
    const terms = await readTopupTerms(admin, {
      userId: user.id,
      packId: q.item.id,
      netHalalas: q.netHalalas,
      points: q.item.points,
      founderHalalas: founderQuote?.founderDiscount ?? 0,
      now,
    });
    if (terms === "failed") return fail(503, TOPUP_TERMS_FAILED_AR);
    topupMeta = terms.grant;
    if (founderQuote && terms.founderHalalas === 0) {
      ({ netHalalas: net, vatHalalas: vat, totalHalalas: total } = q);
      founderMeta = null;
      founderQuote = null;
    }
    if (terms.annual) {
      const d = applyDiscount(q.netHalalas, terms.annual.discountHalalas, vatPct);
      ({ netHalalas: net, vatHalalas: vat, totalHalalas: total } = d);
      annualMeta = annualTopupDiscountMetadata(terms.annual, q.netHalalas);
      annualQuote = { listNet: q.netHalalas, annualDiscount: d.discountHalalas };
    }
  }

  // 3d (l6-pay, Q511). the pro-rata credit off the net before VAT; less than
  // 1 SAR left → refused (Moyasar charges no 0, and the credit would be lost),
  // or the bundle waits (3a) when a founder discount is what left too little
  let prorationMeta: Record<string, unknown> | null = null;
  let prorationQuote: { listNet: number; prorationCredit: number } | null = null;
  const fit = upgrade ? creditAtPrice(upgrade, net) : null;
  if (fit === "too_big") return fail(409, UPGRADE_CREDIT_TOO_BIG_AR);
  if (fit === "waits") upgrade = null;
  if (upgrade) {
    const d = applyDiscount(net, upgrade.creditHalalas, vatPct);
    ({ netHalalas: net, vatHalalas: vat, totalHalalas: total } = d);
    prorationMeta = prorationMetadata(upgrade, q.netHalalas);
    prorationQuote = { listNet: q.netHalalas, prorationCredit: d.discountHalalas };
  }

  // 3f (batch l18, owner ق٢٦-١١ — settles س٢٢٤; freeActivationCore.ts). A
  // coupon that leaves less than Moyasar's smallest charge never reaches
  // Moyasar and never writes a payment_orders row: it is activated at once at
  // 0 SAR — no card — and recorded as full price → 100 % → net 0 with a
  // free-activation receipt (coupon_redemptions). Every gate above already
  // applied. (Before l18: 409 card_required / full_discount_pending.)
  if (couponMeta && couponQuote && isFullDiscount(total)) {
    // release 30: named library seats are made from a paid order (library_seats.order_id)
    if (seatMeta) return fail(400, LIBRARY_SEATS_FREE_REFUSED_AR);
    // l18 (٢٣٩): a free activation of a professional plan needs a VERIFIED
    // licence (nothing paid to hold) — refused before the code is opened
    if (licenceGated) {
      const free = licenceFreeCodeDecision(userType as string, licenceFacts ?? null);
      if (free.ok === false) return { status: free.status, body: { error: free.error, ...(free.code ? { code: free.code } : {}) } };
    }
    // l18 review: an open order for this item (any billing) — e.g. a payment
    // form opened before the code was applied — is closed first, as step 4
    // does for a paid order. One a payment may still settle stays open, and
    // coupon_redeem_full_open then answers «pending» under the coupon's lock.
    const supersededFree = await supersedeEarlierOrders(deps, user.id, q.item.id);
    if (supersededFree.missing) {
      logMissingOnce("open orders read", supersededFree.code);
      return fail(503, MOYASAR_DISABLED_MESSAGE_AR);
    }
    if (supersededFree.code) console.warn("[payments/checkout] reading earlier open orders failed:", supersededFree.code);
    return await activateFullDiscountWith(
      { admin, ranks: deps.ranks, catalog },
      {
        userId: user.id,
        coupon: { id: String(couponMeta.id), code: couponQuote.couponCode },
        item: q.item,
        billing: input.billing,
        listNetHalalas: couponQuote.listNet,
        now,
        gatewayMode: input.gatewayMode,
      },
    );
  }

  // 4. earlier open orders for the same item
  const superseded = await supersedeEarlierOrders(deps, user.id, q.item.id);
  if (superseded.missing) {
    logMissingOnce("open orders read", superseded.code);
    return fail(503, MOYASAR_DISABLED_MESSAGE_AR);
  }
  if (superseded.code) console.warn("[payments/checkout] reading earlier open orders failed:", superseded.code);

  // 5. the order
  const orderRow = {
    user_id: user.id,
    merchant: "platform",
    kind: q.item.kind,
    item_id: q.item.id,
    billing: input.billing,
    net_halalas: net,
    vat_halalas: vat,
    total_halalas: total,
    vat_mode: q.vatMode,
    currency: "SAR",
    status: "created",
    source: "checkout",
    metadata: {
      // release 18: never the no-email placeholder (or the phone sign-in sink)
      user_email: realEmailOrNull(user.email),
      ...(couponMeta ? { coupon: couponMeta } : {}),
      ...(founderMeta ? { founder_discount: founderMeta } : {}),
      ...(annualMeta ? { annual_discount: annualMeta } : {}),
      ...(topupMeta ? { topup: topupMeta } : {}),
      ...(prorationMeta ? { proration: prorationMeta } : {}),
      ...(consentMeta ?? {}),
      ...(input.attribution ? { attribution: input.attribution } : {}),
      ...(input.analytics ? { analytics: input.analytics } : {}),
      ...(input.gatewayMode ? { gateway_mode: input.gatewayMode } : {}),
      // l28 Track O: the stage this order was priced in (laws_offer_paid_grant records it on the claim)
      ...(lawsOfferStage ? { laws_offer: { stage: lawsOfferStage } } : {}),
      // release 30: the entity and the positions this order was priced for (library_seat_reserve / _fulfil read them)
      ...(seatMeta ? { library_seats: seatMeta } : {}),
      // l9: a founder discount that beat the launch price replaces it (never both)
      ...(q.launch && !founderMeta
        ? { launch: { campaign_id: q.launch.campaignId, list_net_halalas: q.launch.listNetHalalas } }
        : {}),
    },
  };
  // owner v10: a plain plan renewed early — an upgrade opened BEFORE the renewal
  // may still carry the credit of its first period under that period's own key
  for (const id of upgrade ? earlierCreditedIds(upgrade) : []) {
    const cleared = await closeStaleProrationOrders(deps, user.id, id, now, "cleared");
    if (cleared === "unknown") return fail(503, CHECKOUT_FAILED_AR);
    if (cleared === "pending") return fail(409, UPGRADE_PENDING_AR);
  }
  const insertOrder = () => admin.from("payment_orders").insert(orderRow).select("id").single();
  let { data: inserted, error: insertErr } = await insertOrder();
  // l6-pay: an ABANDONED earlier upgrade attempt (its intent expired, no
  // payment) must not lock the upgrade for good — nothing else closes it.
  // Closed after the same checks as an expired couponed order, then the
  // insert is tried once more; a fresh or reached order still answers 409.
  if (insertErr && upgrade && isProrationOrderConflict(insertErr)) {
    const cleared = await closeStaleProrationOrders(deps, user.id, upgrade.key, now);
    if (cleared === "unknown") return fail(503, CHECKOUT_FAILED_AR);
    if (cleared === "cleared") ({ data: inserted, error: insertErr } = await insertOrder());
  }
  const orderId = (inserted as { id?: unknown } | null)?.id;
  if (insertErr || typeof orderId !== "string" || !orderId) {
    if (couponMeta && isCouponOrderConflict(insertErr)) {
      // another tab opened an order carrying this code meanwhile (20261026_20)
      attempts.spend(user.id);
      return fail(400, COUPON_PENDING_AR);
    }
    // l6-pay (20261126_60): another open / paid order already carries the credit of these plans
    if (prorationMeta && isProrationOrderConflict(insertErr)) return fail(409, UPGRADE_PENDING_AR);
    // 20261125_50 (S3) / 20261127_80: payment_orders refuses a test account's order outside test mode
    const demo = demoRefusal(insertErr);
    if (demo) return fail(demo.status, demo.message);
    if (insertErr && isMissingPaymentsObject(insertErr.code)) {
      logMissingOnce("order insert", insertErr.code);
      return fail(503, MOYASAR_DISABLED_MESSAGE_AR);
    }
    console.error("[payments/checkout] creating the order failed:", insertErr?.code, insertErr?.message);
    return fail(503, CHECKOUT_FAILED_AR);
  }

  // 5b (P3). the founder seat — reserved, or the order is closed before any intent
  if (needsSeat) {
    const refused = await reserveSeat(deps, user.id, orderId);
    if (refused) {
      await admin.from("payment_orders").update({ status: "cancelled" }).eq("id", orderId).eq("status", "created");
      return refused;
    }
  }

  // 5s (release 30). the seats' positions, under the entity's lock — or the order is closed before any intent
  if (seatMeta) {
    const refused = await reserveSeatPositions(admin, orderId, seatMeta.rate === "firm_bundle" ? "firm_bundle" : "ladder");
    if (refused) {
      await admin.from("payment_orders").update({ status: "cancelled" }).eq("id", orderId).eq("status", "created");
      return fail(refused.status, refused.error);
    }
  }

  // 5c (l6-pay, 20261126_60). a LIMITED coupon (max_uses) is reserved for this
  // order before any intent: coupon_reserve locks the coupon row and counts
  // the uses plus the live reservations, so two buyers cannot both take the
  // last use. A reservation stops counting by itself once its order fails, is
  // cancelled or its hold expires, and turns into the use when fulfilment
  // records it. Exhausted → the generic coupon sentence; an RPC error or the
  // function missing (20261126_60 not run) → 503, never an unguarded charge.
  if (couponMeta && couponLimited) {
    const refused = await reserveCoupon(admin, String(couponMeta.id), orderId, user.id);
    if (refused) {
      await admin.from("payment_orders").update({ status: "cancelled" }).eq("id", orderId).eq("status", "created");
      return refused;
    }
  }

  const descriptionAr = intentDescription(seatOrderLabelAr(q.item, seatQuote?.count ?? null));
  const callbackUrl = callbackUrlFor(input.origin, orderId);

  // 6. the intent
  const intent = await client.createIntent({
    amountHalalas: total,
    description: descriptionAr,
    callbackUrl,
    metadata: { order_id: orderId },
  });
  if (!intent.ok) {
    console.error("[payments/checkout] Moyasar refused the intent:", orderId, intent.status, intent.type);
    // no client secret left the server: close the order so nothing waits on it
    await admin.from("payment_orders").update({ status: "cancelled" }).eq("id", orderId).eq("status", "created");
    if (needsSeat) await releaseSeat(deps, orderId);
    return fail(503, CHECKOUT_FAILED_AR);
  }

  // 7. the stamp — the secret goes out only if it really landed on this order
  const { data: stamped, error: stampErr } = await admin
    .from("payment_orders")
    .update({ moyasar_intent_id: intent.data.id, status: "initiated" })
    .eq("id", orderId)
    .eq("status", "created")
    .select("id");
  if (stampErr || !Array.isArray(stamped) || stamped.length !== 1) {
    console.error("[payments/checkout] saving the intent on the order failed:", orderId, stampErr?.code ?? "no row");
    await client.cancelIntent(intent.data.id);
    await admin.from("payment_orders").update({ status: "cancelled" }).eq("id", orderId).eq("status", "created");
    if (needsSeat) await releaseSeat(deps, orderId);
    return fail(503, CHECKOUT_FAILED_AR);
  }

  // 8. the answer
  return {
    status: 200,
    body: {
      orderId,
      intentId: intent.data.id,
      clientSecret: intent.data.clientSecret,
      publishableKey: input.publishableKey,
      amountHalalas: total,
      descriptionAr,
      saveCard: q.item.saveCard,
      quote: {
        net,
        vat,
        total,
        vatMode: q.vatMode,
        ...(couponQuote ?? {}),
        ...(founderQuote ?? {}),
        ...(annualQuote ?? {}),
        ...(prorationQuote ?? {}),
        ...(q.launch && !founderQuote ? { launchListNet: q.launch.listNetHalalas } : {}),
        ...(topupMeta ? { topupPoints: topupMeta.points, bonusPoints: topupMeta.bonus_points } : {}),
      },
      callbackUrl,
      expiresAt: intent.data.expiresAt,
      // review H1: the form renews the hold before it can end (intentNeedsRefresh)
      ...(needsSeat ? { seatHoldMs: FOUNDER_SEAT_HOLD_MS } : {}),
    },
  };
}
