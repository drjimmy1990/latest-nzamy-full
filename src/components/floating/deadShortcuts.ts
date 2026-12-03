/**
 * deadShortcuts.ts — owner item ١٧ (package of 1 Dec 2026) for the floating
 * services menu: «أي شيء زي كدا يتشال».
 *
 * floatingServices.tsx keeps every shortcut and its «قريباً» badge as written
 * (floatingComingSoon.test.ts reads them; a shortcut comes back on its own
 * when its page is built and leaves navigation.deadRoutes.ts). What a visitor
 * or an account is DRAWN goes through withoutDeadShortcuts: no shortcut to a
 * page that is still «قريباً», none badged «قريباً» / «قيد التفعيل», none
 * whose text says «غير متاح», and — while the single-firm beta parks the
 * marketplace (BETA_MONOPOLY_MODE, src/app/marketplace/layout.tsx sends the
 * whole /marketplace tree to /services) — none into /marketplace.
 * The admin's own staff menu is not filtered (getServicesForSession).
 *
 * Pure (relative `.ts` imports) so node --test can run it.
 */
import { isDeadRow } from "../../constants/navigation.deadRoutes.ts";
import { routeOf } from "../../constants/betaGatedRoutes.ts";

/** The fields of a shortcut the filter reads (ServiceItem in floatingServices.tsx). */
export interface ShortcutRow {
  href?: string;
  badge?: string;
  label: string;
  sub?: string;
}

/** The floating menu's category → the account type its pages are drawn for (null for a visitor). */
export function shortcutUserType(category: string | null | undefined, signedIn: boolean): string | null {
  if (!signedIn || !category || category === "guest") return null;
  return category === "business" ? "corporate" : category;
}

/** /marketplace and everything under it: redirected to /services while the beta parks the market. */
export function isBetaParkedHref(href: string | null | undefined): boolean {
  if (!href || !href.startsWith("/")) return false;
  const path = routeOf(href);
  return path === "/marketplace" || path.startsWith("/marketplace/");
}

/** A shortcut that must not be drawn for `userType` (null = a visitor). */
export function isDeadShortcut(row: ShortcutRow, userType: string | null, betaMonopoly: boolean): boolean {
  return isDeadRow(row, userType) || (betaMonopoly && isBetaParkedHref(row.href));
}

/** The menu as drawn: dead shortcuts out. Returns the same array when nothing goes. */
export function withoutDeadShortcuts<T extends ShortcutRow>(items: T[], userType: string | null, betaMonopoly: boolean): T[] {
  const kept = items.filter((item) => !isDeadShortcut(item, userType, betaMonopoly));
  return kept.length === items.length ? items : kept;
}
