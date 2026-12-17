/**
 * couponRedeemCore.ts — «تفعيل كود» (batch l16, A-08 / A-59 / E-12; owner
 * 25 Nov §7.7.3 and decision س٢١٣). POST /api/v1/coupons/redeem builds the
 * clients and calls redeemCouponWith; the tests drive it with a fake client.
 *
 *   0. the buyer's coupon try budget (couponAttempts.ts — the same budget as
 *      the preview and checkout): spent → 429 before any read; every refusal
 *      of a code spends a try;
 *   1. profiles.user_type (service role): an error or no row → 503;
 *   2. the coupon by its normalised code: unknown, inactive or outside its
 *      dates → 400 COUPON_INVALID_AR (one sentence for all — the answer must
 *      not tell a guesser which codes exist); unreadable / not migrated → 503;
 *   3. a DISCOUNT code (fixed / percentage) is not redeemed here: 200
 *      {kind: "discount"} only when this buyer could use it (audience, not
 *      used before, first-order rule — the same sentence otherwise; every
 *      call spends a try) — the box says it applies at checkout, and while
 *      online payment is off it rides on the activation request
 *      (manualRequest.ts);
 *   4. a FREE-PLAN code: the plan it names on sale in its billing
 *      (couponGrantRules.grantablePlan), then the gates checkout applies to
 *      buying that plan, so the box is never a way around them: the account
 *      type (buyerAllowed → 403), the independent consultant and the office
 *      plans (403; a failed read → 503, fail-closed), what the buyer holds
 *      (readHeldPlans: a higher or open-ended plan → 409 with its reason; a
 *      lower PAID plan with days left → 409 — a free plan never silently
 *      cancels days he paid for; l16 review: so does ANY other non-free plan
 *      with days left, whatever granted it — otherPaidPlanRunning; a failed
 *      read → 503);
 *   5. coupon_redeem_open (20261206_30) under the coupon's row lock: once per
 *      user, uses left, the audience again; a POINTS code is credited there
 *      (a gift lot, gift_valid_days) and answers granted; a PLAN code answers
 *      opened (or resume after an interrupted grant) and is granted here by
 *      grantPurchase's plan path keyed on the redemption id
 *      (grant_plan_subscription — never twice), then closed by
 *      coupon_redeem_finish: granted, or void (the use comes back) when a
 *      higher plan turned out to run. A transient grant failure leaves it
 *      opened: the next try resumes it;
 *   6. 200 {kind: "points" | "plan", …, receiptNumber, redemptionId}: the
 *      free-activation receipt (/dashboard/billing/activation/<id>) shows the
 *      three lines — full price, 100 % discount, net 0.
 * Batch l18 (owner ق٢٦-١١): a free-plan code may name a LIBRARY pass or the
 * office + library BUNDLE too (couponGrantRules.grantablePlans); the grant is
 * freeActivationCore.grantRedeemedItem (the library pass on the redemption
 * itself, 20261208_30). The box applies checkout's newer gates as well: the
 * library lock for the account type (deps.libraryAccountAllowed — a library
 * pass or the bundle) and the licence (deps.licenceFacts, ٢٣٩ — a free code
 * activates a professional plan only for a verified licence), so a code is
 * never a way around them.
 * Batch l20 (owner package of 28 Nov, L20-09 — «هل لديك كود هدية أو عرض؟»):
 *   - a LIBRARY-DAYS code (library_days) and a BUNDLE code (bundle_grant:
 *     days + points) are redeemed by redeem_account_coupon (20261215_30) in
 *     one transaction under the coupon's row lock — once per account, uses
 *     left, the account type and the lawyer's practice kind
 *     (metadata.lawyer_scope); the days through library_grant_access,
 *     stacked AFTER the end of what he holds. The same gates as a library
 *     pass code first: the library lock for the account type and the test
 *     account rule. The receipt's listed value is the price book's
 *     (couponGrantRules.libraryDaysListNet + 1 SAR per point);
 *   - a points code's lot lasts the code's own gift_points_valid_days, else
 *     the platform's gift_valid_days;
 *   - a free-month campaign's code (verified_library_trial_campaign, looked
 *     up FIRST, as checkout's step 2t) is the campaign's free library month
 *     (spec v3.4 §٤), with checkout's gates (l20 fixer, review L-1): Article
 *     18, the library lock for the account type, the test-account rule, then
 *     redeem_verified_lawyer_trial_coupon through the campaign's own
 *     redeemLibraryTrialWith — granted → 200 {kind: "library_trial"}; every
 *     refusal (closed, full, library active, already redeemed, licence, not
 *     an advocate) with the campaign's own status and sentence
 *     (libraryTrialReplyFromAnswer), its /pricing tab or licence page as the
 *     box's link. A code that is neither a campaign's nor in public.coupons →
 *     the one «invalid» sentence;
 *   - a discount code answers the owner's sentence («استخدمه في صفحة الدفع»)
 *     with a link to /pricing, never consumed;
 *   - every granted code leaves an in-app notice (deps.notify);
 *   - besides the shared try budget, at most REDEEM_FAILURE_MAX refused
 *     answers (400 / 403 / 409) per REDEEM_FAILURE_WINDOW_MS per account
 *     (owner: «5 محاولات فاشلة / 15 دقيقة»), then 429 before any read.
 * Missing objects (the migration not run) → 503 «تفعيل الأكواد غير متاح
 * حالياً», nothing written. Never a 500.
 *
 * Pure: relative imports only (type-only for Supabase), so `node --test` loads it.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { buyerAllowed, resolveItem, PAYABLE_ITEMS, type Billing, type PayableItem } from "./catalog.ts";
import { COUPON_INVALID_AR, grantCodeOpen, isFirstOrderCoupon, normalizeCouponCode, type CouponRow } from "./couponRules.ts";
import { couponGoToAr, discountCodeNoteAr, discountCodePlace, grantCodeWrongPlace, trialWrongPlaceReply } from "./couponWrongPlace.ts";
import { NOT_FOR_SALE_AR } from "./checkoutRules.ts";
import { alreadyUsed, hasEarlierPaidOrder } from "./couponServer.ts";
import { COUPON_ATTEMPTS, RATE_LIMITED_AR, createCouponAttemptBudget, type CouponAttemptBudget } from "./couponAttempts.ts";
import { grantablePlan, isGrantCouponType, isLibraryDaysCouponType, libraryDaysListNet } from "./couponGrantRules.ts";
import { otherPaidPlanRunning, readHeldPlans } from "./upgradeProration.ts";
import { readConsultantStanding } from "../auth/consultantScopeServer.ts";
import { CONSULTANT_REFUSED_PLAN_ID_LIST } from "../pricing/audienceForUserType.ts";
import { isMissingPaymentsObject } from "./fulfillDecision.ts";
import type { TierRankTable } from "../entitlementGrantRules.ts";
import { auditRedemption, finishRedemption as finish, grantRedeemedItem, testAccountActivationRefusal } from "./freeActivationCore.ts";
import { licenceFreeCodeDecision, licenceGatedPurchase } from "./licenceGate.ts";
import type { LicenceFacts } from "./licenceGate.ts";
import { libraryAccountLockedMessageForUserType } from "../library/accountAccess.ts";
import { isMissingColumnError } from "../library/optionalColumn.ts";
import {
  ARTICLE_18_LINK_AR,
  DISCOUNT_CODE_USE_AT_CHECKOUT_AR,
  PRICING_HREF,
  PRICING_LINK_AR,
  TRIAL_VERIFY_LINK_AR,
  accountRedeemDoneAr,
  giftCodeNotice,
} from "./accountCouponView.ts";
import { redeemDoneAr } from "./freeActivationView.ts";
import { ALREADY_REDEEMED_CODE, alreadyRedeemedBody, readOwnRedemption, usedInOrderBody } from "./ownRedemption.ts";
import { supersedeAfterActivation } from "./supersedeAfterActivation.ts";
import type { MoyasarClient } from "./moyasarClient.ts";
import { couponForAccount } from "../offers/couponForAccount.ts";
import {
  LIBRARY_TRIAL_BILLING,
  findLibraryTrialCampaign,
  libraryTrialArticle18Reply,
  redeemLibraryTrialWith,
  type LibraryTrialCampaignRow,
  type LibraryTrialReply,
} from "../library/libraryTrialCore.ts";

/** l20 re-review N1: checkout's BILLING_NOT_OFFERED_AR, same words (checkoutCore is not imported here). */
export const TRIAL_BILLING_NOT_OFFERED_AR = "مدة الاشتراك هذه غير متاحة لهذا المنتج";
export const REDEEM_UNAVAILABLE_AR = "تفعيل الأكواد غير متاح حالياً، حاول مرة أخرى بعد قليل";
export const REDEEM_AUDIENCE_AR = "هذا الكود لباقة غير متاحة لنوع حسابك";
export const REDEEM_CONSULTANT_AR = "هذا الكود لباقة «إدارة المكتب»، وحساب المستشار القانوني المستقل للمكتبة وحدها.";
export const REDEEM_CHECK_FAILED_AR = "تعذّر التحقق من صلاحية الحساب الآن، حاول مرة أخرى بعد قليل";
export const REDEEM_PAID_PLAN_RUNNING_AR =
  "لديك باقة مدفوعة سارية لم تنتهِ أيامها، وتفعيل الكود الآن يلغي ما تبقى منها. فعّله بعد انتهائها، أو تواصل مع الدعم.";
export const REDEEM_HIGHER_PLAN_AR = "لديك باقة أعلى سارية، فلا يُضاف إليها هذا الكود.";
/** l20 (L20-09 ج): the owner's sentence — a purchase discount is used at checkout, never consumed in the box. */
export const DISCOUNT_CODE_NOTE_AR = DISCOUNT_CODE_USE_AT_CHECKOUT_AR;

/** l20 (owner: «5 محاولات فاشلة / 15 دقيقة»): refused answers per account before a 429. */
export const REDEEM_FAILURE_MAX = 5;
export const REDEEM_FAILURE_WINDOW_MS = 15 * 60 * 1000;
/** The one failure budget of the box in this process (the shared try budget stays in front of it). */
export const REDEEM_FAILURES: CouponAttemptBudget = createCouponAttemptBudget({ max: REDEEM_FAILURE_MAX, windowMs: REDEEM_FAILURE_WINDOW_MS });

/** The campaign's trial function (spec v3.4 §٤), called by its name only. */
export const TRIAL_REDEEM_FN = "redeem_verified_lawyer_trial_coupon";

export interface RedeemDeps {
  admin: SupabaseClient;
  ranks: TierRankTable;
  /** gift_valid_days (pointsSettings.readGiftValidDays) — the points code's lot lasts this long. */
  giftValidDays: () => Promise<number>;
  attempts?: CouponAttemptBudget;
  now?: () => Date;
  catalog?: Readonly<Record<string, PayableItem>>;
  /** l18: the library lock for the account type (checkout's step 2b) — asked for a library pass or the bundle; a throw is a refusal. Absent → not asked. */
  libraryAccountAllowed?: (userId: string) => Promise<boolean>;
  /** l18 (٢٣٩): the verification facts — a free code activates a professional plan only for a VERIFIED licence. Absent → not asked. */
  licenceFacts?: (userId: string, userType: string) => Promise<LicenceFacts | null>;
  /**
   * l18 review: the gateway's mode (getMoyasarConfig; null when the gateway is
   * off). A test account's free-plan / points code is activated only in test
   * mode (testAccountActivationRefusal). Absent (undefined) → not asked.
   */
  gatewayMode?: "test" | "live" | null;
  /** l20: refused answers per account (REDEEM_FAILURES when absent). */
  failures?: CouponAttemptBudget;
  /** l20: the in-app notice of a granted code (recordNotification); best effort, absent → none. */
  notify?: (n: { userId: string; title: string; body: string; href: string }) => Promise<void>;
  /**
   * Review I2: the Moyasar client that cancels the intents of the open orders
   * an activation supersedes (supersedeAfterActivation.ts); null when the
   * gateway is off (an order with an intent then stays open). Absent → the
   * open orders are not read at all.
   */
  client?: Pick<MoyasarClient, "cancelIntent"> | null;
}

/** D3: `code` is "already_redeemed" when he used this code before (ownRedemption.ts). */
export type RedeemFail = { error: string; code?: string; href?: string; hrefLabel?: string };

export type RedeemReply =
  | { status: 200; body: RedeemOk }
  | { status: 400 | 403 | 409 | 410 | 429 | 503; body: RedeemFail };

export type RedeemOk =
  | { kind: "discount"; code: string; note: string; href: string; hrefLabel: string }
  | { kind: "points"; code: string; points: number; receiptNumber: string; redemptionId: string }
  | { kind: "plan"; code: string; itemId: string; labelAr: string; billing: Billing; receiptNumber: string; redemptionId: string }
  | { kind: "library_days"; code: string; days: number; startsAt: string; endsAt: string; receiptNumber: string; redemptionId: string }
  | { kind: "bundle"; code: string; days: number; points: number; startsAt: string; endsAt: string; receiptNumber: string; redemptionId: string }
  | { kind: "library_trial"; code: string; days: number; endsAt: string };

interface CouponRedeemRow {
  id: string;
  code: string;
  discount_type: string;
  plan_granted: string | null;
  points_granted: number | null;
  active: boolean;
  valid_from: string | null;
  valid_until: string | null;
  eligible_user_types: readonly string[] | null;
  metadata: Record<string, unknown> | null;
  /** l20 (20261215_30): absent before that file ran. */
  library_days_granted?: number | null;
  gift_points_valid_days?: number | null;
  /** L-30: the uses left (the activation button's open check) and the kinds a discount code is left for. */
  max_uses?: number | null;
  used_count?: number | null;
  excluded_kinds?: readonly string[] | null;
}

/** L-30: the page's item, sent by the activation button at /checkout (never by the billing gift box). */
export interface RedeemContext {
  itemId: string;
  billing: Billing;
}

const fail = (status: 400 | 403 | 409 | 410 | 429 | 503, error: string, link?: { href: string; hrefLabel: string }): RedeemReply => ({
  status,
  body: link ? { error, ...link } : { error },
});

const COUPON_BASE_COLUMNS =
  "id, code, discount_type, plan_granted, points_granted, active, valid_from, valid_until, eligible_user_types, metadata, max_uses, used_count, excluded_kinds";
/** l20 (20261215_30): read when there; the read runs again without them before that file ran. */
const COUPON_L20_COLUMNS = ["library_days_granted", "gift_points_valid_days"] as const;

async function readCoupon(admin: SupabaseClient, code: string) {
  const first = await admin.from("coupons").select(`${COUPON_BASE_COLUMNS}, ${COUPON_L20_COLUMNS.join(", ")}`).eq("code", code).maybeSingle();
  if (first.error && COUPON_L20_COLUMNS.some((c) => isMissingColumnError(first.error, c))) {
    return admin.from("coupons").select(COUPON_BASE_COLUMNS).eq("code", code).maybeSingle();
  }
  return first;
}

const MISSING_FUNCTION: ReadonlySet<string> = new Set(["PGRST202", "42883"]);

function insideDates(row: CouponRedeemRow, now: Date): boolean {
  const t = now.getTime();
  if (row.valid_from && Date.parse(row.valid_from) > t) return false;
  if (row.valid_until && Date.parse(row.valid_until) < t) return false;
  return true;
}

export async function redeemCouponWith(deps: RedeemDeps, input: { userId: string; code: unknown; context?: RedeemContext }): Promise<RedeemReply> {
  const attempts = deps.attempts ?? COUPON_ATTEMPTS;
  const failures = deps.failures ?? REDEEM_FAILURES;
  // 0. the try budget — every call spends a try, as the preview does (the answer is an oracle);
  // l20: and the failure budget — 5 refused answers in 15 minutes stop the box before any read
  if (!attempts.check(input.userId).ok || !failures.check(input.userId).ok) return fail(429, RATE_LIMITED_AR);
  attempts.spend(input.userId);
  const reply = await redeemOnce(deps, input);
  // review I2: an order he opened before this activation (another tab) can no longer be paid
  if (reply.status === 200 && deps.client !== undefined) {
    await supersedeAfterActivation(
      { admin: deps.admin, client: deps.client, ranks: deps.ranks, now: deps.now?.() ?? new Date(), catalog: deps.catalog },
      input.userId,
      reply.body,
    );
  }
  // D3: his own code entered again is not a guess — it never spends the failure budget
  const ownCode = (reply.body as { code?: unknown }).code === ALREADY_REDEEMED_CODE && reply.status === 409;
  if ((reply.status === 400 || reply.status === 403 || reply.status === 409) && !ownCode) failures.spend(input.userId);
  return reply;
}

async function notifyGranted(deps: RedeemDeps, userId: string, message: string): Promise<void> {
  if (!deps.notify || !message) return;
  try {
    await deps.notify({ userId, ...giftCodeNotice(message) });
  } catch {
    console.error("[coupons/redeem] the notice failed (the grant stands)");
  }
}

/** One admin audit row for a library-days / bundle redemption (actor_type 'user'); best effort. */
async function auditAccountRedemption(
  admin: SupabaseClient,
  input: { userId: string; couponId: string; code: string; redemptionId: string; receiptNumber: string; kind: string; days: number; points: number | null },
): Promise<void> {
  try {
    const { error } = await admin.from("admin_audit_events").insert({
      actor_id: input.userId,
      actor_type: "user",
      action: "coupon_redeemed",
      target_type: "coupon",
      target_id: input.couponId,
      before_state: null,
      after_state: null,
      metadata: {
        code: input.code,
        redemption_id: input.redemptionId,
        receipt_number: input.receiptNumber,
        kind: input.kind,
        library_days: input.days,
        points: input.points,
        via: "code_box",
      },
    });
    if (error) console.error("[coupons/redeem] the audit row failed:", error.code);
  } catch {
    console.error("[coupons/redeem] the audit row threw");
  }
}

/**
 * The campaign's reply (libraryTrialCore.LibraryTrialReply) in the box's
 * shape: the same status and the same sentence; a /pricing tab or the licence
 * page becomes the box's link.
 */
export function boxReplyFromTrialReply(reply: LibraryTrialReply, code: string): RedeemReply {
  if (reply.status === 201) {
    const a = reply.body.trialActivation;
    return { status: 200, body: { kind: "library_trial", code, days: a.trialDays, endsAt: a.endsAt } };
  }
  const { error, pricingHref, verifyHref } = reply.body;
  if (pricingHref) return fail(reply.status, error, { href: pricingHref, hrefLabel: ARTICLE_18_LINK_AR });
  if (verifyHref) return fail(reply.status, error, { href: verifyHref, hrefLabel: TRIAL_VERIFY_LINK_AR });
  return fail(reply.status, error);
}

/**
 * The campaign's free library month (spec v3.4 §٤), entered in the box. The
 * same gates as checkout's step 2t (l20 fixer, review L-1): Article 18 first,
 * the library lock for the account type, then the campaign's own redemption
 * (redeemLibraryTrialWith: the test-account rule, then the SQL), whose every
 * refusal is mapped by libraryTrialReplyFromAnswer — never a copy here.
 */
async function redeemCampaignTrial(
  deps: RedeemDeps,
  input: { userId: string; userType: string | null; code: string; campaign: LibraryTrialCampaignRow; catalog: Readonly<Record<string, PayableItem>> },
): Promise<RedeemReply> {
  const { admin } = deps;
  if (input.userType !== "lawyer") return boxReplyFromTrialReply(libraryTrialArticle18Reply(input.userType), input.code);
  if (deps.libraryAccountAllowed) {
    let open = false;
    try {
      open = (await deps.libraryAccountAllowed(input.userId)) === true;
    } catch {
      open = false;
    }
    if (!open) return fail(403, libraryAccountLockedMessageForUserType(input.userType));
  }
  const item = resolveItem(input.campaign.plan_ref, input.catalog);
  // l20 re-review N1: checkout's step 2t refuses a campaign plan that is off
  // sale (410) or carries no price for its billing (400) — the box does too,
  // so taking lib-m1 off sale stops the free month on both paths
  if (!item || !item.onSale) return fail(410, NOT_FOR_SALE_AR);
  const listNet = Object.hasOwn(item.prices, LIBRARY_TRIAL_BILLING) ? item.prices[LIBRARY_TRIAL_BILLING as Billing] : undefined;
  if (typeof listNet !== "number" || listNet <= 0) return fail(400, TRIAL_BILLING_NOT_OFFERED_AR);
  const trial = await redeemLibraryTrialWith(
    {
      admin,
      ...(deps.gatewayMode !== undefined ? { testAccountRefusal: (id: string) => testAccountActivationRefusal(admin, id, deps.gatewayMode) } : {}),
    },
    {
      userId: input.userId,
      userType: input.userType,
      code: input.code,
      campaign: input.campaign,
      labelAr: item?.labelAr ?? "",
      listNet: typeof listNet === "number" ? listNet : 0,
    },
  );
  const reply = boxReplyFromTrialReply(trial, input.code);
  if (reply.status === 200) await notifyGranted(deps, input.userId, accountRedeemDoneAr(reply.body) ?? "");
  return reply;
}

async function redeemOnce(deps: RedeemDeps, input: { userId: string; code: unknown; context?: RedeemContext }): Promise<RedeemReply> {
  const { admin } = deps;
  const catalog = deps.catalog ?? PAYABLE_ITEMS;
  const now = deps.now?.() ?? new Date();
  const code = normalizeCouponCode(input.code);
  if (!code) return fail(400, COUPON_INVALID_AR);

  // 1. the account type
  const { data: profile, error: profileErr } = await admin.from("profiles").select("user_type").eq("id", input.userId).maybeSingle();
  if (profileErr || !profile) return fail(503, REDEEM_UNAVAILABLE_AR);
  const rawType = (profile as { user_type?: unknown }).user_type;
  const userType = typeof rawType === "string" ? rawType : null;

  // 1t. l20 fixer (review L-4 / F5): a campaign's code is the free month here
  // too, looked up FIRST as checkout's step 2t does — so a coupons row with
  // the same code (the admin route now refuses one) never answers otherwise.
  // A missing campaign table (20261215_10 not run) → the ordinary coupons.
  const campaign = await findLibraryTrialCampaign(admin, code);
  if (campaign.failed) return fail(503, REDEEM_UNAVAILABLE_AR);
  if (campaign.row) {
    // L-30: the activation button with another item — the campaign's plan is named, nothing redeemed
    const ctx = input.context;
    if (ctx && (ctx.itemId !== campaign.row.plan_ref || ctx.billing !== LIBRARY_TRIAL_BILLING)) return trialWrongPlaceReply(campaign.row);
    return redeemCampaignTrial(deps, { userId: input.userId, userType, code, campaign: campaign.row, catalog });
  }

  // 2. the coupon
  const { data, error } = await readCoupon(admin, code);
  if (error) {
    if (!isMissingPaymentsObject(error.code)) console.error("[coupons/redeem] reading the coupon failed:", error.code);
    return fail(503, REDEEM_UNAVAILABLE_AR);
  }
  const row = couponForAccount(data as CouponRedeemRow | null, input.userId); // a code given to chosen accounts is unknown to any other
  // not a campaign's code and not a row of public.coupons: unknown
  if (!row) return fail(400, COUPON_INVALID_AR);
  // D3 (owner emergency package 2026-12-07): HIS earlier activation of this
  // code — told so with its receipt, whatever the code's state now. Only his
  // own rows are read, so a code he never used answers exactly as before.
  const own = await readOwnRedemption(admin, input.userId, row.id, now);
  if (!own.ok) return fail(503, REDEEM_UNAVAILABLE_AR);
  if (own.found) return { status: 409, body: alreadyRedeemedBody(own.found) };
  if (row.active !== true || !insideDates(row, now)) return fail(400, COUPON_INVALID_AR);
  const audience = Array.isArray(row.eligible_user_types) ? row.eligible_user_types : [];
  if (audience.length > 0 && !(userType !== null && audience.includes(userType))) return fail(400, COUPON_INVALID_AR);

  // L-30 (owner package 12-10): the activation button sends the page's item —
  // an open grant code for another product (another plan or billing; points
  // or library days, whose place is this gift box) is named and linked
  // before anything is opened; a used-up one stays «غير صالح».
  if (input.context && isGrantCouponType(row.discount_type)) {
    if (!grantCodeOpen(row as unknown as CouponRow, { userType, now })) return fail(400, COUPON_INVALID_AR);
    const wrong = grantCodeWrongPlace(row, input.context);
    if (wrong) return { status: 400, body: wrong.body };
  }

  // 3. a discount code applies at checkout (or rides on the request) — said
  // only when this buyer could use it: not used before, and a first-order
  // code only before his first paid order (the same sentence otherwise)
  if (!isGrantCouponType(row.discount_type)) {
    const used = await alreadyUsed(admin, row.id, input.userId);
    if (used === null) return fail(503, REDEEM_UNAVAILABLE_AR);
    // D3: a paid order of his consumed it — said, with his invoices
    if (used) return { status: 409, body: usedInOrderBody() };
    if (isFirstOrderCoupon(row)) {
      const earlier = await hasEarlierPaidOrder(admin, input.userId);
      if (earlier === null) return fail(503, REDEEM_UNAVAILABLE_AR);
      if (earlier) return fail(400, COUPON_INVALID_AR);
    }
    // L-30: a code left for one kind names it and links to its page (still 200: saved for the request, no failure spent)
    const place = discountCodePlace(row);
    if (place) {
      return { status: 200, body: { kind: "discount", code: row.code, note: discountCodeNoteAr(place.labelAr), href: place.href, hrefLabel: couponGoToAr(place.labelAr) } };
    }
    return { status: 200, body: { kind: "discount", code: row.code, note: DISCOUNT_CODE_NOTE_AR, href: PRICING_HREF, hrefLabel: PRICING_LINK_AR } };
  }

  // l20 (L20-09): extra library days, or days + points — one transaction in the database
  if (isLibraryDaysCouponType(row.discount_type)) return redeemLibraryDays(deps, input.userId, userType, row, now, catalog);

  // 4. a free-plan code: the plan, then checkout's gates for it
  let plan: { item: PayableItem; billing: Billing; listNet: number } | null = null;
  if (row.discount_type === "plan_upgrade") {
    const billing = row.metadata?.grant_billing;
    const grantable = grantablePlan(row.plan_granted, billing, catalog);
    const item = grantable ? resolveItem(grantable.id, catalog) : undefined;
    const listNet = item && typeof billing === "string" && Object.hasOwn(item.prices, billing) ? item.prices[billing as Billing] : undefined;
    // l18: a plan (with its tier) or a library pass; release 30: never a firm bundle (its seats come from a paid order only)
    const grantableKind = !!item && ((item.kind === "plan" && !!item.tier && !item.namedLibrarySeats) || item.kind === "library");
    if (!item || !grantableKind || typeof listNet !== "number" || listNet <= 0) {
      console.error("[coupons/redeem] a free-plan code names no plan on sale:", row.id);
      return fail(400, COUPON_INVALID_AR);
    }
    // l18: the library lock for the account type (a library pass, or the bundle's pass)
    if ((item.kind === "library" || item.libraryByBilling) && deps.libraryAccountAllowed) {
      let open = false;
      try {
        open = (await deps.libraryAccountAllowed(input.userId)) === true;
      } catch {
        open = false;
      }
      if (!open) return fail(403, libraryAccountLockedMessageForUserType(userType));
    }
    if (!buyerAllowed(item, userType)) return fail(403, REDEEM_AUDIENCE_AR);
    if (userType === "lawyer" && CONSULTANT_REFUSED_PLAN_ID_LIST.includes(item.id)) {
      const standing = await readConsultantStanding(admin, input.userId);
      if (standing.readFailed) return fail(503, REDEEM_CHECK_FAILED_AR);
      if (standing.scopeKind === "consultant") return fail(403, REDEEM_CONSULTANT_AR);
    }
    // l18 (٢٣٩): a free code activates a professional plan only for a verified
    // licence (nothing paid to hold until approval) — refused before the code is opened
    if (deps.licenceFacts && licenceGatedPurchase(item, userType)) {
      let facts: LicenceFacts | null;
      try {
        facts = await deps.licenceFacts(input.userId, userType as string);
      } catch {
        facts = null;
      }
      const decision = licenceFreeCodeDecision(userType as string, facts);
      if (decision.ok === false) return fail(decision.status, decision.error);
    }
    if (item.kind === "plan" && item.tier) {
      const read = await readHeldPlans(admin, { userId: input.userId, tier: item.tier, now, ranks: deps.ranks });
      if (!read) return fail(503, REDEEM_UNAVAILABLE_AR);
      const held = read.decision;
      if (held.kind === "refused") return fail(409, held.error);
      if (held.kind === "credit") return fail(409, REDEEM_PAID_PLAN_RUNNING_AR);
      // l16 review: any other paid plan with days left, whatever granted it (a
      // bank transfer, an admin grant, a test account — the proration credits
      // only live paid orders, so those days would be lost without a word)
      if (otherPaidPlanRunning(read.rows, item.id, now.getTime())) return fail(409, REDEEM_PAID_PLAN_RUNNING_AR);
    }
    plan = { item, billing: billing as Billing, listNet };
  }

  // 4b. a test account: no real activation outside test mode (l18 review)
  if (deps.gatewayMode !== undefined) {
    const refused = await testAccountActivationRefusal(admin, input.userId, deps.gatewayMode);
    if (refused) return fail(refused.status, refused.error);
  }

  // 5. the redemption, under the coupon's row lock
  let pointsExpires: string | null = null;
  if (row.discount_type === "points_grant") {
    // l20: the code's own validity, else the platform's gift_valid_days
    const own = row.gift_points_valid_days;
    const days = typeof own === "number" && Number.isSafeInteger(own) && own > 0 ? own : await deps.giftValidDays();
    pointsExpires = new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
  }
  const { data: opened, error: openErr } = await admin.rpc("coupon_redeem_open", {
    p_user: input.userId,
    p_coupon: row.id,
    p_list_net: plan ? plan.listNet : null,
    p_points_expires: pointsExpires,
    p_now: now.toISOString(),
  });
  if (openErr) {
    if (!isMissingPaymentsObject(openErr.code)) console.error("[coupons/redeem] coupon_redeem_open failed:", openErr.code);
    return fail(503, REDEEM_UNAVAILABLE_AR);
  }
  const answer = (opened ?? {}) as { status?: unknown; id?: unknown; points?: unknown; receipt_number?: unknown };
  const status = typeof answer.status === "string" ? answer.status : "";
  const id = typeof answer.id === "string" ? answer.id : "";
  const receiptNumber = typeof answer.receipt_number === "string" ? answer.receipt_number : "";
  if (status === "invalid" || status === "not_grant" || status === "already_used" || status === "exhausted") {
    return fail(400, COUPON_INVALID_AR);
  }
  if (status === "granted" && row.discount_type === "points_grant" && id && receiptNumber) {
    const points = Number(answer.points);
    await auditRedemption(admin, { userId: input.userId, couponId: row.id, code: row.code, redemptionId: id, receiptNumber, kind: "points", itemId: null, points });
    await notifyGranted(deps, input.userId, redeemDoneAr({ kind: "points", points, receiptNumber }));
    return { status: 200, body: { kind: "points", code: row.code, points, receiptNumber, redemptionId: id } };
  }
  if ((status === "opened" || status === "resume") && plan && id && receiptNumber) {
    // l18: a plan (keyed on the redemption id), the bundle's library part, or a library pass
    const granted = await grantRedeemedItem({ admin, ranks: deps.ranks, catalog }, { id, userId: input.userId, item: plan.item, billing: plan.billing }, now);
    if (!granted.ok) {
      if (granted.alreadyEntitled) {
        await finish(admin, id, false, null);
        return fail(409, REDEEM_HIGHER_PLAN_AR);
      }
      console.error("[coupons/redeem] granting the plan failed (the redemption stays open for a retry):", id, granted.error);
      return fail(503, REDEEM_UNAVAILABLE_AR);
    }
    const subscriptionId = granted.subscriptionId;
    const closed = await finish(admin, id, true, subscriptionId);
    if (closed !== "granted") console.error("[coupons/redeem] the plan is granted but the redemption did not close:", id, closed);
    await auditRedemption(admin, { userId: input.userId, couponId: row.id, code: row.code, redemptionId: id, receiptNumber, kind: "plan", itemId: plan.item.id, points: null });
    await notifyGranted(deps, input.userId, redeemDoneAr({ kind: "plan", labelAr: plan.item.labelAr, billing: plan.billing, receiptNumber }));
    return {
      status: 200,
      body: { kind: "plan", code: row.code, itemId: plan.item.id, labelAr: plan.item.labelAr, billing: plan.billing, receiptNumber, redemptionId: id },
    };
  }
  console.error("[coupons/redeem] coupon_redeem_open gave an unexpected answer:", String(status).slice(0, 40));
  return fail(503, REDEEM_UNAVAILABLE_AR);
}

/**
 * l20 (L20-09): a library-days or bundle code — the gates of a library pass
 * code (the library lock for the account type, the test account rule), the
 * listed value from the price book, then redeem_account_coupon (20261215_30):
 * once per account, under the coupon's row lock, the days stacked after the
 * running grant and the bundle's points, in one transaction.
 */
async function redeemLibraryDays(
  deps: RedeemDeps,
  userId: string,
  userType: string | null,
  row: CouponRedeemRow,
  now: Date,
  catalog: Readonly<Record<string, PayableItem>>,
): Promise<RedeemReply> {
  const { admin } = deps;
  const days = Number(row.library_days_granted);
  if (!Number.isSafeInteger(days) || days < 1) {
    console.error("[coupons/redeem] a library-days code carries no days:", row.id);
    return fail(400, COUPON_INVALID_AR);
  }
  if (deps.libraryAccountAllowed) {
    let open = false;
    try {
      open = (await deps.libraryAccountAllowed(userId)) === true;
    } catch {
      open = false;
    }
    if (!open) return fail(403, libraryAccountLockedMessageForUserType(userType));
  }
  if (deps.gatewayMode !== undefined) {
    const refused = await testAccountActivationRefusal(admin, userId, deps.gatewayMode);
    if (refused) return fail(refused.status, refused.error);
  }
  const daysNet = libraryDaysListNet(days, catalog);
  if (daysNet === null) {
    console.error("[coupons/redeem] no library pass on sale to value the days by");
    return fail(503, REDEEM_UNAVAILABLE_AR);
  }
  const bundlePoints = row.discount_type === "bundle_grant" ? Number(row.points_granted) : 0;
  // 1 point = 1 SAR before VAT (owner Q87), as a points code's receipt
  const listNet = daysNet + (Number.isSafeInteger(bundlePoints) && bundlePoints > 0 ? bundlePoints * 100 : 0);
  const { data, error } = await admin.rpc("redeem_account_coupon", {
    p_user_id: userId,
    p_code: row.code,
    p_list_net: listNet,
    p_default_gift_days: row.discount_type === "bundle_grant" ? await deps.giftValidDays() : null,
    p_now: now.toISOString(),
  });
  if (error) {
    if (!isMissingPaymentsObject(error.code) && !MISSING_FUNCTION.has(String(error.code ?? ""))) {
      console.error("[coupons/redeem] redeem_account_coupon failed:", error.code);
    }
    return fail(503, REDEEM_UNAVAILABLE_AR);
  }
  const answer = (data ?? {}) as Record<string, unknown>;
  const status = typeof answer.status === "string" ? answer.status : "";
  if (status === "invalid" || status === "already_used" || status === "exhausted" || status === "discount" || status === "other_grant") {
    return fail(400, COUPON_INVALID_AR);
  }
  const id = typeof answer.id === "string" ? answer.id : "";
  const receiptNumber = typeof answer.receipt_number === "string" ? answer.receipt_number : "";
  const kind = answer.kind === "bundle" ? "bundle" : answer.kind === "library_days" ? "library_days" : "";
  if (status !== "granted" || !id || !receiptNumber || !kind) {
    console.error("[coupons/redeem] redeem_account_coupon gave an unexpected answer:", status.slice(0, 40));
    return fail(503, REDEEM_UNAVAILABLE_AR);
  }
  const grantedDays = Number(answer.library_days);
  const startsAt = typeof answer.starts_at === "string" ? answer.starts_at : "";
  const endsAt = typeof answer.ends_at === "string" ? answer.ends_at : "";
  const points = kind === "bundle" ? Number(answer.points) : null;
  await auditAccountRedemption(admin, { userId, couponId: row.id, code: row.code, redemptionId: id, receiptNumber, kind, days: grantedDays, points });
  const body: RedeemOk =
    kind === "bundle"
      ? { kind, code: row.code, days: grantedDays, points: points ?? 0, startsAt, endsAt, receiptNumber, redemptionId: id }
      : { kind, code: row.code, days: grantedDays, startsAt, endsAt, receiptNumber, redemptionId: id };
  await notifyGranted(deps, userId, accountRedeemDoneAr(body) ?? "");
  return { status: 200, body };
}
