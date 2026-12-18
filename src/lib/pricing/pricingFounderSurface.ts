/**
 * pricingFounderSurface.ts — where /pricing may show the founder campaign
 * (LAWYER30 spec v3.4 §2 item ٢ and its conflict map, owner package of
 * 28 Nov 2026, T-LIB30-07).
 *
 *   - ONE founder surface, only on the «محامون» and «مكاتب المحاماة» tabs:
 *     the dark campaign banner while the founder campaign is live, else the
 *     small /founder link (FounderCampaignLink) — never both, and never on
 *     «أفراد», «شركات», «منشآت صغيرة», «جمعيات», «جهات حكومية» or
 *     «مقدمو الخدمات».
 *   - Owner v9, 16 Dec 2026 (OWN15-06): on «محامون» the gold offers strip
 *     (PricingOfferStrip: the founder lawyer and LAWYER30, above the one
 *     duration switch) is that surface, so the banner and its link stay on
 *     «مكاتب المحاماة» only — the founder offer is never shown twice.
 *   - `?tab=` is read like `?audience=` (the Article 18 refusal links to
 *     /pricing?tab=<role>), and either may name a tab or an account type.
 *
 * Pure: type-only imports plus one relative runtime import, for `node --test`.
 */
import type { AudienceTab } from "../../constants/pricing/pricing.types.ts";
import { USER_TYPE_TO_AUDIENCE } from "./audienceForUserType.ts";

/** The tabs the founder banner shows on (the founder offer is for the advocate lawyer; «محامون» has the gold strip instead). */
export const FOUNDER_SURFACE_AUDIENCES: readonly AudienceTab[] = Object.freeze(["firms"]);

/** Whether the /pricing founder banner (or its fallback link) may render on this tab. */
export function founderSurfaceOnPricing(audience: AudienceTab): boolean {
  return FOUNDER_SURFACE_AUDIENCES.includes(audience);
}

const AUDIENCE_TABS: ReadonlySet<string> = new Set<AudienceTab>([
  "individuals", "companies", "lawyers", "firms", "micro", "ngo", "government", "providers",
]);

/** One URL value → a tab: a tab name as is, an account type through its own family, a consultant → lawyers. */
function tabFromValue(value: string | null | undefined): AudienceTab | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (AUDIENCE_TABS.has(v)) return v as AudienceTab;
  if (v === "consultant") return "lawyers";
  if (!Object.hasOwn(USER_TYPE_TO_AUDIENCE, v)) return null;
  return (USER_TYPE_TO_AUDIENCE as Record<string, AudienceTab | undefined>)[v] ?? null;
}

/** `?audience=` first (the founder campaign links), then `?tab=` (the Article 18 refusal). */
export function pricingAudienceFromParams(audience: string | null | undefined, tab: string | null | undefined): AudienceTab | null {
  return tabFromValue(audience) ?? tabFromValue(tab);
}

/** The /pricing link of an account type's own family (the refusal's button), or plain /pricing. */
export function pricingHrefForAccount(userType: string | null | undefined, practiceKind?: string | null): string {
  const tab = practiceKind === "consultant" ? "lawyers" : tabFromValue(userType);
  return tab ? `/pricing?audience=${tab}` : "/pricing";
}
