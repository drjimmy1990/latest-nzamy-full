/**
 * _general-regulations.ts — the law page's «لائحة عامة» and «آليات مرتبطة»
 * (library delivery 30-Nov §2.3; library plan «خطة ربط اللوائح» §4 steps 7–8).
 *
 * «لائحة عامة»: the law's article_regulations rows with article_id NULL —
 * items of an instrument that name no article of the law. They exist only
 * after the full library reload seeded with `--regulation-sections` (and
 * migration 20261220_75); until then the read returns nothing, the response
 * carries no key, and the page is exactly as before.
 *
 * «آليات مرتبطة» on law B: a mechanism merged into law A whose
 * merged_regulations entry lists B's instrument_id in `linked_laws` (the
 * library plan §5.3-1: the items live in A's «لائحة عامة», B shows a pointer)
 * — LAW-00-1095, «آلية العمل التنفيذية لنظام القضاء ونظام ديوان المظالم».
 * Also empty until that data is loaded.
 *
 * Fail soft: a read error is logged and treated as «nothing» — never a 500,
 * never a changed page. Reads use the service-role client the route already
 * holds (article_regulations and laws.merged_regulations are server-only).
 *
 * The lock: the items are the paid text of the law. A viewer without full
 * access (subscriber or whitelisted law — the route's hasFullAccess) gets the
 * instrument names and counts, never a row's text.
 */
import {
  groupGeneralRegulations,
  relatedMechanismsFor,
  type GeneralRegulationRow,
} from "../../../../../lib/library/regulationSections.ts";

/** Pre-20261220_75 columns only: the read works (and returns nothing) before the migration. */
export const GENERAL_REGULATION_COLUMNS = "ref, reg_num, sort_key, text, status, is_secondary_display";
/** Runaway guard for one law's general rows (the largest instrument today has ~1,250 items). */
export const GENERAL_REGULATIONS_MAX = 5000;
/** Runaway guard for the laws that list this one in a merged entry's linked_laws. */
export const RELATED_MECHANISM_HOSTS_MAX = 50;

export interface GeneralRegulationArticle {
  regNum: string | null;
  text: string;
  status: string;
}

export interface GeneralRegulationGroupView {
  ref: string;
  /** The name for this viewer (decree numbers cleaned when official data is withheld). */
  label: string;
  /** Shown under «آليات مرتبطة» instead of «لائحة عامة». */
  isMechanism: boolean;
  /** «صدرت بتفويض …» — the law's merged_regulations[].enabling_article, when stated. */
  enablingArticle?: string;
  count: number;
  /** Empty when `locked`. */
  articles: GeneralRegulationArticle[];
}

export interface GeneralRegulationsView {
  groups: GeneralRegulationGroupView[];
  /** true: names and counts only (the viewer has no full access). */
  locked: boolean;
}

export interface RelatedMechanismView {
  label: string;
  hostSlug: string;
  hostTitle: string;
}

/** The narrow client surface used here (the route's service-role client). */
type QueryResult = PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;
interface ReadClient {
  schema(name: string): {
    from(table: string): {
      select(columns: string): {
        eq(column: string, value: string): {
          is(column: string, value: null): { order(column: string, o: { ascending: boolean }): { limit(n: number): QueryResult } };
          limit(n: number): QueryResult;
        };
        contains(column: string, value: string): { limit(n: number): QueryResult };
      };
    };
  };
}

function logSoft(what: string, slug: string, error: { message?: string; code?: string } | null): void {
  console.warn(`[Laws API] ${what} for "${slug}" failed (treated as none):`, error?.code ?? "", error?.message ?? "");
}

/**
 * The view for one law: `generalRegulations` (null when the law has none) and
 * `relatedMechanisms` ([] when none). Three reads at most; the second
 * (merged_regulations) only when general rows exist.
 */
export async function lawGeneralRegulations(
  client: ReadClient,
  law: { slug: string; instrument_id?: unknown },
  options: {
    locked: boolean;
    labelOf: (ref: string) => string;
    textOf: (row: Record<string, unknown>) => string;
    compareSortKey: (a: unknown, b: unknown) => number;
    statusOf: (status: unknown) => string;
  },
): Promise<{ generalRegulations: GeneralRegulationsView | null; relatedMechanisms: RelatedMechanismView[] }> {
  const library = client.schema("library");
  let rows: GeneralRegulationRow[] = [];
  try {
    const { data, error } = await library
      .from("article_regulations")
      .select(GENERAL_REGULATION_COLUMNS)
      .eq("law_slug", law.slug)
      .is("article_id", null)
      .order("sort_key", { ascending: true })
      .limit(GENERAL_REGULATIONS_MAX);
    if (error) logSoft("general regulations read", law.slug, error);
    else if (Array.isArray(data)) rows = data as GeneralRegulationRow[];
  } catch (e) {
    logSoft("general regulations read", law.slug, { message: e instanceof Error ? e.message : String(e) });
  }

  let generalRegulations: GeneralRegulationsView | null = null;
  if (rows.length > 0) {
    let merged: unknown[] = [];
    try {
      const { data, error } = await library.from("laws").select("merged_regulations").eq("slug", law.slug).limit(1);
      if (error) logSoft("merged_regulations read", law.slug, error);
      const first = Array.isArray(data) ? (data[0] as { merged_regulations?: unknown } | undefined) : undefined;
      if (Array.isArray(first?.merged_regulations)) merged = first.merged_regulations;
    } catch (e) {
      logSoft("merged_regulations read", law.slug, { message: e instanceof Error ? e.message : String(e) });
    }
    const groups = groupGeneralRegulations<GeneralRegulationArticle>(rows, merged, {
      locked: options.locked,
      textOf: (row) => options.textOf(row as Record<string, unknown>),
      compareSortKey: options.compareSortKey,
      toArticle: (row, text) => ({
        regNum: row.reg_num === null || row.reg_num === undefined ? null : String(row.reg_num),
        text,
        status: options.statusOf(row.status),
      }),
    });
    if (groups.length > 0) {
      generalRegulations = {
        locked: options.locked,
        groups: groups.map((g) => ({
          ref: g.ref,
          label: options.labelOf(g.ref) || g.ref,
          isMechanism: g.isMechanism,
          ...(g.enablingArticle ? { enablingArticle: g.enablingArticle } : {}),
          count: g.count,
          articles: g.articles,
        })),
      };
    }
  }

  let relatedMechanisms: RelatedMechanismView[] = [];
  const key = typeof law.instrument_id === "string" ? law.instrument_id.trim() : "";
  if (key) {
    try {
      const { data, error } = await library
        .from("laws")
        .select("slug, title, merged_regulations")
        // A STRING: postgrest-js turns an array value into a Postgres array
        // literal (`cs.{…}`), which jsonb refuses; the JSON text gives jsonb @>.
        .contains("merged_regulations", JSON.stringify([{ linked_laws: [key] }]))
        .limit(RELATED_MECHANISM_HOSTS_MAX);
      if (error) logSoft("related mechanisms read", law.slug, error);
      else {
        relatedMechanisms = relatedMechanismsFor(key, law.slug, Array.isArray(data) ? data : []).map((m) => ({
          label: options.labelOf(m.name) || m.name,
          hostSlug: m.hostSlug,
          hostTitle: m.hostTitle,
        }));
      }
    } catch (e) {
      logSoft("related mechanisms read", law.slug, { message: e instanceof Error ? e.message : String(e) });
    }
  }

  return { generalRegulations, relatedMechanisms };
}
