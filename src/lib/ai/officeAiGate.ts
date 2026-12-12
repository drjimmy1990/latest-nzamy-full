/**
 * officeAiGate.ts — the user's decision of 2026-12-13, reversing owner ق٢٦-٥
 * («free: the market, the wallet, the AI tools (points + licence)») for the AI
 * tools: an office (user_type `firm`) with no paid office plan — «مكتب
 * المحاماة» (firm-basic) or «شركة المحاماة» (firm-enterprise) — keeps only the
 * tools its free plan lists. Every other professional tool is refused by the
 * run path (runCore StartRunDeps.officeLocked) and tool-status says why.
 *
 *   FREE_OFFICE_AI_TOOL_IDS  the quick answer and the assistant (the two tools
 *                            of «المستشار القانوني الذكي», the free plan's
 *                            ai:consult / ai:quick-answer) and the library
 *                            assistant (the library's own grant + points);
 *   toolNeedsOfficePlan      true for an office account and any other tool —
 *                            never for a lawyer (a firm's member runs under
 *                            his own lawyer rules), the admin or a client;
 *   readOfficeAiGate         the database's own answer: office_features_locked
 *                            (20261206_70, the function the office writes, the
 *                            storage quota and the caps read), with the
 *                            service client for the id the route verified.
 *                            true → "locked"; a missing function → allowed, as
 *                            the office write gate; any other doubt →
 *                            "unavailable" (the caller refuses: fail closed).
 *
 * Pure but for the handed-in client; relative imports so `node --test` loads it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { officeGateDecision, type OfficeGateDecision } from "../auth/officePlan.ts";

export const FREE_OFFICE_AI_TOOL_IDS: readonly string[] = Object.freeze(["quick-answer", "assistant", "library-assistant"]);

export function toolNeedsOfficePlan(toolId: string, userType: string | null | undefined): boolean {
  return userType === "firm" && !FREE_OFFICE_AI_TOOL_IDS.includes(toolId);
}

export async function readOfficeAiGate(admin: Pick<SupabaseClient, "rpc">, userId: string): Promise<OfficeGateDecision> {
  try {
    return officeGateDecision(await admin.rpc("office_features_locked", { p_user: userId }));
  } catch (err) {
    console.error("[officeAiGate] read threw:", err instanceof Error ? err.name : "error");
    return "unavailable";
  }
}
