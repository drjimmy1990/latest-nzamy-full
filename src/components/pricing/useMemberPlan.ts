"use client";

import { useEffect, useState } from "react";
import { useUser } from "@/hooks/useUser";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseMode } from "@/lib/services/api";
import {
  bundleOrderToRead,
  heldPlansFromRows,
  memberLibraryFromRows,
  memberPlanFromRows,
  withBundleOrder,
  withPaidPlanOrder,
  type MemberPlanRead,
  type MemberView,
} from "./memberPlans";

const logged = new Set<string>();
/** Each failing read is logged once (its code only); the screen then claims nothing about it. */
function warnOnce(what: string, error: { message?: string; code?: string } | null | undefined): void {
  if (!error || logged.has(what)) return;
  logged.add(what);
  console.warn(`[pricing] ${what} read failed; nothing is claimed from it:`, error.code ?? "unknown");
}

/** A read that has not answered by then counts as failed: the full list shows, never a blank screen. */
const READ_TIMEOUT_MS = 6000;

const view = (plan: MemberPlanRead): MemberView => ({ plan, library: null, held: [] });

/**
 * The signed-in account's «باقتك الحالية» as the server records it (release
 * 30, track F; owner v9, 16 Dec 2026, OWN16-12), read under RLS — each table's
 * own-row policy, the same reads as the billing page and readServerTier:
 *
 *   - its active `subscriptions` rows → the plan (memberPlanFromRows); a row a
 *     firm bundle wrote (firm-basic / firm-enterprise with an order) is named
 *     after that order's item (review M2: payment_orders.item_id, own row); its
 *     status and live flag say the plain plan was paid (owner v10: its bundle
 *     then starts the day it is paid — the server decides it at checkout);
 *   - its `library_access_grants` → a library-only member's line (review L5);
 *   - my_licence_held_orders() → the plans paid and held for the licence
 *     (review L5; 20261208_32, the caller's own orders only).
 *
 * The plan is "loading" until the session and the reads settle; "none" for a
 * guest or in demo mode; "failed" (logged) when the subscriptions or the
 * bundle's order cannot be read, or nothing answers within READ_TIMEOUT_MS —
 * never «no plan». A failed library or held read only drops its line.
 * The reads change nothing; money and access stay with the server.
 */
export function useMemberPlan(): MemberView {
  const { loading, isLoggedIn, userId } = useUser();
  const [read, setRead] = useState<{ userId: string; value: MemberView } | null>(null);
  const active = !loading && isLoggedIn && !!userId && isSupabaseMode;

  useEffect(() => {
    if (!active || !userId) return;
    let live = true;
    // The first answer stays (a late one after the timeout would make cards jump).
    const settle = (value: MemberView) => {
      if (live) setRead((prev) => (prev && prev.userId === userId ? prev : { userId, value }));
    };
    const timer = window.setTimeout(() => settle(view({ kind: "failed" })), READ_TIMEOUT_MS);
    const db = createClient();
    void (async () => {
      try {
        const [subs, grants, held] = await Promise.all([
          db.from("subscriptions").select("plan_id, tier, status, current_period_start, current_period_end, billing_cycle, metadata").eq("user_id", userId).eq("status", "active"),
          db.from("library_access_grants").select("id, plan_ref, source, starts_at, ends_at, revoked_at").eq("user_id", userId),
          db.rpc("my_licence_held_orders"),
        ]);
        warnOnce("current plan", subs.error);
        warnOnce("library grants", grants.error);
        warnOnce("held plans", held.error);
        const now = Date.now();
        let plan = memberPlanFromRows(subs, now);
        const orderId = bundleOrderToRead(plan);
        if (orderId) {
          const order = await db.from("payment_orders").select("item_id, status, live").eq("id", orderId).eq("user_id", userId).maybeSingle();
          warnOnce("bundle order", order.error);
          plan = order.error ? { kind: "failed" } : withPaidPlanOrder(withBundleOrder(plan, (order.data as { item_id?: unknown } | null)?.item_id), order.data);
        }
        const library = memberLibraryFromRows(grants, now);
        settle({ plan, library: library === "failed" ? null : library, held: heldPlansFromRows(held) });
      } catch {
        warnOnce("member plan", { code: "threw" });
        settle(view({ kind: "failed" }));
      }
    })();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [active, userId]);

  if (loading) return view({ kind: "loading" });
  if (!active) return view({ kind: "none" });
  return read && read.userId === userId ? read.value : view({ kind: "loading" });
}
