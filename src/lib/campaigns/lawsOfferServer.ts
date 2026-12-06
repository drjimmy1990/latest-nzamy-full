import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceClient } from "@/lib/supabase/server";
import { LAWS_OFFER_STAGE1_SETTING_KEY, lawsOfferStageFromSetting, type LawsOfferStageInfo } from "@/lib/campaigns/lawsOfferStage";
import { LAWS_OFFER_PAID_CHECK_RPC, parseLawsOfferGate, type LawsOfferGate } from "@/lib/campaigns/lawsOfferCheckout";

/**
 * Server reads of the /laws-offer stages (batch l28, Track O).
 *
 * readLawsOfferSetting — platform_settings.laws_offer_stage1_starts_at, the
 *   raw jsonb value (undefined when absent). A failed read is logged once and
 *   answers undefined: the surfaces then show `legacy` (what they show
 *   today); checkout never relies on it (it asks laws_offer_paid_check).
 * readLawsOfferStage — the stage on `now` from that value.
 * readLawsOfferGate — checkout's gates (laws_offer_paid_check, service role):
 *   the parsed answer, or null on an RPC error / an unexpected answer (→ 503).
 */
let settingFailureLogged = false;

export async function readLawsOfferSetting(admin?: SupabaseClient): Promise<unknown> {
  try {
    const db = admin ?? (await createServiceClient());
    const { data, error } = await db
      .from("platform_settings")
      .select("value")
      .eq("key", LAWS_OFFER_STAGE1_SETTING_KEY)
      .maybeSingle();
    if (error) {
      if (!settingFailureLogged) {
        settingFailureLogged = true;
        console.error("[laws-offer stage] reading the stage-1 start failed:", error.code, error.message);
      }
      return undefined;
    }
    return (data as { value?: unknown } | null)?.value;
  } catch (err) {
    if (!settingFailureLogged) {
      settingFailureLogged = true;
      console.error("[laws-offer stage] unexpected error:", err instanceof Error ? err.message : "unknown");
    }
    return undefined;
  }
}

export async function readLawsOfferStage(now: Date, admin?: SupabaseClient): Promise<LawsOfferStageInfo> {
  return lawsOfferStageFromSetting(await readLawsOfferSetting(admin), now);
}

export async function readLawsOfferGate(admin: SupabaseClient, userId: string): Promise<LawsOfferGate | null> {
  const { data, error } = await admin.rpc(LAWS_OFFER_PAID_CHECK_RPC, { p_user: userId });
  if (error) {
    console.error("[payments/checkout] laws_offer_paid_check failed:", error.code);
    return null;
  }
  return parseLawsOfferGate(data);
}
