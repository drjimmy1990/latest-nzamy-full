/**
 * sessionMenuAccess.ts — which rows the SESSION may be drawn (profile review
 * 2026-12-10, items G-01, G-11 and B-12).
 *
 * A menu is built for an account TYPE (navigation.sidebars.ts): a firm member
 * is drawn the firm menu, a company member the company menu on the shared
 * intake. Every page is opened by the session, though:
 *   - the edge table (routeAccess.ts) reads the session's own
 *     profiles.user_type, and an ACTIVE membership opens its entity's
 *     dashboard only (entityMembership.ts — the proxy's rule);
 *   - the lawyer-only tools and tabs are for lawyer, firm and admin sessions
 *     (lawyerOnlyTools.ts);
 *   - the firm and company pages read the member's role (EntityRouteGuard →
 *     entityRouteAccess.ts): no firm role known refuses every firm page, no
 *     company role known is read as employee;
 *   - the settings entity tab (/settings?tab=entity, «بيانات المكتب») is the
 *     firm account's own: a member keeps his own type, with no such tab (G-09).
 * The rule in force: a menu row, a search result or a shortcut is drawn only
 * when the session may open its page. The admin is answered first, as the
 * proxy and the guards answer him.
 *
 * menuEntityRoles gives the menu builder the guards' own default when the
 * role could not be read, never the owner's or the managing partner's.
 *
 * Pure (relative `.ts` imports) so node --test can run it.
 */
import { isRouteAllowedFor } from "../auth/routeAccess.ts";
import { entityMembershipKindForPath } from "../auth/entityMembership.ts";
import { canSeeLawyerTools, isLawyerOnlyAiHref } from "../ai/lawyerOnlyTools.ts";
import { getBusinessRouteDecision, getFirmRouteDecision } from "../../constants/entityRouteAccess.ts";
import { withoutItems } from "../../constants/navigation.comingSoon.ts";
import type { SidebarGroup } from "../../constants/navigation.types.ts";
import type { AffiliationRole, BusinessRole } from "../../hooks/useUser.ts";

export interface SessionAccess {
  /** The session's own profiles.user_type (useUser().userType) — never the menu's type. */
  userType: string | null | undefined;
  /** An ACTIVE firm membership. */
  firmMember?: boolean;
  /** An ACTIVE company membership. */
  businessMember?: boolean;
  /** The firm role as EntityRouteGuard reads it; null = unknown. */
  firmRole?: AffiliationRole | null;
  /** The company role; null = unknown (the guard reads it as employee). */
  businessRole?: BusinessRole | null;
}

/** The session fields sessionAccessOf reads (a subset of useUser()). */
export interface SessionUserLike {
  userType?: string | null;
  affiliation?: { entityType?: string | null; role?: string | null } | null;
  businessRole?: string | null;
  firmMembership?: unknown;
  businessMembership?: unknown;
}

/** The session's access, with the firm role read exactly as EntityRouteGuard reads it. */
export function sessionAccessOf(user: SessionUserLike): SessionAccess {
  const firmRole = user.affiliation?.entityType === "firm" ? (user.affiliation.role ?? null) : null;
  return {
    userType: user.userType ?? null,
    firmMember: !!user.firmMembership || firmRole !== null,
    businessMember: !!user.businessMembership || !!user.businessRole,
    firmRole: firmRole as AffiliationRole | null,
    businessRole: (user.businessRole ?? null) as BusinessRole | null,
  };
}

/** The path part of an href: no query, no hash, no trailing slash. */
function pathOf(href: string): string {
  const path = href.split(/[?#]/)[0] || "/";
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

function isUnder(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

/** /settings?tab=entity — the settings entity tab («بيانات المكتب» in the firm menu). */
function isEntitySettingsHref(href: string): boolean {
  const [beforeHash] = href.split("#");
  const cut = beforeHash.indexOf("?");
  if (cut === -1 || pathOf(href) !== "/settings") return false;
  return new URLSearchParams(beforeHash.slice(cut + 1)).get("tab") === "entity";
}

/** May this session open `href`? External and anchor links: yes. */
export function sessionMayOpen(href: string | null | undefined, session: SessionAccess): boolean {
  if (!href || !href.startsWith("/")) return true;
  if (session.userType === "admin") return true;
  const path = pathOf(href);
  if (!isRouteAllowedFor(path, session.userType ?? null)) {
    const kind = entityMembershipKindForPath(path);
    const admitted = (kind === "firm" && !!session.firmMember) || (kind === "business" && !!session.businessMember);
    if (!admitted) return false;
  }
  if (isLawyerOnlyAiHref(href) && !canSeeLawyerTools(session.userType)) return false;
  // G-09: the settings entity tab is the session's OWN entity's. In the firm
  // menu that is the firm's data for the firm account alone; a member keeps
  // his own account type, whose settings have no such tab.
  if (isEntitySettingsHref(href) && session.userType !== "firm") return false;
  if (isUnder(path, "/dashboard/firm")) return getFirmRouteDecision(path, session.firmRole ?? null).allowed;
  if (isUnder(path, "/dashboard/business")) return getBusinessRouteDecision(path, session.businessRole ?? null).allowed;
  return true;
}

/** The menu as drawn for this session: rows (and children) it may not open go; a group this empties goes. */
export function withSessionMenuRules(groups: SidebarGroup[], session: SessionAccess): SidebarGroup[] {
  if (session.userType === "admin") return groups;
  return withoutItems(groups, (item) => !item.external && !sessionMayOpen(item.href, session));
}

/** Shortcuts (cards with an optional link) as drawn for this session. Returns the same array when nothing goes. */
export function withSessionShortcuts<T extends { href?: string }>(items: T[], session: SessionAccess): T[] {
  const kept = items.filter((item) => sessionMayOpen(item.href, session));
  return kept.length === items.length ? items : kept;
}

/**
 * The company and firm roles to build the menu with. A role that could not be
 * read takes the least-privileged view the guards and the firm layout use —
 * employee for a company, trainee for a firm (whose firm pages the guard then
 * refuses: withSessionMenuRules drops them). The admin's own values pass
 * through: he passes every guard, and his views stay as they were.
 */
export function menuEntityRoles(
  sessionUserType: string | null | undefined,
  businessRole: BusinessRole | string | null | undefined,
  firmRole: AffiliationRole | string | null | undefined,
): { businessRole: BusinessRole | undefined; firmRole: AffiliationRole | undefined } {
  if (sessionUserType === "admin") {
    return { businessRole: (businessRole ?? undefined) as BusinessRole | undefined, firmRole: (firmRole ?? undefined) as AffiliationRole | undefined };
  }
  return {
    businessRole: (businessRole ?? "employee") as BusinessRole,
    firmRole: (firmRole ?? "trainee") as AffiliationRole,
  };
}
