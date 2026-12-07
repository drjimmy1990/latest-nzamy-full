/**
 * The /ai pages whose tool is for lawyers and law firms only (owner ٤١٧, answer
 * of 8 Nov 2026, and the controller ruling that applies it): which page runs
 * which tool, and who may see a link to it.
 *
 * Pure data and string matching, no imports: the edge (src/proxy.ts via
 * src/lib/auth/routeAccess.ts), the /ai layout, the sidebars and the dashboards
 * all read it. toolRoles.test.ts pins every tool named here to
 * LAWYER_FIRM_ROLES in src/lib/ai/tools.ts, so the two cannot drift apart.
 *
 * Deliberately NOT listed, because the page serves other accounts something
 * else and splits by the tool's roles itself:
 *   /ai/draft   — a client gets the team order (the drafter's AI path follows
 *                 toolRoleRefusal on legal-drafter); its review tab is
 *                 LAWYER_ONLY_AI_TABS below (l28 item F);
 *   /ai/analyze — a client gets the gated analyzer; the case brief («إحاطة
 *                 القضية وطلبات الموكل») is drawn for lawyer, firm and admin only;
 *   (/ai/communicate, /ai/analyze-strength and /ai/contract-negotiator are
 *   gone: l28 items B, C and D moved them into /ai/legal-opinion,
 *   /ai/wargaming and the review of /ai/contracts, whose lawyer-and-firm rule
 *   they shared.)
 *   /ai/assistant — l28 item A (owner ٩): «المستشار القانوني الذكي» runs the
 *                 quick question for every account; its chat mode (the
 *                 `assistant` tool) is gated in the page (canRunAdvisorChat).
 */
export const LAWYER_ONLY_AI_PAGES: Readonly<Record<string, string>> = Object.freeze({
  "/ai/contracts": "contracts-pro",
  "/ai/contract-drafter": "contract-drafter",
  "/ai/wargaming": "wargaming",
  "/ai/najiz-optimizer": "najiz-optimizer",
  // l28 item F (owner ٩): /ai/brief-check is a 308 to /ai/draft?tab=review
  // (next.config.ts, which runs before the edge); see LAWYER_ONLY_AI_TABS.
  // Owner ١٢٢ (register 14 #19, batch l12): the legal opinion (both its built
  // types, consultation and letter) is for lawyers and law firms only.
  "/ai/legal-opinion": "legal-opinion-consult",
});

/**
 * l28 item F (owner ٩): a lawyer-only TAB of a page every account opens. /ai/draft
 * serves everyone (a client gets the team order); its «مراجعة وفحص ثغرات مذكرة
 * PDF» tab (?tab=review: the brief-check report and the memo-review order) is the
 * lawyer's and the firm's, as /ai/brief-check was. A link carries the query, so
 * the link filters (the hub, the quick tools, the templates…) read the tab here.
 * The edge sees the path only (routeAccess.ts reads LAWYER_ONLY_AI_PAGES), so the
 * tab gates itself (draft/_BriefReviewTab.tsx) and the order route holds the
 * rule on the server (briefReviewOrderAllowed).
 */
export const LAWYER_ONLY_AI_TABS: Readonly<Record<string, { tab: string; tool: string }>> = Object.freeze({
  "/ai/draft": Object.freeze({ tab: "review", tool: "brief-check" }),
});

/** The account types that see these pages: the tools' roles plus the admin, who passes every tool. */
export const LAWYER_TOOL_VIEWER_TYPES = ["lawyer", "firm", "admin"] as const;

/** The path part of an href: no query, no hash, no trailing slash. */
function pathOf(href: string): string {
  const path = href.split(/[?#]/)[0] || "/";
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

/** The ?tab= of an href, or null. */
function tabOf(href: string): string | null {
  const query = href.split("#", 1)[0].split("?")[1];
  return query ? new URLSearchParams(query).get("tab") : null;
}

/**
 * The lawyer-only tool behind this page or link (its subpages included), or null.
 * Segment-aware: /ai/contracts-x is not /ai/contracts. A page's own rule ignores
 * the query; a tab's rule (LAWYER_ONLY_AI_TABS) reads ?tab=.
 */
export function lawyerOnlyAiTool(href: string): string | null {
  const path = pathOf(href);
  for (const [page, tool] of Object.entries(LAWYER_ONLY_AI_PAGES)) {
    if (path === page || path.startsWith(`${page}/`)) return tool;
  }
  const tab = Object.prototype.hasOwnProperty.call(LAWYER_ONLY_AI_TABS, path) ? LAWYER_ONLY_AI_TABS[path] : null;
  if (tab && tabOf(href) === tab.tab) return tab.tool;
  return null;
}

export function isLawyerOnlyAiHref(href: string): boolean {
  return lawyerOnlyAiTool(href) !== null;
}

/** May this account type see a lawyer-only tool's link or page? Lawyer, firm and admin. */
export function canSeeLawyerTools(userType: string | null | undefined): boolean {
  return (LAWYER_TOOL_VIEWER_TYPES as readonly string[]).includes(userType ?? "");
}
