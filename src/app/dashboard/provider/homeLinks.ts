/**
 * homeLinks.ts — what the service provider's home (/dashboard/provider) links to.
 *
 * Owner item ١٧ (package of 1 Dec 2026, batch l24): «أي شيء زي كدا يتشال». The
 * home used to be the full-page «غير متاحة حالياً» notice in production (its
 * figures were fixed sample data, file 15 row 27, batch l9). It is now a real
 * home built from the provider's own sidebar AFTER that menu's filters — so it
 * can never offer more than the menu does: no «قريباً» row, no page that is
 * still the «قريباً» notice (navigation.deadRoutes.ts), no row of another
 * sector, and nothing in the parked /marketplace tree while the beta switch is
 * on. The home row, the notifications and the settings stay in the menu only.
 * Two built pages every provider may open are added at the end: the quick
 * legal question and the legal library.
 *
 * Pure (relative `.ts` imports) so node --test can run it.
 */
import { getSidebarByUserType } from "../../../constants/navigation.sidebars.ts";
import { isDashboardHomeHref } from "../../../constants/navigation.comingSoon.ts";

export interface ProviderHomeLink {
  label: string;
  href: string;
  /** The menu section the link comes from, or the card's own line. */
  sub: string;
  /** The tool behind it when the home must ask tool-status first. */
  tool?: "quick-answer";
}

/**
 * Profile review E-03: the card line of a drafting row. A provider is outside
 * the AI drafter's roles and the specialist modes have no AI kind, so every
 * /ai/draft row on this home ends in an order the Nezamy team drafts.
 */
export const PROVIDER_DRAFT_ORDER_SUB = "يصوغه فريق نظامي بطلب منك";

/** Menu rows that are not tools: they stay in the menu. */
const MENU_ONLY = new Set(["/notifications", "/settings"]);

/** The two built pages every provider may open (routeAccess allows both). */
export const PROVIDER_HOME_EXTRA: readonly ProviderHomeLink[] = [
  { label: "السؤال القانوني السريع", sub: "سؤال محدد وإجابة مستندة إلى الأنظمة السعودية", href: "/ai/assistant?mode=quick", tool: "quick-answer" },
  { label: "المكتبة القانونية", sub: "الأنظمة واللوائح ومَوادّها والمبادئ القضائية", href: "/laws" },
];

/**
 * Profile review E-05: provider_profiles.sub_role is NOT NULL with a CHECK
 * (notary, arbitrator, bailiff), so a loaded provider session without one means
 * the read failed. The home then draws no specialty cards — the generic menu is
 * not this provider's — and this line with a retry. An admin viewing the home
 * has no sub-role by design and is not «unread».
 */
export function providerSubRoleUnread(
  userType: string | null | undefined,
  subRole: string | null | undefined,
  loading: boolean,
): boolean {
  return !loading && userType === "provider" && !subRole;
}

export const PROVIDER_SUB_ROLE_UNREAD_AR = "تعذّرت قراءة تخصّصك، فلا تظهر أدواته الآن.";

/** The provider's specialty as the home's header says it (sub_role). */
export function providerRoleLabel(subRole: string | null | undefined): string {
  switch (subRole) {
    case "notary": return "موثّق";
    case "arbitrator": return "محكّم";
    case "bailiff": return "مراجع حكومي";
    default: return "مزوّد خدمة";
  }
}

/**
 * The home's links for a provider with this sub_role and these active roles:
 * the filtered sidebar's tool rows, then PROVIDER_HOME_EXTRA (no duplicate href).
 */
export function providerHomeLinks(
  subRole: string | null | undefined,
  activeRoles: readonly string[] = [],
  isDemoBypass = false,
): ProviderHomeLink[] {
  const menu = getSidebarByUserType("provider", "full", subRole ?? undefined, [...activeRoles], undefined, undefined, undefined, isDemoBypass);
  const out: ProviderHomeLink[] = [];
  const seen = new Set<string>();
  for (const group of menu) {
    for (const item of group.items) {
      if (item.external || item.divider || !item.href.startsWith("/")) continue;
      if (isDashboardHomeHref(item.href) || MENU_ONLY.has(item.href) || seen.has(item.href)) continue;
      seen.add(item.href);
      out.push({
        label: item.label,
        href: item.href,
        sub: item.href.startsWith("/ai/draft") ? PROVIDER_DRAFT_ORDER_SUB : group.title ?? "",
      });
    }
  }
  for (const extra of PROVIDER_HOME_EXTRA) {
    if (!seen.has(extra.href)) out.push(extra);
  }
  return out;
}
