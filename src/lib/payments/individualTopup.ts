/**
 * individualTopup.ts — owner ق٢٦-٦ (batch l19): the two point packs an
 * individual buys from «محفظتي» (/dashboard/client/wallet): topup-100 and
 * topup-250 of the price book (INDIVIDUAL_BUYERS, 1 point a riyal, 3
 * months). One button per pack, through the same rule as every other buy
 * button (buyButtonAction): /checkout when online payment is on for this
 * viewer; otherwise the individuals' price page, where the request path and
 * the «البيع متوقف مؤقتاً» line live.
 *
 * Pure (relative imports only), so `node --test` runs it.
 */
import { bookEntry, INDIVIDUAL_BUYERS, topupPointsTextById } from "../pricing/priceBook.ts";
import { buyButtonAction } from "./checkoutView.ts";

export const INDIVIDUAL_TOPUP_IDS = ["topup-100", "topup-250"] as const;
/** The individuals' tab of /pricing — the top-up cards and their request path. */
export const INDIVIDUAL_TOPUP_FALLBACK_HREF = "/pricing?audience=individuals";

export interface TopupButton {
  id: (typeof INDIVIDUAL_TOPUP_IDS)[number];
  /** «شحن ١٠٠» */
  labelAr: string;
  /** «١٠٠ نقطة · صالحة ٣ أشهر» — the book's own words */
  pointsAr: string;
  href: string;
  /** true while the gateway status is still loading: the button waits */
  waiting: boolean;
}

/** True for an account type the two packs are sold to (the price book's buyers). */
export function individualTopupFor(userType: unknown): boolean {
  return typeof userType === "string" && INDIVIDUAL_BUYERS.includes(userType);
}

/**
 * l19 review (pay S2): the wallet's top-up card was shown to an ind-ai
 * («الباقة الذكية») subscriber only, because a free individual had nothing
 * to spend points on. Owner ٢٥١ (batch l20, 28 Nov 2026) opens the quick
 * answer to every individual for points, so the card now shows to a
 * subscriber OR to any individual for whom the quick answer is usable
 * (topupCardShown below) — never while that tool is switched off for him,
 * so it still never sells points he cannot spend. indAiActiveFrom is the
 * same rule as public.ind_ai_plan_active (20261209_70): an active row of
 * plan id ind-ai whose period has not ended (none = open-ended).
 * Rows are the user's own `subscriptions` rows (plan_id, status,
 * current_period_end). A failed read → false.
 */
export function indAiActiveFrom(rows: unknown, nowMs: number): boolean {
  if (!Array.isArray(rows)) return false;
  return rows.some((r) => {
    const row = (r ?? {}) as { plan_id?: unknown; status?: unknown; current_period_end?: unknown };
    if (row.plan_id !== "ind-ai" || row.status !== "active") return false;
    if (row.current_period_end === null || row.current_period_end === undefined) return true;
    const end = typeof row.current_period_end === "string" ? Date.parse(row.current_period_end) : NaN;
    return Number.isFinite(end) && end > nowMs;
  });
}

/**
 * ٢٥١ (l20): is the wallet's top-up card shown? To an ind-ai subscriber
 * (his month's overflow), or to any individual while the quick answer is
 * usable for him (useToolUsable — null while unknown counts as no). A
 * failed read of either is no: the card never sells unusable points.
 */
export function topupCardShown(indAiActive: boolean, quickAnswerUsable: boolean | null): boolean {
  return indAiActive === true || quickAnswerUsable === true;
}

/**
 * The card's line: what the points buy (owner ٢٥١: the quick answer for any
 * individual; L20-04: beyond the smart plan's 5 questions / 2 contracts), and
 * the price before VAT.
 */
export const INDIVIDUAL_TOPUP_LINE_AR =
  "تُستخدم النقاط في أسئلة «المجيب القانوني السريع» لأي فرد، ولمشترك الباقة الذكية فيما زاد على حصته الشهرية: " +
  "بعد ٥ أسئلة، وبعد عقدين مبسّطين حين يُفعَّل صائغ العقود المبسّط (قيد التفعيل). " +
  "النقطة بريال واحد + ضريبة القيمة المضافة.";

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
/** «٣ أشهر», «شهراً واحداً» … for the validity line (1–10 → أشهر, else شهراً). */
function monthsAr(n: number): string {
  const d = String(n).replace(/[0-9]/g, (c) => AR_DIGITS[Number(c)]);
  if (n === 1) return "شهراً واحداً";
  if (n === 2) return "شهرين";
  return n <= 10 ? `${d} أشهر` : `${d} شهراً`;
}

export function individualTopupButtons(
  payments: { disabled: boolean; provider: string | null; loading?: boolean },
  signedIn: boolean,
): TopupButton[] {
  return INDIVIDUAL_TOPUP_IDS.filter((id) => {
    const e = bookEntry(id);
    return !!e && e.kind === "topup" && !e.retired;
  }).map((id) => {
    const action = buyButtonAction(id, "once", payments, signedIn);
    const entry = bookEntry(id)!;
    return {
      id,
      labelAr: entry.labelAr.replace(/\s*\(.*\)\s*$/, ""),
      pointsAr: `${topupPointsTextById(id, "ar")}${entry.pointsValidityMonths ? ` · صالحة ${monthsAr(entry.pointsValidityMonths)}` : ""}`,
      href: action.kind === "checkout" ? action.href : INDIVIDUAL_TOPUP_FALLBACK_HREF,
      waiting: action.kind === "wait",
    };
  });
}
