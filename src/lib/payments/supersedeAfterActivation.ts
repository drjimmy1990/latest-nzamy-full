/**
 * supersedeAfterActivation.ts — review I2 (fix pass on the D1–D5 branch): an
 * order opened BEFORE a free activation could still be paid. Tab A held the
 * Moyasar form; in tab B the code box (POST /api/v1/coupons/redeem) activated
 * the item; back in tab A «ادفع» charged him. coupon_redeem_open has no
 * open-order guard, and only checkout's own free paths (step 2t, 3f) closed
 * his earlier orders (checkoutCore.supersedeEarlierOrders).
 *
 * After a successful activation from the box, this closes this user's open,
 * unpaid orders for what D2 now refuses to sell him (alreadyEntitled.ts):
 *   - a library pass, library days, the bundle or the LAWYER30 month → every
 *     library pass NOT longer than a granted library grant running past the
 *     renew window (readFreeLibraryHolds + libraryPurchaseBlockedBy; owner
 *     reply 2026-12-08 decision 1: a longer pass is an upgrade and stays
 *     payable). Never the laws offer, which D2 never refuses;
 *   - a plan → that plan id while its granted row runs past the window
 *     (grantedPlanHeld);
 *   - points / a discount code → nothing (the item is still to be bought).
 * The same way checkout supersedes (checkoutRules): orders younger than the
 * intent lifetime (SUPERSEDE_WINDOW_MS), still created / initiated, with no
 * payment on them; the Moyasar intent is cancelled FIRST and the order closed
 * ('cancelled') only when it had no intent or Moyasar confirmed the cancel —
 * a fulfilled intent keeps its order open for the callback / webhook / sweep.
 * A payment that names a closed order is never granted (fulfillDecision →
 * already_done). Best effort: nothing here throws or changes the activation.
 *
 * Relative imports only (type-only for Supabase / Moyasar), so `node --test` loads it.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { LAWS_OFFER_ITEM_ID } from "../campaigns/lawsOfferStage.ts";
import type { TierRankTable } from "../entitlementGrantRules.ts";
import { PAYABLE_ITEMS, resolveItem, type PayableItem } from "./catalog.ts";
import {
  cancelOrderAfterIntentCancel,
  ordersToSupersede,
  SUPERSEDE_WINDOW_MS,
  type SupersedeCandidateRow,
} from "./checkoutRules.ts";
import { grantedPlanHeld, libraryPurchaseBlockedBy, readFreeLibraryHolds } from "./alreadyEntitled.ts";
import { readHeldPlans } from "./upgradeProration.ts";
import type { MoyasarClient } from "./moyasarClient.ts";

export interface SupersedeAfterActivationDeps {
  admin: SupabaseClient;
  /** null: the gateway is off — an order with an intent cannot be cancelled and stays open. */
  client: Pick<MoyasarClient, "cancelIntent"> | null;
  ranks: TierRankTable;
  now: Date;
  catalog?: Readonly<Record<string, PayableItem>>;
}

/** What the box activated (couponRedeemCore.RedeemOk, structurally). */
export interface ActivatedBody {
  kind: string;
  itemId?: string;
}

const OPEN = ["created", "initiated"];
const LIBRARY_KINDS: ReadonlySet<string> = new Set(["library_days", "bundle", "library_trial"]);

/** Every library pass an order may name (retired ones included), never the laws offer. */
export function libraryPassItemIds(catalog: Readonly<Record<string, PayableItem>> = PAYABLE_ITEMS): string[] {
  return Object.values(catalog)
    .filter((item) => item.kind === "library" && item.id !== LAWS_OFFER_ITEM_ID)
    .map((item) => item.id);
}

/** The items whose open orders the activation closes — what D2 now refuses; [] when nothing (or unreadable). */
export async function itemsHeldAfterActivation(
  deps: SupersedeAfterActivationDeps,
  userId: string,
  body: ActivatedBody,
): Promise<string[]> {
  const catalog = deps.catalog ?? PAYABLE_ITEMS;
  const item = body.kind === "plan" && typeof body.itemId === "string" ? resolveItem(body.itemId, catalog) : undefined;
  if (LIBRARY_KINDS.has(body.kind) || item?.kind === "library") {
    const lib = await readFreeLibraryHolds(deps.admin, userId, deps.now);
    if (!lib.ok || lib.holds.length === 0) return [];
    return libraryPassItemIds(catalog).filter(
      (id) => libraryPurchaseBlockedBy(lib.holds, resolveItem(id, catalog)?.libraryDays ?? Number.NaN) !== null,
    );
  }
  if (item?.kind === "plan" && item.tier) {
    const held = await readHeldPlans(deps.admin, { userId, tier: item.tier, now: deps.now, ranks: deps.ranks });
    if (!held) return [];
    return grantedPlanHeld(held.rows, { id: item.id, tier: item.tier }, deps.ranks, deps.now) ? [item.id] : [];
  }
  return [];
}

/** Close this user's open, unpaid orders of `itemIds` (checkout's supersede rules). */
export async function supersedeOpenOrders(
  deps: SupersedeAfterActivationDeps,
  userId: string,
  itemIds: readonly string[],
): Promise<{ closed: string[]; kept: string[]; error?: string }> {
  const closed: string[] = [];
  const kept: string[] = [];
  if (itemIds.length === 0) return { closed, kept };
  const since = new Date(deps.now.getTime() - SUPERSEDE_WINDOW_MS).toISOString();
  const { data, error } = await deps.admin
    .from("payment_orders")
    .select("id, item_id, status, moyasar_intent_id, moyasar_payment_id")
    .eq("user_id", userId)
    .in("item_id", [...itemIds])
    .in("status", OPEN)
    .is("moyasar_payment_id", null)
    .gt("created_at", since)
    .limit(20);
  if (error) return { closed, kept, error: error.code ?? "read" };

  const wanted = new Set(itemIds);
  const rows = (Array.isArray(data) ? (data as SupersedeCandidateRow[]) : []).filter((r) => r && wanted.has(r.item_id));
  for (const row of rows) {
    for (const target of ordersToSupersede([row], row.item_id)) {
      let cancelled: { ok: boolean } | null = null;
      if (target.intentId && deps.client) {
        try {
          cancelled = await deps.client.cancelIntent(target.intentId);
        } catch {
          cancelled = null;
        }
      }
      if (!cancelOrderAfterIntentCancel(target, cancelled)) {
        kept.push(target.id);
        continue;
      }
      const { error: closeErr } = await deps.admin
        .from("payment_orders")
        .update({ status: "cancelled" })
        .eq("id", target.id)
        .eq("user_id", userId)
        .in("status", OPEN)
        .is("moyasar_payment_id", null);
      if (closeErr) kept.push(target.id);
      else closed.push(target.id);
    }
  }
  return { closed, kept };
}

/** Both steps, best effort: logs, never throws. */
export async function supersedeAfterActivation(
  deps: SupersedeAfterActivationDeps,
  userId: string,
  body: ActivatedBody,
): Promise<void> {
  try {
    const itemIds = await itemsHeldAfterActivation(deps, userId, body);
    const done = await supersedeOpenOrders(deps, userId, itemIds);
    if (done.error) console.warn("[coupons/redeem] reading the open orders to close failed:", done.error);
    if (done.kept.length > 0) console.warn("[coupons/redeem] open orders left for the callback / sweep:", done.kept.join(","));
  } catch (err) {
    console.warn("[coupons/redeem] closing the open orders threw:", err instanceof Error ? err.message : "unknown");
  }
}
