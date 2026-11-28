"use client";

// /blog's list as the URL asks for it: `?category=<label>` for a label with no
// category page of its own (4 Oct item 99). The one reader of useSearchParams,
// so /blog renders it inside <Suspense> — whose fallback is <BlogList /> itself
// (the unfiltered list), which the server renders: the first HTML keeps the
// heading and the page around it (owner package 25-Nov, annex 09 GSC-02).

//
// `seed` is the server's read of the unfiltered first page (./_blogData.ts);
// under a `?category=` filter it is not that list, so BlogList reads the
// filtered one itself, as before.

import { useSearchParams } from "next/navigation";
import BlogList from "./BlogList";
import type { BlogListSeed } from "./_listItems";

export default function BlogListFromUrl({ seed, pageBase }: { seed?: BlogListSeed; pageBase?: string }) {
  const searchParams = useSearchParams();
  const urlCategory = searchParams.get("category");
  return urlCategory?.trim()
    ? <BlogList urlCategory={urlCategory} />
    : <BlogList seed={seed} pageBase={pageBase} />;
}
