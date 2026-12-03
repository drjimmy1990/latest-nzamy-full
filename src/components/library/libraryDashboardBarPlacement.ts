/**
 * Where «مكتبتي / العودة إلى لوحة التحكم» (LibraryDashboardBar) sits — owner
 * package 1–2 Dec, item ١٩.١: the bar was drawn at the top of the page, under
 * the site's fixed navbar (Navbar.tsx: `fixed top-0 z-50`), so «مكتبتي» could
 * not be clicked.
 *
 * Every /laws page that shows the navbar already keeps the navbar's room at
 * its top (pt-32, 128px). The bar is laid INTO that room, right under the
 * navbar ("overlay": no height of its own in the flow), so no page gets a
 * second gap. A page without the navbar (NO_NAVBAR_PATHS) keeps the bar in
 * the flow at the top, as before.
 *
 * The numbers: the navbar ends at 82px (pt-4 16px + its card: py-3 24px, a
 * 40px row, 2px of border), plus the phone's safe area. The bar starts 2px
 * below it and is 28px high, so it ends at 112px — inside the 128px every
 * navbar page keeps (laws-dashboard-bar.test.ts checks those pages).
 *
 * Pure: `node --test` loads it directly.
 */

/** /laws pages that render no <Navbar />: the bar stays in the flow there. */
export const NO_NAVBAR_PATHS: readonly string[] = ["/laws/subscribe"];

/** The bar's top under the navbar, in rem (84px). */
export const DASHBOARD_BAR_TOP_REM = 5.25;
/** The bar's height in px (Tailwind h-7). */
export const DASHBOARD_BAR_HEIGHT_PX = 28;
/** The room the navbar pages keep at their top (Tailwind pt-32), in px. */
export const NAVBAR_PAGE_TOP_PX = 128;

export type DashboardBarPlacement = "overlay" | "inline";

export function dashboardBarPlacement(pathname: string | null | undefined): DashboardBarPlacement {
  const p = String(pathname ?? "").replace(/\/+$/, "") || "/";
  return NO_NAVBAR_PATHS.some((x) => p === x || p.startsWith(`${x}/`)) ? "inline" : "overlay";
}

/** The overlay's CSS top: under the navbar, which is itself pushed down by the safe area. */
export const DASHBOARD_BAR_TOP_CSS = `calc(${DASHBOARD_BAR_TOP_REM}rem + env(safe-area-inset-top, 0px))`;
