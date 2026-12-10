/**
 * _intakeLinks.ts — where the shared intake screens may send an account
 * (profile audit 2026-12-10, D-11).
 *
 * /dashboard/client/services, /requests and /consultation are open to
 * individual, corporate and micro accounts (routeAccess.ts
 * CLIENT_INTAKE_PREFIXES); the rest of /dashboard/client is individual-only,
 * so a link from these screens to «لوحة التحكم» or «مستنداتي» bounced a
 * company. The wallet is shared with micro the same way.
 *
 * Pure and free of "@/" imports so `node --test` can load it.
 */

/**
 * «لوحة التحكم» for any account: GET /dashboard (src/app/dashboard/route.ts)
 * sends each account to its own home, and needs no account type here — so a
 * link drawn before the session has loaded is right too.
 */
export const DASHBOARD_HOME_HREF = "/dashboard";

/**
 * The page an account uploads its own files on, with that page's name — or
 * null when the account has none open (micro: its documents page is still
 * «قريباً»), in which case the screen names no page at all.
 */
export function intakeDocumentsLink(userType: string | null | undefined): { href: string; labelAr: string } | null {
  if (userType === "individual" || userType === "admin") return { href: "/dashboard/client/documents", labelAr: "مستنداتي" };
  if (userType === "corporate") return { href: "/dashboard/business/documents", labelAr: "خزنة وثائق الشركة" };
  return null;
}
