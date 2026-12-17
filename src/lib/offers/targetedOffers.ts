/**
 * targetedOffers.ts — «منحة من الإدارة» (owner v9 OWN16-04, 16 Dec 2026): a
 * special offer or a grant the management gives to one or several chosen
 * accounts, from the account's admin page or the offers centre. Everything
 * that decides without a database:
 *   - the admin's input (parseTargetedOffer) and the staff permission each
 *     gift needs on top of settings.write (grantActionFor) — the same one its
 *     own engine asks for;
 *   - the card the account sees (targetedCardDto) and which grant pops up
 *     (pickManagementPopup: once per offer, managementPopupAllowedOnPath);
 *   - the sentence of a claim (claimReply) and where each account stands for
 *     the admin (targetState).
 *
 * SQL: 20270119_30 (offer_targets, offer_targeted_create, offer_target_claim).
 * The server half is ./targetedOffersServer.ts. What is given is stored with
 * the offer: the claim never reads an amount from the browser.
 *
 * Pure: relative imports only, so `node --test` loads it (targetedOffers.test.ts).
 */

import type { StaffAction } from "../auth/staffRoles.ts";
import { couponDateIso } from "../payments/couponAdminRules.ts";
import { couponLibraryDays, couponPoints, grantablePlan, isGrantCouponType } from "../payments/couponGrantRules.ts";
import { countPhraseAr, toArabicDigits } from "../services/arabicCount.ts";
import {
  OFFER_BODY_MAX,
  OFFER_CTA_LABEL_MAX,
  OFFER_TITLE_MAX,
  isSameSitePath,
  offerAvailability,
  offerCardDto,
  type OfferCardDto,
  type OfferGiftKind,
  type OfferRow,
} from "./offerRules.ts";

/** The label of such an offer, for the account and for the admin. */
export const MANAGEMENT_TAG_AR = "منحة من الإدارة";

/** The accounts of one offer (the SQL accepts 200; the screens pick by hand). */
export const TARGETED_ACCOUNTS_MAX = 50;
/** The latest end: the accounts must be told a real date. */
export const TARGETED_DAYS_MAX = 366;
export const TARGETED_REASON_MIN = 3;
/** Short enough for a coupon's «الغرض» (500) with its label. */
export const TARGETED_REASON_MAX = 400;

// ── the admin's input ───────────────────────────────────────────────────────

/**
 * What the admin gives:
 *   library_days / points — taken with one click, through the platform's own
 *     grant functions;
 *   plan / discount — a one-use code bound to these accounts, made by the
 *     coupon engine with all its rules (caps, the products it is for, who may
 *     write it), used on /redeem;
 *   none — a special offer: a text and a link.
 */
export type TargetedGift =
  | { kind: "none" }
  | { kind: "library_days"; amount: number }
  | { kind: "points"; amount: number }
  | { kind: "plan"; planId: string; planBilling: string }
  | { kind: "discount"; percent: number; allowedItems: string[] | undefined };
export type TargetedGiftKind = TargetedGift["kind"];

export const TARGETED_GIFT_LABELS_AR: Readonly<Record<TargetedGiftKind, string>> = Object.freeze({
  library_days: "أيام في المكتبة القانونية",
  points: "نقاط",
  plan: "باقة مجانية",
  discount: "خصم شخصي",
  none: "عرض خاص برابط",
});

/** Where the card's button leads once there is something to open. */
const DESTINATION: Readonly<Record<Exclude<TargetedGiftKind, "none">, { label: string; href: string }>> = Object.freeze({
  library_days: { label: "افتح المكتبة القانونية", href: "/laws" },
  points: { label: "عرض رصيد النقاط", href: "/dashboard/billing" },
  plan: { label: "تفعيل الباقة", href: "/redeem" },
  discount: { label: "استخدام الخصم", href: "/redeem" },
});

/** The staff permission of the gift's own engine (the direct grant routes ask for the same). */
export function grantActionFor(kind: TargetedGiftKind): StaffAction {
  if (kind === "library_days" || kind === "plan") return "entitlements.grant";
  if (kind === "points") return "credits.adjust";
  return "settings.write";
}

export interface TargetedOfferInput {
  userIds: string[];
  title: string;
  body: string;
  ctaLabel: string;
  ctaHref: string;
  endsAt: string;
  reason: string;
  gift: TargetedGift;
  /** The admin form's id, made when it opens: the same request again returns the first offer (after review, 17 Dec 2026). */
  requestId: string;
}

export type TargetedOfferResult = { ok: true; value: TargetedOfferInput } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const bad = (error: string): { ok: false; error: string } => ({ ok: false, error });
const trimmed = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** The accounts an admin sent: unique ids, 1..TARGETED_ACCOUNTS_MAX. */
export function parseTargetAccounts(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || !raw.every((id) => typeof id === "string" && UUID.test(id))) return null;
  const ids = [...new Set((raw as string[]).map((id) => id.toLowerCase()))];
  return ids.length >= 1 && ids.length <= TARGETED_ACCOUNTS_MAX ? ids : null;
}

function parseGift(raw: unknown): { ok: true; gift: TargetedGift } | { ok: false; error: string } {
  if (!isObject(raw)) return bad("اختر ما تمنحه");
  switch (raw.kind) {
    case "none":
      return { ok: true, gift: { kind: "none" } };
    case "library_days": {
      const days = couponLibraryDays(raw.amount);
      return days === null ? bad("أيام المكتبة: عدد صحيح من ١ إلى ٣٦٦٠") : { ok: true, gift: { kind: "library_days", amount: days } };
    }
    case "points": {
      const points = couponPoints(raw.amount);
      return points === null ? bad("النقاط: عدد صحيح من ١ إلى ١٠٠٠٠٠") : { ok: true, gift: { kind: "points", amount: points } };
    }
    case "plan": {
      const plan = grantablePlan(raw.planId, raw.planBilling);
      return plan ? { ok: true, gift: { kind: "plan", planId: plan.id, planBilling: String(raw.planBilling) } } : bad("اختر الباقة ومدتها من الباقات المعروضة للبيع");
    }
    case "discount": {
      const percent = raw.percent;
      if (typeof percent !== "number" || !Number.isInteger(percent) || percent < 1 || percent > 100) return bad("نسبة الخصم: عدد صحيح من ١ إلى ١٠٠");
      // the products are the coupon engine's to check (productScopeWrite): passed on as they came.
      // After review (17 Dec 2026): at least one, so each account is asked whether it may buy one
      const items = raw.allowedItems;
      if (!(Array.isArray(items) && items.length > 0 && items.every((i) => typeof i === "string"))) return bad("اختر المنتجات التي يصلح لها الخصم");
      return { ok: true, gift: { kind: "discount", percent, allowedItems: items as string[] | undefined } };
    }
    default:
      return bad("نوع المنحة غير معروف");
  }
}

/**
 * The admin's body, checked. The reason is mandatory (it goes to the audit
 * record, never to the account) and so is the end: a date alone is the end of
 * that day in Riyadh, as for a coupon.
 */
export function parseTargetedOffer(body: unknown, nowMs: number): TargetedOfferResult {
  if (!isObject(body)) return bad("صيغة الطلب غير صالحة");
  const requestId = typeof body.requestId === "string" && UUID.test(body.requestId) ? body.requestId.toLowerCase() : null;
  if (!requestId) return bad("أعد فتح النموذج ثم أرسل المنحة.");
  const userIds = parseTargetAccounts(body.userIds);
  if (!userIds) return bad(`اختر من حساب واحد إلى ${toArabicDigits(TARGETED_ACCOUNTS_MAX)} حسابًا`);

  const title = trimmed(body.title);
  if (!title || title.length > OFFER_TITLE_MAX) return bad(`العنوان مطلوب، وحدّه ${toArabicDigits(OFFER_TITLE_MAX)} حرفًا`);
  const text = trimmed(body.body);
  if (text.length > OFFER_BODY_MAX) return bad(`النص: الحد ${toArabicDigits(OFFER_BODY_MAX)} حرفًا`);
  const reason = trimmed(body.reason);
  if (reason.length < TARGETED_REASON_MIN || reason.length > TARGETED_REASON_MAX) return bad("اكتب سبب المنحة (من ٣ إلى ٤٠٠ حرف) — يُحفظ في سجل الإدارة");

  const gift = parseGift(body.gift);
  if (!gift.ok) return gift;

  const ends = couponDateIso(body.endsAt, "end");
  if (!ends.ok || !ends.value) return bad("حدّد آخر يوم لاستلام المنحة");
  const endMs = Date.parse(ends.value);
  if (endMs <= nowMs) return bad("تاريخ الانتهاء مضى — اختر يومًا قادمًا");
  if (endMs > nowMs + TARGETED_DAYS_MAX * 86_400_000) return bad("أقصى مدة للمنحة سنة واحدة");

  let label: string;
  let href: string;
  if (gift.gift.kind === "none") {
    label = trimmed(body.ctaLabel);
    href = trimmed(body.ctaHref);
    if (!label || label.length > OFFER_CTA_LABEL_MAX) return bad(`نص الزر مطلوب، وحدّه ${toArabicDigits(OFFER_CTA_LABEL_MAX)} حرفًا`);
    if (!isSameSitePath(href)) return bad("رابط الزر: مسار داخل الموقع يبدأ بـ / (مثل /pricing)");
  } else {
    ({ label, href } = DESTINATION[gift.gift.kind]);
  }
  return { ok: true, value: { userIds, title, body: text, ctaLabel: label, ctaHref: href, endsAt: ends.value, reason, gift: gift.gift, requestId } };
}

// ── what the account sees ───────────────────────────────────────────────────

/** offer_targets' own columns, for the account's side (never the reason or who gave it). */
export const TARGET_COLUMNS = "offer_id, grant_kind, grant_amount, coupon_id, claimed_at";

export interface OfferTargetRow {
  grant_kind: OfferGiftKind;
  grant_amount: number | null;
  coupon_id: string | null;
}

const DAYS = { zero: null, one: "يوم واحد", two: "يومان", few: "أيام", many: "يومًا", hundreds: "يوم" };
const POINTS = { zero: null, one: "نقطة واحدة", two: "نقطتان", few: "نقاط", many: "نقطة" };

/** «أيام إضافية في المكتبة القانونية: ١٥ يومًا» — null when there is nothing to count. */
export function giftLineAr(kind: OfferGiftKind, amount: number | null): string | null {
  if (kind === "library_days") {
    const days = countPhraseAr(amount ?? Number.NaN, DAYS);
    return days ? `أيام إضافية في المكتبة القانونية: ${days}` : null;
  }
  if (kind === "points") {
    const points = countPhraseAr(amount ?? Number.NaN, POINTS);
    return points ? `نقاط مجانية في رصيدك: ${points}` : null;
  }
  return null;
}

export interface TargetCoupon {
  code: string;
  discount_type?: unknown;
  discount_value?: unknown;
  planLabelAr?: string | null;
}

/** What the account's own code gives; plain words when the row says nothing more. */
export function couponGiftLineAr(coupon: TargetCoupon): string {
  if (isGrantCouponType(coupon.discount_type)) return coupon.planLabelAr ? `باقة مجانية: ${coupon.planLabelAr}` : "باقة مجانية بكود خاص بحسابك";
  const pct = Number(coupon.discount_value);
  if (coupon.discount_type === "percentage" && Number.isFinite(pct) && pct > 0) return `خصم ${toArabicDigits(pct)}٪ بكود خاص بحسابك`;
  return "كود خاص بحسابك";
}

/**
 * The card of one management offer for the account it was given to, or null
 * when it is not open now — or when its code could not be read (a button that
 * leads nowhere is worse than no card).
 */
export function targetedCardDto(row: OfferRow, target: OfferTargetRow, coupon: TargetCoupon | null, nowMs: number): OfferCardDto | null {
  const a = offerAvailability(row, nowMs, { purchases: 0, campaign: null });
  if (!a.open) return null;
  const card = offerCardDto(row, a);
  if (target.grant_kind === "coupon") {
    if (!coupon?.code) return null;
    return {
      ...card,
      ctaHref: `${row.cta_href}?code=${encodeURIComponent(coupon.code)}`,
      gift: { kind: "coupon", lineAr: couponGiftLineAr(coupon), claimable: false, code: coupon.code },
    };
  }
  const claimable = target.grant_kind === "library_days" || target.grant_kind === "points";
  return { ...card, gift: { kind: target.grant_kind, lineAr: giftLineAr(target.grant_kind, target.grant_amount), claimable, code: null } };
}

// ── the popup ───────────────────────────────────────────────────────────────

/** The newest grant this account has not been shown yet (`seen`: shown or closed before), once each. */
export function pickManagementPopup<T extends Pick<OfferRow, "id" | "created_at">>(grants: readonly T[], seen: ReadonlySet<string>): T | null {
  return [...grants].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).find((g) => !seen.has(g.id)) ?? null;
}

/** The tab's «already shown» key: a grant has its own, an ordinary offer shares the sign-in's. */
export function popupSeenKey(card: Pick<OfferCardDto, "id" | "gift">, sessionKey: string): string {
  return card.gift ? `${sessionKey}:gift:${card.id}` : sessionKey;
}

const HOME_PAGES: ReadonlySet<string> = new Set([
  "/dashboard", "/dashboard/client", "/dashboard/lawyer", "/dashboard/firm", "/dashboard/business",
  "/dashboard/provider", "/dashboard/micro", "/dashboard/government", "/dashboard/ngo",
]);

/**
 * A grant pops up on the dashboard's home page only — where the account lands
 * when it signs in. Every other page may hold a payment, a document being read
 * or a form being filled, and the card waits in «العروض» anyway.
 */
export function managementPopupAllowedOnPath(pathname: string | null | undefined): boolean {
  return HOME_PAGES.has((pathname ?? "").split(/[?#]/)[0].replace(/(?<=.)\/$/, ""));
}

// ── the claim ───────────────────────────────────────────────────────────────

export const CLAIM_FAILED_AR = "تعذّر استلام المنحة الآن. لم يُضف شيء إلى حسابك — حاول بعد قليل.";

export interface ClaimReply {
  status: number;
  body: { granted?: true; already?: true; message?: string; error?: string };
}

/** offer_target_claim's answer → what the account is told. Anything unknown is a failure, never a success. */
export function claimReply(raw: unknown): ClaimReply {
  const r = isObject(raw) ? raw : {};
  const what = r.kind === "library_days" || r.kind === "points" ? giftLineAr(r.kind, typeof r.amount === "number" ? r.amount : null) : null;
  switch (r.status) {
    case "granted":
      return { status: 200, body: { granted: true, message: what ? `تم الاستلام. أُضيف إلى حسابك — ${what}.` : "تم الاستلام وأُضيفت المنحة إلى حسابك." } };
    case "already":
      return { status: 200, body: { granted: true, already: true, message: "استلمت هذه المنحة من قبل، وهي مضافة إلى حسابك." } };
    case "closed":
      return { status: 410, body: { error: "انتهت مدة هذه المنحة أو أوقفتها الإدارة." } };
    case "not_target":
      return { status: 404, body: { error: "هذه المنحة غير متاحة لحسابك." } };
    case "not_claimable":
      return { status: 409, body: { error: "تُستخدم هذه المنحة من زرها في قسم «العروض»." } };
    default:
      return { status: 503, body: { error: CLAIM_FAILED_AR } };
  }
}

// ── the admin's view ────────────────────────────────────────────────────────

export type TargetState = "claimed" | "waiting" | "stopped" | "ended";

export const TARGET_STATE_LABELS_AR: Readonly<Record<TargetState, string>> = Object.freeze({
  claimed: "استلمها",
  waiting: "لم يستلمها بعد",
  stopped: "موقوفة",
  ended: "انتهت دون استلام",
});

/** Where one account stands with one management offer; a code counts as taken once it was used. */
export function targetState(
  target: { claimed_at: string | null; grant_kind: string; coupon_id: string | null },
  offer: Pick<OfferRow, "status" | "ends_at">,
  couponUsed: boolean,
  nowMs: number,
): TargetState {
  if (target.claimed_at || (target.coupon_id && couponUsed)) return "claimed";
  if (offer.ends_at && Date.parse(offer.ends_at) <= nowMs) return "ended";
  return offer.status === "active" ? "waiting" : "stopped";
}
