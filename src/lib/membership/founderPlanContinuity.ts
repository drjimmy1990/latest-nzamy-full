/**
 * founderPlanContinuity.ts — release 30 track A (owner v9, 16 Dec 2026, file
 * 10 §2 «شرط الاستمرارية»): the client / company founder status lives as long
 * as the yearly plan is renewed inside the grace. The rule itself is
 * founder_sync_continuity (20270119_10); this is its one caller.
 *
 * Called after a plan grant and after a plan refund (best-effort: the daily
 * job repairs a missed call), and by the daily job for everyone. Never throws.
 *
 * Relative imports only: grantPurchase.ts and refundCore.ts load it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

/** `missing`: 20270119_10 is not on the database yet. */
export type FounderSyncResult = { ok: true; checked: number; moved: number; lapsed: number } | { ok: false; missing: boolean };

const MISSING = new Set(["42883", "PGRST202"]);
const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export async function syncFounderContinuity(admin: SupabaseClient, userId: string | null): Promise<FounderSyncResult> {
  try {
    const { data, error } = await admin.rpc("founder_sync_continuity", { p_user: userId });
    if (error) {
      const missing = MISSING.has(error.code ?? "");
      if (!missing) console.error("[founder-plans] founder_sync_continuity failed:", error.code, error.message);
      return { ok: false, missing };
    }
    const r = (data ?? {}) as { checked?: unknown; moved?: unknown; lapsed?: unknown };
    return { ok: true, checked: n(r.checked), moved: n(r.moved), lapsed: Array.isArray(r.lapsed) ? r.lapsed.length : 0 };
  } catch (err) {
    console.error("[founder-plans] founder_sync_continuity threw:", err instanceof Error ? err.message : err);
    return { ok: false, missing: false };
  }
}
