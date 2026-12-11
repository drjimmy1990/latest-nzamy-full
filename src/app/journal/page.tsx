import type { Metadata } from "next";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import JournalView from "./JournalView";
import { currentUserId, journalPageAccess, journalViewerFor, loadPublicJournal } from "@/lib/journal/journalServer";
import type { JournalViewer } from "@/lib/journal/journal";
import { buildMetadata } from "@/lib/seo";

/**
 * /journal — «المجلة التشريعية» (owner Q190–Q195, batch l13; the approved
 * look and the November issue of the library/journal delivery, batch l21).
 *
 * Behind the switch legislative_journal_enabled (default OFF): off → the
 * honest «قيد التفعيل», nothing read — except for a platform admin, who
 * previews the page as it will open (with a banner saying so), and may add
 * ?view=visitor to see exactly what a visitor gets. On → the approved
 * entries and the approved monthly issues, shaped on the SERVER for the
 * viewer (Q190 ب + owner 11-29): a visitor gets titles, dates and pictures
 * only (the other fields never reach his browser); a library subscriber (or
 * an admin) the badge, the effective date, the impact lines, the section and
 * the library links too; a signed-in account reads in full the items of an
 * issue inside its open window (open_to_registered_until — the first issue,
 * one month from its sending).
 *
 * Per-viewer content: dynamic, never statically cached.
 */
export const dynamic = "force-dynamic";

// L-02 (owner package 12-10): its own openGraph and twitter (it showed the
// site's generic tags and no og:url). The same title and description:
// buildMetadata prints «المجلة التشريعية | نظامي».
export const metadata: Metadata = buildMetadata({
  titleAr: "المجلة التشريعية",
  descriptionAr: "أحدث الأخبار التشريعية في المملكة العربية السعودية، والعدد الشهري لمجلة نظامي التشريعية.",
  path: "/journal",
});

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function JournalPage({ searchParams }: { searchParams: SearchParams }) {
  const userId = await currentUserId();
  const { enabled, admin } = await journalPageAccess(userId);
  if (!enabled && !admin) {
    return (
      <>
        <Navbar />
        <JournalView state="disabled" viewer="visitor" entries={[]} issues={[]} signedIn={false} />
        <Footer />
      </>
    );
  }
  const sp = await searchParams;
  const asVisitor = admin && sp.view === "visitor";
  const viewer: JournalViewer = asVisitor ? "visitor" : await journalViewerFor(userId);
  const data = await loadPublicJournal(viewer, { signedIn: asVisitor ? false : !!userId });
  return (
    <>
      <Navbar />
      <JournalView
        state={data.state === "ok" ? "ok" : data.state === "schema_missing" ? "disabled" : "error"}
        viewer={viewer}
        entries={data.entries}
        issues={data.issues}
        latest={data.latest}
        featuredIds={data.featuredIds}
        signedIn={asVisitor ? false : !!userId}
        preview={asVisitor ? "as_visitor" : !enabled ? "off" : null}
      />
      <Footer />
    </>
  );
}
