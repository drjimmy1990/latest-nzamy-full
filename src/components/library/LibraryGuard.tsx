"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLibraryStatus } from "@/hooks/useLibraryStatus";
import { useTheme } from "@/components/ThemeProvider";
import LibraryClosedNotice from "./LibraryClosedNotice";
import LibraryAccountLockedNotice from "./LibraryAccountLockedNotice";
import LibrarySecurityLockNotice, {
  LibraryDailyLimitBanner,
  LibraryReadWarningBanner,
  LibraryWeeklyLimitBanner,
} from "./LibrarySecurityLockNotice";
import LibraryPointsLockBanner from "./LibraryPointsLockBanner";
import { isCollectionReaderPath, isLawReaderPath, isLawsHubPath, isOrderReaderPath, isPrecedentsHubPath } from "./libraryGuardPaths";

/**
 * LibraryGuard — renders library content only while the library is open.
 *
 * Applied at LAYOUT level (src/app/{laws,precedents,book}/layout.tsx) rather
 * than per page, for three reasons:
 *   1. Hook safety — an early return inside an existing page component would
 *      skip that page's remaining hooks and break the rules of hooks.
 *   2. Coverage — every current AND future route in the section is protected
 *      automatically, including pages that render bundled/demo content without
 *      ever calling the API (those bypass the server-side gate entirely).
 *   3. It never mounts the children while closed, so no content fetches fire.
 *
 * This is defence in depth, NOT the enforcement boundary. The real enforcement
 * is libraryGate() on the API routes — a client guard alone would leave the
 * data one fetch away.
 */

/**
 * Paths that stay reachable even while the library is closed.
 *
 * /laws/subscribe is the plan/pricing page: it sells library access but renders
 * no statutory text, and blocking it would strand users who arrive from a
 * pricing link with a closure notice instead of an explanation.
 */
const ALWAYS_OPEN_PATHS = ["/laws/subscribe"];

/**
 * `lawReaderGuardsItself` (only src/app/laws/layout.tsx passes it): a law's
 * reader, /laws/[slug], is guarded by its own layout, which renders this guard
 * around the reader and the public «عن هذا النظام» block and JSON-LD OUTSIDE
 * it (owner TODO P1-10) — the guard SSRs only a spinner, so anything inside
 * never reaches the first HTML. The section guard lets that path through
 * without reading the status; every other /laws page is guarded here as before
 * (libraryGuardPaths.ts lists the static siblings).
 */
/**
 * Batch seo1: a reader layout's document heading for the first HTML — the
 * page's one <h1> (its public name, libraryMetadata.ts) and the way back to
 * the library as real links — printed by the guard while the library status
 * is still unknown (which is all the server ever renders). The reader shows
 * its own title as the <h1> once it has mounted, so there is one H1 at the
 * top in every state.
 */
export interface LibraryGuardHeading {
  title: string;
  crumbs: ReadonlyArray<{ name: string; href: string }>;
}

export default function LibraryGuard({
  children,
  lawReaderGuardsItself = false,
  collectionReaderGuardsItself = false,
  ssrHeading,
}: {
  children: React.ReactNode;
  lawReaderGuardsItself?: boolean;
  /** Only src/app/precedents/layout.tsx: /precedents/[slug] guards itself (owner 18 Nov, item 4.1). */
  collectionReaderGuardsItself?: boolean;
  /** Only a reader layout (src/app/{laws,laws/orders,precedents,book}/[slug]/layout.tsx). */
  ssrHeading?: LibraryGuardHeading;
}) {
  const pathname = usePathname();
  // A decree's reader (/laws/orders/[slug]) guards itself as a law's does (owner 18 Nov, item 4.1).
  if (lawReaderGuardsItself && (isLawReaderPath(pathname) || isOrderReaderPath(pathname))) return <>{children}</>;
  if (collectionReaderGuardsItself && isCollectionReaderPath(pathname)) return <>{children}</>;
  // Batch seo1: the hubs (titles and links, server pages that read the switch themselves).
  if (lawReaderGuardsItself && isLawsHubPath(pathname)) return <>{children}</>;
  if (collectionReaderGuardsItself && isPrecedentsHubPath(pathname)) return <>{children}</>;
  return (
    <GuardedContent pathname={pathname} ssrHeading={ssrHeading}>
      {children}
    </GuardedContent>
  );
}

function GuardedContent({
  children,
  pathname,
  ssrHeading,
}: {
  children: React.ReactNode;
  pathname: string | null;
  ssrHeading?: LibraryGuardHeading;
}) {
  const lib = useLibraryStatus();
  const { isDark } = useTheme();
  const alwaysOpen = !!pathname && ALWAYS_OPEN_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  // Render nothing content-shaped until the status resolves. Rendering children
  // first would flash real statutory text to visitors while the library is
  // supposed to be closed — and, on /laws/subscribe, prices to an account whose
  // library is locked (owner item 9), so that page waits for the status too.
  if (lib.loading && ssrHeading) {
    // A reader: the heading at the top, under the fixed navbar's place (pt-32,
    // as the readers), and a full viewport reserved, so the public block and
    // footer below never sit in the first screen and nothing jumps when the
    // reader arrives.
    return (
      <div className="min-h-screen" dir="rtl">
        <div className="mx-auto w-full max-w-[1280px] px-4 pt-32">
          <nav aria-label="مسار التنقل" className="mb-2 text-[12px] text-zinc-600 dark:text-zinc-400">
            <ol className="flex flex-wrap items-center gap-1.5">
              {ssrHeading.crumbs.map((c) => (
                <li key={c.href} className="flex items-center gap-1.5">
                  <Link href={c.href} className="hover:underline">
                    {c.name}
                  </Link>
                  <span aria-hidden="true">‹</span>
                </li>
              ))}
            </ol>
          </nav>
          <h1 className="text-xl font-black text-zinc-900 dark:text-white">{ssrHeading.title}</h1>
        </div>
        <div className="flex min-h-[60vh] items-center justify-center">
          <div
            className={`h-8 w-8 animate-spin rounded-full border-2 border-t-transparent ${
              isDark ? "border-white/30" : "border-zinc-300"
            }`}
            role="status"
            aria-label="جارِ التحميل"
          />
        </div>
      </div>
    );
  }

  if (lib.loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center" dir="rtl">
        <div
          className={`h-8 w-8 animate-spin rounded-full border-2 border-t-transparent ${
            isDark ? "border-white/30" : "border-zinc-300"
          }`}
          role="status"
          aria-label="جارِ التحميل"
        />
      </div>
    );
  }

  // Owner item 9 (batch l8): the library is locked for this account's type —
  // every library page, /laws/subscribe included (no price, no buy button, no
  // library offer). Checked before anything mounts: the precedent and book
  // readers would otherwise fall back to their bundled copies.
  if (lib.accountLock) {
    return <LibraryAccountLockedNotice message={lib.accountLock.message} />;
  }

  if (alwaysOpen) return <>{children}</>;

  // effectiveStatus already accounts for the admin bypass, so an admin keeps
  // working while the library is closed to everyone else.
  if (lib.effectiveStatus === "closed") {
    return <LibraryClosedNotice message={lib.message} />;
  }

  // Owner note ١٣ C09: a library-only security lock. The reader pages turn a
  // refused API call into a generic error (or, for precedents and books, a
  // bundled copy), so the honest notice is shown here and the readers are not
  // mounted at all. The account itself is untouched.
  if (lib.securityLock) {
    return <LibrarySecurityLockNotice lock={lib.securityLock} />;
  }

  // Register 14 item 48 (batch l9): a subscriber below the 50-point minimum
  // reads what a visitor reads (the server decides); the banner says why and
  // offers the top-up. Owner note ١٣ C07 / register 14 item 8: at the daily
  // or 7-day cap the documents already opened today still open, and at the
  // daily warning (30) nothing is refused — each is a banner above the page.
  const quota = lib.readQuota;
  const banner = quota?.overDaily ? (
    <LibraryDailyLimitBanner quota={quota} />
  ) : quota?.overWeekly ? (
    <LibraryWeeklyLimitBanner quota={quota} />
  ) : quota?.warn ? (
    <LibraryReadWarningBanner quota={quota} />
  ) : null;
  // One shape whatever the banners: a banner appearing on the next status poll
  // (the 30th open) must not remount the reader under it.
  return (
    <>
      {lib.pointsLock ? <LibraryPointsLockBanner lock={lib.pointsLock} /> : null}
      {banner}
      {children}
    </>
  );
}
