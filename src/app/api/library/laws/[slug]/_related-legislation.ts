/**
 * _related-legislation.ts — l26 (owner 4 Dec, task 10 part A): the list behind
 * the law page's header button «تشريعات مرتبطة (N)».
 *
 *   1. the law's sub-legislation linked by parent_law_id (lawChildrenForViewer,
 *      _children.ts — already in the owner's order, merged names left out);
 *   2. then the owner's own links from this law's frontmatter
 *      (library.laws.owner_links, server-only, 20261118_10) of the kinds
 *      `related`, `affects` (this law affects T) and `repeals` (this law
 *      repealed T) — resolved against the library strictly, exactly like the
 *      graph (graphOwnerLinks.resolveOwnerLinkTarget: a stated slug, registry
 *      id or BOE guid naming one law; else a title that only one law carries,
 *      or only one with the decree number the owner wrote). An unresolved or
 *      ambiguous link is not shown — nothing is guessed.
 *
 * One entry per slug (a child the owner also lists is shown once, as a
 * child); never the law itself; never a file whose title is one of the
 * regulations merged into this law (the reader lists those already — the
 * same rule as the children, childNamedAmongMerged).
 *
 * What leaves: slug, the library's own title, type, status and the relation.
 * Never the owner's wording of the link (it can carry decree numbers, ٤٢٤),
 * never a guid, an issuing instrument or a date.
 *
 * The read (readRelatedOwnerTargets) is supplementary like the children's:
 * its own query for owner_links (never in the main law read — a missing
 * column would fail the law), then a few short `in (…)` reads for the
 * targets; any error is logged and reads as «none», never a 500.
 *
 * Pure apart from readRelatedOwnerTargets' client: `node --test` runs
 * _related-legislation.test.ts.
 */
import { parseOwnerLinks, type OwnerLink, type OwnerLinkKind } from "../../../../../lib/library/ownerLinks.ts";
import {
  buildOwnerLinkIndex,
  resolveOwnerLinkTarget,
  type OwnerLinkLaw,
} from "../../../../../lib/ai/graphOwnerLinks.ts";
import { lawStatusForDetail } from "../../../../laws/law-status.ts";
import type { RelatedLegislationItem, RelatedLegislationRelation } from "../../../../laws/data.ts";
import { childNamedAmongMerged } from "./_children.ts";

/** The owner's link kinds the popup shows (superseded_by / repealed_by are the page's «replacedBy»). */
export const RELATED_OWNER_LINK_KINDS: ReadonlySet<OwnerLinkKind> = new Set<OwnerLinkKind>(["related", "affects", "repeals"]);
/** Runaway guard: at most this many of the owner's links are resolved per law. */
export const RELATED_OWNER_LINKS_MAX = 100;
/** Values per `in (…)` read — Arabic titles are long once URL-encoded. */
export const RELATED_LOOKUP_CHUNK = 25;
/** Rows per `in (…)` read (a title can be shared by a few copies; a slug, id or guid by one). */
export const RELATED_LOOKUP_ROWS_MAX = 200;
/** What resolution needs; only slug, title, type and status ever leave. */
export const RELATED_LAW_COLUMNS = "slug,title,type,status,instrument_id,law_guid,issuing_instrument";

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function unique(values: Iterable<string>): string[] {
  return Array.from(new Set(Array.from(values).filter(Boolean)));
}

/** The owner's links this list shows, parsed from the stored jsonb (malformed ones dropped), capped. */
export function relatedOwnerLinks(raw: unknown): OwnerLink[] {
  return parseOwnerLinks(raw)
    .filter((l) => RELATED_OWNER_LINK_KINDS.has(l.kind))
    .slice(0, RELATED_OWNER_LINKS_MAX);
}

/** «نظام التنفيذ (المرسوم الملكي رقم م/53 …) ولائحته التنفيذية» → the titles a library row may carry. */
function titleVariants(name: string): string[] {
  const raw = name.replace(/\s+/g, " ").trim();
  const noParens = raw.replace(/\([^()]*\)/g, " ").replace(/\s+/g, " ").trim();
  const noRegulation = noParens.replace(/\s+و?لائحت[هة]\s+التنفيذي[هة]\s*$/u, "").trim();
  const noTail = noRegulation.replace(/\s+(?:الصادر|الصادرة|بالمرسوم|بقرار|رقم|وتاريخ)(?:\s.*)?$/u, "").trim();
  return unique([raw, noParens, noRegulation, noTail]);
}

/** The values the target reads look up, per column. */
export function relatedLookupKeys(links: readonly OwnerLink[]): {
  slugs: string[];
  ids: string[];
  guids: string[];
  titles: string[];
} {
  const slugs: string[] = [];
  const ids: string[] = [];
  const guids: string[] = [];
  const titles: string[] = [];
  for (const link of links) {
    if (link.slug) slugs.push(link.slug.trim());
    if (link.id) ids.push(link.id.trim(), link.id.trim().toUpperCase());
    if (link.guid) guids.push(link.guid.trim().toLowerCase(), link.guid.trim().toUpperCase());
    if (link.name) titles.push(...titleVariants(link.name));
  }
  return { slugs: unique(slugs), ids: unique(ids), guids: unique(guids), titles: unique(titles) };
}

interface RelatedLawRow extends OwnerLinkLaw {
  type: string;
}

function lawRowsOf(rows: readonly unknown[]): RelatedLawRow[] {
  const bySlug = new Map<string, RelatedLawRow>();
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const slug = str(r.slug);
    if (!slug || bySlug.has(slug)) continue;
    bySlug.set(slug, {
      slug,
      title: str(r.title),
      type: str(r.type),
      status: str(r.status) || null,
      instrumentId: str(r.instrument_id) || null,
      lawGuid: str(r.law_guid) || null,
      issuingInstrument: str(r.issuing_instrument) || null,
    });
  }
  return Array.from(bySlug.values());
}

/** As the graph decides a title tie (graphOwnerLinks.ownerLinkEdges): the old law of a repeal is the repealed copy. */
function preferFor(kind: OwnerLinkKind): "repealed" | "in_force" | null {
  if (kind === "repeals") return "repealed";
  if (kind === "affects") return null;
  return "in_force";
}

/**
 * The popup's list: children first (in their order), then each of the
 * owner's links that names exactly one library law, in the order written.
 */
export function relatedLegislationFor(input: {
  self: { slug: unknown; title?: unknown };
  /** lawChildrenForViewer's children; their date (a subscriber's) is never copied. */
  children: ReadonlyArray<{ slug: string; title?: string; type?: string; status?: unknown; issueDate?: string }>;
  links: readonly OwnerLink[];
  /** The rows the target reads returned (RELATED_LAW_COLUMNS). */
  rows: readonly unknown[];
  /** The raw and cleaned names of the regulations merged into this law. */
  mergedNames?: readonly unknown[];
}): RelatedLegislationItem[] {
  const selfSlug = str(input.self.slug);
  const seen = new Set<string>(selfSlug ? [selfSlug] : []);
  const out: RelatedLegislationItem[] = [];
  const push = (slug: string, title: string, type: string, status: unknown, relation: RelatedLegislationRelation) => {
    if (!slug || seen.has(slug)) return;
    seen.add(slug);
    out.push({ slug, title: title || slug, type, status: lawStatusForDetail(status), relation });
  };

  for (const child of input.children) push(str(child.slug), str(child.title), str(child.type), child.status, "child");

  const index = buildOwnerLinkIndex(lawRowsOf(input.rows));
  for (const link of input.links) {
    if (!RELATED_OWNER_LINK_KINDS.has(link.kind)) continue;
    const hit = resolveOwnerLinkTarget(link, index, preferFor(link.kind));
    if (!hit.law) continue;
    const target = hit.law;
    if (childNamedAmongMerged(target.title, input.self.title, input.mergedNames)) continue;
    push(target.slug, target.title, target.type, target.status, link.kind as RelatedLegislationRelation);
  }
  return out;
}

/** The narrow client surface used here (the route's service-role client). */
type QueryResult = PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;
interface ReadClient {
  schema(name: string): {
    from(table: string): {
      select(columns: string): {
        eq(column: string, value: string): { limit(n: number): QueryResult };
        in(column: string, values: string[]): { limit(n: number): QueryResult };
      };
    };
  };
}

function logSoft(what: string, slug: string, error: { message?: string; code?: string } | null): void {
  console.warn(`[Laws API] ${what} for "${slug}" failed (treated as none):`, error?.code ?? "", error?.message ?? "");
}

function chunks(values: readonly string[], size = RELATED_LOOKUP_CHUNK): string[][] {
  const out: string[][] = [];
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size));
  return out;
}

/**
 * This law's owner links (the kinds above) and the library rows they may
 * name. Never throws: a failed read is logged and reads as none.
 */
export async function readRelatedOwnerTargets(
  client: ReadClient,
  slug: string,
): Promise<{ links: OwnerLink[]; rows: unknown[] }> {
  try {
    // The route's service-role client (owner_links, law_guid and
    // issuing_instrument are locked for the request client — as in
    // _general-regulations.ts).
    const library = client.schema("library");
    const { data, error } = await library.from("laws").select("owner_links").eq("slug", slug).limit(1);
    if (error) {
      logSoft("owner links read", slug, error);
      return { links: [], rows: [] };
    }
    const first = Array.isArray(data) ? (data[0] as { owner_links?: unknown } | undefined) : undefined;
    const links = relatedOwnerLinks(first?.owner_links);
    if (links.length === 0) return { links, rows: [] };

    const keys = relatedLookupKeys(links);
    const reads: Array<[string, string[]]> = [];
    for (const [column, values] of [
      ["slug", keys.slugs],
      ["instrument_id", keys.ids],
      ["law_guid", keys.guids],
      ["title", keys.titles],
    ] as const) {
      for (const chunk of chunks(values)) reads.push([column, chunk]);
    }
    const results = await Promise.all(
      reads.map(async ([column, values]) => {
        try {
          const r = await library.from("laws").select(RELATED_LAW_COLUMNS).in(column, values).limit(RELATED_LOOKUP_ROWS_MAX);
          if (r.error) {
            logSoft(`related laws read (${column})`, slug, r.error);
            return [];
          }
          return Array.isArray(r.data) ? (r.data as unknown[]) : [];
        } catch (e) {
          logSoft(`related laws read (${column})`, slug, { message: e instanceof Error ? e.message : String(e) });
          return [];
        }
      }),
    );
    return { links, rows: results.flat() };
  } catch (e) {
    logSoft("owner links read", slug, { message: e instanceof Error ? e.message : String(e) });
    return { links: [], rows: [] };
  }
}
