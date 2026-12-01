import LibraryGuard from "@/components/library/LibraryGuard";
import { LawsIndexLink } from "@/components/library/LibraryHub";
import Footer from "@/components/Footer";
import GuestOfferPopup from "@/components/marketing/GuestOfferPopup";

/**
 * /laws only (the route group): the catalogue (a client page) under its own
 * LibraryGuard, and — OUTSIDE it, in the first HTML (the guard server-renders
 * only a spinner) — a small link to the laws index /laws/page/1 (batch l21,
 * library delivery 30-Nov §2.2ن: the list of titles itself left this page). The section guard (src/app/laws/layout.tsx)
 * lets /laws through for that (libraryGuardPaths.ts, isLibraryHubPath).
 *
 * The catalogue keeps a full screen reserved, so the list starts below the
 * first screen and does not move into it when the catalogue arrives. The
 * site footer is printed once, here, after the list (the catalogue page has
 * none of its own), so the list never sits under the footer.
 * Rendered on request: the list's read is cached (libraryHubsServer.ts).
 */
export const dynamic = "force-dynamic";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="min-h-screen">
        <LibraryGuard>{children}</LibraryGuard>
      </div>
      <LawsIndexLink />
      <Footer />
      {/* l20 (LAWYER30 spec v3.4 §2 item ٣): the visitor's library-month popup — /laws only, never a law's reader. */}
      <GuestOfferPopup />
    </>
  );
}
