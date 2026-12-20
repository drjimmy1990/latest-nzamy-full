import type { Metadata } from "next";
import { PRIVATE_ROBOTS } from "@/lib/publicSeo/privatePages";
import { FOUNDER_NOTES_TITLE_AR } from "@/lib/membership/founderNotes";
import { FounderNotesPanel } from "./FounderNotesPanel";

/**
 * /founder-notes — «قناة ملاحظات المؤسسين» (owner v10, 19 Dec 2026, A 2.16 +
 * 2.27): one page for the client founder and the company founder, reached from
 * the founder badge of both dashboards. Signed-in only (src/proxy.ts), never
 * indexed (privatePages.ts).
 */
export const metadata: Metadata = { title: `${FOUNDER_NOTES_TITLE_AR} — نظامي`, robots: PRIVATE_ROBOTS };

export default function FounderNotesPage() {
  return <FounderNotesPanel />;
}
