/**
 * navigation.deadRoutes.ts — owner item ١٧ (package of 1 Dec 2026): «أي شيء زي
 * كدا يتشال». Nothing a user is shown — the top bar, the sidebar, a dashboard
 * home, the /ai hub, the floating services — may open a page that cannot do
 * anything yet, or carry «قريباً» / «قيد التفعيل» / «غير متاح» / «غير مكتمل».
 *
 * One registry for every surface:
 *   - TERMINAL_TOOL_ROUTES (betaGatedRoutes.ts): /ai pages that end at the beta
 *     gate's card or at «قريباً», with its one exception — /ai/analyze is the
 *     live case brief for lawyer and firm accounts (isLiveForLawyerAndFirm);
 *   - COMING_SOON_PAGE_ROUTES below: every page that renders DashboardComingSoon
 *     (or only the parked-marketplace notice, MyMarketplaceDashboard) in production.
 *     The lawyer's and the firm's market pages are live: the open requests come
 *     first (OpenRequestsList, owner answer ٢٣٨), the parked panel below them.
 *     navigation.deadRoutes.test.ts walks src/app and fails when this list and
 *     the pages drift apart, so a new «قريباً» page cannot be linked silently;
 *   - DEFERRED_PAGE_ROUTES below: the few pages that say «قريباً» without that
 *     component, each with the reason;
 *   - UNFINISHED_PAGE_ROUTES below: pages that open with «هذه الوحدة لم تكتمل
 *     بعد» and save nothing.
 * A page that decides from tool-status (useToolUsable: /ai/assistant's quick
 * mode, l28) is a live tool and is not listed.
 *
 * Pure: relative `.ts` imports only, so node --test and the edge proxy load it.
 */
import { isLiveForLawyerAndFirm, isTerminalToolHref, routeOf } from "./betaGatedRoutes.ts";
import { canSeeLawyerTools } from "../lib/ai/lawyerOnlyTools.ts";
import type { NavItem } from "./navigation.types.ts";

/** Pages that open to the «قريباً» notice in production (pinned against src/app by the test). */
export const COMING_SOON_PAGE_ROUTES: readonly string[] = [
  "/academy",
  "/academy/[slug]",
  "/academy/[slug]/lesson/[id]",
  "/academy/certificates",
  "/academy/my-courses",
  "/ai/compare",
  "/ai/compliance",
  "/ai/corp/advisor",
  "/ai/corp/clm",
  "/ai/corp/compliance",
  "/ai/corp/compliance-monitor",
  "/ai/corp/corpmind",
  "/ai/corp/deal-intel",
  "/ai/corp/hr",
  "/ai/corp/risk-assessment",
  "/ai/direction-support",
  "/ai/global",
  "/ai/legal-translate",
  "/ai/mail-advisor",
  "/ai/share-history",
  "/ai/transcriber",
  "/ai/vault",
  "/dashboard/admin/ai-usage/credits",
  "/dashboard/admin/ai-usage/reports",
  "/dashboard/admin/celebrities",
  "/dashboard/admin/celebrities/referrals",
  "/dashboard/admin/celebrities/upgrade",
  "/dashboard/admin/disputes",
  "/dashboard/admin/payouts",
  "/dashboard/admin/provider-verification/firms",
  "/dashboard/admin/reports",
  "/dashboard/admin/sector-profiles",
  "/dashboard/admin/system",
  "/dashboard/admin/system/backup",
  "/dashboard/admin/users/new",
  "/dashboard/business/consultations",
  "/dashboard/business/departments",
  "/dashboard/business/departments/[id]",
  "/dashboard/business/employee-contracts",
  "/dashboard/business/governance",
  "/dashboard/business/health-check",
  "/dashboard/business/kanban",
  "/dashboard/business/marketplace",
  "/dashboard/business/reports",
  "/dashboard/business/requests",
  "/dashboard/business/reviews",
  "/dashboard/business/reviews/new",
  "/dashboard/business/seconded-counsel",
  "/dashboard/business/team/[id]",
  "/dashboard/business/wallet",
  "/dashboard/client/cases/updates",
  "/dashboard/client/celebrity/code",
  "/dashboard/client/celebrity/referrals",
  "/dashboard/client/celebrity/status",
  // l27 (owner q٦٥): «دليل المحامين قيد التجهيز» while the public directory is closed
  "/dashboard/client/find-lawyer",
  "/dashboard/client/my-group",
  "/dashboard/client/referral",
  "/dashboard/firm/achievements",
  "/dashboard/firm/analytics",
  "/dashboard/firm/archive",
  "/dashboard/firm/branches",
  "/dashboard/firm/branding",
  "/dashboard/firm/cases/assign",
  "/dashboard/firm/client-portal",
  "/dashboard/firm/compliance/kyc",
  "/dashboard/firm/compliance/walls",
  "/dashboard/firm/departments",
  "/dashboard/firm/documents",
  "/dashboard/firm/finance/reports",
  "/dashboard/firm/governance",
  "/dashboard/firm/health-check",
  "/dashboard/firm/of-counsel",
  "/dashboard/firm/referrals",
  "/dashboard/firm/shared-rooms",
  "/dashboard/firm/tasks",
  "/dashboard/firm/team/attendance",
  "/dashboard/firm/team/timesheets",
  "/dashboard/firm/team/trainees",
  "/dashboard/firm/templates",
  "/dashboard/firm/wallet",
  "/dashboard/government/cases",
  "/dashboard/government/compliance",
  "/dashboard/government/contracts",
  "/dashboard/government/external-counsel",
  "/dashboard/government/reports",
  "/dashboard/lawyer/analytics",
  "/dashboard/lawyer/cases/[id]/sharing",
  "/dashboard/lawyer/secondment",
  "/dashboard/micro/cases",
  "/dashboard/micro/documents",
  "/dashboard/micro/requirements",
  "/dashboard/micro/requirements/gosi",
  "/dashboard/micro/requirements/labor",
  "/dashboard/micro/requirements/licenses",
  "/dashboard/micro/requirements/municipality",
  "/dashboard/micro/requirements/zakat",
  "/dashboard/ngo/awqaf",
  "/dashboard/ngo/board",
  "/dashboard/ngo/contracts",
  "/dashboard/ngo/finance",
  "/dashboard/ngo/programs",
  "/dashboard/ngo/reports",
  "/dashboard/provider/arbitration/awards",
  "/dashboard/provider/arbitration/cases",
  "/dashboard/provider/arbitration/drafts",
  "/dashboard/provider/arbitration/files",
  "/dashboard/provider/arbitration/hearings",
  "/dashboard/provider/arbitration/parties",
  "/dashboard/provider/bailiff/requests",
  "/dashboard/provider/calendar",
  "/dashboard/provider/earnings",
  "/dashboard/provider/notary/drafts",
  "/dashboard/provider/notary/requests",
  "/dashboard/provider/profile",
  "/dashboard/provider/requests",
  "/dashboard/provider/reviews",
  "/marketplace/collaborate",
  "/precedents/judgment/[slug]",
];

/** Pages that are «قريباً» without DashboardComingSoon, and why. */
export const DEFERRED_PAGE_ROUTES: Readonly<Record<string, string>> = Object.freeze({
  "/ai/secretary": "the page itself says «مؤجّل بقرار المالك (قريباً)» (owner ١١٥)",
  "/ai/tracker": "it redirects to /ai/corp/corpmind, a «قريباً» page",
  "/ai/micro": "three «قريباً» cases beside one link to the quick question; the proxy sends it to /ai/assistant (item ١٧, l28)",
  "/media": "its heading is «قريباً» — no media item has been published (l24 integration, item ١٧: the navbar linked it with a «جديد» badge)",
  "/lawyers/browse": "its layout shows «دليل المحامين قيد التجهيز» while the public directory is closed (owner q٦٥, l27 — src/lib/lawyers/directoryStatus.ts)",
});

/**
 * Pages that open with «هذه الوحدة لم تكتمل بعد» (UnfinishedModuleNote) and
 * save nothing — the owner's «روابط غير حافظة» (item ١٧, the association's
 * home) — and why. navigation.deadRoutes.test.ts fails when a page renders
 * that note and is in neither this list, COMING_SOON_PAGE_ROUTES nor
 * UNFINISHED_PAGES_KEPT.
 */
export const UNFINISHED_PAGE_ROUTES: Readonly<Record<string, string>> = Object.freeze({
  "/dashboard/firm/secondment/new": "a fixed form with sample lawyers; nothing is posted (the note: «غير متاحة بعد — لا نشر ولا استقبال ولا تعاقد»)",
  "/dashboard/ngo/volunteers": "an empty list: saving a volunteer is not built (the note: «لا يُحفظ المتطوع بعد»)",
  "/dashboard/ngo/volunteers/new": "the registration form only checks the format and saves nothing (the volunteers' note)",
  "/dashboard/ngo/compliance": "the checklist is lost on reload; no assessment is saved (the note: «لا يُحفظ التقييم»)",
});

/**
 * Pages that carry the unfinished-module note but do real work, so menus keep
 * them (a decision, not an oversight).
 *
 * Empty since l26 (owner B6): /dashboard/firm/finance, its only entry, dropped
 * the note — the points card and the time / trust / expense ledger are live.
 */
export const UNFINISHED_PAGES_KEPT: Readonly<Record<string, string>> = Object.freeze({});

/**
 * /marketplace and everything under it: while the single-firm beta parks the
 * market (BETA_MONOPOLY_MODE), src/app/marketplace/layout.tsx sends the whole
 * tree to /services, so a link there is a dead end. The caller passes the
 * switch (this file has no "@/" import).
 */
export function isBetaParkedHref(href: string | null | undefined): boolean {
  if (!href || !href.startsWith("/")) return false;
  const path = routeOf(href);
  return path === "/marketplace" || path.startsWith("/marketplace/");
}

/** The badges of a row that is not built («قريباً») or not switched on («قيد التفعيل»). */
export const UNBUILT_BADGES: readonly string[] = ["قريباً", "قيد التفعيل"];

/** The words that tell a user a thing does not work yet. */
export const DEAD_TEXT_RE = /قريباً|قيد التفعيل|غير متاح|غير مكتمل/;

const routePatterns: readonly RegExp[] = [
  ...COMING_SOON_PAGE_ROUTES,
  ...Object.keys(DEFERRED_PAGE_ROUTES),
  ...Object.keys(UNFINISHED_PAGE_ROUTES),
].map(
  (route) => new RegExp(`^${route.replace(/[.*+?^${}()|\\]/g, "\\$&").replace(/\\?\[[^\]]+\\?\]/g, "[^/]+")}$`),
);

/** True when the page is listed above (exact route or its [param] pattern; no query, no hash). */
export function isComingSoonPage(href: string): boolean {
  const path = routeOf(href);
  return routePatterns.some((re) => re.test(path));
}

/**
 * Does this link open a page that cannot do anything yet for `userType`?
 * `userType` is the account the surface is drawn for: /ai/analyze is dead for
 * a client and live for a lawyer, a firm or the admin. External and anchor links are never dead.
 */
export function isDeadHref(href: string | null | undefined, userType?: string | null): boolean {
  if (!href || !href.startsWith("/")) return false;
  const path = routeOf(href);
  if (isTerminalToolHref(path)) {
    // The case brief on /ai/analyze is drawn for lawyer, firm and admin (analyze/page.tsx).
    return !(canSeeLawyerTools(userType) && isLiveForLawyerAndFirm(path));
  }
  return isComingSoonPage(path);
}

/** A badge that says the row is not built or not on. */
export function isUnbuiltBadge(badge: string | null | undefined): boolean {
  return !!badge && UNBUILT_BADGES.includes(badge.trim());
}

/** Any shown text that says «قريباً» / «قيد التفعيل» / «غير متاح» / «غير مكتمل». */
export function hasDeadText(text: string | null | undefined): boolean {
  return !!text && DEAD_TEXT_RE.test(text);
}

/** A shown row (link, card, shortcut) that must not be drawn. */
export function isDeadRow(
  row: { href?: string | null; badge?: string | null; label?: string | null; sub?: string | null },
  userType?: string | null,
): boolean {
  return isDeadHref(row.href, userType) || isUnbuiltBadge(row.badge) || hasDeadText(row.label) || hasDeadText(row.sub);
}

/**
 * The top bar a user is drawn: dead rows out, recursively; a "#" heading whose
 * children all went is dropped too. Returns the same array when nothing goes.
 */
export function withoutDeadNavItems(items: NavItem[], userType?: string | null): NavItem[] {
  let changed = false;
  const keep = (list: NavItem[]): NavItem[] => {
    const out: NavItem[] = [];
    for (const item of list) {
      if (isDeadRow(item, userType)) {
        changed = true;
        continue;
      }
      if (item.children?.length) {
        const children = keep(item.children);
        if (children.length === 0) {
          changed = true;
          continue;
        }
        out.push(children === item.children ? item : { ...item, children });
        continue;
      }
      out.push(item);
    }
    return out.length === list.length && out.every((x, i) => x === list[i]) ? list : out;
  };
  const result = keep(items);
  return changed ? result : items;
}

// ─── Old addresses (item ١٧): redirect, never 404 ────────────────────────────

/** The legacy «المستشار الذكي» address. */
export const LEGACY_CONSULT_PATH = "/ai/consult";

/**
 * Where /ai/consult sends an account (owner item ١٧). l28 Track M item A
 * (owner ٩): the quick legal question and the advanced assistant are one page,
 * «المستشار القانوني الذكي» at /ai/assistant, so every account and the visitor
 * go there; the page opens the chat for the lawyer, the firm and the admin (l28
 * fix round 1, M7) and the quick question for everyone else
 * (src/app/ai/assistant/_mode.ts). The bare address
 * on purpose: the proxy's temporary redirect sets only the path.
 */
export function legacyConsultTarget(_userType?: string | null): "/ai/assistant" {
  return "/ai/assistant";
}

/**
 * Removed-from-menu pages with one sensible built target for everyone. A
 * temporary redirect (302), not a permanent one: when the page is built the
 * redirect goes and no browser has cached it.
 */
export const DEAD_PAGE_REDIRECTS: Readonly<Record<string, string>> = Object.freeze({
  // l28 (owner ٩): the quick question lives on /ai/assistant (the page's default mode for a business).
  "/ai/micro": "/ai/assistant",
  // Owner v9, 16 Dec 2026 (OWN16-17 / OWN16-24): two fake tools, withdrawn until a real engine exists.
  "/ai/smart-inspector": "/ai",
  "/ai/report-generator": "/ai",
});

/** The proxy's temporary target for a removed address, or null (own keys only). */
export function deadPageRedirectFor(pathname: string): string | null {
  return Object.prototype.hasOwnProperty.call(DEAD_PAGE_REDIRECTS, pathname) ? DEAD_PAGE_REDIRECTS[pathname] : null;
}
