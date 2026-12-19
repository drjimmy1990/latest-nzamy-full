/**
 * annualTopupAdmin.ts — release 32 track B (owner v10, 19 Dec 2026): the lines
 * of the admin's «yearly discount on point packs» form (PaymentRulesCard) and
 * the map it saves (annualTopupDiscount.ts). The route validates it again.
 *
 * A plan the stored map does not name shows empty fields and stays out of the
 * saved map until a number is typed: SQL 20270121_20 adds the owner's percents
 * only for a plan the map does not name, so a zero written here by a save of
 * another line would switch them off.
 *
 * Pure: `node --test` and the browser load it.
 */
import { bookEntry } from "../pricing/priceBook.ts";
import { FIRM_PLAN_SEATS } from "../pricing/firmSeats.ts";
import { toArabicDigits } from "../services/arabicCount.ts";
import { annualTopupPct, MAX_ANNUAL_TOPUP_DISCOUNT_PCT, OWNER_V10_TOPUP_DISCOUNT, type AnnualTopupDiscountMap } from "./annualTopupDiscount.ts";

export interface AnnualAdminRow {
  readonly planId: string;
  readonly nameAr: string;
  /** The packs this plan's holder may buy. */
  readonly packs: readonly string[];
}
/** plan id → pack id → what is typed. */
export type AnnualAdminFields = Readonly<Record<string, Readonly<Record<string, string>>>>;

const INDIVIDUAL_PACKS: readonly string[] = Object.freeze(["topup-100", "topup-250"]);
const PRO_PACKS: readonly string[] = Object.freeze(Object.keys(OWNER_V10_TOPUP_DISCOUNT["lawyer-pro"]));
/** The two firm plans by their size: their names alone look alike. */
const SIZE_AR: Readonly<Record<string, string>> = Object.freeze({
  "firm-basic": ` (${toArabicDigits(FIRM_PLAN_SEATS["firm-basic"])} مستخدمين)`,
  "firm-enterprise": ` (${toArabicDigits(FIRM_PLAN_SEATS["firm-enterprise"])} مستخدماً)`,
});

/** One line per plan: the smart plan, the owner's six, then any other plan the stored map names. */
export function annualAdminRows(stored: AnnualTopupDiscountMap): AnnualAdminRow[] {
  const ids = [...new Set(["ind-ai", ...Object.keys(OWNER_V10_TOPUP_DISCOUNT), ...Object.keys(stored)])];
  return ids.map((planId) => ({
    planId,
    nameAr: `${bookEntry(planId)?.labelAr ?? planId}${SIZE_AR[planId] ?? ""}`,
    packs: bookEntry(planId)?.buyers.includes("individual") && planId !== "lib-annual" ? INDIVIDUAL_PACKS : PRO_PACKS,
  }));
}

/** What the form shows for the stored map. */
export function annualAdminFields(stored: AnnualTopupDiscountMap): AnnualAdminFields {
  return Object.fromEntries(annualAdminRows(stored).map(({ planId, packs }) => [
    planId,
    Object.fromEntries(packs.map((id) => [id, Object.hasOwn(stored, planId) ? String(annualTopupPct(stored, planId, id)) : ""])),
  ]));
}

/** The map to save; null when a field is not a whole percent from 0 to the maximum. */
export function annualAdminMap(stored: AnnualTopupDiscountMap, fields: AnnualAdminFields): AnnualTopupDiscountMap | null {
  const next: Record<string, Record<string, number>> = {};
  for (const { planId, packs } of annualAdminRows(stored)) {
    const typed = packs.map((id) => (fields[planId]?.[id] ?? "").trim());
    if (!Object.hasOwn(stored, planId) && typed.every((v) => v === "")) continue;
    const line: Record<string, number> = { ...stored[planId] };
    for (const [i, id] of packs.entries()) {
      const pct = typed[i] === "" ? 0 : /^\d+$/.test(typed[i]) ? Number(typed[i]) : NaN;
      if (!(pct <= MAX_ANNUAL_TOPUP_DISCOUNT_PCT)) return null;
      line[id] = pct;
    }
    next[planId] = line;
  }
  return next;
}
