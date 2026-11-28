import type { Metadata } from "next";
import { LibraryHubPage, libraryHubMetadata } from "@/components/library/LibraryHub";

/** Batch seo1: the collection hub, page 1 (libraryHubs.ts). Rendered on request; the list read is cached. */
export const dynamic = "force-dynamic";

export const metadata: Metadata = libraryHubMetadata("collection");

export default async function Page() {
  return <LibraryHubPage kind="collection" />;
}