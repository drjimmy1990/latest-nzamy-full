"use client";

import { useEffect, useState } from "react";
import { useUser } from "@/hooks/useUser";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseMode } from "@/lib/services/api";
import { memberPlanFromRows, type MemberPlanRead } from "./memberPlans";

let failureLogged = false;
/** A read that has not answered by then counts as failed: the full list shows, never a blank screen. */
const READ_TIMEOUT_MS = 6000;

/**
 * The signed-in account's current plan as the server grants it (release 30,
 * track F; owner v9, 16 Dec 2026, OWN16-12): its own active `subscriptions`
 * rows, read under RLS (users read their own — the same read as
 * useIndividualTopup and readServerTier), decided by memberPlanFromRows.
 *
 * "loading" until the session and the read settle; "none" for a guest or in
 * demo mode; "failed" (logged once) when the read fails or does not answer
 * within READ_TIMEOUT_MS — never «no plan».
 * The read changes nothing; money and access stay with the server.
 */
export function useMemberPlan(): MemberPlanRead {
  const { loading, isLoggedIn, userId } = useUser();
  const [read, setRead] = useState<{ userId: string; value: MemberPlanRead } | null>(null);
  const active = !loading && isLoggedIn && !!userId && isSupabaseMode;

  useEffect(() => {
    if (!active || !userId) return;
    let live = true;
    const timer = window.setTimeout(() => {
      if (live) setRead((prev) => (prev && prev.userId === userId ? prev : { userId, value: { kind: "failed" } }));
    }, READ_TIMEOUT_MS);
    createClient()
      .from("subscriptions")
      .select("plan_id, tier, status, current_period_end, billing_cycle")
      .eq("user_id", userId)
      .eq("status", "active")
      .then(
        ({ data, error }) => {
          if (error && !failureLogged) {
            failureLogged = true;
            console.warn("[pricing] current plan read failed; every plan stays listed:", error.message, error.code);
          }
          // The first answer stays (a late one after the timeout would make cards jump).
          if (live) setRead((prev) => (prev && prev.userId === userId ? prev : { userId, value: memberPlanFromRows({ data, error }, Date.now()) }));
        },
        () => {
          if (live) setRead((prev) => (prev && prev.userId === userId ? prev : { userId, value: { kind: "failed" } }));
        },
      );
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [active, userId]);

  if (loading) return { kind: "loading" };
  if (!active) return { kind: "none" };
  return read && read.userId === userId ? read.value : { kind: "loading" };
}
