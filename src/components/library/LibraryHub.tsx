import Link from "next/link";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { buildMetadata } from "@/lib/seo";
import { serializeJsonLd, type LibraryDocKind } from "@/lib/library/libraryMetadata";
import {
  HUB_INTRO,
  HUB_KINDS,
  HUB_TITLE,
  buildHubJsonLd,
  hubPageLabel,
  hubPageLinks,
  hubPageName,
  hubPagePath,
  hubRootPath,
  parseHubPage,
  type HubPage,
} from "@/lib/library/libraryHubs";
import { hubLibraryClosed, loadHubPage } from "@/lib/library/libraryHubsServer";
import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";

/**
 * The library hubs (batch seo1): a list of document titles with links, page
 * by page, in the first HTML — /laws (page 1 under the catalogue),
 * /laws/page/<n>, /laws/orders, /precedents, /laws/books and their pages.
 * What is listed and how it is read: libraryHubs.ts / libraryHubsServer.ts.
 * Nothing is listed while the library is closed.
 */

function HubLinks({ current }: { current: LibraryDocKind }) {
  return (
    <nav aria-label="أقسام المكتبة" className="mb-5">
      <ul className="flex flex-wrap gap-2 text-[13px]">
        {HUB_KINDS.map((k) => (
          <li key={k}>
            <Link
              href={hubPagePath(k, 1)}
              aria-current={k === current ? "page" : undefined}
              className={`inline-block rounded-full border px-3 py-1 font-bold ${
                k === current
                  ? "border-[#0B3D2E] bg-[#0B3D2E] text-white"
                  : "border-zinc-300 text-zinc-700 hover:border-[#0B3D2E] dark:border-white/15 dark:text-zinc-300"
              }`}
            >
              {HUB_TITLE[k]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function Pagination({ hub }: { hub: HubPage }) {
  if (hub.pageCount <= 1) return null;
  const { kind, page, pageCount } = hub;
  return (
    <nav aria-label="صفحات القائمة" className="mt-6">
      <ul className="flex flex-wrap items-center gap-1.5 text-[13px]">
        {page > 1 && (
          <li>
            <Link href={hubPagePath(kind, page - 1)} rel="prev" className="inline-block rounded-lg border border-zinc-300 px-3 py-1 dark:border-white/15">
              السابقة
            </Link>
          </li>
        )}
        {hubPageLinks(page, pageCount).map((p, i) =>
          p === null ? (
            <li key={`gap-${i}`} aria-hidden="true" className="px-1 text-zinc-500">
              …
            </li>
          ) : (
            <li key={p}>
              <Link
                href={hubPagePath(kind, p)}
                aria-current={p === page ? "page" : undefined}
                className={`inline-block min-w-9 rounded-lg border px-2.5 py-1 text-center ${
                  p === page ? "border-[#0B3D2E] bg-[#0B3D2E] text-white" : "border-zinc-300 dark:border-white/15"
                }`}
              >
                {hubPageLabel(p)}
              </Link>
            </li>
          ),
        )}
        {page < pageCount && (
          <li>
            <Link href={hubPagePath(kind, page + 1)} rel="next" className="inline-block rounded-lg border border-zinc-300 px-3 py-1 dark:border-white/15">
              التالية
            </Link>
          </li>
        )}
      </ul>
    </nav>
  );
}

/**
 * The list itself: heading, the other hubs, the titles, the page links, its JSON-LD.
 * Under the /laws catalogue (the h2 variant) the section starts with room and
 * a rule above it, and an anchor jump stops below the fixed navbar
 * (LIVE-29-03, batch l20: «الأنظمة واللوائح» was cut under the navbar).
 */
export function LibraryHubList({ hub, headingLevel }: { hub: HubPage; headingLevel: "h1" | "h2" }) {
  const Heading = headingLevel;
  const title = hubPageName(hub.kind, hub.page);
  const underCatalogue = headingLevel === "h2";
  return (
    <section
      dir="rtl"
      id={underCatalogue ? "laws-index" : undefined}
      aria-label={HUB_TITLE[hub.kind]}
      className={`mx-auto w-full max-w-5xl px-4 pb-12 ${underCatalogue ? "mt-8 scroll-mt-28 border-t border-zinc-200 pt-12 dark:border-white/10" : ""}`}
    >
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildHubJsonLd(hub)) }} />
      <Heading className="mb-2 text-xl font-black text-zinc-900 dark:text-white">{title}</Heading>
      <p className="mb-4 text-sm leading-7 text-zinc-600 dark:text-zinc-400">
        {HUB_INTRO[hub.kind]}{" "}
        {/* /precedents used to open the catalogue's precedents tab: that search stays one link away. */}
        {hub.kind === "collection" && (
          <Link href="/laws?tab=precedents" className="font-bold text-[#0B3D2E] hover:underline dark:text-[#C8A762]">
            ابحث في المبادئ القضائية
          </Link>
        )}
      </p>
      <HubLinks current={hub.kind} />
      {hub.items.length > 0 ? (
        <ul className="grid grid-cols-1 gap-x-6 gap-y-2 text-[15px] leading-7 md:grid-cols-2">
          {hub.items.map((it) => (
            <li key={it.href}>
              <Link href={it.href} className="text-[#0B3D2E] hover:underline dark:text-[#C8A762]">
                {it.name}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">لا توجد مستندات في هذا القسم بعد.</p>
      )}
      <Pagination hub={hub} />
    </section>
  );
}

/** The notice a hub page shows while the library is closed. */
function ClosedHub({ kind }: { kind: LibraryDocKind }) {
  return (
    <section dir="rtl" className="mx-auto w-full max-w-5xl px-4 pb-12">
      <h1 className="mb-2 text-xl font-black text-zinc-900 dark:text-white">{HUB_TITLE[kind]}</h1>
      <p className="text-sm text-zinc-600 dark:text-zinc-400">المكتبة القانونية مغلقة مؤقتاً، وستعود القائمة عند فتحها.</p>
    </section>
  );
}

/**
 * A hub's own page (page 1 at the hub's path, page n at /…/page/<n>): 404 past
 * the last page (from the cached count, before the page is read) or for a
 * malformed number, /…/page/1 → the hub's path. A failed read throws (an
 * error page, never an empty list kept as the hub).
 */
export async function LibraryHubPage({ kind, rawPage }: { kind: LibraryDocKind; rawPage?: string }) {
  const page = rawPage === undefined ? 1 : parseHubPage(rawPage);
  if (page === null) notFound();
  // l21 (§2.2ن): the laws hub's page 1 lives at /laws/page/1 (/laws is the catalogue).
  if (rawPage !== undefined && page === 1 && kind !== "law") permanentRedirect(hubRootPath(kind));
  const load = await loadHubPage(kind, page);
  if (load.status === "past-end") notFound();
  return (
    <div className="flex min-h-screen flex-col">
      <Navbar />
      <div className="flex-1 pt-32">
        {load.status === "closed" ? <ClosedHub kind={kind} /> : <LibraryHubList hub={load.hub} headingLevel="h1" />}
      </div>
      <Footer />
    </div>
  );
}

/**
 * Under the /laws catalogue (batch l21, library delivery 30-Nov §2.2ن — the
 * owner's screenshot): no longer the list of 100 titles and its 44 pages, only
 * a small link to that index, /laws/page/1. A plain server-rendered <a>
 * outside the catalogue's guard, so a crawler still finds every hub page from
 * /laws (and the library sitemap lists them).
 */
export function LawsIndexLink() {
  return (
    <nav dir="rtl" aria-label="فهرس المكتبة" className="mx-auto w-full max-w-5xl px-4 pb-8 pt-2 text-center text-xs">
      <Link href={hubPagePath("law", 1)} className="text-zinc-500 underline-offset-2 hover:text-[#0B3D2E] hover:underline dark:text-zinc-400 dark:hover:text-[#C8A762]">
        فهرس الأنظمة واللوائح (قائمة العناوين)
      </Link>
    </nav>
  );
}

/**
 * generateMetadata for a hub page: its own title, description and self
 * canonical; noindex while the library is closed (the page then lists nothing).
 */
export async function libraryHubMetadata(kind: LibraryDocKind, rawPage?: string): Promise<Metadata> {
  const page = rawPage === undefined ? 1 : parseHubPage(rawPage) ?? 1;
  const titleAr = page > 1 ? hubPageName(kind, page) : `${HUB_TITLE[kind]} في مكتبة نظامي`;
  return buildMetadata({
    titleAr,
    descriptionAr: page > 1 ? `${HUB_INTRO[kind]} الصفحة ${hubPageLabel(page)}.` : HUB_INTRO[kind],
    path: hubPagePath(kind, page),
    noIndex: await hubLibraryClosed(),
  });
}
