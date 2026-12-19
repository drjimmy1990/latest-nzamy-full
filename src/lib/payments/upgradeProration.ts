/**
 * upgradeProration.ts — owner TODO Q511: a subscriber who upgrades from a
 * lower PAID plan to a higher one mid-period pays the difference, pro-rated
 * by the days left on what he holds. The server computes it (checkout, the
 * coupon preview and the checkout page all call readUpgrade); the browser
 * only shows the figure the server sent («يُخصم المتبقي من باقتك الحالية: …»).
 *
 * The rule (decided here, documented in the l6-pay report):
 *   - Only a PLAN being bought (kind "plan"). The founder membership, the
 *     library, top-ups: never — checkoutCore calls readUpgrade for a plan only.
 *   - What the user holds = his `subscriptions` rows with status 'active'
 *     whose period has not ended at `now` (planEndsAtMs: a NULL end is
 *     open-ended), the same "running" set fulfilment's planWindow uses.
 *   - A running row of a HIGHER rank than the plan being bought, or an
 *     open-ended row of the SAME rank → refused at checkout ("downgrade"):
 *     today such a payment is taken and then grants nothing
 *     (planGrantDecision keeps the better row → «already entitled», money
 *     waiting for an admin refund). Refusing before any order is the safe
 *     choice; scheduling a downgrade needs the renewal machinery (B2).
 *   - A running row of the SAME rank with an end is a renewal: fulfilment
 *     stacks the new period after it, nothing is lost, no credit — with one
 *     exception (owner v10, 19 Dec 2026 — R30 Q10, row 5.11; it replaces «a
 *     bundle bought on the same office plan waits for that plan's end»): a
 *     firm on a PLAIN office plan that buys the bundle of that same plan
 *     (firm-basic → firm-bundle-5, firm-enterprise → firm-bundle-15) upgrades.
 *     The bundle and its named seat start the day it is paid and the unused
 *     days of the plain plan come off the price. The order behind the row
 *     tells a plain plan from a bundle (the row says firm-basic for both);
 *     bundle → the same bundle and bundle → plain still wait.
 *       · All or nothing: every period of that plan the firm still holds must
 *         be a live paid order of the plain plan. A plan renewed early is one
 *         row that starts in the future, and the period running now is the row
 *         it replaced (metadata.replaced_ids): both are credited, each from its
 *         own payment. Anything that cannot be credited (a gift, a test
 *         payment, a bundle) → no credit and the bundle waits, so no day is
 *         lost and none is given twice. It waits too, at the full price, when
 *         the credit covers the whole price (creditAtPrice, 19 Dec 2026).
 *       · The credited rows are named in metadata.proration (same_plan), and
 *         fulfilment starts the bundle today for exactly those rows
 *         (samePlanCreditedIds, grantPurchase.ts).
 *   - Every running row of a LOWER rank is cancelled by the grant
 *     (grant_plan_subscription cancels every active row), so each one is
 *     credited, and so is every period behind it (19 Dec 2026): a plan renewed
 *     early is one row that starts in the future, and the year running now is
 *     the row it replaced. An upgrade cannot wait, so each period that can be
 *     credited is, once, and the others are skipped. Only from what was
 *     actually PAID for it: its
 *     metadata.order_id names a payment_orders row of this user, kind
 *     'plan', status 'paid' (not refunded / voided), live = true (never a
 *     test-mode payment), not «already entitled», with no refund in flight
 *     (metadata.refund_job). Admin grants, invites,
 *     trials and the founder membership (no subscriptions row; its plan id is
 *     excluded anyway) give no credit.
 *   - What an order is worth (orderValueHalalas, 19 Dec 2026): its stored
 *     net_halalas — after any coupon or launch price — PLUS the credit it
 *     carried itself (metadata.proration.credit_halalas). A firm that moved
 *     up and paid the difference paid for the whole new plan: part of it with
 *     its first order's unused days. Never above the price that order was sold
 *     at (proration.list_net_halalas). A carried credit that cannot be read is
 *     a failed read (readHeldPlans → null → 503), never «no credit».
 *   - Days: periodDays = round((end − start) / 1 day); remainingDays =
 *     ceil((end − max(now, start)) / 1 day), clamped to [0, periodDays]. A
 *     started day counts as remaining, so an upgrade on the day of purchase
 *     credits the whole period and one on the last day credits one day. A row
 *     stacked to start in the future is credited in full.
 *   - credit = floor(worth × remainingDays / periodDays) per row, in
 *     halalas (never more than the order is worth), summed.
 *   - Release 30 review M2 (18 Dec 2026): a firm bundle («إدارة المكتب +
 *     المكتبة القانونية», namedLibrarySeats) is credited for its OFFICE part
 *     only: its worth × the office plan's list price ÷ the bundle's list price,
 *     at the order's billing (creditableNetHalalas). Its named library seat
 *     keeps running to its own end (library_seats is not tied to the
 *     subscription the upgrade cancels), so crediting it too would leave the
 *     firm a free seat. The checkout says so before paying
 *     (upgradeCreditSeatNoteAr).
 *   - The price is frozen at the checkout and paid up to an hour later, so the
 *     grant reads the credited orders once more (creditStillStands): one that
 *     is no longer creditable, or a lower plan paid for meanwhile that the
 *     grant would cancel uncredited → nothing granted, the refund review.
 *   - The credit comes off the net BEFORE VAT; VAT (15 %) is recomputed on
 *     what is left (the coupon rule's applyDiscount). If less than
 *     MIN_CHARGE_HALALAS would be left the checkout is refused: Moyasar
 *     cannot charge 0, and a credit larger than the new plan would be lost.
 *     Only a bundle on its own plain plan is sold instead, to start after it.
 *   - A coupon is never combined with a credit (٢٧٩, one discount): the
 *     checkout and the preview both refuse the code when a credit applies.
 *
 * Relative imports only (type-only for Supabase), so `node --test` loads it.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { planEndsAtMs, tierRank, type TierRankTable } from "../entitlementGrantRules.ts";
import { billingDateAr } from "./billingView.ts";
import { formatHalalas } from "./catalog.ts";
import { bookEntry } from "../pricing/priceBook.ts";

export const DAY_MS = 86_400_000;
/** Moyasar's smallest charge (1 SAR). A credit leaving less is refused. */
export const MIN_CHARGE_HALALAS = 100;
/** The founder membership (src/lib/membership/founderPlan.ts FOUNDER_PLAN_ID): never a credit source. */
export const NO_CREDIT_PLAN_IDS: readonly string[] = Object.freeze(["lawyer-founder-2026"]);

export const UPGRADE_DOWNGRADE_AR = "لديك باقة أعلى سارية؛ لا يمكن شراء باقة أدنى قبل انتهائها";
export const UPGRADE_ALREADY_AR = "لديك اشتراك مفتوح في هذه الباقة بالفعل";
export const UPGRADE_CREDIT_TOO_BIG_AR =
  "المتبقي من باقتك الحالية يغطي سعر هذه الباقة كاملًا، فلا يبقى مبلغ يُدفع؛ اختر مدة أطول أو باقة أعلى، أو تواصل معنا";
export const UPGRADE_NO_COUPON_AR = "لا يُجمع كود الخصم مع خصم المتبقي من باقتك الحالية";
export const UPGRADE_PENDING_AR = "لديك طلب ترقية آخر قيد الدفع — أكمله أو انتظر انتهاء مهلته";
export const UPGRADE_FAILED_AR = "تعذّر حساب المتبقي من باقتك الحالية، حاول مرة أخرى بعد قليل";

/** Review M2 (release 30): under the credit line when the credit comes from a firm bundle. */
export const upgradeCreditSeatNoteAr =
  "يُحتسب المتبقي من جزء إدارة المكتب فقط؛ ويبقى مقعد المكتبة بالاسم في باقتك الحالية سارياً حتى نهاية مدته، فلا يُخصم من السعر.";

/** «يُخصم المتبقي من باقتك الحالية: ١٬٢٣٤٫٥٦ ر.س» */
export function upgradeCreditLineAr(creditHalalas: number): string {
  return `يُخصم المتبقي من باقتك الحالية: ${formatHalalas(creditHalalas)}`;
}

/** Before paying, when what is left of the plain plan covers the bundle's whole price: it waits, and nothing comes off (creditAtPrice «waits»). */
export function upgradeWaitsLineAr(endsAt: string): string {
  return `المتبقي من باقتك الحالية يغطي سعر هذه الباقة كاملًا، فلا يُخصم من السعر شيء، وتبدأ الباقة ومقعد المكتبة بالاسم بعد انتهاء باقتك الحالية في ${billingDateAr(endsAt)}`;
}

/** The database's backstop (20261126_60): one open / paid prorated order per (buyer, credited rows). */
export const PRORATION_ORDER_INDEX = "payment_orders_proration_once_key";

export function isProrationOrderConflict(error: { code?: string; message?: string } | null | undefined): boolean {
  return error?.code === "23505" && typeof error.message === "string" && error.message.includes(PRORATION_ORDER_INDEX);
}

/** The columns of a `subscriptions` row the rule reads. */
export interface HeldPlanRow {
  id: string;
  plan_id?: string | null;
  tier?: string | null;
  status?: string | null;
  started_at?: string | null;
  current_period_start?: string | null;
  current_period_end?: string | null;
  metadata?: Record<string, unknown> | null;
  [key: string]: unknown;
}

const HELD_PLAN_COLUMNS = "id, plan_id, tier, status, started_at, current_period_start, current_period_end, metadata";

/** What readUpgrade is asked: `itemId` is the item being bought (owner v10: a firm bundle on its own plain plan). */
export interface HeldPlansInput {
  userId: string;
  tier: string;
  itemId?: string | null;
  now: Date;
  ranks: TierRankTable;
}

/** The columns of the payment_orders row a held plan was paid by. */
export interface SourceOrderRow {
  id: string;
  user_id: string | null;
  kind: string;
  item_id?: string | null;
  /** payment_orders.billing (not null in the table); the bundle's office share is read at it. */
  billing?: string | null;
  status: string;
  live: boolean | null;
  net_halalas: number;
  metadata?: Record<string, unknown> | null;
}

export interface CreditPart {
  subscriptionId: string;
  orderId: string;
  paidNetHalalas: number;
  /** The credit the order itself carried (orderValueHalalas): part of what it is worth. Only when it carried one. */
  carriedHalalas?: number;
  /** A firm bundle only (review M2): the office part of the order's worth, which the credit is pro-rated from. */
  creditableNetHalalas?: number;
  /** A firm bundle only: its named library seat keeps running and is not credited. */
  seatKept?: true;
  /** Owner v10: the plain plan of the very bundle being bought — the bundle replaces it today. */
  samePlan?: true;
  periodDays: number;
  remainingDays: number;
  creditHalalas: number;
}

export type UpgradeDecision =
  | { kind: "none" }
  | { kind: "refused"; reason: "downgrade" | "already"; error: string }
  | {
      kind: "credit";
      creditHalalas: number;
      parts: CreditPart[];
      key: string;
      /** Only when every part is the bundle's own plain plan: the day that plan ends, where the bundle starts if it waits (creditAtPrice). */
      waitsUntil?: string;
    };

/**
 * The days and the credit of one held row: its worth × remainingDays /
 * periodDays, floored to a halala. 0 when the dates are unusable.
 */
export function rowCredit(
  paidNetHalalas: number,
  startMs: number,
  endMs: number,
  nowMs: number,
): { periodDays: number; remainingDays: number; creditHalalas: number } {
  const zero = { periodDays: 0, remainingDays: 0, creditHalalas: 0 };
  if (!Number.isSafeInteger(paidNetHalalas) || paidNetHalalas <= 0) return zero;
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || !Number.isFinite(nowMs) || endMs <= startMs) return zero;
  const periodDays = Math.round((endMs - startMs) / DAY_MS);
  if (periodDays <= 0) return zero;
  const fromMs = Math.max(nowMs, startMs);
  const remainingRaw = endMs > fromMs ? Math.ceil((endMs - fromMs) / DAY_MS) : 0;
  const remainingDays = Math.min(Math.max(remainingRaw, 0), periodDays);
  const creditHalalas = Math.floor((paidNetHalalas * remainingDays) / periodDays);
  return { periodDays, remainingDays, creditHalalas: Math.min(creditHalalas, paidNetHalalas) };
}

/** A refund of this order has been claimed and not released: its money is leaving (refundCore.ts). */
function refundInFlight(metadata: Record<string, unknown> | null | undefined): boolean {
  const job = metadata?.refund_job as { state?: unknown } | null | undefined;
  return !!job && job.state !== "retryable";
}

/** Whether a paid order may be credited (see the header). */
export function orderCreditable(order: SourceOrderRow | null | undefined, userId: string): order is SourceOrderRow {
  if (!order) return false;
  if (order.user_id !== userId) return false;
  if (order.kind !== "plan") return false;
  if (order.status !== "paid") return false;
  if (order.live !== true) return false;
  if (order.metadata?.already_entitled === true) return false;
  if (refundInFlight(order.metadata)) return false;
  if (order.item_id && NO_CREDIT_PLAN_IDS.includes(order.item_id)) return false;
  return Number.isSafeInteger(order.net_halalas) && order.net_halalas > 0;
}

/**
 * What a paid order is worth for a later credit: the net it was paid plus the
 * credit it carried itself, never above the price it was sold at (see the
 * header). null = the carried credit cannot be read.
 */
export function orderValueHalalas(order: SourceOrderRow): number | null {
  const proration = order.metadata?.proration;
  if (proration === undefined || proration === null) return order.net_halalas;
  const { credit_halalas: carried, list_net_halalas: soldAt } = proration as { credit_halalas?: unknown; list_net_halalas?: unknown };
  if (!Number.isSafeInteger(carried) || (carried as number) < 0) return null;
  const value = order.net_halalas + (carried as number);
  if (soldAt === undefined) return value;
  return Number.isSafeInteger(soldAt) && (soldAt as number) > 0 ? Math.min(value, soldAt as number) : null;
}

/** orderValueHalalas for the arithmetic: readHeldPlans has refused an unreadable order before it gets here. */
function readableValue(order: SourceOrderRow): number {
  const value = orderValueHalalas(order);
  if (value === null) throw new Error(`the credit order ${order.id} carried cannot be read`);
  return value;
}

/** What the part says of a carried credit; nothing when the order carried none. */
function carriedPart(order: SourceOrderRow): { carriedHalalas?: number } {
  const carried = readableValue(order) - order.net_halalas;
  return carried > 0 ? { carriedHalalas: carried } : {};
}

/**
 * Review M2 (release 30): the part of an order's worth that an upgrade may credit.
 * A firm bundle: worth × office list ÷ bundle list at the order's billing,
 * rounded down; a billing the bundle does not list falls back to its smallest
 * office share (the seat is never credited). Any other order: its worth.
 */
export function creditableNetHalalas(order: SourceOrderRow): number {
  const paid = readableValue(order);
  const entry = order.item_id ? bookEntry(order.item_id) : undefined;
  if (!entry || !entry.namedLibrarySeats || !entry.grantsPlan) return paid;
  const office = bookEntry(entry.grantsPlan);
  if (!office) return 0;
  const shares: Array<[number, number]> = [];
  for (const [billing, price] of Object.entries(entry.prices)) {
    const officePrice = office.prices[billing as keyof typeof office.prices];
    if (price && officePrice && price.sar > 0) shares.push([officePrice.sar, price.sar]);
    if (billing === order.billing && price && officePrice && price.sar > 0) {
      return Math.min(paid, Math.floor((paid * officePrice.sar) / price.sar));
    }
  }
  if (shares.length === 0) return 0;
  const [num, den] = shares.reduce((a, b) => (a[0] * b[1] <= b[0] * a[1] ? a : b));
  return Math.min(paid, Math.floor((paid * num) / den));
}

function parseMs(raw: string | null | undefined): number {
  if (!raw) return Number.NaN;
  return Date.parse(raw);
}

/** The order id a subscriptions row was granted by (grant_plan_subscription writes metadata.order_id). */
export function rowOrderId(row: HeldPlanRow): string | null {
  const id = row.metadata?.order_id;
  return typeof id === "string" && id ? id : null;
}

/** The plain office plan a firm bundle contains (firm-bundle-5 → firm-basic); null for every other item. */
export function bundlePlainPlanId(itemId: string | null | undefined): string | null {
  const entry = itemId ? bookEntry(itemId) : undefined;
  return entry?.kind === "plan" && entry.namedLibrarySeats && entry.grantsPlan ? entry.grantsPlan : null;
}

/** The rows a stacked row replaced when it was granted (grant_plan_subscription writes metadata.replaced_ids). */
function replacedIds(row: HeldPlanRow): string[] {
  const ids = row.metadata?.replaced_ids;
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string" && id !== "") : [];
}

const rowStartMs = (row: HeldPlanRow): number => parseMs(row.current_period_start ?? row.started_at);

/** How many early renewals in a row are followed back. */
const MAX_EARLIER_PERIODS = 5;

/**
 * A running row's periods still ahead: the row and, when it starts in the
 * future, the period it was stacked after (the row it replaced, whose end is
 * its start), and so on back to the one running now — the last of `periods`
 * when `complete`. Not complete: a period behind could not be found.
 */
export function periodsAhead(row: HeldPlanRow, earlier: ReadonlyMap<string, HeldPlanRow>, nowMs: number): { periods: HeldPlanRow[]; complete: boolean } {
  const periods = [row];
  let first = row;
  while (rowStartMs(first) > nowMs) {
    if (periods.length > MAX_EARLIER_PERIODS) return { periods, complete: false };
    const startMs = rowStartMs(first);
    const before = replacedIds(first)
      .map((id) => earlier.get(id))
      .filter((r): r is HeldPlanRow => !!r && !periods.includes(r) && r.tier === row.tier)
      .filter((r) => planEndsAtMs(r) > nowMs && planEndsAtMs(r) <= startMs)
      .sort((a, b) => planEndsAtMs(b) - planEndsAtMs(a))[0];
    if (!before) return { periods, complete: false };
    periods.push(before);
    first = before;
  }
  return { periods, complete: true };
}

/** Owner v10: the credit of the plain plan whose bundle is bought — every period of it, or none at all. */
function samePlanParts(input: {
  userId: string;
  plainId: string;
  nowMs: number;
  rows: readonly HeldPlanRow[];
  earlier: ReadonlyMap<string, HeldPlanRow>;
  orders: ReadonlyMap<string, SourceOrderRow>;
}): CreditPart[] {
  const parts: CreditPart[] = [];
  for (const r of input.rows) {
    const { periods, complete } = periodsAhead(r, input.earlier, input.nowMs);
    if (!complete) return [];
    for (const p of periods) {
      const orderId = rowOrderId(p);
      const order = orderId ? input.orders.get(orderId) : undefined;
      if (!orderCreditable(order, input.userId) || order.item_id !== input.plainId) return [];
      const c = rowCredit(readableValue(order), rowStartMs(p), parseMs(p.current_period_end), input.nowMs);
      if (c.creditHalalas <= 0 || parts.some((x) => x.orderId === order.id)) return [];
      parts.push({ subscriptionId: p.id, orderId: order.id, paidNetHalalas: order.net_halalas, ...carriedPart(order), samePlan: true, ...c });
    }
  }
  return parts;
}

/**
 * The decision for buying a plan of `tier` now, from the user's active rows
 * and the orders that paid for them (keyed by id). `itemId` is the item being
 * bought and `earlier` the rows a stacked row replaced: an upgrade credits
 * those periods too, and a firm bundle on its own plain plan needs them
 * (owner v10). Any other same-rank row is a renewal.
 */
export function upgradeDecision(input: {
  userId: string;
  tier: string;
  itemId?: string | null;
  now: Date;
  ranks: TierRankTable;
  rows: readonly HeldPlanRow[] | null | undefined;
  earlier?: ReadonlyMap<string, HeldPlanRow>;
  orders: ReadonlyMap<string, SourceOrderRow>;
}): UpgradeDecision {
  const nowMs = input.now.getTime();
  const rank = tierRank(input.tier, input.ranks);
  const running = (input.rows ?? []).filter((r) => (r.status ?? "active") === "active" && planEndsAtMs(r) > nowMs);

  for (const r of running) {
    const held = tierRank(r.tier, input.ranks);
    if (held > rank) return { kind: "refused", reason: "downgrade", error: UPGRADE_DOWNGRADE_AR };
    if (held === rank && planEndsAtMs(r) === Number.POSITIVE_INFINITY) {
      return { kind: "refused", reason: "already", error: UPGRADE_ALREADY_AR };
    }
  }

  const parts: CreditPart[] = [];
  // the running rows a credit was taken from (a period behind a renewed plan is named in `from`):
  // every upgrade from the same running rows shares one key, so the index lets one credit them
  const keyed = new Set<string>();
  const earlier = input.earlier ?? new Map<string, HeldPlanRow>();
  for (const r of running) {
    if (tierRank(r.tier, input.ranks) >= rank) continue;
    for (const p of periodsAhead(r, earlier, nowMs).periods) {
      if (p.plan_id && NO_CREDIT_PLAN_IDS.includes(p.plan_id)) continue;
      const orderId = rowOrderId(p);
      const order = orderId ? input.orders.get(orderId) : undefined;
      if (!orderCreditable(order, input.userId) || parts.some((x) => x.orderId === order.id)) continue;
      const creditable = creditableNetHalalas(order);
      const c = rowCredit(creditable, rowStartMs(p), parseMs(p.current_period_end), nowMs);
      if (c.creditHalalas <= 0) continue;
      keyed.add(r.id);
      parts.push({
        subscriptionId: p.id,
        orderId: order.id,
        paidNetHalalas: order.net_halalas,
        ...carriedPart(order),
        ...(order.item_id && bookEntry(order.item_id)?.namedLibrarySeats
          ? { creditableNetHalalas: creditable, seatKept: true as const }
          : {}),
        periodDays: c.periodDays,
        remainingDays: c.remainingDays,
        creditHalalas: c.creditHalalas,
      });
    }
  }
  const plainId = bundlePlainPlanId(input.itemId);
  let waitsUntil: string | undefined;
  if (plainId) {
    const rows = running.filter((r) => tierRank(r.tier, input.ranks) === rank);
    const same = samePlanParts({ userId: input.userId, plainId, nowMs, rows, earlier, orders: input.orders });
    if (same.length > 0) {
      for (const r of rows) keyed.add(r.id);
      // a lower plan credited beside it would be cancelled by the grant: then the bundle cannot wait
      if (parts.length === 0) waitsUntil = new Date(Math.max(...rows.map(planEndsAtMs))).toISOString();
    }
    parts.push(...same);
  }
  if (parts.length === 0) return { kind: "none" };
  parts.sort((a, b) => (a.subscriptionId < b.subscriptionId ? -1 : a.subscriptionId > b.subscriptionId ? 1 : 0));
  const creditHalalas = parts.reduce((sum, p) => sum + p.creditHalalas, 0);
  return { kind: "credit", creditHalalas, parts, key: [...keyed].sort().join(","), ...(waitsUntil ? { waitsUntil } : {}) };
}

/**
 * The net left after the credit, or null when less than MIN_CHARGE_HALALAS
 * would be left (the checkout refuses: UPGRADE_CREDIT_TOO_BIG_AR).
 */
export function netAfterCredit(netHalalas: number, creditHalalas: number): number | null {
  const left = netHalalas - Math.max(0, creditHalalas);
  return left >= MIN_CHARGE_HALALAS ? left : null;
}

/**
 * What becomes of a credit at this net price — one answer for the checkout,
 * its page and the code preview. "applies": it comes off. "waits" (19 Dec 2026):
 * it covers the whole price of a bundle bought on its own plain plan, so there
 * is nothing to charge — the bundle is sold at its full price with no credit
 * and starts when that plan ends. "too_big": the same for a higher plan, which
 * cannot wait (the grant cancels the lower one) → the checkout refuses.
 */
export function creditAtPrice(decision: Extract<UpgradeDecision, { kind: "credit" }>, netHalalas: number): "applies" | "waits" | "too_big" {
  if (netAfterCredit(netHalalas, decision.creditHalalas) !== null) return "applies";
  return decision.waitsUntil ? "waits" : "too_big";
}

/** payment_orders.metadata.proration — what the order stores (snake_case, like metadata.coupon). */
export function prorationMetadata(decision: Extract<UpgradeDecision, { kind: "credit" }>, listNetHalalas: number) {
  return {
    credit_halalas: decision.creditHalalas,
    list_net_halalas: listNetHalalas,
    key: decision.key,
    from: decision.parts.map((p) => ({
      subscription_id: p.subscriptionId,
      order_id: p.orderId,
      paid_net_halalas: p.paidNetHalalas,
      ...(p.carriedHalalas ? { carried_halalas: p.carriedHalalas } : {}),
      ...(p.seatKept ? { creditable_net_halalas: p.creditableNetHalalas, seat_kept: true } : {}),
      ...(p.samePlan ? { same_plan: true } : {}),
      period_days: p.periodDays,
      remaining_days: p.remainingDays,
      credit_halalas: p.creditHalalas,
    })),
  };
}

/** Owner v10: the credited periods behind a renewed plan (not in the key: they run no longer as rows of their own). */
export function earlierCreditedIds(decision: Extract<UpgradeDecision, { kind: "credit" }>): string[] {
  const keyed = new Set(decision.key.split(","));
  return decision.parts.map((p) => p.subscriptionId).filter((id) => !keyed.has(id));
}

/**
 * Owner v10: the subscriptions rows an order's checkout credited because the
 * order is the bundle of that same plan (metadata.proration, server-written).
 * Fulfilment starts the bundle today for these rows and for no other.
 */
export function samePlanCreditedIds(metadata: Record<string, unknown> | null | undefined): ReadonlySet<string> {
  const from = (metadata?.proration as { from?: unknown } | null | undefined)?.from;
  if (!Array.isArray(from)) return new Set();
  return new Set(
    (from as Array<{ subscription_id?: unknown; same_plan?: unknown } | null>)
      .filter((p) => p?.same_plan === true && typeof p.subscription_id === "string" && p.subscription_id !== "")
      .map((p) => (p as { subscription_id: string }).subscription_id),
  );
}

/**
 * 19 Dec 2026: the credit an order carries, checked again when it is granted.
 * true: every order it was taken from is still a live paid one, and every plan
 * the grant would cancel uncredited was not paid for. `cancels` = the running
 * rows this grant cancels without stacking after them. null = a read failed
 * (the caller retries; it never grants). Called only for an order that carries
 * a credit.
 */
export async function creditStillStands(
  admin: SupabaseClient,
  order: { user_id: string; metadata?: Record<string, unknown> | null },
  cancels: readonly HeldPlanRow[],
): Promise<boolean | null> {
  const from = (order.metadata?.proration as { from?: unknown } | null | undefined)?.from;
  const parts = (Array.isArray(from) ? from : []) as Array<{ subscription_id?: unknown; order_id?: unknown } | null>;
  const text = (v: unknown): v is string => typeof v === "string" && v !== "";
  if (parts.length === 0 || !parts.every((p) => text(p?.subscription_id) && text(p?.order_id))) return false;
  const credited = new Set(parts.map((p) => p?.subscription_id));
  const creditedOrders = parts.map((p) => p?.order_id as string);
  const uncredited = cancels.filter((r) => !credited.has(r.id)).map(rowOrderId).filter((id): id is string => !!id);
  const ids = [...new Set([...creditedOrders, ...uncredited])];
  const { data, error } = await admin
    .from("payment_orders")
    .select("id, user_id, kind, item_id, status, live, net_halalas, metadata")
    .eq("user_id", order.user_id)
    .in("id", ids)
    .limit(ids.length);
  if (error) {
    console.error("[payments/upgrade] reading the credited orders again failed:", error.code);
    return null;
  }
  const orders = new Map((Array.isArray(data) ? (data as SourceOrderRow[]) : []).map((o) => [o.id, o]));
  return creditedOrders.every((id) => orderCreditable(orders.get(id), order.user_id))
    && !uncredited.some((id) => orderCreditable(orders.get(id), order.user_id));
}

/**
 * The IO half: the user's active rows and the orders that paid for them,
 * through the service client. null = could not tell (a read failed): the
 * caller answers 503 rather than charge a guess.
 */
export async function readUpgrade(
  admin: SupabaseClient,
  input: HeldPlansInput,
): Promise<UpgradeDecision | null> {
  const held = await readHeldPlans(admin, input);
  return held ? held.decision : null;
}

/**
 * l16 review (free-plan codes): is any OTHER paid plan running — a
 * subscriptions row that is active, not ended at `nowMs`, not a free tier,
 * whatever granted it (a paid order, a bank transfer, an admin grant, a test
 * account) — whose plan is not `planId`? A free plan granted on top of it
 * would cancel days the proration cannot give back (it credits only live
 * paid orders). The same plan is not "other": a code for the plan already
 * held, and the row a resumed redemption just granted, pass.
 */
export function otherPaidPlanRunning(rows: readonly HeldPlanRow[] | null | undefined, planId: string, nowMs: number): boolean {
  return (rows ?? []).some(
    (r) =>
      (r.status ?? "active") === "active" &&
      planEndsAtMs(r) > nowMs &&
      (r.tier ?? "free") !== "free" &&
      r.plan_id !== planId,
  );
}

/**
 * Owner v10: for the active rows that start in the future, the rows they were
 * stacked after (this user's own, whatever their status), followed back to the
 * one running now — what periodsAhead walks. null = a read failed.
 */
export async function readEarlierPeriods(
  admin: SupabaseClient,
  userId: string,
  rows: readonly HeldPlanRow[],
  nowMs: number,
): Promise<Map<string, HeldPlanRow> | null> {
  const earlier = new Map<string, HeldPlanRow>();
  let stacked = rows.filter((r) => rowStartMs(r) > nowMs);
  for (let i = 0; i < MAX_EARLIER_PERIODS; i++) {
    const ids = [...new Set(stacked.flatMap(replacedIds))].filter((id) => !earlier.has(id));
    if (ids.length === 0) break;
    const { data, error } = await admin.from("subscriptions").select(HELD_PLAN_COLUMNS).eq("user_id", userId).in("id", ids).limit(ids.length);
    if (error) {
      console.error("[payments/upgrade] reading the period behind a renewed plan failed:", error.code);
      return null;
    }
    const found = Array.isArray(data) ? (data as HeldPlanRow[]) : [];
    for (const r of found) earlier.set(r.id, r);
    stacked = found.filter((r) => rowStartMs(r) > nowMs);
  }
  return earlier;
}

/** readUpgrade's decision together with the active rows it was made from (one read). */
export async function readHeldPlans(
  admin: SupabaseClient,
  input: HeldPlansInput,
): Promise<{ decision: UpgradeDecision; rows: HeldPlanRow[] } | null> {
  const { data, error } = await admin
    .from("subscriptions")
    .select(HELD_PLAN_COLUMNS)
    .eq("user_id", input.userId)
    .eq("status", "active")
    .limit(20);
  if (error) {
    console.error("[payments/upgrade] reading the active plans failed:", error.code);
    return null;
  }
  const rows = Array.isArray(data) ? (data as HeldPlanRow[]) : [];
  const plainId = bundlePlainPlanId(input.itemId);
  const rank = tierRank(input.tier, input.ranks);
  // only the plans this purchase may credit: a lower one, or the bundle's own plain plan
  const creditable = rows.filter((r) => tierRank(r.tier, input.ranks) < rank || (plainId !== null && r.plan_id === plainId));
  const earlier = await readEarlierPeriods(admin, input.userId, creditable, input.now.getTime());
  if (!earlier) return null;
  const orderIds = [...new Set([...rows, ...earlier.values()].map(rowOrderId).filter((id): id is string => !!id))];
  const orders = new Map<string, SourceOrderRow>();
  if (orderIds.length > 0) {
    const { data: paid, error: ordersErr } = await admin
      .from("payment_orders")
      .select("id, user_id, kind, item_id, billing, status, live, net_halalas, metadata")
      .eq("user_id", input.userId)
      .in("id", orderIds)
      .limit(orderIds.length);
    if (ordersErr) {
      console.error("[payments/upgrade] reading the orders behind the plans failed:", ordersErr.code);
      return null;
    }
    for (const o of Array.isArray(paid) ? (paid as SourceOrderRow[]) : []) {
      if (orderCreditable(o, input.userId) && orderValueHalalas(o) === null) {
        console.error("[payments/upgrade] the credit a paid order carried cannot be read:", o.id);
        return null;
      }
      orders.set(o.id, o);
    }
  }
  return {
    decision: upgradeDecision({ userId: input.userId, tier: input.tier, itemId: input.itemId, now: input.now, ranks: input.ranks, rows, earlier, orders }),
    rows,
  };
}
