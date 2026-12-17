"use client";

import { useEffect, useState } from "react";
import { useUser } from "@/hooks/useUser";
import { isSupabaseMode } from "@/lib/services/api";
import { founderPlanStatusFromApi, NO_FOUNDER_PLAN_STATUS, type FounderPlanStatusReply } from "@/lib/membership/founderPlanStatus";

/**
 * The viewer's client / company founder status (release 30), read once per
 * mount from GET /api/v1/membership/founder/plan. Only the two account types
 * the plans are sold to ask. `loading` until it answers; a failed read is no
 * badge and no discount line — checkout decides the price on the server.
 */
export function useFounderPlanStatus(): FounderPlanStatusReply & { loading: boolean } {
  const { loading, isLoggedIn, userId, userType } = useUser();
  const asks = isSupabaseMode && !loading && isLoggedIn && (userType === "individual" || userType === "corporate");
  const [reply, setReply] = useState<{ userId: string | null | undefined; value: FounderPlanStatusReply } | null>(null);
  useEffect(() => {
    if (!asks) return;
    const controller = new AbortController();
    fetch("/api/v1/membership/founder/plan", { cache: "no-store", signal: controller.signal })
      .then(async (res) => (res.ok ? ((await res.json()) as unknown) : null))
      .catch(() => null)
      .then((body) => { if (!controller.signal.aborted) setReply({ userId, value: founderPlanStatusFromApi(body) }); });
    return () => controller.abort();
  }, [asks, userId]);
  const mine = asks && reply && reply.userId === userId ? reply.value : null;
  return { ...(mine ?? NO_FOUNDER_PLAN_STATUS), loading: loading || (asks && !mine) };
}
