/**
 * lawsOfferCheckout.ts — checkout's gates for the PAID /laws-offer welcome
 * month (batch l28, Track O; owner package 6 Dec 2026 §٥ + his 3-stage spec).
 *
 * The gates are the free path's (redeem_verified_lawyer_trial_coupon), in its
 * order, asked of the SQL function public.laws_offer_paid_check (20261229_10):
 * Article 18 (a lawyer account, practice_kind advocate), a verified licence,
 * no claim before (laws_offer_claims, once per lawyer across all stages), no
 * running library grant. Its answer also carries the stage on the DATABASE
 * clock, which checkout prices with (catalog.quoteLawsOffer): a buyer who
 * opened the page in stage 1 and pays in stage 2 pays the stage-2 price.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */

import { isLawsOfferStage, lawsOfferStageFromSetting, type LawsOfferStage, type LawsOfferStageReply } from "./lawsOfferStage.ts";
import { LIBRARY_TRIAL_VERIFY_HREF, libraryTrialArticle18Reply } from "../library/libraryTrialCore.ts";
import { PAYABLE_ITEMS, VAT_PERCENT, quoteLawsOffer, type PayableItem } from "../payments/catalog.ts";

/** The SQL function that answers the gates (service role only). */
export const LAWS_OFFER_PAID_CHECK_RPC = "laws_offer_paid_check";
/** The SQL function that grants a paid order (service role only; grantPurchase). */
export const LAWS_OFFER_PAID_GRANT_RPC = "laws_offer_paid_grant";

export const LAWS_OFFER_NO_COUPON_AR = "لا تُطبَّق أكواد الخصم على عرض المكتبة الترحيبي.";
export const LAWS_OFFER_FREE_NOW_AR = "العرض الترحيبي مجاني الآن: فعّله بكود LAWYER30 دون دفع ودون بطاقة.";
export const LAWS_OFFER_ALREADY_AR = "سبق أن حصلت على عرض المكتبة الترحيبي؛ العرض مرة واحدة لكل محامٍ.";
export const LAWS_OFFER_ACTIVE_AR =
  "لديك اشتراك سارٍ في المكتبة القانونية، والعرض الترحيبي للمحامين الذين لا يملكون اشتراكاً في المكتبة.";
export const LAWS_OFFER_VERIFY_AR =
  "يُتاح العرض الترحيبي بعد اعتماد توثيق رخصتك: ارفع رخصتك من صفحة توثيق الترخيص، ثم أكمل الشراء بعد اعتمادها.";
export const LAWS_OFFER_VERIFY_PENDING_AR = "رخصتك قيد المراجعة لدى فريق المنصة؛ يُتاح شراء العرض الترحيبي فور اعتماد التوثيق.";
export const LAWS_OFFER_UNAVAILABLE_AR = "شراء العرض الترحيبي غير متاح حالياً، حاول مرة أخرى بعد قليل.";

/**
 * /checkout's lines for the paid welcome month: what laws_offer_paid_grant
 * gives, nothing more — no library-plan points (the 25 fallback points come
 * only when fewer than 5 welcome questions are left, as in the free month).
 */
export const LAWS_OFFER_CHECKOUT_NOTES_AR: readonly string[] = Object.freeze([
  "وصول إلى المكتبة القانونية لمدة ٣٠ يوماً",
  "دفعة واحدة، دون تجديد تلقائي",
  "مذكرة قانونية واحدة مجاناً بالصائغ القانوني، مرة واحدة لكل محامٍ (لا تشمل الأعضاء المؤسسين)",
  "العرض الترحيبي مرة واحدة لكل محامٍ مرخّص ممارس",
]);

export const LAWS_OFFER_CODES = Object.freeze({
  noCoupon: "laws_offer_no_coupon",
  freeNow: "laws_offer_free_now",
  already: "laws_offer_already_claimed",
  active: "laws_offer_library_active",
  verify: "laws_offer_licence_required",
});

export type LawsOfferGate =
  | { ok: true; stage: LawsOfferStage }
  | { ok: false; error: string; verificationStatus?: string; userType?: string | null };

/** laws_offer_paid_check's jsonb answer, read defensively; null for anything unexpected (→ 503, never a guess). */
export function parseLawsOfferGate(data: unknown): LawsOfferGate | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const a = data as Record<string, unknown>;
  if (a.ok === true) return isLawsOfferStage(a.stage) ? { ok: true, stage: a.stage } : null;
  if (a.ok !== false || typeof a.error !== "string" || !a.error) return null;
  return {
    ok: false,
    error: a.error,
    ...(typeof a.verification_status === "string" ? { verificationStatus: a.verification_status } : {}),
    ...(typeof a.user_type === "string" ? { userType: a.user_type } : {}),
  };
}

/**
 * GET /api/v1/campaigns/laws-offer-stage's answer: the stage on `now` (the
 * server's request clock) from the setting's raw value, when it ends (free /
 * paid150; null in legacy and paid300), and in a paid stage the price
 * checkout would charge now — net and total in halalas, VAT by `vatPercent`
 * (15 or 0; anything else is 15, as quote()). Free and legacy cost 0.
 */
export function buildLawsOfferStageReply(
  setting: unknown,
  now: Date,
  vatPercent: number,
  catalog: Readonly<Record<string, PayableItem>> = PAYABLE_ITEMS,
): LawsOfferStageReply {
  const info = lawsOfferStageFromSetting(setting, now);
  const vat = vatPercent === 0 ? 0 : VAT_PERCENT;
  const q = quoteLawsOffer(info.stage, catalog, vat);
  return {
    stage: info.stage,
    endsAt: info.stage === "free" || info.stage === "paid150" ? info.endsAt : null,
    net: q.ok ? q.netHalalas : 0,
    vatPercent: vat,
    total: q.ok ? q.totalHalalas : 0,
    serverNow: now.toISOString(),
  };
}

export type LawsOfferRefusal = {
  status: 400 | 403 | 409 | 410 | 503;
  body: { error: string; code?: string; verifyHref?: string; pricingHref?: string };
};

const refuse = (status: LawsOfferRefusal["status"], error: string, extra: { code?: string; verifyHref?: string } = {}): LawsOfferRefusal => ({
  status,
  body: { error, ...extra },
});

/**
 * A refused gate → checkout's reply (the free path's statuses and wording,
 * said of the offer). `userType` is the buyer's account type (Article 18's
 * pricing link). An error the code does not know → 503.
 */
export function lawsOfferGateRefusal(gate: Extract<LawsOfferGate, { ok: false }>, userType: string | null): LawsOfferRefusal {
  switch (gate.error) {
    case "not_advocate_lawyer": {
      const r = libraryTrialArticle18Reply(gate.userType ?? userType);
      return { status: 403, body: r.body as LawsOfferRefusal["body"] };
    }
    case "license_verification_required":
      return gate.verificationStatus === "pending"
        ? refuse(403, LAWS_OFFER_VERIFY_PENDING_AR, { code: LAWS_OFFER_CODES.verify })
        : refuse(403, LAWS_OFFER_VERIFY_AR, { code: LAWS_OFFER_CODES.verify, verifyHref: LIBRARY_TRIAL_VERIFY_HREF });
    case "already_claimed":
      return refuse(409, LAWS_OFFER_ALREADY_AR, { code: LAWS_OFFER_CODES.already });
    case "library_active":
      return refuse(409, LAWS_OFFER_ACTIVE_AR, { code: LAWS_OFFER_CODES.active });
    default:
      return refuse(503, LAWS_OFFER_UNAVAILABLE_AR);
  }
}
