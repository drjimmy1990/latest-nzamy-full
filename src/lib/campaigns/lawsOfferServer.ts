import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceClient } from "@/lib/supabase/server";
import { getMoyasarConfig } from "@/lib/access-control";
import { publicVatAnswer, readVatRegistered } from "@/lib/payments/vatStatus";
import { vatPercentFor } from "@/lib/payments/catalog";
import {
  LAWS_OFFER_STAGE_SETTING_KEYS,
  lawsOfferStageFromSetting,
  lawsOfferStageSettingsFromRows,
  type LawsOfferStageInfo,
} from "@/lib/campaigns/lawsOfferStage";
import {
  LAWS_OFFER_PAID_CHECK_RPC,
  lawsOfferGateAsksPhoto,
  lawsOfferGateWithLicencePhoto,
  parseLawsOfferGate,
  type LawsOfferGate,
} from "@/lib/campaigns/lawsOfferCheckout";
import { readLicencePhotoOnFile } from "@/lib/lawyerSignup/licencePhoto";

/**
 * Server reads of the /laws-offer stages (batch l28, Track O).
 *
 * readLawsOfferSetting — platform_settings.laws_offer_stage1_starts_at, the
 *   raw jsonb value (undefined when absent). A failed read is logged once and
 *   answers undefined: the surfaces then show `legacy` (what they show
 *   today); checkout never relies on it (it asks laws_offer_paid_check).
 *   l30 (owner package v3, 11 Dec 2026): with the paid150 and paid300 starts
 *   (laws_offer_stage2_starts_at / laws_offer_stage3_starts_at), in ONE
 *   query — the three raw values (LawsOfferStageSettings), which
 *   lawsOfferStageFromSetting reads; a failed read is still undefined.
 * readLawsOfferStage — the stage on `now` from that value.
 * readLawsOfferGate — checkout's gates (laws_offer_paid_check, service role):
 *   the parsed answer, or null on an RPC error / an unexpected answer (→ 503).
 *   Merge review I-3: a «pending» licence with no photo on file reads as
 *   "none" (lawsOfferGateWithLicencePhoto), so all three callers ask for the
 *   photo with the verify link instead of «قيد المراجعة».
 * readLawsOfferVatPercent — the VAT the paid stages show (15 once the VAT
 *   number is saved — always in live mode — else 0; an unreadable state shows
 *   15, never a lower price than checkout may charge). The stage API and the
 *   /laws-offer page share it.
 */
let settingFailureLogged = false;

export async function readLawsOfferSetting(admin?: SupabaseClient): Promise<unknown> {
  try {
    const db = admin ?? (await createServiceClient());
    const { data, error } = await db
      .from("platform_settings")
      .select("key, value")
      .in("key", [...LAWS_OFFER_STAGE_SETTING_KEYS]);
    if (error) {
      if (!settingFailureLogged) {
        settingFailureLogged = true;
        console.error("[laws-offer stage] reading the stage dates failed:", error.code, error.message);
      }
      return undefined;
    }
    return lawsOfferStageSettingsFromRows(data);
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

export async function readLawsOfferVatPercent(admin?: SupabaseClient): Promise<number> {
  let read: boolean | null = null;
  try {
    read = await readVatRegistered(admin ?? (await createServiceClient()));
  } catch {
    read = null;
  }
  let mode: "test" | "live" | null = null;
  if (read !== true) {
    try {
      const cfg = await getMoyasarConfig();
      mode = cfg.enabled ? cfg.mode : null;
    } catch {
      mode = null;
    }
  }
  const vat = publicVatAnswer(read, mode);
  // null (unknown) → 15: the page never shows less than checkout may charge
  return vatPercentFor(vat !== false);
}

export async function readLawsOfferGate(admin: SupabaseClient, userId: string): Promise<LawsOfferGate | null> {
  const { data, error } = await admin.rpc(LAWS_OFFER_PAID_CHECK_RPC, { p_user: userId });
  if (error) {
    console.error("[payments/checkout] laws_offer_paid_check failed:", error.code);
    return null;
  }
  const gate = parseLawsOfferGate(data);
  if (!gate) return null;
  if (!lawsOfferGateAsksPhoto(gate)) return gate;
  return lawsOfferGateWithLicencePhoto(gate, await readLicencePhotoOnFile(admin, userId).catch(() => null));
}
