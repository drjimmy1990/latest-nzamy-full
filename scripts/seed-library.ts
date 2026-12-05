#!/usr/bin/env npx ts-node
/**
 * seed-library.ts
 * ─────────────────────────────────────────────────────────────────────────
 * Universal seeder for the Nzamy Legal Library.
 *
 * Reads JSON output files from the four parsers (laws, decrees, precedents,
 * feqh) and inserts all data into Supabase in FK-safe order.
 *
 * Insertion order:
 *   1. laws          → chapters → articles → article_amendments
 *   2. decrees_circulars → decree_pages
 *   3. judicial_collections → principles → principle_paragraphs
 *   4. feqh_books    → feqh_chapters → feqh_sections → feqh_blocks
 *
 * Environment:
 *   NEXT_PUBLIC_SUPABASE_URL    — Supabase project URL
 *   SUPABASE_SERVICE_ROLE_KEY   — Service role key (bypasses RLS)
 *
 * Usage:
 *   npx tsx scripts/seed-library.ts --dir ./output
 *   npx tsx scripts/seed-library.ts --dir ./output --dry-run
 * ─────────────────────────────────────────────────────────────────────────
 */

import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import { assertPublicCorpusRows } from "./parsers/corpus-scope";
import {
  assertLiveSeedPreflight,
  findUnresolvedLawTypeReviews,
  findUnseededPrecedentDetails,
  PRIVATE_PRECEDENT_STORAGE_VERSION,
} from "./seed-library.live-preflight";
import { stripInternalContentKeys } from "../src/lib/library/internalContentFields";
import { joinStoredPreamble } from "../src/lib/library/splitPreamble";
import { HELD_BACK_NOT_FULL_LOAD, holdBackReviewFlagged, isReviewFlagged, PUBLISHED_FLAGGED_LABEL, type HeldBackItem } from "../src/lib/library/reviewGate";
import {
  createSeedValueReport,
  LIBRARY_RAISED_CAPS,
  seedValueReportJson,
  summarizeSeedValueReport,
  type SeedValueReport,
} from "../src/lib/library/seedValues";
import { linkBasisOf, REGULATION_SECTIONS_FLAG } from "../src/lib/library/regulationSections";

// ══════════════════════════════════════════════════════════════════════════════
// Types — Imported from parser output shapes
// ══════════════════════════════════════════════════════════════════════════════

type ContentType = "laws" | "decrees" | "precedents" | "feqh";

interface SeedStats {
  table: string;
  inserted: number;
  skipped: number;
  errors: number;
}

interface SeedResult {
  dry_run: boolean;
  /** Present only for an explicitly requested, local dry-seed snapshot. */
  dry_seed_jsonl_dir?: string;
  dry_seed_row_counts?: Record<string, number>;
  started_at: string;
  finished_at: string;
  duration_ms: number;
  stats: SeedStats[];
  errors: string[];
  /** N2.7: every varchar cut and every refused integer of this run. */
  value_report?: ReturnType<typeof seedValueReportJson>;
  /** l10 (gap 1.5): flagged law / decree files left out of this run's rows. */
  review_gate?: { gate: "on" | "off"; held_back: HeldBackItem[]; published_flagged: HeldBackItem[] };
}

// ══════════════════════════════════════════════════════════════════════════════
// Supabase Client
// ══════════════════════════════════════════════════════════════════════════════

let supabaseClient: ReturnType<typeof createSupabaseClient> | null = null;

// Target schema. Defaults to the live schema; set LIBRARY_SCHEMA=library_next to
// seed a shadow build that production is not yet reading from.
const LIBRARY_SCHEMA = process.env.LIBRARY_SCHEMA || "library";

function createSupabaseClient(url: string, key: string) {
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
    "Content-Profile": LIBRARY_SCHEMA,
    "Accept-Profile": LIBRARY_SCHEMA,
  };

  return {
    url,
    headers,

    async upsert(
      table: string,
      rows: Record<string, unknown>[],
      options?: { onConflict?: string }
    ): Promise<{ data: Record<string, unknown>[] | null; error: string | null }> {
      if (rows.length === 0) return { data: [], error: null };

      const conflictTarget = options?.onConflict || (table === "laws" ? "slug" : "id");
      const urlWithConflict = `${url}/rest/v1/${table}?on_conflict=${conflictTarget}`;

      try {
        const resp = await fetch(urlWithConflict, {
          method: "POST",
          headers: {
            ...headers,
            Prefer: "return=representation,resolution=merge-duplicates"
          },
          body: JSON.stringify(rows),
        });

        if (!resp.ok) {
          const body = await resp.text();
          return { data: null, error: `${resp.status}: ${body}` };
        }

        const data = await resp.json();
        return { data: Array.isArray(data) ? data : [data], error: null };
      } catch (err) {
        return { data: null, error: (err as Error).message };
      }
    },

    async delete(table: string, filter: Record<string, string>): Promise<{ error: string | null }> {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(filter)) {
        params.append(key, value);
      }
      // PostgREST refuses an unfiltered DELETE (400). When no filter is given,
      // match every row via a "<pk> not null" predicate so --clean actually clears
      // the table. `laws` has no `id` column (its PK is `slug`); every other library
      // table has `id`. Using the wrong column 400s ("column ... does not exist").
      if (params.toString() === "") {
        params.append(table === "laws" ? "slug" : "id", "not.is.null");
      }

      try {
        const resp = await fetch(`${url}/rest/v1/${table}?${params.toString()}`, {
          method: "DELETE",
          headers,
        });
        if (!resp.ok) {
          const body = await resp.text();
          return { error: `${resp.status}: ${body}` };
        }
        return { error: null };
      } catch (err) {
        return { error: (err as Error).message };
      }
    },

    async rpc(
      functionName: string,
      params: Record<string, unknown> = {},
    ): Promise<{ data: unknown; error: string | null }> {
      try {
        const resp = await fetch(`${url}/rest/v1/rpc/${functionName}`, {
          method: "POST",
          headers: {
            ...headers,
            // Library rows use the private `library` schema, but the narrowly
            // granted RPC facade is deliberately in `public` for PostgREST.
            "Content-Profile": "public",
            "Accept-Profile": "public",
          },
          body: JSON.stringify(stripNul(params)),
        });
        if (!resp.ok) {
          const body = await resp.text();
          return { data: null, error: `${resp.status}: ${body}` };
        }
        const text = await resp.text();
        return { data: text ? JSON.parse(text) : null, error: null };
      } catch (err) {
        return { data: null, error: (err as Error).message };
      }
    },
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// Batch upsert helper
// ══════════════════════════════════════════════════════════════════════════════

const BATCH_SIZE = 100;

// Postgres `text`/`jsonb` cannot store NUL (U+0000); PostgREST rejects it with
// 22P05 "unsupported Unicode escape sequence". Scanned/HTML/PDF-extracted source
// (decrees, feqh) contains stray NULs — strip them from every string value,
// recursing into arrays/objects, before upserting.
function stripNul<T>(value: T): T {
  if (typeof value === "string") return value.split(String.fromCharCode(0)).join("") as unknown as T;
  if (Array.isArray(value)) return value.map(stripNul) as unknown as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = stripNul(v);
    return out as unknown as T;
  }
  return value;
}

/**
 * An append-free representation of the rows that a dry seed would submit to
 * PostgREST.  It is deliberately created only in a fresh directory outside
 * this developer pack: this is an inspection artefact, not another seed
 * input, and it must never silently replace an earlier audit snapshot.
 */
export interface DrySeedJsonlExporter {
  readonly outputDir: string;
  readonly rowCounts: Readonly<Record<string, number>>;
  write(table: string, rows: Record<string, unknown>[]): void;
}

export function pathIsWithin(
  candidate: string,
  parent: string,
  pathApi: Pick<typeof path, "relative" | "isAbsolute" | "sep"> = path,
): boolean {
  const relative = pathApi.relative(parent, candidate);
  // On Windows, a different volume returns an absolute path (D:\\audit)
  // rather than ../audit. It is outside the package, not inside it.
  return relative === "" || (!pathApi.isAbsolute(relative)
    && !relative.startsWith(`..${pathApi.sep}`) && relative !== "..");
}

/**
 * Creates a brand-new audit directory. The caller must select an absolute
 * path whose existing parent resolves outside the developer package.  The
 * check resolves the parent first, so a symlink cannot smuggle output back
 * into the package; no existing output directory or JSONL file is reused.
 */
export function createDrySeedJsonlExporter(
  requestedDir: string,
  protectedProjectRoot: string,
): DrySeedJsonlExporter {
  if (!path.isAbsolute(requestedDir)) {
    throw new Error("--dry-seed-jsonl-dir must be an absolute path outside the developer package.");
  }

  const outputDir = path.resolve(requestedDir);
  if (fs.existsSync(outputDir)) {
    throw new Error(`Refusing to reuse existing dry-seed output directory: ${outputDir}`);
  }

  const parentDir = path.dirname(outputDir);
  if (!fs.existsSync(parentDir) || !fs.statSync(parentDir).isDirectory()) {
    throw new Error(`Dry-seed output parent must already exist and be a directory: ${parentDir}`);
  }

  const realParent = fs.realpathSync(parentDir);
  const webRoot = path.resolve(protectedProjectRoot);
  const candidateBundleRoot = path.dirname(webRoot);
  const bundleRoot = path.basename(webRoot) === "web"
    && fs.existsSync(path.join(candidateBundleRoot, "MANIFEST.json"))
    && fs.existsSync(path.join(candidateBundleRoot, "corpus"))
    && fs.existsSync(path.join(candidateBundleRoot, "sample"))
    ? candidateBundleRoot : webRoot;
  const realProjectRoot = fs.realpathSync(bundleRoot);
  if (pathIsWithin(realParent, realProjectRoot)) {
    throw new Error("Refusing dry-seed output inside the developer package.");
  }

  fs.mkdirSync(outputDir, { mode: 0o700 });
  const rowCounts: Record<string, number> = {};

  return {
    outputDir,
    rowCounts,
    write(table, rows) {
      const filePath = path.join(outputDir, `${table}.jsonl`);
      // `wx` is intentional: a future call for the same table must fail
      // rather than append a second, ambiguous snapshot.
      const body = rows.map((row) => JSON.stringify(row)).join("\n");
      fs.writeFileSync(filePath, body.length > 0 ? `${body}\n` : "", { encoding: "utf8", flag: "wx", mode: 0o600 });
      rowCounts[table] = rows.length;
    },
  };
}

async function batchUpsert(
  client: NonNullable<typeof supabaseClient>,
  table: string,
  rows: Record<string, unknown>[],
  dryRun: boolean,
  stats: SeedStats,
  errors: string[],
  drySeedExporter?: DrySeedJsonlExporter,
): Promise<void> {
  if (dryRun) {
    // Match the actual live payload shape: live upserts strip NUL characters
    // before serialisation, so a dry snapshot must do the same.
    drySeedExporter?.write(table, rows.map(stripNul));
    if (rows.length === 0) return;
    console.log(`    [DRY RUN] Would insert ${rows.length} rows into ${table}`);
    stats.inserted += rows.length;
    return;
  }

  if (rows.length === 0) return;

  // Upsert a slice; on failure, split-and-retry down to a single row. This both
  // shrinks the payload past a Postgres statement timeout (57014) AND isolates a
  // single offending row so one bad row no longer fails its whole 100-row batch.
  async function upsertSlice(slice: Record<string, unknown>[]): Promise<void> {
    if (slice.length === 0) return;
    const { error } = await client.upsert(table, slice.map(stripNul));
    if (!error) {
      stats.inserted += slice.length;
      return;
    }
    if (slice.length > 1) {
      const mid = Math.floor(slice.length / 2);
      await upsertSlice(slice.slice(0, mid));
      await upsertSlice(slice.slice(mid));
      return;
    }
    // Single row still failing → record and move on (don't abort the whole seed).
    console.error(`\n    ✗ Row failed in ${table}: ${error}`);
    errors.push(`${table} row: ${error}`);
    stats.errors += 1;
  }

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const batch = rows.slice(i, i + BATCH_SIZE);
    const progress = Math.min(i + BATCH_SIZE, rows.length);
    process.stdout.write(`    → ${table}: ${progress}/${rows.length} rows\r`);
    await upsertSlice(batch);
  }

  console.log(`    ✓ ${table}: ${stats.inserted} inserted, ${stats.errors} errors`);
}

// ══════════════════════════════════════════════════════════════════════════════
// Deterministic UUID (UUIDv5-style) for child rows whose PK/FK columns are `uuid`
// on the live schema (chapters.id, articles.chapter_id, article_amendments.id,
// decree_pages.id, principle_paragraphs.id, feqh_chapters.id, feqh_sections.id +
// chapter_id, feqh_blocks.section_id). Derived string keys like `${lawId}__ch-N`
// are NOT valid uuids; hashing them to a stable uuid keeps parent↔child FKs
// consistent AND is idempotent across re-seeds. Passthrough if already a uuid.
// ══════════════════════════════════════════════════════════════════════════════
export function toUuid(key: string): string {
  if (/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(key)) {
    return key.toLowerCase();
  }
  const h = crypto.createHash("sha1").update(key).digest();
  h[6] = (h[6] & 0x0f) | 0x50; // version 5
  h[8] = (h[8] & 0x3f) | 0x80; // RFC-4122 variant
  const hex = h.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Make collId__pr-number identities unique without changing the one existing
 * row that the former Map last-wins behaviour retained. Earlier duplicates get
 * a deterministic, source-order-derived suffix; their source number/text stay
 * untouched, and the returned ids always fit principles.id varchar(150).
 */
function resolveLastWinsStringIds(legacyIds: readonly string[], label: string): string[] {
  const totals = new Map<string, number>();
  for (const id of legacyIds) totals.set(id, (totals.get(id) || 0) + 1);

  const seen = new Map<string, number>();
  const resolved = new Set<string>();
  return legacyIds.map((legacyId) => {
    const occurrence = (seen.get(legacyId) || 0) + 1;
    seen.set(legacyId, occurrence);
    const total = totals.get(legacyId) || 0;

    // The final occurrence is the exact row preserved by the old Map.
    if (total === 1 || occurrence === total) {
      if (resolved.has(legacyId)) throw new Error(`${label} id collision: ${legacyId}`);
      resolved.add(legacyId);
      return legacyId;
    }

    // The occurrence is fixed by source order; the hash keeps a long base from
    // eating the suffix, while avoiding a made-up legal locator in the id.
    const suffix = `__dup-${toUuid(`${legacyId}::${occurrence}`).replace(/-/g, "").slice(0, 12)}`;
    const id = `${legacyId.slice(0, 150 - suffix.length)}${suffix}`;
    if (resolved.has(id)) throw new Error(`generated ${label} id collision: ${id}`);
    resolved.add(id);
    return id;
  });
}

export function resolvePrecedentPrincipleIds(legacyIds: readonly string[]): string[] {
  return resolveLastWinsStringIds(legacyIds, "principle");
}

// The historic seeder used a Map keyed by each UUID/text identity, preserving
// only the final source occurrence. Keep that surviving id byte-for-byte while
// assigning deterministic ids to earlier occurrences. This is identity repair,
// not a legal locator: source numbers, titles, and text are never altered.
export function resolveLawChapterIds(legacyIds: readonly string[]): string[] {
  const totals = new Map<string, number>();
  for (const id of legacyIds) totals.set(id, (totals.get(id) || 0) + 1);

  const seen = new Map<string, number>();
  const resolved = new Set<string>();
  return legacyIds.map((legacyId) => {
    const occurrence = (seen.get(legacyId) || 0) + 1;
    seen.set(legacyId, occurrence);
    const total = totals.get(legacyId) || 0;
    const id = total === 1 || occurrence === total
      ? legacyId
      : toUuid(`${legacyId}::law-chapter-duplicate::${occurrence}`);
    if (resolved.has(id)) throw new Error(`generated law chapter id collision: ${id}`);
    resolved.add(id);
    return id;
  });
}

export function resolveLawArticleIds(legacyIds: readonly string[]): string[] {
  return resolveLastWinsStringIds(legacyIds, "law article");
}

/**
 * Preserve the historic Map survivor for decree page identities while making
 * prior same-number page occurrences stable UUIDs. Page numbers and content
 * remain source values; the alternate UUID is only a storage identity.
 */
export function resolveDecreePageIds(legacyIds: readonly string[]): string[] {
  const totals = new Map<string, number>();
  for (const id of legacyIds) totals.set(id, (totals.get(id) || 0) + 1);

  const seen = new Map<string, number>();
  const resolved = new Set<string>();
  return legacyIds.map((legacyId) => {
    const occurrence = (seen.get(legacyId) || 0) + 1;
    seen.set(legacyId, occurrence);
    const total = totals.get(legacyId) || 0;
    const id = total === 1 || occurrence === total
      ? legacyId
      : toUuid(`${legacyId}::decree-page-duplicate::${occurrence}`);
    if (resolved.has(id)) throw new Error(`generated decree page id collision: ${id}`);
    resolved.add(id);
    return id;
  });
}

/**
 * N2.7 (the owner's «الميثاق» ٢ and ٣): integer columns take a whole integer
 * inside the int4 range, or the fallback — never the first number of a range
 * («1439-1441» used to load as 1439) — and every varchar cap is reported, not
 * silent. The cut itself is the old `.substring(0, max)`, so the loaded values
 * and ids are unchanged. See src/lib/library/seedValues.ts. Reset per
 * seedLibrary() run; the report lands in seed-result.json and
 * seed-value-report.json.
 */
const values = createSeedValueReport();
const cap = values.cap;

/**
 * Instrument types the decrees_circulars CHECK constraint accepts. MUST stay in
 * sync with supabase/migrations/20260729_decree_instrument_taxonomy.sql. The
 * three legacy values are included because existing rows still carry them.
 */
const ALLOWED_DECREE_TYPES = new Set([
  "royal", "cabinet", "circular",
  "royal_decree", "royal_order", "supreme_order", "supreme_directive", "decree",
  "cabinet_decision", "ministerial_decision", "economic_council_decision",
  "administrative_decision", "decision",
  "rules", "principles", "regulation", "standards", "guide", "policy",
  "instructions", "organization", "interpretation", "law",
  "unknown",
]);

const ALLOWED_ARTICLE_STATUSES = new Set([
  "active", "amended", "repealed", "suspended", "added", "merged", "status_undeclared",
]);

/** Parser-independent boundary guard: never persist a missing article state as active. */
export function resolveSeedArticleStatus(rawValue: unknown): string {
  const status = rawValue == null ? "" : String(rawValue).trim();
  if (status === "") return "status_undeclared";
  if (!ALLOWED_ARTICLE_STATUSES.has(status)) {
    throw new Error(`unknown article status "${status}" at seed boundary`);
  }
  return status;
}

/**
 * Identity continuity is deliberately distinct from the status persisted for
 * display/search. Pre-57 parses collapsed missing article status to active;
 * the parser now carries provenance so that correcting the status does not
 * create a second article row on an upsert. This helper is never DB metadata.
 */
export function resolveArticleIdentityStatus(article: Record<string, unknown>): string {
  const status = resolveSeedArticleStatus(article.status);
  if (article.status_provenance === "missing") return "active";
  if (article.status_provenance === "synthetic_parent_legacy") {
    return resolveSeedArticleStatus(article.status_legacy_identity);
  }
  return status;
}

/**
 * «مكرر» (owner file 18, «خامساً» 4): the parser's `number_label` («23 مكرر»,
 * «9 مكرر 2») → the id part `23-mukarrar` / `9-mukarrar-2`. ASCII on purpose:
 * article ids travel in URLs and graph keys. null for any other label.
 */
export function mukarrarIdPart(label: unknown): string | null {
  if (typeof label !== "string") return null;
  const m = label.trim().match(/^(\d+) مكرر(?: (\d+))?$/u);
  if (!m) return null;
  return m[2] ? `${m[1]}-mukarrar-${m[2]}` : `${m[1]}-mukarrar`;
}

/** The article's printed number as stored in articles.number: the «مكرر» label, else the number ("0" = none). */
export function articleNumberText(article: Record<string, unknown>): string {
  return mukarrarIdPart(article.number_label) ? String(article.number_label) : String(article.number || "0");
}

/**
 * The number part of an article id: the printed number, or `i<index in its
 * chapter>` for an article without one (parse-laws.ts uses 0 as "no number").
 * A «مكرر» article is keyed by its label (`23-mukarrar`), not by its position:
 * until 2026-11-20 it had no number and took `i<index>`, so its id moved
 * whenever an article was added before it (one-time id change, file 18).
 */
export function articleBaseNum(article: Record<string, unknown>, chapterArticles: readonly unknown[]): string {
  const mukarrar = mukarrarIdPart(article.number_label);
  if (mukarrar) return mukarrar;
  const n = article.number;
  const hasRealNumber = n !== null && n !== undefined && n !== 0;
  return hasRealNumber ? String(n) : `i${chapterArticles.indexOf(article)}`;
}

/** How many articles of ONE law share each `__art-<N>` number. */
export function countLawArticleBaseNums(chapters: readonly any[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const ch of chapters || []) {
    const articles = (ch?.articles || []) as any[];
    for (const art of articles) {
      const base = articleBaseNum(art, articles);
      counts.set(base, (counts.get(base) || 0) + 1);
    }
  }
  return counts;
}

/**
 * Article identity core (owner report 2026-11-09, problem 2). The status is
 * NOT part of an article's id: `__art-<N>` stays the same when the article is
 * later amended, repealed or restored, so links, saved items and the loader's
 * upsert keep pointing at one row instead of leaving the old row behind.
 *
 * The status suffix is kept only as a tie-breaker inside a law where two or
 * more articles share one number (a repealed article 10 and an added article
 * 10): those keep their historic ids `__art-10` / `__art-10-added` exactly.
 * Further duplicates still fall back to the chapter/position suffix.
 */
export function articleIdentityCore(baseNum: string, identityStatus: string, sharedNumber: boolean): string {
  const base = `__art-${baseNum}`;
  if (!sharedNumber || identityStatus === "active") return base;
  return `${base}-${identityStatus}`;
}

/**
 * A decree page's number (owner report 2026-11-09, problem 1). page_number is
 * an integer column; a file that numbers its units 32.1 or 40.11 used to fail
 * the whole row. The whole part goes to page_number, the printed label to
 * number_text, and the source order to order_index (the reader sorts by
 * page_number, then order_index). The page id still uses the printed value,
 * so 32.1 never takes page 32's id.
 */
export function decreePageNumber(raw: unknown): { page_number: number; number_text: string | null } {
  if (raw === null || raw === undefined || raw === "" || raw === 0) return { page_number: 0, number_text: null };
  const label = String(raw).trim();
  const n = Number(label);
  if (Number.isInteger(n) && n >= -2147483648 && n <= 2147483647) return { page_number: n, number_text: null };
  if (Number.isFinite(n) && Math.abs(n) <= 2147483647) return { page_number: Math.trunc(n), number_text: label };
  return { page_number: 0, number_text: label || null };
}

/** Source-order rank for every article in a law, independent of printed numbers. */
export function buildArticleOrderByRef(chapters: any[]): Map<any, number> {
  const orderByArticle = new Map<any, number>();
  const flat = (chapters || []).flatMap((chapter: any, ci: number) =>
    ((chapter?.articles || []) as any[]).map((article, ai) => ({ article, ci, ai })),
  );
  flat
    .sort((left, right) =>
      (left.article.source_index ?? Number.MAX_SAFE_INTEGER) - (right.article.source_index ?? Number.MAX_SAFE_INTEGER)
      || left.ci - right.ci || left.ai - right.ai,
    )
    .forEach(({ article }, order) => orderByArticle.set(article, order));
  return orderByArticle;
}

/**
 * Two-level chapters (owner-approved 2026-10-04): `level` and
 * `parent_chapter_id` for every chapter row of ONE law.
 *
 * The parser links a level-2 chapter to its level-1 heading by source position
 * (`parent_source_index` = the heading's `source_index`). Chapter UUIDs are
 * allocated separately (number + occurrence, resolveLawChapterIds), so the map
 * goes source_index → the RESOLVED id of the chapter at that position, built
 * for the whole law before any row is linked.
 *
 * Never guessed: a level-2 chapter keeps `parent_chapter_id: null` when its
 * parent_source_index is missing, matches no chapter, matches more than one,
 * points at itself, or points at a chapter that is not level 1. A level-1
 * chapter never has a parent. Parse output from before the `level` field
 * (no `level` key) yields level 1 / null for every chapter.
 *
 * @param chapters    the law's parsed chapters, in the order the ids were allocated
 * @param chapterIds  the resolved chapter UUIDs, index-aligned with `chapters`
 */
export function resolveChapterHierarchy(
  chapters: ReadonlyArray<{ source_index?: unknown; level?: unknown; parent_source_index?: unknown } | null | undefined>,
  chapterIds: readonly string[],
): Array<{ level: 1 | 2; parent_chapter_id: string | null }> {
  if (chapters.length !== chapterIds.length) {
    throw new Error(`chapter hierarchy: ${chapters.length} chapters but ${chapterIds.length} ids`);
  }
  const levels = chapters.map((ch): 1 | 2 => (ch?.level === 2 || ch?.level === "2" ? 2 : 1));
  // null marks a source position held by more than one chapter: ambiguous.
  const idBySourceIndex = new Map<number, string | null>();
  chapters.forEach((ch, ci) => {
    const at = ch?.source_index;
    if (typeof at !== "number" || !Number.isInteger(at)) return;
    idBySourceIndex.set(at, idBySourceIndex.has(at) ? null : chapterIds[ci]);
  });
  const levelById = new Map<string, 1 | 2>();
  chapterIds.forEach((id, ci) => levelById.set(id, levels[ci]));

  return chapters.map((ch, ci) => {
    const level = levels[ci];
    if (level !== 2) return { level, parent_chapter_id: null };
    const parentAt = ch?.parent_source_index;
    if (typeof parentAt !== "number" || !Number.isInteger(parentAt)) return { level, parent_chapter_id: null };
    const parentId = idBySourceIndex.get(parentAt) ?? null;
    if (!parentId || parentId === chapterIds[ci] || levelById.get(parentId) !== 1) {
      return { level, parent_chapter_id: null };
    }
    return { level, parent_chapter_id: parentId };
  });
}

/**
 * Chapter rows in upsert order: every row without a parent first, then the
 * rows that reference one — stable within each group. batchUpsert writes its
 * slices one after another (and its split-and-retry keeps that order), so by
 * the time a level-2 row is sent, its level-1 parent is already committed and
 * the parent_chapter_id foreign key holds, whatever the batch boundaries.
 */
export function orderChapterRowsParentsFirst<T extends { parent_chapter_id?: unknown }>(rows: readonly T[]): T[] {
  return [
    ...rows.filter((row) => row.parent_chapter_id == null),
    ...rows.filter((row) => row.parent_chapter_id != null),
  ];
}

// ══════════════════════════════════════════════════════════════════════════════
// Seed: LAWS
// ══════════════════════════════════════════════════════════════════════════════

export async function seedLaws(
  client: NonNullable<typeof supabaseClient>,
  data: Record<string, unknown>,
  dryRun: boolean,
  errors: string[],
  clean: boolean,
  drySeedExporter?: DrySeedJsonlExporter,
  /**
   * Delivery 30-Nov §2.3 (`--regulation-sections`), default off. Off: the
   * rows are exactly what they were before §2.3. On: the laws.json must come
   * from `parse-laws --regulation-sections` (its `regulation_sections`
   * marker), every article_regulations row carries link_basis and
   * implements_article, and the law's «لائحة عامة» items become rows with
   * article_id NULL — which needs migration 20261220_75 first.
   */
  options: { regulationSections?: boolean } = {},
): Promise<SeedStats[]> {
  const allStats: SeedStats[] = [];
  const laws = (data.laws || []) as any[];
  const regulationSections = options.regulationSections === true;
  if (regulationSections !== ((data as Record<string, unknown>).regulation_sections === true)) {
    throw new Error(
      regulationSections
        ? `${REGULATION_SECTIONS_FLAG}: this laws.json was not parsed with ${REGULATION_SECTIONS_FLAG} — re-parse it with the flag; refusing to build rows.`
        : `this laws.json was parsed with ${REGULATION_SECTIONS_FLAG}: seed it with the same flag (and migration 20261220_75 applied); without it its «لائحة عامة» items would be dropped. Refusing to build rows.`,
    );
  }

  // Direct callers cannot bypass the file-bound preflight and publish a
  // source whose type review is still open, even under a permissive overlay.
  if (!dryRun) {
    const unresolvedTypes = findUnresolvedLawTypeReviews(data);
    if (unresolvedTypes.length > 0) {
      throw new Error(`${unresolvedTypes.length} law type-review marker(s) remain unresolved; no live law seed: ${unresolvedTypes.slice(0, 3).join(", ")}`);
    }
  }

  assertPublicCorpusRows(data, "laws");
  console.log(`\n🏛️  Seeding ${laws.length} laws...\n`);

  if (clean && !dryRun) {
    console.log("    🧹 Cleaning laws tables (delete before insert)...");
    // FK-safe order: children first.
    for (const t of ["article_amendments", "article_regulations", "articles", "chapters", "laws"]) {
      const { error } = await client.delete(t, {});
      if (error) {
        console.error(`    ✗ clean ${t}: ${error}`);
        errors.push(`clean ${t}: ${error}`);
      }
    }
  }

  const lawRows: Record<string, unknown>[] = [];
  const chapterRows: Record<string, unknown>[] = [];
  const articleRows: Record<string, unknown>[] = [];
  const amendmentRows: Record<string, unknown>[] = [];
  const regulationRows: Record<string, unknown>[] = [];

  // Allocate all child identities before writing rows. The previous per-row
  // construction then Map-deduplication lost the earlier occurrence whenever a
  // law restarted its chapter/article numbers. This plan deliberately retains
  // the old last-wins id for the final occurrence and gives only earlier source
  // rows deterministic identities, so existing surviving records are stable.
  const identityPlans = new Map<any, { chapterIds: string[]; articleIds: string[][] }>();
  const legacyChapterIds: string[] = [];
  const legacyArticleIds: string[] = [];

  for (const law of laws) {
    const lawId = String(law.slug || law.id);
    if (lawId.includes("EXTRACTION_REPORT")) continue;
    const chapters = (law.chapters || []) as any[];
    const articleIds: string[][] = [];
    const chapterIds: string[] = [];
    const seenArtIds = new Set<string>();
    const baseNumCounts = countLawArticleBaseNums(chapters);
    const buildArtId = (core: string) => {
      const full = `${lawId}${core}`;
      if (full.length <= 150) return full;
      return `${lawId.substring(0, Math.max(0, 150 - core.length))}${core}`;
    };

    for (let ci = 0; ci < chapters.length; ci++) {
      const ch = chapters[ci];
      // Match the prior identity exactly (including its index fallback), then
      // resolve duplicates in one corpus-wide, source-order pass below.
      const legacyChapterId = toUuid(`${lawId}__ch-${ch.number ?? chapters.indexOf(ch)}`);
      chapterIds.push(legacyChapterId);
      legacyChapterIds.push(legacyChapterId);

      const articles = (ch.articles || []) as any[];
      articleIds.push([]);
      for (const art of articles) {
        const baseNum = articleBaseNum(art, articles);
        const identityStatus = resolveArticleIdentityStatus(art);
        let artCore = articleIdentityCore(baseNum, identityStatus, (baseNumCounts.get(baseNum) || 0) > 1);
        let artId = buildArtId(artCore);
        if (seenArtIds.has(artId)) {
          artCore = `${artCore}__ch${ch.number ?? "x"}_i${articles.indexOf(art)}`;
          artId = buildArtId(artCore);
        }
        seenArtIds.add(artId);
        articleIds[ci].push(artId);
        legacyArticleIds.push(artId);
      }
    }
    identityPlans.set(law, { chapterIds, articleIds });
  }

  const resolvedChapterIds = resolveLawChapterIds(legacyChapterIds);
  const resolvedArticleIds = resolveLawArticleIds(legacyArticleIds);
  let chapterIdCursor = 0;
  let articleIdCursor = 0;
  for (const law of laws) {
    const lawId = String(law.slug || law.id);
    if (lawId.includes("EXTRACTION_REPORT")) continue;
    const plan = identityPlans.get(law);
    if (!plan) throw new Error(`missing law identity plan: ${lawId}`);
    for (let ci = 0; ci < plan.chapterIds.length; ci++) {
      plan.chapterIds[ci] = resolvedChapterIds[chapterIdCursor++];
      for (let ai = 0; ai < plan.articleIds[ci].length; ai++) {
        plan.articleIds[ci][ai] = resolvedArticleIds[articleIdCursor++];
      }
    }
  }
  if (chapterIdCursor !== legacyChapterIds.length || articleIdCursor !== legacyArticleIds.length) {
    throw new Error("law identity plan cursor mismatch");
  }

  for (const law of laws) {
    const lawId = String(law.slug || law.id);
    if (lawId.includes("EXTRACTION_REPORT")) continue;

    lawRows.push({
      slug: cap("laws", "slug", lawId, lawId, 200),
      title: law.title,
      title_en: law.title_en || "",
      type: cap("laws", "type", lawId, law.type || "نظام", 50),
      description: law.description || law.title || "",
      section_code: cap("laws", "section_code", lawId, String(law.section_code || ""), 20),
      section_name: cap("laws", "section_name", lawId, String(law.section_name || ""), 200),
      issuing_body: cap("laws", "issuing_body", lawId, String(law.issuing_body || ""), 200),
      issuing_instrument: cap("laws", "issuing_instrument", lawId, String(law.issuance_decree || ""), LIBRARY_RAISED_CAPS["laws.issuing_instrument"]),
      issue_date_hijri: cap("laws", "issue_date_hijri", lawId, String(law.issuance_date || ""), 20),
      issue_date_gregorian: cap("laws", "issue_date_gregorian", lawId, String(law.issue_date_gregorian || ""), 20),
      // ك-12 (2026-08-24): the parser now extracts all 5 effective-date-family
      // fields (see ParsedLaw in parse-laws.ts), but only 2 of the 5 have a
      // real DB column today — publication_date_hijri/effective_date_hijri
      // (20260626_legal_library_schema.sql:83-84). The other 3
      // (*_gregorian, effective_date_note) are written by migration
      // 20260824_laws_effective_date_gregorian_columns.sql, NOT YET APPLIED
      // — do not map them here until that migration lands, or every law row
      // fails to upsert (unknown column). `null` here means "not stated in
      // the source" (rule ق-2), so it's passed through as-is, not `|| ""`.
      publication_date_hijri: law.publication_date_hijri ?? null,
      effective_date_hijri: law.effective_date_hijri ?? null,
      total_articles: law.total_articles || 0,
      // N1.2: joined under the REGULATION_PREAMBLE marker, never `***` — the
      // file template uses `***` rules itself (src/lib/library/splitPreamble.ts).
      preamble: joinStoredPreamble(law.preamble, law.regulation_preamble),
      // N2.2: library.laws.summary_brief (the card's موجز) is GENERATED from
      // this preamble by 20261025_20 — never send it: a generated column
      // refuses a value, and every loader fills it by writing the preamble.
      // N2.5: so is catalogue_recency_key (20261025_40), from latest_update
      // and issue_date_hijri below — never send it either.
      has_merged_regulation: law.has_executive_reg || false,
      // Owner 2026-11-06 item 4: the card fields of merged_regulation_details
      // (jsonb, server-only). REQUIRES migration 20261109_20 — the owner
      // loader's preflight stops before the first write without it. Written on
      // every load, so the «يشتمل على» names never go stale after a load.
      merged_regulations: Array.isArray(law.merged_regulations) && law.merged_regulations.length
        ? law.merged_regulations
        : null,
      // The owner's own links (superseded_by, repealed_by, affected_laws, …),
      // normalised by the parser (src/lib/library/ownerLinks.ts). jsonb,
      // server-only, REQUIRES migration 20261118_10 — the owner loader's
      // preflight stops before the first write without it. Written on every
      // load, so a link the owner removes leaves the graph on the next pass.
      owner_links: Array.isArray(law.owner_links) && law.owner_links.length ? law.owner_links : null,
      status: cap("laws", "status", lawId, law.law_status || "status_undeclared", 30),
      boe_source_url: cap("laws", "boe_source_url", lawId, String(law.boe_source_url || law.boe_url || ""), 500),
      official_source_url: cap("laws", "official_source_url", lawId, String(law.official_source_url || ""), LIBRARY_RAISED_CAPS["laws.official_source_url"]),
      // ب-114: jsonb column — pass the structured object through as-is. The prior
      // String(...).substring(500) both stringified it to "[object Object]" and could
      // truncate mid-structure, corrupting the JSON; article_status_summary is only
      // ever a small per-status count map, so no length cap is needed.
      article_status_summary: (law.article_status_summary && typeof law.article_status_summary === "object")
        ? law.article_status_summary
        : {},
      // ب-127: same jsonb-passthrough idiom as article_status_summary above — column
      // already existed on library.laws (latest_update jsonb), just never populated.
      latest_update: (law.latest_update && typeof law.latest_update === "object")
        ? law.latest_update
        : null,
      law_guid: cap("laws", "law_guid", lawId, String(law.law_guid || ""), 100),
      // Registry identity and parent linkage are deliberately separate from
      // BOE's law_guid namespace. Empty source values become SQL NULL so a
      // partial UNIQUE index can reject only real identity collisions.
      instrument_id: cap("laws", "instrument_id", lawId, String(law.instrument_id || "").trim(), 100) || null,
      parent_law_id: cap("laws", "parent_law_id", lawId, String(law.parent_law_id || "").trim(), 100) || null,
      parent_law: String(law.parent_law || "").trim() || null,
      enabling_article: String(law.enabling_article || "").trim() || null,
      // Owner file 18, item 4: the frontmatter summaries. REQUIRES migration
      // 20261129_70 (the owner loader's preflight stops before the first write
      // without it). The frontmatter's summary_brief goes to summary_card:
      // summary_brief itself is GENERATED (the card's موجز — the reviewed
      // summary_card first, else the 📝 block of the preamble) and refuses a
      // value. Written on every load, so a removed summary leaves on the next.
      summary: typeof law.summary === "string" && law.summary.trim() ? law.summary : null,
      summary_card: typeof law.summary_brief === "string" && law.summary_brief.trim() ? law.summary_brief : null,
      summary_status: law.summary_status === "draft" || law.summary_status === "reviewed" ? law.summary_status : null,
      summary_reviewed_at: typeof law.summary_reviewed_at === "string" && /^\d{4}-\d{2}-\d{2}$/.test(law.summary_reviewed_at)
        ? law.summary_reviewed_at
        : null,
      // needs_human_review / review_reason are no longer written as columns
      // (2026-10-04): internal by library contract 1.6, and a column on a
      // public table is readable with the anon key. The ب-139 audit report
      // (reviewFlagged, below) reads the source, not the database.
    });

    const chapters = (law.chapters || []) as any[];
    const plan = identityPlans.get(law);
    if (!plan) throw new Error(`missing law identity plan: ${lawId}`);
    const articleOrderByRef = buildArticleOrderByRef(chapters);
    // Built for the whole law first: a level-2 chapter's parent is looked up by
    // the parent's source position among THIS law's resolved chapter ids.
    const hierarchy = resolveChapterHierarchy(chapters, plan.chapterIds);
    for (let ci = 0; ci < chapters.length; ci++) {
      const ch = chapters[ci];
      const chapterId = plan.chapterIds[ci];
      chapterRows.push({
        id: chapterId,
        law_slug: cap("chapters", "law_slug", chapterId, lawId, 200),
        number: ch.number || 0,
        title: ch.title || "",
        order_index: ch.number || 0,
        // REQUIRES migration 20261004_02_library_chapter_levels.sql: without
        // these two columns every chapter upsert fails (unknown column). Always
        // written — a re-seed must also turn a removed level back into 1/null.
        level: hierarchy[ci].level,
        parent_chapter_id: hierarchy[ci].parent_chapter_id,
        // Owner file 19 Nov §1.9 — REQUIRES migration 20261130_30 (loader
        // preflight): the merged regulation's name, null outside a block.
        regulation_ref: ch.regulation_ref ?? null,
      });

      const articles = (ch.articles || []) as any[];
      for (let ai = 0; ai < articles.length; ai++) {
        const art = articles[ai];
        // `??` only substitutes on null/undefined — but parse-laws.ts's own
        // `Number(artMeta.number || 0)` uses 0 as ITS "no real number"
        // sentinel, so `art.number ?? fallback` let every "no number"
        // article through as the literal number 0 instead of falling back to
        // the index. Confirmed on the real corpus (2026-08-21): 1,321
        // articles carry number:0, 15 laws have more than one — up to 368 in
        // a single file — so `art-0` collided repeatedly and the Map-based
        // dedup below kept only the last one (council review: Antigravity).
        const artId = plan.articleIds[ci][ai];

        const regs = (art.regulations || []) as any[];
        const amends = (art.amendments || []) as any[];

        articleRows.push({
          id: artId,
          law_slug: cap("articles", "law_slug", artId, lawId, 200),
          chapter_id: chapterId,
          number: cap("articles", "number", artId, articleNumberText(art), 20),
          number_text: cap("articles", "number_text", artId, art.number_text || "", LIBRARY_RAISED_CAPS["articles.number_text"]),
          title: art.title || "",
          status: cap("articles", "status", artId, resolveSeedArticleStatus(art.status), 30),
          text: art.text || "",
          free: art.free !== false,
          executive_reg_text: regs.map(r => r.text || "").join("\n\n") || null,
          executive_reg_ref: regs.map(r => r.ref || "").join(", ") || null,
          instrument: art.instrument || regs[0]?.instrument || null,
          order_index: articleOrderByRef.get(art) ?? 0,
          // Recovered history. Until these columns existed the parser extracted
          // this text and the seeder dropped it on the floor — and for the 1,613
          // repealed articles whose `text` is legitimately empty, that is the
          // whole article. NULL (not "") so "the source has none" stays
          // distinguishable from "the source has an empty one".
          original_text: art.original_text || null,
          historic_regulation_text: art.historic_regulation_text || null,
          // Quarantine only: excluded from the fts index by the migration and
          // never returned by any API route.
          unparsed_details: art.unparsed_details || null,
          // English courtesy translation — never authoritative, never
          // indexed into `fts`. NULL (not "") so "no English source" stays
          // distinguishable from "an empty one".
          title_en: art.title_en || null,
          text_en: art.text_en || null,
          english_text_status: art.text_en ? "unverified" : null,
          // Owner file 19 Nov §1.9 — REQUIRES migration 20261130_30 (loader
          // preflight): (law, regulation_ref, number) names an article of a
          // merged regulation; null for the law's own articles.
          regulation_ref: art.regulation_ref ?? null,
        });

        for (let ai = 0; ai < amends.length; ai++) {
          amendmentRows.push({
            // article_amendments.id is `uuid`; article_id (→ articles.id, text) stays.
            id: toUuid(`${artId}__amd-${ai}`),
            article_id: artId,
            date: cap("article_amendments", "date", `${artId}#amd-${ai}`, amends[ai].date || "", 30),
            source: amends[ai].decree || "",
            type: cap("article_amendments", "type", `${artId}#amd-${ai}`, amends[ai].type || "تعديل", 50),
            summary: amends[ai].summary || "",
            full_text: amends[ai].original_text || null,
            // Owner file 18, item 3 — REQUIRES migration 20261129_70 (the
            // owner loader's preflight stops before the first write without it).
            // position: the card's place in the article (the source order), so
            // the reader sorts by it and the count is the number of cards.
            decree_id: String(amends[ai].decree_id || "").trim() || null,
            paragraphs: String(amends[ai].paragraphs || "").trim() || null,
            text_status: amends[ai].text_status === "available" || amends[ai].text_status === "unavailable" ? amends[ai].text_status : null,
            position: ai,
            // l26 (library 2.7ب-3) — REQUIRES migration 20261226_30 (the owner
            // loader's preflight stops before the first write without it): a
            // card from a «تعديلات المادة» block, shown in its own fold.
            unmerged: amends[ai].unmerged === true,
          });
        }

        for (let ri = 0; ri < regs.length; ri++) {
          const r = regs[ri];
          regulationRows.push({
            // article_regulations.id is `uuid`; article_id (→ articles.id) stays.
            id: toUuid(`${artId}__reg-${ri}`),
            article_id: artId,
            law_slug: cap("article_regulations", "law_slug", `${artId}#reg-${ri}`, lawId, 200),
            system_article_number: cap("article_regulations", "system_article_number", `${artId}#reg-${ri}`, articleNumberText(art), 20),
            ref: cap("article_regulations", "ref", `${artId}#reg-${ri}`, String(r.ref || ""), 300),
            reg_num: r.regNum != null ? cap("article_regulations", "reg_num", `${artId}#reg-${ri}`, String(r.regNum), 50) : null,
            sort_key: cap("article_regulations", "sort_key", `${artId}#reg-${ri}`, String(r.sortKey || "99999"), 50),
            text: r.text || "",
            // Owner 2026-11-06 items 5/16: the anchor's own status, as the
            // parser read it. An anchor that states none is unknown, never
            // "active" (the detail API maps it to no badge).
            status: cap("article_regulations", "status", `${artId}#reg-${ri}`, r.status || "status_undeclared", 30),
            is_secondary_display: r.isSecondaryDisplay === true,
            // §2.3 — only under --regulation-sections (columns of 20261220_75):
            // without the flag the row has no such key, as before.
            ...(regulationSections
              ? {
                  link_basis: linkBasisOf(r.link_basis),
                  implements_article: typeof r.implements_article === "string" && r.implements_article.trim()
                    ? cap("article_regulations", "implements_article", `${artId}#reg-${ri}`, r.implements_article.trim(), 100)
                    : null,
                }
              : {}),
          });
        }
      }
    }

    // §2.3: the law's «لائحة عامة» — items of its REGULATION_SECTION spans,
    // attached to no article (article_id NULL, system_article_number NULL).
    // Ids from the law and the item's place: the library team warned that item
    // rows are renumbered between deliveries, so nothing may rely on them.
    if (regulationSections) {
      const docRegs = (Array.isArray(law.document_regulations) ? law.document_regulations : []) as any[];
      for (let di = 0; di < docRegs.length; di++) {
        const r = docRegs[di];
        const key = `${lawId}#docreg-${di}`;
        regulationRows.push({
          id: toUuid(`${lawId}__docreg-${di}`),
          article_id: null,
          law_slug: cap("article_regulations", "law_slug", key, lawId, 200),
          system_article_number: null,
          ref: cap("article_regulations", "ref", key, String(r.ref || ""), 300),
          reg_num: r.regNum != null ? cap("article_regulations", "reg_num", key, String(r.regNum), 50) : null,
          sort_key: cap("article_regulations", "sort_key", key, String(r.sortKey || "99999"), 50),
          text: r.text || "",
          status: cap("article_regulations", "status", key, r.status || "status_undeclared", 30),
          is_secondary_display: r.isSecondaryDisplay === true,
          link_basis: linkBasisOf(r.link_basis),
          implements_article: typeof r.implements_article === "string" && r.implements_article.trim()
            ? cap("article_regulations", "implements_article", key, r.implements_article.trim(), 100)
            : null,
        });
      }
    }
  }

  // Deduplicate arrays in memory to prevent ON CONFLICT DO UPDATE commands from trying to affect the same row twice in the same batch
  const uniqueLawRows = Array.from(new Map(lawRows.map(r => [r.slug, r])).values());
  const uniqueChapterRows = Array.from(new Map(chapterRows.map(r => [r.id, r])).values());
  const uniqueArticleRows = Array.from(new Map(articleRows.map(r => [r.id, r])).values());
  const uniqueAmendmentRows = Array.from(new Map(amendmentRows.map(r => [r.id, r])).values());
  const uniqueRegulationRows = Array.from(new Map(regulationRows.map(r => [r.id, r])).values());

  if (uniqueChapterRows.length !== chapterRows.length || uniqueArticleRows.length !== articleRows.length ||
      uniqueAmendmentRows.length !== amendmentRows.length || uniqueRegulationRows.length !== regulationRows.length) {
    throw new Error("law child identity collision after allocation");
  }

  const lawStats: SeedStats = { table: "laws", inserted: 0, skipped: 0, errors: 0 };
  await batchUpsert(client, "laws", uniqueLawRows, dryRun, lawStats, errors, drySeedExporter);
  allStats.push(lawStats);

  const chStats: SeedStats = { table: "chapters", inserted: 0, skipped: 0, errors: 0 };
  // Parents before children so parent_chapter_id's foreign key always holds.
  // Upsert only — chapters are never deleted here.
  await batchUpsert(client, "chapters", orderChapterRowsParentsFirst(uniqueChapterRows), dryRun, chStats, errors, drySeedExporter);
  allStats.push(chStats);

  const artStats: SeedStats = { table: "articles", inserted: 0, skipped: 0, errors: 0 };
  await batchUpsert(client, "articles", uniqueArticleRows, dryRun, artStats, errors, drySeedExporter);
  allStats.push(artStats);

  if (uniqueAmendmentRows.length > 0) {
    const amdStats: SeedStats = { table: "article_amendments", inserted: 0, skipped: 0, errors: 0 };
    await batchUpsert(client, "article_amendments", uniqueAmendmentRows, dryRun, amdStats, errors, drySeedExporter);
    allStats.push(amdStats);
  }

  if (uniqueRegulationRows.length > 0) {
    const regStats: SeedStats = { table: "article_regulations", inserted: 0, skipped: 0, errors: 0 };
    await batchUpsert(client, "article_regulations", uniqueRegulationRows, dryRun, regStats, errors, drySeedExporter);
    allStats.push(regStats);
  }

  return allStats;
}

// ══════════════════════════════════════════════════════════════════════════════
// Seed: DECREES
// ═══════════════════════════════════════════════════════════════════════════

export async function seedDecrees(
  client: NonNullable<typeof supabaseClient>,
  data: Record<string, unknown>,
  dryRun: boolean,
  errors: string[],
  clean: boolean,
  drySeedExporter?: DrySeedJsonlExporter,
): Promise<SeedStats[]> {
  const allStats: SeedStats[] = [];
  const decrees = (data.decrees || []) as any[];
  assertPublicCorpusRows(data, "decrees");

  console.log(`\n📋 Seeding ${decrees.length} decrees...\n`);

  if (clean && !dryRun) {
    console.log("    🧹 Cleaning decrees tables (delete before insert)...");
    for (const t of ["decree_pages", "decrees_circulars"]) {
      const { error } = await client.delete(t, {});
      if (error) {
        console.error(`    ✗ clean ${t}: ${error}`);
        errors.push(`clean ${t}: ${error}`);
      }
    }
  }

  const decreeRows: Record<string, unknown>[] = [];
  const pageRows: Record<string, unknown>[] = [];

  for (const dec of decrees) {
    const rawId = String(dec.id || dec.slug);
    if (rawId.includes("EXTRACTION_REPORT")) continue;

    // decrees_circulars.id is `uuid` and decree source ids are Arabic strings →
    // deterministic uuid (also makes re-seeds idempotent instead of duplicating).
    const decId = toUuid(rawId);

    // decrees_circulars.type has a CHECK allowing only royal|cabinet|circular.
    // Instrument type. The parser (lib/instrument.ts) now emits a precise value;
    // this asserts it is one the DB accepts rather than silently coercing.
    //
    // The old code clamped anything outside ('royal','cabinet','circular') to
    // "circular" — which is how every قرار وزاري (Ministerial Decision) ended up
    // stored as a mere circular. Silently rewriting a legal instrument type is
    // exactly the failure this program exists to remove, so an unexpected value
    // now fails loudly instead.
    const decType = String(dec.type || "unknown");
    if (!ALLOWED_DECREE_TYPES.has(decType)) {
      throw new Error(
        `decree "${dec.id}" has instrument type "${decType}", which the ` +
          `decrees_circulars CHECK constraint does not allow. Apply migration ` +
          `20260729_decree_instrument_taxonomy.sql, or add the value there — ` +
          `do NOT coerce it to another instrument.`,
      );
    }
    decreeRows.push({
      id: decId,
      title: dec.title || "",
      type: decType,
      instrument_ar: dec.instrument_ar || null,
      issuer: dec.issuer || "",
      ref: dec.ref || "",
      date: dec.date || "",
      summary: dec.summary || "",
      summary_brief: dec.summary_brief || "",
      // Batch l16 (B-49): the summary's review status (draft | reviewed | NULL) —
      // REQUIRES migration 20261202_50 (the owner loader's preflight stops before
      // the first write without it). Written on every load, so a status removed
      // from the front matter leaves on the next.
      summary_status: dec.summary_status === "draft" || dec.summary_status === "reviewed" ? dec.summary_status : null,
      category: cap("decrees_circulars", "category", decId, dec.cat || "", 100),
      preamble: dec.preamble || "",
      hashtags: dec.hashtags || [],
      official_url: dec.official_url || "",
      // The owner's «affected_laws» and other links (src/lib/library/ownerLinks.ts):
      // jsonb, server-only, REQUIRES migration 20261118_10 (loader preflight).
      owner_links: Array.isArray(dec.owner_links) && dec.owner_links.length ? dec.owner_links : null,
      // needs_human_review / review_reason are no longer written as columns
      // (2026-10-04): internal by library contract 1.6, and a column on a
      // public table is readable with the anon key. The ب-139 audit report
      // (reviewFlagged, below) reads the source, not the database.
    });

    const arts = (dec.articles || []) as any[];

    for (let pi = 0; pi < arts.length; pi++) {
      const art = arts[pi];
      const pageNumber = decreePageNumber(art.number);
      pageRows.push({
        id: toUuid(`${decId}__pg-${art.number ?? pi}`), // decree_pages.id is `uuid`
        decree_id: decId,
        page_number: pageNumber.page_number,
        // number_text / order_index: columns of 20261018_02 (live).
        number_text: pageNumber.number_text,
        order_index: pi,
        content: art.text || "",
      });
    }
  }

  // Resolve identities before the Map guard. The old Map retained the last
  // same-number page; retain that exact UUID and give every earlier source
  // occurrence a stable UUID so content and its decree FK cannot disappear.
  const resolvedPageIds = resolveDecreePageIds(pageRows.map((row) => String(row.id)));
  pageRows.forEach((row, index) => { row.id = resolvedPageIds[index]; });

  // Deduplicate parent rows only; page identity collisions after allocation are
  // fatal rather than another silent last-wins content loss.
  const uniqueDecreeRows = Array.from(new Map(decreeRows.map(r => [r.id, r])).values());
  const uniquePageRows = Array.from(new Map(pageRows.map(r => [r.id, r])).values());
  if (uniquePageRows.length !== pageRows.length) {
    throw new Error("decree page identity collision after allocation");
  }

  const decStats: SeedStats = { table: "decrees_circulars", inserted: 0, skipped: 0, errors: 0 };
  await batchUpsert(client, "decrees_circulars", uniqueDecreeRows, dryRun, decStats, errors, drySeedExporter);
  allStats.push(decStats);

  const pageStats: SeedStats = { table: "decree_pages", inserted: 0, skipped: 0, errors: 0 };
  await batchUpsert(client, "decree_pages", uniquePageRows, dryRun, pageStats, errors, drySeedExporter);
  allStats.push(pageStats);

  return allStats;
}

// ══════════════════════════════════════════════════════════════════════════════
// Seed: PRECEDENTS
// ══════════════════════════════════════════════════════════════════════════════

export async function seedPrecedents(
  client: NonNullable<typeof supabaseClient>,
  data: Record<string, unknown>,
  dryRun: boolean,
  errors: string[],
  clean: boolean,
  drySeedExporter?: DrySeedJsonlExporter,
): Promise<SeedStats[]> {
  const allStats: SeedStats[] = [];
  const collections = (data.collections || []) as any[];
  const courtPrecs = (data.court_precedents || []) as any[];

  // The parser retains unnamed <details> content in unparsed_details, but
  // principles has no rights-safe column for it. Never count a live seed as
  // successful while silently discarding that text. Check the private-storage
  // contract before --clean or any upsert; dry-run exports the exact RPC rows.
  const unseededDetails = findUnseededPrecedentDetails(data);
  if (unseededDetails.length > 0 && !dryRun) {
    if (typeof (client as { rpc?: unknown }).rpc !== "function") {
      throw new Error("private precedent storage contract unavailable before public writes");
    }
    const { data, error } = await client.rpc("private_precedent_storage_contract");
    const contract = Array.isArray(data) ? data[0] : data;
    const row = contract && typeof contract === "object"
      ? contract as Record<string, unknown>
      : null;
    if (error || row?.version !== PRIVATE_PRECEDENT_STORAGE_VERSION || row?.max_batch !== 100
      || row?.hash !== "sha256" || row?.read_rpc !== false) {
      throw new Error(
        `private precedent storage contract unavailable or mismatched before public writes${error ? `: ${error}` : ""}`,
      );
    }
  }

  console.log(`\n⚖️  Seeding ${collections.length} collections + ${courtPrecs.length} precedents...\n`);

  if (clean && !dryRun) {
    console.log("    🧹 Cleaning precedents tables (delete before insert)...");
    for (const t of ["principle_paragraphs", "principles", "judicial_collections"]) {
      const { error } = await client.delete(t, {});
      if (error) {
        console.error(`    ✗ clean ${t}: ${error}`);
        errors.push(`clean ${t}: ${error}`);
      }
    }
  }

  const collRows: Record<string, unknown>[] = [];
  const principleRows: Record<string, unknown>[] = [];
  const paragraphRows: Record<string, unknown>[] = [];
  // Audit-only projection. These rows must never be passed to a public table
  // or FTS while the private persistence/rights contract remains unverified.
  const privateDetailRows: Record<string, unknown>[] = [];
  const collectionId = (coll: Record<string, unknown>): string =>
    cap("judicial_collections", "id", String(coll.id || coll.slug), String(coll.id || coll.slug), 100);
  // Owner item 22: `number` may now be null (an unnumbered ruling), so the id
  // token is the parser's identity_number — exactly the old `number`, null
  // where the old one was NaN (then, as before, the row index). A file parsed
  // before item 22 has no identity_number and keeps `number ?? index`.
  // No existing principle id changes.
  const principleIdToken = (pr: Record<string, unknown>, pri: number): unknown =>
    "identity_number" in pr ? (pr.identity_number ?? pri) : (pr.number ?? pri);
  const legacyCollectionPrincipleId = (collId: string, pr: Record<string, unknown>, pri: number): string =>
    cap("principles", "id", `${collId}__pr-${principleIdToken(pr, pri)}`, `${collId}__pr-${principleIdToken(pr, pri)}`, 150);
  const legacyStandalonePrincipleId = (prec: Record<string, unknown>): string =>
    cap("principles", "id", String(prec.slug || prec.id), String(prec.slug || prec.id), 150);

  // Allocate before emitting either parent or child rows. The same resolved id
  // is used by principle_paragraphs.principle_id, so no child can remain
  // attached to a dropped/overwritten predecessor.
  const legacyPrincipleIds = [
    ...collections.flatMap((coll) => {
      const collId = collectionId(coll as Record<string, unknown>);
      return ((coll.principles || []) as Record<string, unknown>[])
        .map((pr, pri) => legacyCollectionPrincipleId(collId, pr, pri));
    }),
    ...courtPrecs.map((prec) => legacyStandalonePrincipleId(prec as Record<string, unknown>)),
  ];
  const resolvedPrincipleIds = resolvePrecedentPrincipleIds(legacyPrincipleIds);
  let principleIdCursor = 0;

  // ── Collections for standalone court precedents ──────────────────────────
  // Previously EVERY standalone ruling was attached to one hardcoded row
  // labelled court "المحكمة التجارية" / track "commercial" — regardless of which
  // court actually issued it. Rulings of the Supreme Court, the Board of
  // Grievances, labour courts and quasi-judicial committees were all published
  // under the Commercial Court's name. ("commercial" was not even a valid track.)
  //
  // Now one collection is derived per (track, court) actually present in the
  // data, so a ruling is only ever filed under the body that issued it.
  const precedentGroupKey = (p: Record<string, unknown>): string => {
    const track = String(p.track || "unknown");
    const court = String(p.court || p.court_type || "").trim();
    return `${track}::${court}`;
  };

  const precGroups = new Map<string, Record<string, unknown>[]>();
  for (const p of courtPrecs) {
    const k = precedentGroupKey(p as Record<string, unknown>);
    const list = precGroups.get(k);
    if (list) list.push(p as Record<string, unknown>);
    else precGroups.set(k, [p as Record<string, unknown>]);
  }

  /** Deterministic, stable collection id for a (track, court) pair. */
  const groupCollectionId = (key: string): string =>
    cap("judicial_collections", "id", key, `prec-${toUuid(key)}`, 100);

  for (const [key, members] of precGroups) {
    const [track, court] = key.split("::");
    collRows.push({
      id: groupCollectionId(key),
      // No court name in the source means we do not know which body issued it.
      // Saying so is correct; naming a court would be a fabrication.
      title: court || "أحكام وسوابق — جهة غير محددة",
      court: court || null,
      year_hijri: null,
      part: 1,
      source_id: "moj",
      track: cap("judicial_collections", "track", groupCollectionId(key), track, 50),
      description: court
        ? `مجموعة الأحكام والسوابق الصادرة عن ${court}`
        : "أحكام وسوابق لم تُحدَّد جهة إصدارها في المصدر",
      ruling_count: members.length,
      free: true,
      progress: 100,
    });
  }

  for (let collectionIndex = 0; collectionIndex < collections.length; collectionIndex++) {
    const coll = collections[collectionIndex];
    const collId = collectionId(coll as Record<string, unknown>);

    collRows.push({
      id: collId,
      title: coll.title || "",
      court: coll.court || "",
      year_hijri: values.int("judicial_collections", "year_hijri", collId, coll.year_hijri, null),
      part: coll.part || 1,
      source_id: coll.source_id || "",
      // `track` is DERIVED by the parser (lib/court.ts), not read from source —
      // no source file has ever carried a `track` field, which is why this
      // column was empty for 94 of 95 collections in production.
      track: cap("judicial_collections", "track", collId, String(coll.track || "unknown"), 50),
      description: coll.description || "",
      ruling_count: coll.total_principles || 0,
      free: coll.free !== false,
      progress: 100,
      // Grouping/display label only (e.g. all volumes of one year's ministry
      // collection) — never the row's identity. See parse-precedents.ts
      // parsePrecedentContainer for why id/slug must never be this value.
      series_id: coll.series_id ? cap("judicial_collections", "series_id", collId, String(coll.series_id), 150) : null,
      // Previously dropped entirely even though parsePrincipleCollection()
      // already returns the full source frontmatter here (see ب-88 sibling
      // finding, 06 §"إصلاحات مصاحبة بالسيدر" item 5).
      // Without the internal review/editorial notes: `metadata` is a public
      // column (2026-10-04 leak, see internalContentFields.ts).
      metadata: stripInternalContentKeys(coll.metadata || {}),
    });

    const principles = (coll.principles || []) as any[];
    for (let pri = 0; pri < principles.length; pri++) {
      const pr = principles[pri];
      const prId = resolvedPrincipleIds[principleIdCursor++];

      if (typeof pr.unparsed_details === "string" && pr.unparsed_details.trim()) {
        privateDetailRows.push({
          principle_id: prId,
          collection_id: collId,
          source_locator: `collections[${collectionIndex}].principles[${pri}]`,
          body: pr.unparsed_details,
          body_sha256: crypto.createHash("sha256").update(pr.unparsed_details, "utf8").digest("hex"),
          review_state: "unverified",
        });
      }

      principleRows.push({
        id: prId,
        collection_id: collId,
        // null (unnumbered, owner item 22) and 0 both store "" — no number shown.
        principle_number: cap("principles", "principle_number", prId, String(pr.number || ""), 50),
        // Owner 2026-11-06 (file 10 §ب1). REQUIRES migration 20261109_21
        // (principles.printed_page): without the column every principles
        // batch fails — the owner loader's preflight stops before writing.
        printed_page: pr.printed_page ?? null,
        issuing_body: pr.issuing_body || "",
        session_date: pr.session_date || "",
        decision_number: pr.decision_number || "",
        reference: pr.reference || "",
        text: pr.text || "",
        ruling_basis: "",
        facts: pr.details?.facts || "",
        reasons: pr.details?.reasons || "",
        ruling: pr.details?.ruling || "",
        year_hijri: values.int("principles", "year_hijri", prId, pr.year_hijri, null),
        // Source position, not the printed ruling number. Printed values may be
        // zero, null, repeated, or non-sequential; this narrow pass leaves
        // `principle_number` untouched while `pri` makes detail first-N deterministic.
        order_index: pri,
        // Parser already extracts these from bracketed text (parse-precedents.ts
        // parsePrincipleCollection) — only the seeder was dropping them.
        classification_keywords: pr.classification_keywords || [],
        // needs_human_review / review_reason are no longer written as columns
        // (2026-10-04): internal by library contract 1.6, and a column on a
        // public table is readable with the anon key. The ب-139 audit report
        // (reviewFlagged, below) reads the source, not the database.
      });

      const subs = (pr.sub_principles || []) as any[];

      for (let si = 0; si < subs.length; si++) {
        paragraphRows.push({
          // principle_paragraphs.id is `uuid`; principle_id (→ principles.id, text) stays.
          id: toUuid(`${prId}__sub-${si}`),
          principle_id: prId,
          letter: subs[si].letter || "",
          text: subs[si].text || "",
          keywords: subs[si].keywords || [],
          order_index: si,
        });
      }
    }
  }

  for (let pi = 0; pi < courtPrecs.length; pi++) {
    const prec = courtPrecs[pi];
    const precId = resolvedPrincipleIds[principleIdCursor++];

    if (typeof prec.unparsed_details === "string" && prec.unparsed_details.trim()) {
      privateDetailRows.push({
        principle_id: precId,
        collection_id: groupCollectionId(precedentGroupKey(prec as Record<string, unknown>)),
        source_locator: `court_precedents[${pi}]`,
        body: prec.unparsed_details,
        body_sha256: crypto.createHash("sha256").update(prec.unparsed_details, "utf8").digest("hex"),
        review_state: "unverified",
      });
    }

    principleRows.push({
      id: precId,
      // Its own court's collection, not the single fabricated commercial one.
      collection_id: groupCollectionId(precedentGroupKey(prec as Record<string, unknown>)),
      principle_number: cap("principles", "principle_number", precId, String(prec.ruling_number || ""), 50),
      // Owner 2026-11-06 (file 10 §ب1); REQUIRES migration 20261109_21.
      printed_page: prec.printed_page ?? null,
      issuing_body: prec.court || prec.court_type || "",
      session_date: prec.date || "",
      decision_number: prec.case_number || "",
      reference: prec.subject || "",
      text: prec.summary || prec.preamble || "",
      ruling_basis: prec.summary_brief || "",
      facts: prec.facts || "",
      reasons: prec.reasons || "",
      ruling: prec.ruling || "",
      year_hijri: values.int("principles", "year_hijri", precId, prec.year, null),
      order_index: pi,
      // parseCourtPrecedent() already extracts these (meta.hashtags/body
      // #tags, meta.is_redacted, full frontmatter) — only the seeder dropped
      // them (ب-88 sibling finding).
      hashtags: prec.hashtags || [],
      is_redacted: Boolean(prec.is_redacted),
      metadata: stripInternalContentKeys(prec.metadata || {}),
      // needs_human_review / review_reason are no longer written as columns
      // (2026-10-04): internal by library contract 1.6, and a column on a
      // public table is readable with the anon key. The ب-139 audit report
      // (reviewFlagged, below) reads the source, not the database.
    });
  }

  if (principleIdCursor !== resolvedPrincipleIds.length) {
    throw new Error(`principle id allocation mismatch: used ${principleIdCursor}, allocated ${resolvedPrincipleIds.length}`);
  }
  if (privateDetailRows.length !== unseededDetails.length) {
    throw new Error(`private precedent audit projection mismatch: ${privateDetailRows.length} rows for ${unseededDetails.length} unparsed_details block(s)`);
  }
  // The exporter enforces a fresh directory outside the pack and mode 0600.
  // In dry mode it is an exact inspection projection; in live mode the same
  // rows cross only the service-role RPC into the non-exposed private schema.
  if (dryRun) drySeedExporter?.write("private_precedent_details", privateDetailRows);

  // Deduplicate
  const uniqueCollRows = Array.from(new Map(collRows.map(r => [r.id, r])).values());
  const uniquePrincipleRows = Array.from(new Map(principleRows.map(r => [r.id, r])).values());
  const uniqueParagraphRows = Array.from(new Map(paragraphRows.map(r => [r.id, r])).values());
  if (uniquePrincipleRows.length !== principleRows.length) {
    throw new Error(`principle id collision after allocation: ${principleRows.length - uniquePrincipleRows.length} row(s)`);
  }

  const collStats: SeedStats = { table: "judicial_collections", inserted: 0, skipped: 0, errors: 0 };
  await batchUpsert(client, "judicial_collections", uniqueCollRows, dryRun, collStats, errors, drySeedExporter);
  allStats.push(collStats);

  const prStats: SeedStats = { table: "principles", inserted: 0, skipped: 0, errors: 0 };
  await batchUpsert(client, "principles", uniquePrincipleRows, dryRun, prStats, errors, drySeedExporter);
  allStats.push(prStats);

  if (uniqueParagraphRows.length > 0) {
    const paraStats: SeedStats = { table: "principle_paragraphs", inserted: 0, skipped: 0, errors: 0 };
    await batchUpsert(client, "principle_paragraphs", uniqueParagraphRows, dryRun, paraStats, errors, drySeedExporter);
    allStats.push(paraStats);
  }

  if (privateDetailRows.length > 0) {
    const privateStats: SeedStats = {
      table: "private_precedent_details", inserted: 0, skipped: 0, errors: 0,
    };
    if (dryRun) {
      privateStats.inserted = privateDetailRows.length;
      console.log(`    [DRY RUN] Would store ${privateDetailRows.length} private judicial row(s) through the service-role RPC`);
    } else {
      for (let i = 0; i < privateDetailRows.length; i += 100) {
        const batch = privateDetailRows.slice(i, i + 100);
        const { data, error } = await client.rpc("store_private_precedent_details", { p_rows: batch });
        const stored = typeof data === "number" ? data : Number(data);
        if (error || stored !== batch.length) {
          privateStats.errors += batch.length;
          errors.push(`store_private_precedent_details: ${error || `expected ${batch.length}, got ${String(data)}`}`);
          throw new Error(
            "private precedent persistence failed after public principle upsert; live seed is incomplete and must be retried after repair.",
          );
        }
        privateStats.inserted += stored;
      }
    }
    allStats.push(privateStats);
  }

  return allStats;
}

// ══════════════════════════════════════════════════════════════════════════════
// Seed: FEQH
// ══════════════════════════════════════════════════════════════════════════════

async function seedFeqh(
  client: NonNullable<typeof supabaseClient>,
  data: Record<string, unknown>,
  dryRun: boolean,
  errors: string[],
  clean: boolean,
  drySeedExporter?: DrySeedJsonlExporter,
): Promise<SeedStats[]> {
  const allStats: SeedStats[] = [];
  const books = (data.books || []) as any[];

  console.log(`\n📖 Seeding ${books.length} feqh books...\n`);

  if (clean && !dryRun) {
    console.log("    🧹 Cleaning feqh tables (delete before insert)...");
    for (const t of ["feqh_blocks", "feqh_sections", "feqh_chapters", "feqh_books"]) {
      const { error } = await client.delete(t, {});
      if (error) {
        console.error(`    ✗ clean ${t}: ${error}`);
        errors.push(`clean ${t}: ${error}`);
      }
    }
  }

  const bookRows: Record<string, unknown>[] = [];
  const chapterRows: Record<string, unknown>[] = [];
  const sectionRows: Record<string, unknown>[] = [];
  const blockRows: Record<string, unknown>[] = [];

  for (const book of books) {
    const bookId = cap("feqh_books", "id", String(book.id || book.slug), String(book.id || book.slug), 100);
    // Book-global reading position for the paywall.
    //
    // order_index was the page index WITHIN a section (`pi`). Almost every
    // section holds a single page, so 119,353 of 119,392 blocks were 0 — and
    // the paywall test in api/library/books/[slug]/route.ts is
    // `order_index >= freeLimit`, which `0 >= 5` never satisfies. Every paid
    // feqh book was therefore fully readable by anonymous visitors.
    //
    // One counter across the whole book makes the index mean "how far into the
    // book is this block", which is what the paywall assumes.
    let bookBlockOrder = 0;
    if (bookId.includes("EXTRACTION_REPORT")) continue;

    bookRows.push({
      id: bookId,
      title: book.title || "",
      author: book.author || "",
      school: book.school || "",
      type: cap("feqh_books", "type", bookId, book.type || "sharia", 30),
      category: cap("feqh_books", "category", bookId, book.category || "", 100),
      description: book.description || "",
      investigator: book.investigator || "",
      total_volumes: book.total_volumes || 1,
      total_pages: book.total_pages || 0,
      // Owner ٢٦٢: the series label and this volume's number as the file
      // states them (parse-feqh.ts, seriesFields.ts) — null when it does not.
      // Written on every row (one key set per batch). REQUIRES migration
      // 20261026_51_feqh_books_series.sql for a live write from this script;
      // the owner's loader (seed-library-from-owner.mjs) drops both keys
      // while the columns are missing, so a load before the SQL still works.
      series_id: book.series_id ? cap("feqh_books", "series_id", bookId, String(book.series_id), 150) : null,
      volume_number: values.int("feqh_books", "volume_number", bookId, book.volume_number, null, null),
    });

    const chapters = (book.chapters || []) as any[];
    for (let ci = 0; ci < chapters.length; ci++) {
      const ch = chapters[ci];
      const chId = toUuid(`${bookId}__fc-${ci}`); // feqh_chapters.id is `uuid`

      chapterRows.push({
        id: chId,
        book_id: bookId,
        title: ch.title || "",
        // No volume stated → 1, as always; a refused one («3-4») → NULL
        // (the column is nullable), never an invented volume 1 (N2.7).
        volume_number: values.int("feqh_chapters", "volume_number", chId, ch.pages?.[0]?.volume ?? ch.sections?.[0]?.pages?.[0]?.volume, 1, null),
        order_index: ci,
      });

      // Direct pages under chapter
      const directPages = (ch.pages || []) as any[];
      if (directPages.length > 0) {
        const dummySecId = toUuid(`${chId}__fs-general`); // feqh_sections.id is `uuid`
        sectionRows.push({
          id: dummySecId,
          chapter_id: chId,
          title: "عام",
          order_index: 999,
        });

        for (let pi = 0; pi < directPages.length; pi++) {
          const pg = directPages[pi];
          blockRows.push({
            id: cap("feqh_blocks", "id", `${dummySecId}__blk-${pi}`, `${dummySecId}__blk-${pi}`, 150),
            section_id: dummySecId,
            topic: ch.title || "",
            // null volume means the source states none — do not invent 1.
            volume_number: values.int("feqh_blocks", "volume_number", `${dummySecId}__blk-${pi}`, pg.volume, null),
            page_number: values.int("feqh_blocks", "page_number", `${dummySecId}__blk-${pi}`, pg.page_number, null),
            // Verbatim locator tokens, so a non-numeric one ("مقدمة", "7-1",
            // "None") is shown as the source wrote it, not coerced to a number.
            // N2.7: a refused page / volume («12-13») keeps its verbatim text here.
            page_label: values.label("feqh_blocks", "page_label", `${dummySecId}__blk-${pi}`, pg.page_label, pg.page_number, 60),
            volume_label: values.label("feqh_blocks", "volume_label", `${dummySecId}__blk-${pi}`, pg.volume_label, pg.volume, 60),
            // ب-126: true only for the genuine no-locator-available fallback —
            // never for a heading that fell mid-page (that reuses the real page's
            // own identity now, see parse-feqh.ts flushPage()).
            is_synthetic_page: pg.is_synthetic_page === true,
            matn: pg.text || "",
            sharh: null,
            hashiyah: {},
            order_index: bookBlockOrder++,
            // Denormalised owning book, so the reader can page a book in
            // reading order with one indexed scan. Without it the route must
            // reach the book through section -> chapter -> book; the old
            // section_id IN(...) form built a URL so long that 138 of 144
            // books returned 400 and rendered completely empty.
            book_id: bookId,
          });
        }
      }

      // Sections under chapter
      const sections = (ch.sections || []) as any[];
      for (let si = 0; si < sections.length; si++) {
        const sec = sections[si];
        const secId = toUuid(`${chId}__fs-${si}`); // feqh_sections.id is `uuid`

        sectionRows.push({
          id: secId,
          chapter_id: chId,
          title: sec.title || "",
          order_index: si,
        });

        const secPages = (sec.pages || []) as any[];
        for (let pi = 0; pi < secPages.length; pi++) {
          const pg = secPages[pi];
          blockRows.push({
            id: cap("feqh_blocks", "id", `${secId}__blk-${pi}`, `${secId}__blk-${pi}`, 150),
            section_id: secId,
            topic: sec.title || "",
            // null volume means the source states none — do not invent 1.
            volume_number: values.int("feqh_blocks", "volume_number", `${secId}__blk-${pi}`, pg.volume, null),
            page_number: values.int("feqh_blocks", "page_number", `${secId}__blk-${pi}`, pg.page_number, null),
            // Verbatim locator tokens, so a non-numeric one ("مقدمة", "7-1",
            // "None") is shown as the source wrote it, not coerced to a number.
            // N2.7: a refused page / volume («12-13») keeps its verbatim text here.
            page_label: values.label("feqh_blocks", "page_label", `${secId}__blk-${pi}`, pg.page_label, pg.page_number, 60),
            volume_label: values.label("feqh_blocks", "volume_label", `${secId}__blk-${pi}`, pg.volume_label, pg.volume, 60),
            // ب-126: true only for the genuine no-locator-available fallback —
            // never for a heading that fell mid-page (that reuses the real page's
            // own identity now, see parse-feqh.ts flushPage()).
            is_synthetic_page: pg.is_synthetic_page === true,
            matn: pg.text || "",
            sharh: null,
            hashiyah: {},
            order_index: bookBlockOrder++,
            // Denormalised owning book, so the reader can page a book in
            // reading order with one indexed scan. Without it the route must
            // reach the book through section -> chapter -> book; the old
            // section_id IN(...) form built a URL so long that 138 of 144
            // books returned 400 and rendered completely empty.
            book_id: bookId,
          });
        }
      }
    }
  }

  // Deduplicate
  const uniqueBookRows = Array.from(new Map(bookRows.map(r => [r.id, r])).values());
  const uniqueChapterRows = Array.from(new Map(chapterRows.map(r => [r.id, r])).values());
  const uniqueSectionRows = Array.from(new Map(sectionRows.map(r => [r.id, r])).values());
  const uniqueBlockRows = Array.from(new Map(blockRows.map(r => [r.id, r])).values());

  const bookStats: SeedStats = { table: "feqh_books", inserted: 0, skipped: 0, errors: 0 };
  await batchUpsert(client, "feqh_books", uniqueBookRows, dryRun, bookStats, errors, drySeedExporter);
  allStats.push(bookStats);

  const chStats: SeedStats = { table: "feqh_chapters", inserted: 0, skipped: 0, errors: 0 };
  await batchUpsert(client, "feqh_chapters", uniqueChapterRows, dryRun, chStats, errors, drySeedExporter);
  allStats.push(chStats);

  if (uniqueSectionRows.length > 0) {
    const secStats: SeedStats = { table: "feqh_sections", inserted: 0, skipped: 0, errors: 0 };
    await batchUpsert(client, "feqh_sections", uniqueSectionRows, dryRun, secStats, errors, drySeedExporter);
    allStats.push(secStats);
  }

  if (uniqueBlockRows.length > 0) {
    const blockStats: SeedStats = { table: "feqh_blocks", inserted: 0, skipped: 0, errors: 0 };
    await batchUpsert(client, "feqh_blocks", uniqueBlockRows, dryRun, blockStats, errors, drySeedExporter);
    allStats.push(blockStats);
  }

  return allStats;
}

// ══════════════════════════════════════════════════════════════════════════════
// Main seeder orchestrator
// ══════════════════════════════════════════════════════════════════════════════

export async function seedLibrary(options: {
  dir: string;
  dryRun: boolean;
  types?: ContentType[];
  clean?: boolean;
  /** Fresh, external-only directory for a JSONL representation of dry rows. */
  drySeedJsonlDir?: string;
  /** Required for every live caller, including imports that bypass the CLI. */
  approvedManifestPath?: string;
  confirmHost?: string;
  confirmSchema?: string;
  /** l10 (gap 1.5): hold flagged law / decree files back from the rows (opt-in; default = build them and list them). */
  holdReviewFlagged?: boolean;
  /** Delivery 30-Nov §2.3: `--regulation-sections` (default off — see seedLaws). */
  regulationSections?: boolean;
}): Promise<SeedResult> {
  // A parser preflight cannot make destructive deletion safe. Keep this guard
  // here too, so direct programmatic callers cannot bypass the CLI refusal.
  if (!options.dryRun && options.clean) {
    throw new Error("Live --clean is disabled: this test package never deletes existing library rows.");
  }
  if (!options.dryRun) {
    if (!options.approvedManifestPath || !options.confirmHost || !options.confirmSchema) {
      throw new Error("Live seeding requires an approved manifest and confirmed host/schema even through the imported API.");
    }
    assertLiveSeedPreflight({
      dir: path.resolve(options.dir),
      approvedManifestPath: options.approvedManifestPath,
      types: options.types,
      projectRoot: path.resolve(__dirname, ".."),
    });
  }
  const startedAt = new Date();
  const allStats: SeedStats[] = [];
  const errors: string[] = [];
  values.reset();
  if (options.drySeedJsonlDir && !options.dryRun) {
    throw new Error("Dry-seed JSONL export is permitted only with dryRun: true.");
  }
  const drySeedExporter = options.drySeedJsonlDir
    ? createDrySeedJsonlExporter(options.drySeedJsonlDir, path.resolve(__dirname, ".."))
    : undefined;
  // ب-139: council-mandated (Codex, 2026-08-22) — needs_human_review is
  // reported here from the source (since 2026-10-04 it is no longer written
  // to the database: contract 1.6 makes it internal), and EXPLICITLY
  // not used to exclude anything from seeding: an unknown fraction of the
  // 337 flagged files are stale (issue fixed elsewhere without clearing the
  // flag). Printing this report on every run — instead of requiring someone
  // to remember to query for it — is the safeguard against the flag going
  // invisible for a second time, this time behind "you'd have to think to
  // look for it" instead of "it was never wired at all."
  const reviewFlagged: Array<{ table: string; id: string; reason: string }> = [];
  // l10 (gap 1.5, option A, OPT-IN): flagged law / decree files are held back
  // from the rows only with --hold-review-flagged; by default they are built
  // and listed loudly (src/lib/library/reviewGate.ts).
  const holdReviewFlagged = options.holdReviewFlagged === true;
  const heldBack: HeldBackItem[] = [];
  const publishedFlagged: HeldBackItem[] = [];

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!options.dryRun && (!supabaseUrl || !supabaseKey)) {
    throw new Error("Live seeding requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  }

  if (!options.dryRun) {
    let actualHost = "";
    try { actualHost = new URL(supabaseUrl!).hostname; } catch { /* rejected below */ }
    if (actualHost !== options.confirmHost || LIBRARY_SCHEMA !== options.confirmSchema) {
      throw new Error("Live target does not match confirmed host/schema; refusing all writes.");
    }
  }

  const client = options.dryRun
    ? createSupabaseClient("http://dry-run", "dry-run-key")
    : createSupabaseClient(supabaseUrl!, supabaseKey!);

  const targetTypes = options.types || ["laws", "decrees", "precedents", "feqh"];

  console.log("╔══════════════════════════════════════════════════╗");
  console.log("║       🏛️  Nzamy Legal Library — Seeder          ║");
  console.log("╚══════════════════════════════════════════════════╝");
  console.log(`  Mode:   ${options.dryRun ? "🔍 DRY RUN (no writes)" : "✍️  LIVE INSERT"}`);
  console.log(`  Dir:    ${options.dir}`);
  console.log(`  Types:  ${targetTypes.join(", ")}`);
  console.log(`  Clean:  ${options.clean ? "yes (delete before insert)" : "no"}\n`);
  if (drySeedExporter) console.log(`  JSONL:  ${drySeedExporter.outputDir} (fresh dry-only audit output)\n`);

  const fileMap: Record<ContentType, string> = {
    laws: "laws.json",
    decrees: "decrees.json",
    precedents: "precedents.json",
    feqh: "feqh.json",
  };

  for (const type of targetTypes) {
    const filePath = path.join(path.resolve(options.dir), fileMap[type]);

    if (!fs.existsSync(filePath)) {
      console.log(`  ⏭  Skipping ${type} — ${fileMap[type]} not found`);
      continue;
    }

    console.log(`\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);
    console.log(`  Processing: ${type.toUpperCase()}`);
    console.log(`━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━`);

    const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));

    let stats: SeedStats[] = [];
    // The gate drops the whole parsed document before any row is built, so its
    // children go with it. `data` itself stays whole for the flag report below.
    const gated = (key: "laws" | "decrees", table: HeldBackItem["table"], idOf: (o: any) => string) => {
      if (!Array.isArray(data[key])) return data;
      const { kept, held, published } = holdBackReviewFlagged(data[key] as any[], table, idOf, holdReviewFlagged);
      heldBack.push(...held);
      publishedFlagged.push(...published);
      return { ...data, [key]: kept };
    };

    switch (type) {
      case "laws":
        stats = await seedLaws(client, gated("laws", "laws", (o) => String(o.slug || o.id || "")), options.dryRun, errors, options.clean ?? false, drySeedExporter, { regulationSections: options.regulationSections === true });
        break;
      case "decrees":
        stats = await seedDecrees(client, gated("decrees", "decrees_circulars", (o) => String(o.id || "")), options.dryRun, errors, options.clean ?? false, drySeedExporter);
        break;
      case "precedents":
        stats = await seedPrecedents(client, data, options.dryRun, errors, options.clean ?? false, drySeedExporter);
        break;
      case "feqh":
        stats = await seedFeqh(client, data, options.dryRun, errors, options.clean ?? false, drySeedExporter);
        break;
    }

    allStats.push(...stats);

    // ب-139: scan the SOURCE data directly, independent of row-building —
    // this must keep working even if a future refactor changes how rows are
    // assembled inside seedLaws/seedDecrees/seedPrecedents.
    const flagOf = (o: Record<string, unknown>): boolean => isReviewFlagged(o);
    const reasonOf = (o: Record<string, unknown>): string =>
      String(o.reviewReason ?? o.review_reason ?? "").trim() || "(بلا سبب مسجَّل)";
    if (type === "laws") {
      for (const law of (data.laws || []) as Record<string, unknown>[]) {
        if (flagOf(law)) reviewFlagged.push({ table: "laws", id: String(law.slug || law.id || ""), reason: reasonOf(law) });
      }
    } else if (type === "decrees") {
      for (const dec of (data.decrees || []) as Record<string, unknown>[]) {
        if (flagOf(dec)) reviewFlagged.push({ table: "decrees_circulars", id: String(dec.id || ""), reason: reasonOf(dec) });
      }
    } else if (type === "precedents") {
      for (const coll of (data.collections || []) as Record<string, unknown>[]) {
        // ب-139 (corrected): the flag lives on the CONTAINER (coll), never on
        // individual principles — see the matching fix + rationale in
        // seedPrecedents' principleRows.push above. A collection-level flag
        // is reported once per unbundled principle so the report's id column
        // stays queryable the same way the "principles" table now is.
        const collFlagged = flagOf(coll);
        const collReason = reasonOf(coll);
        for (const pr of (coll.principles || []) as Record<string, unknown>[]) {
          if (collFlagged) {
            // Owner item 22: the id token is identity_number when the parser
            // wrote one (number may be null for an unnumbered ruling).
            const idToken = "identity_number" in pr ? pr.identity_number : pr.number;
            reviewFlagged.push({
              table: "principles",
              id: `${String(coll.id || coll.slug || "")}__pr-${String(idToken ?? "")}`,
              reason: collReason,
            });
          }
        }
      }
      for (const prec of (data.court_precedents || []) as Record<string, unknown>[]) {
        if (flagOf(prec)) reviewFlagged.push({ table: "principles", id: String(prec.slug || prec.id || ""), reason: reasonOf(prec) });
      }
    }
  }

  const finishedAt = new Date();
  const durationMs = finishedAt.getTime() - startedAt.getTime();

  console.log("\n╔══════════════════════════════════════════════════╗");
  console.log("║                 📊 Seed Summary                 ║");
  console.log("╠══════════════════════════════════════════════════╣");

  let totalInserted = 0;
  let totalErrors = 0;

  for (const s of allStats) {
    const status = s.errors > 0 ? "⚠" : "✓";
    console.log(
      `  ${status} ${s.table.padEnd(25)} inserted: ${String(s.inserted).padStart(6)}  errors: ${s.errors}`
    );
    totalInserted += s.inserted;
    totalErrors += s.errors;
  }

  console.log("╠══════════════════════════════════════════════════╣");
  console.log(`  Total inserted: ${totalInserted}`);
  console.log(`  Row write errors:     ${totalErrors}`);
  console.log(`  Blocking diagnostics: ${errors.length}`);
  console.log(`  Duration:       ${(durationMs / 1000).toFixed(1)}s`);
  console.log("╚══════════════════════════════════════════════════╝\n");

  // ب-139: mandatory, not opt-in (council requirement, Codex 2026-08-22) —
  // printed on every run regardless of dry-run/live, so this is never the
  // kind of thing someone has to remember to go check.
  console.log("╔══════════════════════════════════════════════════╗");
  console.log("║   ⚠️  needs_human_review — INTERNAL AUDIT ONLY   ║");
  console.log("╠══════════════════════════════════════════════════╣");
  console.log(`  ${reviewFlagged.length} flagged record(s) this run.`);
  if (!holdReviewFlagged) {
    console.log(`  Publish hold OFF (default): ${publishedFlagged.length} flagged law / decree`);
    console.log(`  file(s) BUILT ANYWAY — listed below and as published_flagged`);
    console.log(`  in the report. --hold-review-flagged holds them back.`);
  } else {
    console.log(`  Publish hold ON: ${heldBack.length} flagged law / decree file(s) HELD BACK`);
    console.log(`  (no rows built for them; listed as held_back in the report).`);
    console.log(`  Already-live rows are NOT deleted (the loader only upserts).`);
  }
  console.log(`  A dry seed is NOT publication acceptance. Flags may be stale`);
  console.log(`  or substantive; classify each against source evidence before`);
  console.log(`  declaring this library or its user-facing output ready.`);
  console.log("╚══════════════════════════════════════════════════╝");
  if (!holdReviewFlagged) {
    for (const h of publishedFlagged) console.log(`  ${PUBLISHED_FLAGGED_LABEL}: ${h.table} ${h.id} — ${h.reason.split("\n")[0]}`);
    if (publishedFlagged.length > 0) console.log(`  ${PUBLISHED_FLAGGED_LABEL}: ${publishedFlagged.length} file(s) in all.`);
  } else if (heldBack.length > 0) {
    for (const h of heldBack.slice(0, 20)) console.log(`  held back: ${h.table} ${h.id} — ${h.reason.split("\n")[0]}`);
    if (heldBack.length > 20) console.log(`  … and ${heldBack.length - 20} more (see the report)`);
    console.log(`  ⚠ ${HELD_BACK_NOT_FULL_LOAD}`);
  }
  // An inspection snapshot must not mutate its parser-input directory. The
  // normal dry-run keeps the historical report location; the explicit JSONL
  // mode directs every generated audit artefact to its fresh external folder.
  const auditOutputDir = drySeedExporter?.outputDir ?? path.resolve(options.dir);
  const reviewReportPath = path.join(auditOutputDir, "needs-human-review-report.json");
  try {
    fs.writeFileSync(
      reviewReportPath,
      JSON.stringify({
        generated_at: finishedAt.toISOString(),
        count: reviewFlagged.length,
        items: reviewFlagged,
        // l10 (gap 1.5): the publish hold (opt-in).
        gate: holdReviewFlagged ? "on" : "off",
        published_flagged_count: publishedFlagged.length,
        published_flagged: publishedFlagged.map((p) => ({ ...p, status: PUBLISHED_FLAGGED_LABEL })),
        held_back_count: heldBack.length,
        held_back: heldBack,
        note: holdReviewFlagged
          ? "held_back files got no rows in this run. Rows already live are NOT deleted: the loader only upserts."
            + (heldBack.length > 0 ? ` ${HELD_BACK_NOT_FULL_LOAD}` : "")
          : `Hold off (default): flagged law / decree files were built (${PUBLISHED_FLAGGED_LABEL}). --hold-review-flagged holds them back.`,
      }, null, 2),
      "utf-8",
    );
    console.log(`  Full list (comparable across runs): ${reviewReportPath}\n`);
  } catch (e) {
    console.error(`  ⚠ could not write needs_human_review report: ${(e as Error).message}\n`);
  }

  // N2.7: no silent truncation, no range read as its first number.
  const valueReport: SeedValueReport = values.snapshot();
  console.log("╔══════════════════════════════════════════════════╗");
  console.log("║   ✂️  Truncated values / refused integers         ║");
  console.log("╠══════════════════════════════════════════════════╣");
  for (const line of summarizeSeedValueReport(valueReport)) console.log(`  ${line}`);
  console.log("╚══════════════════════════════════════════════════╝");
  const valueReportPath = path.join(auditOutputDir, "seed-value-report.json");
  try {
    fs.writeFileSync(valueReportPath, JSON.stringify(seedValueReportJson(valueReport, finishedAt.toISOString()), null, 2), "utf-8");
    console.log(`  Every entry: ${valueReportPath}\n`);
  } catch (e) {
    console.error(`  ⚠ could not write the value report: ${(e as Error).message}\n`);
  }

  if (errors.length > 0) {
    console.log("📝 Errors:\n");
    for (const err of errors.slice(0, 20)) {
      console.log(`  • ${err}`);
    }
    if (errors.length > 20) {
      console.log(`  ... and ${errors.length - 20} more\n`);
    }
  }

  return {
    dry_run: options.dryRun,
    ...(drySeedExporter ? {
      dry_seed_jsonl_dir: drySeedExporter.outputDir,
      dry_seed_row_counts: { ...drySeedExporter.rowCounts },
    } : {}),
    started_at: startedAt.toISOString(),
    finished_at: finishedAt.toISOString(),
    duration_ms: durationMs,
    stats: allStats,
    errors,
    value_report: seedValueReportJson(valueReport, finishedAt.toISOString()),
    review_gate: { gate: holdReviewFlagged ? "on" : "off", held_back: heldBack, published_flagged: publishedFlagged },
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const usage = [
    "Usage:",
    "  npx tsx scripts/seed-library.ts --dir <parsed-output> --dry-run [--type <type>]",
    "  npx tsx scripts/seed-library.ts --dir <parsed-output> --dry-run --dry-seed-jsonl-dir <fresh-absolute-external-dir> [--type <type>]",
    "  npx tsx scripts/seed-library.ts --dir <parsed-output> --apply-live --approved-manifest <absolute-independent-contract> --confirm-host <hostname> --confirm-schema <schema> [--type <type>]",
    "  Add --preflight-only to verify live inputs offline and exit before credentials or DB (not publication acceptance).",
    "  Law / decree files with needs_human_review: true are built and listed (needs-human-review-report.json).",
    "  Add --hold-review-flagged to hold them back (no rows). --allow-review-flagged is accepted and means the default.",
    "  Live --clean and --allow-clean are disabled in this test package.",
    "  --regulation-sections (delivery 30-Nov §2.3, the full reload only): seed a laws.json parsed with the same flag; needs migration 20261220_75.",
    "  --help only prints this message; no mode is selected implicitly.",
  ].join("\n");
  if (args.includes("--help") || args.includes("-h")) {
    console.log(usage);
    process.exit(0);
  }

  const dirIdx = args.indexOf("--dir");
  const typeIdx = args.indexOf("--type");
  const hostIdx = args.indexOf("--confirm-host");
  const schemaIdx = args.indexOf("--confirm-schema");
  const drySeedJsonlDirIdx = args.indexOf("--dry-seed-jsonl-dir");
  const approvedManifestIdx = args.indexOf("--approved-manifest");
  const dryRun = args.includes("--dry-run");
  const applyLive = args.includes("--apply-live");
  const preflightOnly = args.includes("--preflight-only");
  const clean = args.includes("--clean");
  const allowClean = args.includes("--allow-clean");
  const holdReviewFlagged = args.includes("--hold-review-flagged");
  // Delivery 30-Nov §2.3: opt-in until the full library reload (INERT otherwise).
  const regulationSections = args.includes(REGULATION_SECTIONS_FLAG);
  const valueAt = (index: number) => index >= 0 && args[index + 1] && !args[index + 1].startsWith("-")
    ? args[index + 1] : null;
  const dir = valueAt(dirIdx);
  const confirmHost = valueAt(hostIdx);
  const confirmSchema = valueAt(schemaIdx);
  const drySeedJsonlDir = valueAt(drySeedJsonlDirIdx);
  const approvedManifest = valueAt(approvedManifestIdx);

  const allowedFlags = new Set(["--dir", "--type", "--dry-run", "--apply-live", "--clean", "--allow-clean", "--confirm-host", "--confirm-schema", "--dry-seed-jsonl-dir", "--approved-manifest", "--preflight-only", "--hold-review-flagged", "--allow-review-flagged"]);
  allowedFlags.add(REGULATION_SECTIONS_FLAG);
  const valueFlags = new Set(["--dir", "--type", "--confirm-host", "--confirm-schema", "--dry-seed-jsonl-dir", "--approved-manifest"]);
  for (let i = 0; i < args.length; i++) {
    if (!allowedFlags.has(args[i])) {
      console.error(`Unknown argument: ${args[i]}\n${usage}`);
      process.exit(2);
    }
    if (valueFlags.has(args[i])) {
      if (!valueAt(i)) {
        console.error(`Missing value for ${args[i]}\n${usage}`);
        process.exit(2);
      }
      i++;
    }
  }
  if (dryRun === applyLive || !dir) {
    console.error(`Select exactly one mode and an explicit --dir.\n${usage}`);
    process.exit(2);
  }
  if (holdReviewFlagged && args.includes("--allow-review-flagged")) {
    console.error(`--hold-review-flagged and --allow-review-flagged contradict each other; pass one.\n${usage}`);
    process.exit(2);
  }
  if (applyLive && (clean || allowClean)) {
    console.error("Live --clean/--allow-clean is disabled: refusing deletion before credentials or DB.");
    process.exit(2);
  }
  if (applyLive && (!confirmHost || !confirmSchema || !approvedManifest)) {
    console.error(`Live mode requires --approved-manifest and matching --confirm-host/--confirm-schema.\n${usage}`);
    process.exit(2);
  }
  if (applyLive && drySeedJsonlDir) {
    console.error(`--dry-seed-jsonl-dir is dry-run only; refusing a live invocation.\n${usage}`);
    process.exit(2);
  }
  if (dryRun && (confirmHost || confirmSchema || allowClean || approvedManifest || preflightOnly)) {
    console.error(`Live confirmation flags cannot accompany --dry-run.\n${usage}`);
    process.exit(2);
  }

  let types: ContentType[] | undefined;
  if (typeIdx >= 0) {
    types = [args[typeIdx + 1] as ContentType];
    if (!["laws", "decrees", "precedents", "feqh"].includes(types[0])) {
      console.error(`Unknown content type: ${types[0]}\n${usage}`);
      process.exit(2);
    }
  }

  // The old CLI loaded credentials before inspecting --help and treated any
  // unrecognised invocation as LIVE. Load them only after an explicit live
  // mode, an output directory, and confirmation arguments have passed.
  if (applyLive) {
    try {
      assertLiveSeedPreflight({
        dir: path.resolve(dir),
        approvedManifestPath: approvedManifest!,
        types,
        projectRoot: path.resolve(__dirname, ".."),
      });
    } catch (error) {
      console.error((error as Error).message);
      process.exit(2);
    }
    if (preflightOnly) {
      console.log("Live-input preflight passed offline. No credentials loaded and no DB call made; this is not publication acceptance.");
      process.exit(0);
    }
    const envPath = path.resolve(__dirname, "..", ".env.local");
    if (fs.existsSync(envPath)) {
      const envContent = fs.readFileSync(envPath, "utf-8");
      for (const line of envContent.split(/\r?\n/)) {
        const m = line.match(/^([^#=\s]+)\s*=\s*(.*)/);
        if (m && !process.env[m[1]]) {
          process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
        }
      }
    }
    let actualHost = "";
    try { actualHost = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "").hostname; } catch { /* rejected below */ }
    if (actualHost !== confirmHost || LIBRARY_SCHEMA !== confirmSchema) {
      console.error("Live target does not match --confirm-host and --confirm-schema; refusing all writes.");
      process.exit(2);
    }
    console.log(`  📋 Confirmed live target ${actualHost}, schema ${LIBRARY_SCHEMA}`);
  }

  seedLibrary({ dir: path.resolve(dir), dryRun, types, clean, drySeedJsonlDir: drySeedJsonlDir ?? undefined,
    approvedManifestPath: approvedManifest ?? undefined, confirmHost: confirmHost ?? undefined,
    confirmSchema: confirmSchema ?? undefined, regulationSections, holdReviewFlagged })
    .then((result) => {
      const logDir = result.dry_seed_jsonl_dir ?? path.resolve(dir);
      fs.mkdirSync(logDir, { recursive: true });
      const logFile = path.join(logDir, "seed-result.json");
      fs.writeFileSync(logFile, JSON.stringify(result, null, 2), "utf-8");
      console.log(`📁 Result log written to: ${logFile}`);

      if (result.errors.length > 0) {
        process.exit(1);
      }
    })
    .catch((err) => {
      console.error("❌ Fatal error:", err);
      process.exit(1);
    });
}
