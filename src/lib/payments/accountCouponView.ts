/**
 * accountCouponView.ts — the words of the account box «هل لديك كود هدية أو
 * عرض؟» for the kinds batch l20 adds (owner package of 28 Nov, L20-09):
 * extra library days, a bundle of days + points, and the campaign's free
 * library month typed in the box. The free-plan / points answers stay in
 * freeActivationView.redeemDoneAr.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */

const ARABIC = "٠١٢٣٤٥٦٧٨٩";
export const arabicNumber = (n: number): string =>
  String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "٬").replace(/[0-9]/g, (d) => ARABIC[Number(d)]);

/** «٣٠ يوماً» / «يوم واحد» / «يومان» / «٧ أيام». */
export function daysAr(n: number): string {
  if (n === 1) return "يوم واحد";
  if (n === 2) return "يومان";
  if (n >= 3 && n <= 10) return `${arabicNumber(n)} أيام`;
  return `${arabicNumber(n)} يوماً`;
}

/** «٢٩ ديسمبر ٢٠٢٦» in Riyadh time, or "" for a missing / unreadable date. */
export function riyadhDateAr(value: string | null | undefined): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "";
  return new Intl.DateTimeFormat("ar-SA-u-ca-gregory", { dateStyle: "long", timeZone: "Asia/Riyadh" }).format(new Date(value));
}

/** The owner's sentence for a purchase-discount code typed in the account box (L20-09 ج). */
export const DISCOUNT_CODE_USE_AT_CHECKOUT_AR = "هذا كود خصم شراء — استخدمه في صفحة الدفع عند الاشتراك.";
export const PRICING_HREF = "/pricing";
export const PRICING_LINK_AR = "اذهب إلى الباقات";

/**
 * The campaign trial's links in the box (spec v3.4 §٤). Its sentences are the
 * campaign's own (libraryTrialCore.libraryTrialReplyFromAnswer — l20 fixer,
 * review L-1: the box no longer keeps copies); the Article 18 sentence is the owner's.
 */
// the same words as libraryTrialCore.LIBRARY_TRIAL_ARTICLE18_AR (kept literal: RedeemCodeBox is a client
// component and must not pull the campaign module; accountCoupons.test.ts pins the two equal)
export const ARTICLE_18_AR = "هذا العرض مخصّص حصراً للمحامين المرخّصين الممارسين التزاماً بالمادة ١٨ من نظام المحاماة السعودي.";
export const ARTICLE_18_LINK_AR = "اطّلع على الباقات المتاحة لحسابك";
export const TRIAL_VERIFY_LINK_AR = "اذهب إلى توثيق الرخصة";

export interface AccountRedeemBody {
  kind: string;
  days?: number;
  points?: number;
  endsAt?: string;
  receiptNumber?: string;
}

/** The box's confirmation for a library-days, bundle or trial redemption; null for any other kind. */
export function accountRedeemDoneAr(body: AccountRedeemBody): string | null {
  const ref = body.receiptNumber ? ` — رقم الإيصال ${body.receiptNumber}` : "";
  const until = riyadhDateAr(body.endsAt);
  const untilAr = until ? `، ويسري اشتراكك فيها حتى ${until}` : "";
  const days = typeof body.days === "number" && body.days > 0 ? body.days : 0;
  if (body.kind === "library_days") {
    return `أُضيف ${daysAr(days)} إلى اشتراكك في المكتبة القانونية بعد نهاية اشتراكك الحالي${untilAr}${ref}.`;
  }
  if (body.kind === "bundle") {
    return `أُضيف ${daysAr(days)} إلى اشتراكك في المكتبة القانونية${untilAr}، و${arabicNumber(body.points ?? 0)} نقطة إلى رصيدك${ref}.`;
  }
  if (body.kind === "library_trial") {
    return `فُتحت لك المكتبة القانونية ${daysAr(days)} مجاناً${until ? ` حتى ${until}` : ""}، بلا بطاقة وبلا تجديد تلقائي.`;
  }
  return null;
}

/** «يوم واحد إضافي» / «يومان إضافيان» / «٧ أيام إضافية» / «٣٠ يوماً إضافياً» (the adjective agrees with the counted noun). */
export function extraDaysAr(n: number): string {
  if (n === 1) return "يوم واحد إضافي";
  if (n === 2) return "يومان إضافيان";
  if (n >= 3 && n <= 10) return `${arabicNumber(n)} أيام إضافية`;
  return `${arabicNumber(n)} يوماً إضافياً`;
}

/** The receipt's item line for the two new redemption kinds (coupon_redemptions.kind); null for any other kind. */
export function accountRedemptionItemAr(row: { kind: string; points: number | null; library_days?: number | null }): string | null {
  const days = typeof row.library_days === "number" && row.library_days > 0 ? row.library_days : 0;
  if (row.kind === "library_days") return `${extraDaysAr(days)} في المكتبة القانونية`;
  if (row.kind === "bundle") return `${daysAr(days)} في المكتبة القانونية + ${arabicNumber(row.points ?? 0)} نقطة`;
  return null;
}

/** The in-app notice of a granted gift code. */
export function giftCodeNotice(message: string): { title: string; body: string; href: string } {
  return { title: "فُعّل كود الهدية في حسابك", body: message, href: "/dashboard/billing" };
}
