/**
 * pointsBar.ts — the bar at the head of the AI screens (owner OWN18-04,
 * owner v10, 19 Dec 2026): what is left of the plan's quota, the points this
 * tool may spend, the cost of this press, and «شحن النقاط».
 *
 * Every number is the server's. GET /api/v1/ai/points-standing?tool=…&bar=1
 * adds `bar: { price, short }` to its answer: the price read by readRunPrice
 * (runCore), the one reading the run itself charges, so an admin-set price
 * (the drafter, the simple contract) is the admin's; `short` is compared
 * there. This module only says which price may be asked without guessing,
 * reads the answer and words it. A failed read is «تعذّر عرض الرصيد», never 0.
 *
 * No price is shown where the run charges nothing: an admin or charging off
 * (`charged: false`), a founder credit the page chose, work already paid for
 * (the drafter's analysis pays the memo and its edits), the plan's quota
 * (individual ind-ai) or a free question that is still left.
 *
 * Pure (no React, no fetch), so `node --test` runs it.
 */
import { DRAFT_KIND_IDS } from "./draftKinds.ts";
import { aiToolPointRange, arabicPoints, pointsNounAr, PRICED_AI_TOOL_IDS, type PricedAiToolId } from "./toolPointsDisplay.ts";
import { parseToolPointsAnswer, type ToolPointsAnswer } from "../points/toolPointsView.ts";

export const POINTS_BAR_FAILED_AR = "تعذّر عرض الرصيد";

/** The tools whose price is set per pleading kind (the admin's ai_draft_prices). */
const KIND_PRICED = new Set<string>(["legal-drafter", "sayegh-v2"]);

/**
 * What to hand readRunPrice for "the cost of this press", or null when the
 * price depends on what the user has not chosen yet (the pleading kind, the
 * pages, the simulator's targets): the bar then names no number.
 */
export function barPriceRequest(tool: string, params: { get(name: string): string | null }): { input: Record<string, unknown>; turn: number } | null {
  if (!(PRICED_AI_TOOL_IDS as readonly string[]).includes(tool)) return null;
  if (KIND_PRICED.has(tool)) {
    const kind = params.get("kind");
    return kind && (DRAFT_KIND_IDS as readonly string[]).includes(kind) ? { input: { kind }, turn: 0 } : null;
  }
  const [min, max] = aiToolPointRange(tool as PricedAiToolId);
  return min === max ? { input: {}, turn: 0 } : null;
}

const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

/** Short = charged, the price known, the quota used, and the points this tool may spend below it. */
export function barShort(points: Pick<ToolPointsAnswer, "charged" | "available" | "planAllowance">, price: number | null): boolean {
  if (!points.charged || !isCount(price) || price === 0 || !isCount(points.available)) return false;
  if (points.planAllowance && points.planAllowance.left > 0) return false;
  return points.available < price;
}

export interface PointsBarAnswer extends ToolPointsAnswer {
  /** The cost of this press from the server; null when it depends on the press or could not be read. */
  price: number | null;
  short: boolean;
}

/** The route's answer, or null when the read failed (an error body, the old `{ short: false }`). */
export function parsePointsBarAnswer(body: unknown): PointsBarAnswer | null {
  const base = parseToolPointsAnswer(body);
  if (!base) return null;
  const bar = (body as { bar?: unknown }).bar;
  const raw = typeof bar === "object" && bar !== null ? (bar as { price?: unknown; short?: unknown }) : {};
  return { ...base, price: base.charged && isCount(raw.price) ? raw.price : null, short: base.charged && raw.short === true };
}

const AR = "٠١٢٣٤٥٦٧٨٩";
const ar = (n: number) => String(n).replace(/[0-9]/g, (d) => AR[Number(d)]);
const points = (n: number) => `${arabicPoints(n)} ${pointsNounAr(n)}`;

/** «من ٦٠ سؤالاً», «من ٥ عقود مبسّطة»: the noun agrees with the limit. */
function quotaNoun(kind: "question" | "work", limit: number): string {
  const few = limit >= 3 && limit <= 10;
  if (kind === "question") return few ? "أسئلة" : "سؤالاً";
  return few ? "عقود مبسّطة" : "عقداً مبسّطاً";
}

export type PointsBarView =
  | { state: "failed"; text: string }
  | { state: "ok"; quota: string | null; balance: string | null; cost: string | null; short: boolean; topup: boolean };

export interface PointsBarOptions {
  /** The page chose a founder credit for this run (FounderCreditChoice): no price. */
  paidByCredit?: boolean;
  /** This work was charged at its first step, so the next press costs nothing. */
  alreadyPaid?: boolean;
  /** The free questions left, as the page read them from /api/v1/ai/free-question. */
  free?: { left: number; total: number } | null;
  /**
   * False on a page with no single press (the /ai hub). "later" at the head of a
   * wizard, where a founder credit may still pay: the cost is named beside the run button.
   */
  showCost?: boolean | "later";
}

export function pointsBarView(answer: PointsBarAnswer | null, opts: PointsBarOptions): PointsBarView {
  if (!answer) return { state: "failed", text: POINTS_BAR_FAILED_AR };
  const showCost = opts.showCost !== false;
  if (!answer.charged) {
    return { state: "ok", quota: null, balance: null, cost: showCost ? "لا تُخصم نقاط لهذه العملية" : null, short: false, topup: false };
  }
  const plan = answer.planAllowance;
  const free = opts.free && isCount(opts.free.left) && isCount(opts.free.total) && opts.free.left > 0 ? opts.free : null;
  const quota = plan
    ? `المتبقي من باقتك: ${ar(plan.left)} من ${ar(plan.limit)} ${quotaNoun(plan.kind, plan.limit)}`
    : free
      ? `أسئلتك المجانية المتبقية: ${ar(free.left)} من ${ar(free.total)}`
      : null;
  const balance = isCount(answer.available) ? `رصيد النقاط المتاح: ${points(answer.available)}` : null;
  let cost: string | null = null;
  let short = false;
  if (showCost) {
    if (opts.alreadyPaid) cost = "مدفوعة ضمن هذا العمل — لا تُخصم نقاط أخرى";
    else if (opts.paidByCredit) cost = "تُحتسب من رصيد باقة المؤسس — لا تُخصم نقاط";
    else if (plan && plan.left > 0) cost = "مشمولة ضمن حصتك — ٠ نقطة إضافية";
    else if (free) cost = "مشمولة ضمن أسئلتك المجانية — ٠ نقطة إضافية";
    else if (answer.price === null || opts.showCost === "later") cost = "تظهر تكلفة العملية بجانب زر التشغيل";
    else {
      cost = plan ? `انتهت حصتك؛ تكلفة هذه العملية: ${points(answer.price)} من رصيدك` : `تكلفة هذه العملية: ${points(answer.price)}`;
      short = answer.short;
    }
  }
  return { state: "ok", quota, balance, cost, short, topup: true };
}
