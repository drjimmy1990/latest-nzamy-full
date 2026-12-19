/**
 * grantPurchase.ts — what a paid order grants (Moyasar payments B1, Task 5).
 * Runs with the service role, after the order was claimed
 * (claim_payment_order, 20261022_30), never before. Its IO comes in through
 * `deps` (the service client, the library grant, the tier ranking), wired by
 * ./fulfillOrder.ts, so `node --test` can drive it with a fake client
 * (grantPurchase.test.ts).
 *
 *   plan    → a `subscriptions` row: plan_id = item.id, tier = item.tier,
 *             billing_cycle = order.billing, auto_renew false (B2 turns it on),
 *             payment_method_id = the saved card's row, metadata {order_id,
 *             method: 'moyasar', replaced_ids}; the user's active rows are
 *             cancelled and the row inserted in ONE transaction by the
 *             grant_plan_subscription RPC (20261025_10), so an error between
 *             the two never leaves the user without their previous plan; then
 *             user_metadata.tier is stamped.
 *             The window (planWindow, ./fulfillDecision.ts): one month or one
 *             year from now; on the SAME rank it starts at the end of the
 *             running row, so the remaining days carry over — except a firm's
 *             bundle bought on its own plain plan (owner v10, 19 Dec 2026, R30
 *             Q10): the checkout took that plan's unused days off the price
 *             (metadata.proration, same_plan), so the bundle and its named
 *             seat start today and replace it. Should the firm hold another
 *             period of the plan by then, which the order did not credit,
 *             nothing is granted and the order waits for a refund review: a
 *             day is never given and credited both. Lapsed rows (period
 *             ended, status still 'active') never block. planGrantDecision
 *             guards the rest: a higher-ranked running plan (or an open-ended
 *             one of the same rank) is never replaced — the result is
 *             `alreadyEntitled` and the order is left paid for an admin refund.
 *             A plan grants NO points (owner ٢٩١, 26 Oct 2026: standard
 *             subscriptions open with 0 points; points come from top-ups
 *             only). Until then lawyer-pro and consultant-independent orders
 *             got one 'plan_monthly' lot of 1,500 points; those lots stay as
 *             they are and are read like any other lot (balance, refunds).
 *             The row's plan_id is the plan the item GRANTS (grantedPlanId): the
 *             item itself, or ind-ai / biz-sm-pro for a founder plan.
 *             After a plan is granted the founder status follows its end
 *             (founder_sync_continuity, best-effort).
 *   client-founder-2026 / business-founder-2026 (release 30, owner v9, 16 Dec
 *             2026) → the seat FIRST (deps.activateFounder: founder_activate,
 *             20270119_10), then the plan year — never the plan without the
 *             seat, never the seat without the plan (grantFounderPlan).
 *   library → grantLibraryAccess({ source: 'purchase', orderId }), then (l7,
 *             owner 18 Nov) the plan's library-assistant points:
 *             credit_wallet_points(user, 50 / 120 / 300, 'plan', the grant's
 *             end, order, scope 'library_agent') — creditLibraryPlanPoints.
 *   laws-offer (l28 Track O, the paid /laws-offer welcome month) → the
 *             laws_offer_paid_grant RPC (20261229_10), atomic under the free
 *             path's per-user lock: lib-m1 for 30 days on the order, the
 *             fallback points and memo credit rules, the laws_offer_claims row.
 *               granted / already (this order's claim) → granted;
 *               claimed (he claimed the offer before) → { ok: true,
 *                 alreadyEntitled: true, refundReason: 'laws_offer_claimed' }:
 *                 nothing granted, refund review, staff alerted (l28 fix
 *                 round 1, review I2b);
 *               ok false, an unknown answer, an RPC error → not ok (retried).
 *   topup   → credit_points(user, points, 'purchase', now + validity months, order).
 *   membership (P3, lawyer-founder-2026) → deps.activateFounder(order) — the
 *             founder_activate RPC (20261101_10), which allocates the seat,
 *             the credits, the lib-founder grant and the badge under one lock:
 *               activated                      → granted;
 *               already, the order's own seat  → granted (a retry);
 *               already, metadata.founder = 'already_member' (he paid twice),
 *               full (metadata.founder = 'seat_unavailable'), not_verified
 *                                              → { ok: true, alreadyEntitled:
 *                 true, refundReason }: nothing granted, the order stays paid
 *                 and is stamped fulfilled (so the sweep does not loop on it)
 *                 for an admin refund (ruling R7);
 *               pending_verification (l7, decision 1, 20261127_10: the
 *                 buyer's licence is still being checked; his seat is held,
 *                 counted and never expires) → { ok: true, alreadyEntitled:
 *                 false, founderPending: true }: the order is stamped
 *                 fulfilled, NOT a refund review. The admin's approval
 *                 activates the seat (founderVerification.ts), a rejection
 *                 refunds it in full;
 *               full is never answered since 20261127_10 (decision 2: a paid
 *                 order is honoured past capacity); it is still read as the
 *                 refund case for a database before that file;
 *               not_paid, an unknown answer, an RPC error → not ok (retried).
 *             No points lot: a membership never falls into the top-up branch.
 *
 * EXACTLY ONCE: every grant is keyed on the order, so a retry (the sweep, or a
 * second caller) never grants twice —
 *   subscriptions: the order's row is looked up first; grant_plan_subscription
 *     takes a per-user lock and looks again, answering inserted = false when
 *     another call wrote it (the grant counts as done); the partial UNIQUE
 *     index on metadata->>'order_id' (20261022_30) backs both;
 *   library_access_grants.order_id UNIQUE (23505 = already granted);
 *   points_lots UNIQUE (order_id, source) (23505 = already credited).
 *
 * Never throws. A missing table or function (the migrations not applied yet)
 * comes back as `{ ok: false, missing: true }`; the order then stays
 * unfulfilled and the sweep retries it.
 *
 * Relative imports only (and type-only package imports): `node --test` loads it.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { planGrantDecision, tierRank, type ActivePlanRow, type TierRankTable } from "../entitlementGrantRules.ts";
import type { LibraryGrantSource, LibraryPlanRef } from "../libraryAccess.ts";
import { grantedPlanId, resolveItem, type Billing, type PayableItem } from "./catalog.ts";
import { addMonthsUtc, isMissingPaymentsObject, planWindow } from "./fulfillDecision.ts";
import { creditStillStands, samePlanCreditedIds, type HeldPlanRow } from "./upgradeProration.ts";
import { readLibraryPlanPoints } from "../points/pointsSettings.ts";
import { grantedTopupPoints } from "./topupBonus.ts";
import { LAWS_OFFER_ITEM_ID } from "../campaigns/lawsOfferStage.ts";
import { syncFounderContinuity } from "../membership/founderPlanContinuity.ts";
import { LIBRARY_SEAT_TERM_MONTHS } from "../pricing/librarySeats.ts";

/** The columns of a claimed payment_orders row a grant reads. */
export interface PurchaseOrder {
  id: string;
  user_id: string;
  kind: string;
  item_id: string;
  billing: string;
  /** payment_orders.metadata — l12: a top-up's frozen points (metadata.topup, topupBonus.ts). */
  metadata?: Record<string, unknown> | null;
}

/** Why a paid membership order granted nothing and waits for an admin refund (metadata.founder, 20261101_10). */
export type FounderRefundReason = "seat_unavailable" | "not_verified" | "already_member";

/**
 * Release 30: a paid client / company founder plan that gave nothing —
 * seat_unavailable and already_member as above, the account is not of the
 * plan's type (not_eligible), or a higher plan runs and is never replaced.
 */
export type FounderPlanRefundReason = "seat_unavailable" | "already_member" | "not_eligible" | "higher_plan";

/**
 * Why a paid order granted nothing and waits for an admin refund — the founder
 * reasons, and (l28 fix round 1, review I2b) a laws-offer order paid by a
 * lawyer who had already claimed the welcome offer.
 */
export type RefundReason = FounderRefundReason | FounderPlanRefundReason | "laws_offer_claimed";

/**
 * ok with alreadyEntitled true: paid, nothing granted, refund review. For a
 * membership and a laws-offer order `refundReason` says why, and every admin
 * is alerted (absent on every other kind).
 */
export type GrantPurchaseResult =
  | {
      ok: true;
      alreadyEntitled: boolean;
      refundReason?: RefundReason;
      /** l7 (decision 1): a membership paid by a lawyer whose licence is still being checked — the seat waits. */
      founderPending?: boolean;
      /** 19 Dec 2026: nothing granted because the credit in the price no longer stands — not because a better plan runs. */
      creditChanged?: true;
      /** Release 30 (review L3): a founder plan's year end as granted (it may start after a running plan); absent when unread. */
      planEndsAt?: string;
    }
  | { ok: false; error: string; missing?: boolean };

/** founder_activate(p_order) (20261101_10): the raw RPC answer, never thrown. */
export type ActivateFounderFn = (
  orderId: string,
) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;

export type GrantLibraryFn = (input: {
  userId: string;
  planRef: LibraryPlanRef;
  days: number;
  source: LibraryGrantSource;
  orderId?: string | null;
}) => Promise<{ ok: true; endsAt: string } | { ok: false; error: string; code?: string }>;

export interface GrantPurchaseDeps {
  /** The service-role client. */
  admin: SupabaseClient;
  /** grantLibraryAccess (src/lib/libraryAccessServer.ts). */
  grantLibrary: GrantLibraryFn;
  /** TIER_RANK (src/lib/access-control.ts). */
  ranks: TierRankTable;
  /**
   * The halala catalogue (PAYABLE_ITEMS unless a test passes a fixture). Looked
   * up with resolveItem — RETIRED items included: an order paid for a plan
   * that has since been retired is still fulfilled.
   */
  catalog?: Readonly<Record<string, PayableItem>>;
  /**
   * P3: the founder_activate RPC (wired in ./fulfillOrder.ts). Missing → a
   * membership order is not granted (not ok, the sweep retries).
   */
  activateFounder?: ActivateFounderFn;
}

type DbError = { code?: string; message?: string } | null;

function failure(step: string, error: DbError): { ok: false; error: string; missing?: boolean } {
  const missing = isMissingPaymentsObject(error?.code);
  return { ok: false, error: `${step}: ${error?.code ?? ""} ${error?.message ?? "unknown error"}`.trim(), missing };
}

async function creditOrderLot(
  admin: SupabaseClient,
  input: { userId: string; points: number; source: "purchase"; expiresAt: Date; orderId: string },
): Promise<{ ok: true } | { ok: false; error: string; missing?: boolean }> {
  const { error } = await admin.rpc("credit_points", {
    p_user: input.userId,
    p_points: input.points,
    p_source: input.source,
    p_expires_at: input.expiresAt.toISOString(),
    p_order: input.orderId,
    p_ref: `order:${input.orderId}`,
  });
  if (!error) return { ok: true };
  // UNIQUE (order_id, source): this order's lot already exists
  if (error.code === "23505") return { ok: true };
  return failure("credit_points", error);
}

/**
 * l7 decision 7 (owner 18 Nov §16.2, G4): a library plan brings points for the
 * library assistant ONLY — 50 / 120 / 300 from platform_settings
 * library_plan_points — as one lot of the order: source 'plan', wallet
 * 'library_agent', expiring with the order's grant (credit_wallet_points,
 * 20261127_40). UNIQUE (order_id, source) keeps it to one lot (23505 = done).
 * `endsAt` null (a retry whose grant already existed): the grant's own end is
 * read, so a failure between the grant and the credit never loses the points.
 * A grant already over, or 0 points, credits nothing. Any other failure is not
 * ok (missing: the SQL not run yet): the order stays unfulfilled and the sweep
 * retries it — the access itself was granted.
 */
async function creditLibraryPlanPoints(
  admin: SupabaseClient,
  order: PurchaseOrder,
  planId: string,
  endsAt: string | null,
  now: Date,
): Promise<GrantPurchaseResult> {
  const points = await readLibraryPlanPoints(admin, planId);
  if (!(points > 0)) return { ok: true, alreadyEntitled: false };
  let end = endsAt;
  if (end === null) {
    const { data, error } = await admin
      .from("library_access_grants")
      .select("ends_at")
      .eq("order_id", order.id)
      .maybeSingle();
    if (error) return failure("library grant read", error);
    const read = (data as { ends_at?: unknown } | null)?.ends_at;
    end = typeof read === "string" ? read : null;
  }
  if (!end || !(Date.parse(end) > now.getTime())) return { ok: true, alreadyEntitled: false };
  const { error } = await admin.rpc("credit_wallet_points", {
    p_user: order.user_id,
    p_points: points,
    p_source: "plan",
    p_expires_at: new Date(end).toISOString(),
    p_order: order.id,
    p_ref: `order:${order.id}`,
    p_scope: "library_agent",
  });
  if (!error || error.code === "23505") return { ok: true, alreadyEntitled: false };
  return failure("credit_wallet_points", error);
}

/**
 * The library pass of an order — a library order's own, or (batch l14) the
 * one a bundle plan brings — and then the pass's library-assistant points,
 * read by the LIBRARY plan's id (lib-q1 / lib-q2 / lib-annual), so a bundle
 * cycle brings exactly what the matching library pass brings.
 * library_access_grants.order_id UNIQUE: this order's grant already exists (a
 * retry) → granted; its points are credited now if an earlier try stopped
 * short of them.
 */
async function grantOrderLibrary(
  deps: GrantPurchaseDeps,
  order: PurchaseOrder,
  planRef: LibraryPlanRef,
  days: number,
  now: Date,
): Promise<GrantPurchaseResult> {
  const grant = await deps.grantLibrary({
    userId: order.user_id,
    planRef,
    days,
    source: "purchase",
    orderId: order.id,
  });
  if (grant.ok) return await creditLibraryPlanPoints(deps.admin, order, planRef, grant.endsAt, now);
  if (grant.code === "23505") return await creditLibraryPlanPoints(deps.admin, order, planRef, null, now);
  return { ok: false, error: `library grant: ${grant.error}`, missing: isMissingPaymentsObject(grant.code) };
}

/**
 * l28 Track O: a paid laws-offer order — laws_offer_paid_grant does the whole
 * grant in one transaction (library, points, memo credit, claim) and is
 * idempotent per order. A claim from before (the free month, another paid
 * order) grants nothing: the order goes to the refund review, with a reason
 * so every admin is alerted (fix round 1, review I2b).
 */
async function grantLawsOffer(admin: SupabaseClient, order: PurchaseOrder): Promise<GrantPurchaseResult> {
  const { data, error } = await admin.rpc("laws_offer_paid_grant", { p_order: order.id });
  if (error) return failure("laws_offer_paid_grant", error);
  const a = data && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
  if (a?.ok === true && (a.result === "granted" || a.result === "already")) return { ok: true, alreadyEntitled: false };
  if (a?.ok === true && a.result === "claimed") return { ok: true, alreadyEntitled: true, refundReason: "laws_offer_claimed" };
  return { ok: false, error: `laws_offer_paid_grant: ${typeof a?.error === "string" ? a.error : "unexpected answer"}` };
}

async function grantPlan(
  deps: GrantPurchaseDeps,
  order: PurchaseOrder,
  item: PayableItem,
  paymentMethodId: string | null,
  now: Date,
): Promise<GrantPurchaseResult> {
  const { admin } = deps;
  const tier = item.tier;
  if (!tier) return { ok: false, error: `plan ${item.id} has no tier` };

  // Already granted for this order (a retry after a later step failed)?
  const { data: existing, error: existingErr } = await admin
    .from("subscriptions")
    .select("id, current_period_end")
    .eq("user_id", order.user_id)
    .eq("metadata->>order_id", order.id)
    .limit(1);
  if (existingErr) return failure("subscriptions read", existingErr);

  const done = Array.isArray(existing) && existing.length > 0;

  if (!done) {
    const { data: activeRows, error: activeErr } = await admin
      .from("subscriptions")
      // the plans' own orders are only needed to check a credit again (below)
      .select(order.metadata?.proration ? "id, tier, status, current_period_end, metadata" : "id, tier, status, current_period_end")
      .eq("user_id", order.user_id)
      .eq("status", "active");
    // Fail closed: what the user holds must be known before anything is cancelled.
    if (activeErr) return failure("active subscriptions read", activeErr);

    // owner v10: the plain plan this bundle's checkout credited is replaced today
    const credited = samePlanCreditedIds(order.metadata);
    const window = planWindow({
      now,
      billing: order.billing,
      tier,
      // through unknown: the client's types cannot read a select chosen at run time
      activeRows: (activeRows as unknown as ActivePlanRow[] | null) ?? [],
      ranks: deps.ranks,
      creditedIds: credited,
    });
    if (!window) return { ok: false, error: `plan order with billing ${order.billing}` };
    const notCredited = window.running.filter((row) => !(row.id && credited.has(row.id)));
    if (credited.size > 0 && notCredited.some((row) => tierRank(row.tier, deps.ranks) === tierRank(tier, deps.ranks))) {
      console.warn("[payments] a bundle credited a plan that was renewed or replaced since; nothing granted:", order.id);
      return { ok: true, alreadyEntitled: true, creditChanged: true };
    }

    // Only the rows still running are protected; a lapsed row is cancelled below.
    const decision = planGrantDecision({
      activeRows: notCredited,
      tier,
      newPeriodEnd: window.end,
      ranks: deps.ranks,
    });
    if (decision.keepExisting) return { ok: true, alreadyEntitled: true };

    // 19 Dec 2026: the price took days off other orders up to an hour ago — they are read once more.
    // An order that carries no credit makes no such read.
    if (order.metadata?.proration) {
      const lower = window.running.filter((row) => tierRank(row.tier, deps.ranks) < tierRank(tier, deps.ranks));
      const stands = await creditStillStands(admin, order, lower as HeldPlanRow[]);
      if (stands === null) return { ok: false, error: "credited orders read: failed" };
      if (!stands) {
        console.warn("[payments] an order's credit no longer stands (a credited order is not paid, or a plan was paid for since); nothing granted:", order.id);
        return { ok: true, alreadyEntitled: true, creditChanged: true };
      }
    }

    // ONE transaction (grant_plan_subscription, 20261025_10): under a per-user
    // lock it re-checks that the running rows are still the ones this window
    // was computed from, cancels every active row and inserts the order's row.
    // An error anywhere rolls the cancel back, so the previous plan survives.
    const { data: granted, error: grantErr } = await admin.rpc("grant_plan_subscription", {
      p_order: order.id,
      p_user: order.user_id,
      p_plan_id: grantedPlanId(item),
      p_tier: tier,
      p_billing: order.billing,
      p_period_start: window.start.toISOString(),
      p_period_end: window.end.toISOString(),
      p_payment_method: paymentMethodId,
      p_now: now.toISOString(),
      p_running: window.running.map(row => ({ id: row.id, tier: row.tier, current_period_end: row.current_period_end ?? null })),
    });
    // 40001 grant_plan_stale: the user's plans changed since the read above —
    // a failure, so fulfilled_at stays null and the sweep retries with a fresh read.
    if (grantErr) return failure("grant_plan_subscription", grantErr);
    const result = (granted ?? null) as { inserted?: boolean; current_period_end?: string | null } | null;
    if (!result || typeof result.inserted !== "boolean") {
      return { ok: false, error: "grant_plan_subscription: no result" };
    }
    // inserted false: another call already wrote this order's row (a retry) —
    // the grant counts as done.

    // Keep auth metadata in sync (useSubscription hydration); the row is the truth.
    try {
      await admin.auth.admin.updateUserById(order.user_id, { user_metadata: { tier } });
    } catch {
      // non-fatal
    }
  }

  // No points with a plan (owner ٢٩١): an order fulfilled from now on — a
  // retry of an older one included — credits no lot. Lots credited before
  // stay as they are.
  return { ok: true, alreadyEntitled: false };
}

/**
 * Release 30: a paid client / company founder plan. The seat is taken first
 * (founder_activate, atomic per campaign), so a payment that finds no seat
 * grants nothing; then the plan year. A retry finds its own seat («already»)
 * and goes on to the plan, which is keyed on the order. A higher plan that
 * runs is kept (grantPlan), and the seat goes back before the refund review.
 */
async function grantFounderPlan(
  deps: GrantPurchaseDeps,
  order: PurchaseOrder,
  item: PayableItem,
  paymentMethodId: string | null,
  now: Date,
): Promise<GrantPurchaseResult> {
  const refund = (refundReason: FounderPlanRefundReason): GrantPurchaseResult => ({ ok: true, alreadyEntitled: true, refundReason });
  if (!deps.activateFounder) return { ok: false, error: "founder plan order without activateFounder" };
  const { data, error } = await deps.activateFounder(order.id);
  if (error) return failure("founder_activate", error);
  if (data === "full") return refund("seat_unavailable");
  if (data === "not_eligible") return refund("not_eligible");
  if (data === "already") {
    // this order's own seat (a retry), or a seat he holds from another order
    const { data: row, error: readErr } = await deps.admin.from("founder_seats").select("status").eq("order_id", order.id).maybeSingle();
    if (readErr) return failure("founder seat read", readErr);
    const status = (row as { status?: unknown } | null)?.status;
    // review L4: before the stamp only the higher-plan give-back below revokes this order's seat — a retry keeps that reason
    if (status === "revoked") return refund("higher_plan");
    if (status !== "active" && status !== "lapsed") return refund("already_member");
  } else if (data !== "activated") {
    return { ok: false, error: `founder_activate answered ${String(data).slice(0, 40)}` };
  }

  const plan = await grantPlan(deps, order, item, paymentMethodId, now);
  if (plan.ok && !plan.alreadyEntitled) {
    // review L3: the year's real end for the buyer's notice. A failed read leaves it out, never the grant.
    try {
      const { data: row } = await deps.admin.from("subscriptions").select("current_period_end")
        .eq("user_id", order.user_id).eq("metadata->>order_id", order.id).limit(1);
      const end = Array.isArray(row) ? (row[0] as { current_period_end?: unknown } | undefined)?.current_period_end : null;
      return typeof end === "string" && Number.isFinite(Date.parse(end)) ? { ...plan, planEndsAt: end } : plan;
    } catch {
      return plan;
    }
  }
  if (!plan.ok) return plan;
  const { error: revokeErr } = await deps.admin.rpc("founder_revoke", { p_order: order.id, p_reason: "higher_plan" });
  if (revokeErr) return failure("founder_revoke", revokeErr);
  return refund("higher_plan");
}

/**
 * Release 30 (track B; owner v9, decision 3 / file 08): the named library
 * seats an order makes — library_seat_fulfil (20270119_60), once per order
 * ('already' on a retry). Each seat carries the library-assistant points of
 * the pass it stands for (the setting library_plan_points, as a library pass
 * of that length); they reach the holder when the manager names one. Any
 * other answer leaves the order unfulfilled: the sweep retries and an admin
 * sees it (the plan of a bundle, already granted, stays).
 */
async function fulfilSeats(
  admin: SupabaseClient,
  order: PurchaseOrder,
  input: { seats: number; planRef: LibraryPlanRef; starts: string; ends: string },
): Promise<GrantPurchaseResult> {
  const points = await readLibraryPlanPoints(admin, input.planRef);
  const { data, error } = await admin.rpc("library_seat_fulfil", {
    p_order: order.id,
    p_seats: input.seats,
    p_plan_ref: input.planRef,
    p_starts: input.starts,
    p_ends: input.ends,
    p_points_per_seat: points > 0 ? points : 0,
  });
  if (error) return failure("library_seat_fulfil", error);
  if (data === "created" || data === "already") return { ok: true, alreadyEntitled: false };
  // release 33 (20270122_11): another paid order renewed this seat first — nothing was made, the money goes to the refund review
  if (data === "renewed") return { ok: true, alreadyEntitled: true };
  return { ok: false, error: `library_seat_fulfil answered ${String(data).slice(0, 40)}` };
}

/** A firm bundle's seats: for the period of the office plan this order granted. */
async function grantBundleSeats(deps: GrantPurchaseDeps, order: PurchaseOrder, item: PayableItem): Promise<GrantPurchaseResult> {
  const part = item.seatLibraryByBilling && Object.hasOwn(item.seatLibraryByBilling, order.billing)
    ? item.seatLibraryByBilling[order.billing as Billing]
    : undefined;
  if (!part || !item.namedLibrarySeats) return { ok: false, error: `bundle ${item.id} has no seats for ${order.billing}` };
  const { data, error } = await deps.admin
    .from("subscriptions")
    .select("id, current_period_start, current_period_end")
    .eq("user_id", order.user_id)
    .eq("metadata->>order_id", order.id)
    .limit(1);
  if (error) return failure("bundle subscription read", error);
  const row = (Array.isArray(data) ? data[0] : null) as { current_period_start?: unknown; current_period_end?: unknown } | null;
  const starts = typeof row?.current_period_start === "string" ? row.current_period_start : null;
  const ends = typeof row?.current_period_end === "string" ? row.current_period_end : null;
  if (!starts || !ends) return { ok: false, error: "bundle subscription has no period yet" };
  return await fulfilSeats(deps.admin, order, { seats: item.namedLibrarySeats, planRef: part.planRef, starts, ends });
}

/** Extra seats: the count the checkout priced (metadata.library_seats), 12 months from now — a renewal from the day its seat ends (the database's dates, 20270122_11). */
async function grantExtraSeats(deps: GrantPurchaseDeps, order: PurchaseOrder, item: PayableItem, now: Date): Promise<GrantPurchaseResult> {
  const frozen = (order.metadata?.library_seats ?? null) as { count?: unknown } | null;
  const count = frozen?.count;
  if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 1) return { ok: false, error: "seat order without a count" };
  const part = item.seatLibraryByBilling?.yearly;
  if (!part) return { ok: false, error: `seat item ${item.id} has no pass` };
  return await fulfilSeats(deps.admin, order, {
    seats: count,
    planRef: part.planRef,
    starts: now.toISOString(),
    ends: addMonthsUtc(now, LIBRARY_SEAT_TERM_MONTHS).toISOString(),
  });
}

async function grantMembership(deps: GrantPurchaseDeps, order: PurchaseOrder): Promise<GrantPurchaseResult> {
  if (!deps.activateFounder) return { ok: false, error: "membership order without activateFounder" };
  const { data, error } = await deps.activateFounder(order.id);
  if (error) return failure("founder_activate", error);
  if (data === "activated") return { ok: true, alreadyEntitled: false };
  if (data === "full") return { ok: true, alreadyEntitled: true, refundReason: "seat_unavailable" };
  if (data === "not_verified") return { ok: true, alreadyEntitled: true, refundReason: "not_verified" };
  // l7 (decision 1, 20261127_10): paid before the licence check — the seat waits
  if (data === "pending_verification") return { ok: true, alreadyEntitled: false, founderPending: true };
  if (data === "already") {
    // 'already' is both «this order's seat is active» (a retry: success) and
    // «he holds a seat from ANOTHER order» (he paid twice: a refund). Only the
    // metadata founder_activate wrote tells them apart.
    const { data: row, error: readErr } = await deps.admin
      .from("payment_orders")
      .select("metadata")
      .eq("id", order.id)
      .maybeSingle();
    if (readErr) return failure("membership order read", readErr);
    const founder = (row as { metadata?: Record<string, unknown> | null } | null)?.metadata?.founder;
    return founder === "already_member"
      ? { ok: true, alreadyEntitled: true, refundReason: "already_member" }
      : { ok: true, alreadyEntitled: false };
  }
  // not_paid (the claim precedes the grant, so a retry sees it paid) or an answer this code does not know
  return { ok: false, error: `founder_activate answered ${String(data).slice(0, 40)}` };
}

export async function grantPurchase(
  deps: GrantPurchaseDeps,
  order: PurchaseOrder,
  opts: { paymentMethodId?: string | null; now?: Date } = {},
): Promise<GrantPurchaseResult> {
  try {
    if (!order.user_id) return { ok: false, error: "order has no user" };
    const item = resolveItem(order.item_id, deps.catalog);
    if (!item) return { ok: false, error: `unknown item ${order.item_id}` };
    if (item.kind !== order.kind) {
      return { ok: false, error: `order kind ${order.kind} does not match item kind ${item.kind}` };
    }
    const now = opts.now ?? new Date();

    if (item.kind === "plan") {
      const grant = item.founderCampaign ? grantFounderPlan : grantPlan;
      const planResult = await grant(deps, order, item, opts.paymentMethodId ?? null, now);
      // Batch l14: the ERP + library bundle brings its library pass too — only
      // once the plan itself is granted (or was, on a retry). A plan kept
      // because a higher one runs (alreadyEntitled) grants nothing more: the
      // order waits for an admin refund whole.
      if (!planResult.ok || planResult.alreadyEntitled) return planResult;
      // a renewal moves the end of a client / company founder status; the plan stands whatever this answers
      await syncFounderContinuity(deps.admin, order.user_id);
      // release 30: a firm bundle's named library seats, for the plan's own period
      if (item.namedLibrarySeats) {
        const seats = await grantBundleSeats(deps, order, item);
        if (!seats.ok) return seats;
      }
      const part = item.libraryByBilling && Object.hasOwn(item.libraryByBilling, order.billing)
        ? item.libraryByBilling[order.billing as Billing]
        : undefined;
      if (!part) return planResult;
      return await grantOrderLibrary(deps, order, part.planRef, part.days, now);
    }

    if (item.kind === "membership") {
      return await grantMembership(deps, order);
    }

    // release 30: extra named library seats
    if (item.kind === "seats") return await grantExtraSeats(deps, order, item, now);

    if (item.kind === "library") {
      // l28 Track O: the welcome month is granted by its own SQL function, never the generic pass
      if (item.id === LAWS_OFFER_ITEM_ID) return await grantLawsOffer(deps.admin, order);
      if (!item.libraryPlanRef || !item.libraryDays) {
        return { ok: false, error: `library item ${item.id} has no plan or length` };
      }
      return await grantOrderLibrary(deps, order, item.libraryPlanRef, item.libraryDays, now);
    }

    // topup
    if (!item.points || !item.pointsValidityMonths) {
      return { ok: false, error: `top-up ${item.id} has no points or validity` };
    }
    // l12 (owner Q88a / ١٦٢): the points the checkout froze in the order — the
    // pack's own points plus any admin-set bonus — else the pack's own points
    const lot = await creditOrderLot(deps.admin, {
      userId: order.user_id,
      points: grantedTopupPoints(item.points, order.metadata),
      source: "purchase",
      expiresAt: addMonthsUtc(now, item.pointsValidityMonths),
      orderId: order.id,
    });
    return lot.ok ? { ok: true, alreadyEntitled: false } : lot;
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
