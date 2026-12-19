import "server-only";
import type { createServiceClient } from "@/lib/supabase/server";
import { SEPARATE_DOCUMENT_SLUGS, namesSeparateDocuments, separateDocumentsOf, type SeparateDocument } from "./separateDocuments";

/**
 * Which of the seven separate documents (separateDocuments.ts) are in the
 * library now: one read of their catalogue rows, kept for a minute. A failed
 * read is logged and answers «none», so the names stay plain text; it is not
 * kept. Public catalogue columns only.
 */
type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;

export interface SeparateDocumentRow {
  slug: string;
  title: string;
  type: string | null;
  description: string | null;
  section_code: string | null;
  status: string | null;
}

let cached: { expires: number; pending: Promise<Map<string, SeparateDocumentRow>> } | null = null;

async function load(client: ServiceClient): Promise<Map<string, SeparateDocumentRow>> {
  const { data, error } = await client.schema("library").from("laws")
    .select("slug,title,type,description,section_code,status")
    .in("slug", [...SEPARATE_DOCUMENT_SLUGS])
    .abortSignal(AbortSignal.timeout(3000));
  if (error || !data) throw error ?? new Error("no rows");
  return new Map((data as SeparateDocumentRow[]).map((row) => [row.slug, row]));
}

export async function separateDocumentsInLibrary(client: ServiceClient): Promise<ReadonlyMap<string, SeparateDocumentRow>> {
  if (!cached || cached.expires <= Date.now()) cached = { expires: Date.now() + 60_000, pending: load(client) };
  const mine = cached;
  try {
    return await mine.pending;
  } catch (e) {
    if (cached === mine) {
      cached = null;
      console.warn("[Library] separate documents lookup failed; their names stay plain text:", (e as { message?: string })?.message ?? e);
    }
    return new Map();
  }
}

/** The links of one law's list. A law that names none of the seven costs no read. */
export async function separateDocumentsFor(client: ServiceClient, lawSlug: unknown): Promise<SeparateDocument[]> {
  return namesSeparateDocuments(lawSlug) ? separateDocumentsOf(lawSlug, await separateDocumentsInLibrary(client)) : [];
}
