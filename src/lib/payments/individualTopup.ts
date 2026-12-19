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
import { bookEntry, formatSarAmount, INDIVIDUAL_BUYERS } from "../pricing/priceBook.ts";
import { annualTopupPct, decideTopupTerms } from "./annualTopupDiscount.ts";
import { quote } from "./catalog.ts";
import { buyButtonAction } from "./checkoutView.ts";
import { founderDiscountHalalas } from "./founderDiscount.ts";
import { bonusPctFor } from "./topupBonus.ts";
import { offerPointsText, type TopupOffers } from "./topupOffers.ts";

export const INDIVIDUAL_TOPUP_IDS = ["topup-100", "topup-250"] as const;
/** The individuals' tab of /pricing — the top-up cards and their request path. */
export const INDIVIDUAL_TOPUP_FALLBACK_HREF = "/pricing?audience=individuals";

export interface TopupButton {
  id: (typeof INDIVIDUAL_TOPUP_IDS)[number];
  /** «شحن ١٠٠» */
  labelAr: string;
  /** «١٠٠ نقطة · صالحة ٣ أشهر», with the live bonus when there is one (topupOffers) */
  pointsAr: string;
  /** «خصم ١٥٪ لاشتراكك السنوي» to a yearly smart-plan subscriber while the setting gives one, «… بصفتك عميلاً مؤسساً» when the founder's is the bigger one, else null */
  discountAr: string | null;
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
 * Owner v9 (16 Dec 2026, decision 12): is that plan a YEARLY subscription —
 * the one whose holder pays less for a pack (annualTopupDiscount.ts; checkout
 * decides again on the server)? An admin gift (billing_cycle 'custom') is not,
 * nor a year that has not begun (19 Dec 2026): a plan renewed early is one row
 * that starts later, and the browser does not read the period before it, so the
 * card then says nothing and /checkout shows what applies.
 */
export function indAiYearlyFrom(rows: unknown, nowMs: number): boolean {
  return Array.isArray(rows) && indAiActiveFrom(rows.filter((r) => {
    const row = (r ?? {}) as { billing_cycle?: unknown; current_period_start?: unknown };
    const later = typeof row.current_period_start === "string" && Date.parse(row.current_period_start) > nowMs;
    return row.billing_cycle === "yearly" && !later;
  }), nowMs);
}

/**
 * ٢٥١ (l20): is the wallet's top-up card shown? To an ind-ai subscriber
 * (his year's overflow), or to any individual while the quick answer is
 * usable for him (useToolUsable — null while unknown counts as no). A
 * failed read of either is no: the card never sells unusable points.
 */
export function topupCardShown(indAiActive: boolean, quickAnswerUsable: boolean | null): boolean {
  return indAiActive === true || quickAnswerUsable === true;
}

/**
 * l26 (owner 4 Dec: the wallet said «شحن رصيد النقاط» أدناه with nothing
 * below it): is the wallet's top-up card drawn? One answer, read once by
 * useIndividualTopup, for the card and for the wallet's line above it.
 *   shown   — an individual, his ind-ai read answered, the card's rule
 *             (topupCardShown) says yes and at least one pack is on sale;
 *   pending — something it rests on is not known yet (the session, the ind-ai
 *             read for THIS account, tool-status while he has no ind-ai);
 *   hidden  — anything else.
 * Pending and hidden print the same line: the balance sentence only, with no
 * pointer to points (controller ruling, l26 T12: a link to the price page's
 * packs led to none micro/corporate can see, or to points he cannot spend).
 */
export type IndividualTopupCardState = "pending" | "hidden" | "shown";

export function individualTopupCardState(input: {
  userLoading: boolean;
  signedIn: boolean;
  userType: unknown;
  userId: string | null;
  /** The account's ind-ai read (null until it answers). */
  indAi: { userId: string; active: boolean } | null;
  /** useToolUsable("quick-answer"): null until tool-status answers. */
  quickAnswerUsable: boolean | null;
  /** How many pack buttons individualTopupButtons gives. */
  buttons: number;
}): IndividualTopupCardState {
  if (input.userLoading) return "pending";
  if (!input.signedIn || !input.userId || !individualTopupFor(input.userType)) return "hidden";
  if (input.indAi?.userId !== input.userId) return "pending";
  if (topupCardShown(input.indAi.active, input.quickAnswerUsable)) return input.buttons > 0 ? "shown" : "hidden";
  return input.quickAnswerUsable === null ? "pending" : "hidden";
}

/** The wallet's line while the card is drawn under it (and only then). */
export const WALLET_TOPUP_BELOW_AR = "أمّا نقاط أدوات الذكاء الاصطناعي فتُشحن من «شحن رصيد النقاط» أدناه.";

/**
 * The card's line: what the points buy (owner ٢٥١: the quick answer for any
 * individual; owner v9, 16 Dec 2026, OWN16-09: beyond the smart plan's 60
 * questions / 5 contracts a subscription year), and the price before VAT.
 */
export const INDIVIDUAL_TOPUP_LINE_AR =
  "تُستخدم النقاط في أسئلة «المجيب القانوني السريع» لأي فرد، ولمشترك الباقة الذكية فيما زاد على حصته السنوية: " +
  "بعد ٦٠ سؤالاً، وبعد ٥ عقود مبسّطة حين يُفعَّل صائغ العقود المبسّط (قيد التفعيل). " +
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
  offers: TopupOffers | null = null,
  indAiYearly = false,
  /** Release 30: the founder rate of a running «عميل مؤسس» status, in basis points (0 = none). One discount only: the bigger, a tie is the subscriber's, as at checkout. */
  founderBps = 0,
): TopupButton[] {
  return INDIVIDUAL_TOPUP_IDS.filter((id) => {
    const e = bookEntry(id);
    return !!e && e.kind === "topup" && !e.retired;
  }).map((id) => {
    const action = buyButtonAction(id, "once", payments, signedIn);
    const entry = bookEntry(id)!;
    const pct = offers && indAiYearly ? annualTopupPct(offers.annual, "ind-ai", id) : 0;
    // Review L1: checkout's own rule (decideTopupTerms) — one discount, then the
    // founder's weighed against the bonus. founder_bonus_rule is not public, so
    // the card takes "higher_only" (the live rule): under "both" it shows less
    // than checkout gives, never more.
    const priced = quote(id, "once");
    const net = priced.ok ? priced.netHalalas : 0;
    const terms = decideTopupTerms({
      netHalalas: net,
      points: entry.points ?? 0,
      bonusPct: offers ? bonusPctFor(offers.bonus, id) : 0,
      founderHalalas: founderBps > 0 ? founderDiscountHalalas(net, founderBps) : 0,
      founderMode: "higher_only",
      annual: pct > 0 ? { planId: "ind-ai", pct } : null,
    });
    return {
      id,
      labelAr: entry.labelAr.replace(/\s*\(.*\)\s*$/, ""),
      pointsAr: `${offerPointsText(id, terms.grant.bonus_points > 0 ? offers : null, "ar")}${entry.pointsValidityMonths ? ` · صالحة ${monthsAr(entry.pointsValidityMonths)}` : ""}`,
      discountAr: terms.founderHalalas > 0
        ? `خصم ${formatSarAmount(founderBps / 100, "ar")}٪ بصفتك عميلاً مؤسساً`
        : terms.annual ? `خصم ${formatSarAmount(terms.annual.pct, "ar")}٪ لاشتراكك السنوي` : null,
      href: action.kind === "checkout" ? action.href : INDIVIDUAL_TOPUP_FALLBACK_HREF,
      waiting: action.kind === "wait",
    };
  });
}
