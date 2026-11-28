import type { Metadata } from "next";
import { LibraryHubPage, libraryHubMetadata } from "@/components/library/LibraryHub";

/** Batch seo1: page <n> of the order hub (libraryHubs.ts). Rendered on request; the list read is cached. */
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ n: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { n } = await params;
  return libraryHubMetadata("order", n);
}

export default async function Page({ params }: Params) {
  const { n } = await params;
  return <LibraryHubPage kind="order" rawPage={n} />;
}
