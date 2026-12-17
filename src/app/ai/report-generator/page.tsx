/**
 * /ai/report-generator — «مولّد التقارير», withdrawn (owner v9, 16 Dec 2026,
 * OWN16-17 / OWN16-24): it printed one fixed report after a timer.
 * No menu links it. src/proxy.ts sends the address to /ai with a temporary
 * redirect (DEAD_PAGE_REDIRECTS, navigation.deadRoutes.ts) before this page is
 * reached; this is only the fallback. The old screen is in git history.
 */
import { redirect } from "next/navigation";

export default function WithdrawnReportGenerator() {
  redirect("/ai");
}
