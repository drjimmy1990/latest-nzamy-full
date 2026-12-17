/**
 * founderPlanSale.ts — the one server read of founder_plan_seats()
 * (20270119_10): the seats and the sale state of the client and the company
 * founder campaigns, on the database's clock. Checkout (step 2f), the
 * /checkout page, the landing pages' API and the admin screen all ask here.
 *
 *   {ok: true, seats}            — one entry per campaign (founderPlanSeatsFromRpc);
 *   {ok: false, missing: true}   — the SQL has not run: the sale is not open yet;
 *   {ok: false, missing: false}  — could not tell (logged). Never a guess.
 *
 * Type-only Supabase import, so `node --test` loads it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingPaymentsObject } from "../payments/fulfillDecision.ts";
import { founderPlanSeatsFromRpc, type FounderPlanCampaignId, type FounderPlanSeats } from "./founderCampaigns.ts";

export type FounderPlanSeatsRead =
  | { ok: true; seats: Record<FounderPlanCampaignId, FounderPlanSeats> }
  | { ok: false; missing: boolean };

export async function readFounderPlanSeats(admin: SupabaseClient): Promise<FounderPlanSeatsRead> {
  try {
    const { data, error } = await admin.rpc("founder_plan_seats");
    if (error) {
      if (isMissingPaymentsObject(error.code)) return { ok: false, missing: true };
      console.error("[founder-plans] reading the seats failed:", error.code);
      return { ok: false, missing: false };
    }
    return { ok: true, seats: founderPlanSeatsFromRpc(data) };
  } catch (err) {
    console.error("[founder-plans] reading the seats threw:", err instanceof Error ? err.message : "unknown");
    return { ok: false, missing: false };
  }
}

/** May a checkout go on? «full» may: only the reservation knows whether the last hold is the buyer's own. */
export function founderPlanCheckoutOpen(state: FounderPlanSeats["state"]): boolean {
  return state === "open" || state === "full";
}
