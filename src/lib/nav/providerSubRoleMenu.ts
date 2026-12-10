/**
 * providerSubRoleMenu.ts — profile review 2026-12-10, item E-05, the sidebar.
 *
 * provider_profiles.sub_role is NOT NULL with a CHECK (notary, arbitrator,
 * bailiff), so a loaded provider session with no sub-role means the read
 * failed. The generic provider menu is then not this provider's: its drafting
 * rows belong to a specialty he may not have. The provider home already shows
 * only the platform pages and a retry line (app/dashboard/provider/homeLinks.ts,
 * providerSubRoleUnread); the sidebar keeps only the rows every provider has —
 * the home, the notifications and the settings — until a read succeeds.
 *
 * Only the provider's own session drawn the provider menu is touched: an
 * admin's view (no sub-role by design), a session still loading, and every
 * other account type get the menu exactly as built.
 *
 * Pure (relative `.ts` imports) so node --test can run it.
 */
import { withoutItems } from "../../constants/navigation.comingSoon.ts";
import type { SidebarGroup } from "../../constants/navigation.types.ts";

/** The rows a provider whose specialty could not be read keeps. */
export const PROVIDER_UNREAD_MENU_HREFS: ReadonlySet<string> = new Set([
  "/dashboard/provider",
  "/notifications",
  "/settings",
]);

export interface ProviderMenuInput {
  /** The session's own profiles.user_type (useUser().userType). */
  sessionUserType: string | null | undefined;
  /** The menu being drawn (resolveNavUserType). */
  menuUserType: string | null | undefined;
  subRole: string | null | undefined;
  loading: boolean;
}

/** True when the provider's own menu is drawn and his sub-role read failed. */
export function providerMenuSubRoleUnread(input: ProviderMenuInput): boolean {
  return !input.loading && input.sessionUserType === "provider" && input.menuUserType === "provider" && !input.subRole;
}

/** The menu as drawn: on a failed sub-role read, only the rows every provider has. Same array otherwise. */
export function withProviderSubRoleMenu(groups: SidebarGroup[], input: ProviderMenuInput): SidebarGroup[] {
  if (!providerMenuSubRoleUnread(input)) return groups;
  return withoutItems(groups, (item) => !!item.external || !PROVIDER_UNREAD_MENU_HREFS.has(item.href));
}
