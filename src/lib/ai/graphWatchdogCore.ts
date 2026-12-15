/**
 * graphWatchdogCore.ts — Low-Memory (<60MB RAM) Auto-Syncing Legal GraphRAG
 * Watchdog Pipeline & Debounce Engine.
 *
 * Pure module (relative `.ts` imports only) so `node --test` runs it natively.
 */
import {
  embedTexts,
  formatHalfvecLiteral,
  hasEmbeddingCredentials,
  profileFromDbRow,
  resolveEmbeddingModelProfile,
  type EmbeddingModelProfile,
} from "./embeddingClient.ts";
import {
  buildArticleGraphNodes,
  buildCuratedConceptNodes,
  buildDecreeGraphNodes,
  buildFeqhGraphNodes,
  buildLawStructure,
  buildNormalizedTitleIndex,
  buildPrincipleGraphNodes,
  buildTermGraph,
  buildTitleCoreIndex,
  extractConceptEdges,
  extractDecreeAmendmentEdges,
  extractDefinitions,
  extractPrincipleInterpretationEdges,
  isPenaltyArticle,
  lawPenaltyEdge,
  mayNameArticle,
  normalizeArabicKey,
  resolveArticleEdges,
  resolveLawSupersession,
  resolveParentLawSlugs,
  resolveRegulationEdges,
  scanArticleRefs,
  scanRepealClauses,
  type ArticleRefCandidate,
  type DefinitionRecord,
  type GraphEdgePayload,
  type GraphNodePayload,
  type LawIndexEntry,
  type LawIndexMap,
  type RawAmendmentRow,
  type RawArticleRow,
  type RawCollectionRow,
  type RawDecreePageRow,
  type RawDecreeRow,
  type RawFeqhBlockRow,
  type RawFeqhBookRow,
  type RawLawRow,
  type RawPrincipleRow,
  type RawRegulationRow,
  type RegulationLinkCandidate,
} from "./graphBuilder.ts";
import {
  classifyTrack,
  committeeFamilies,
  learnCollectionLaws,
  mergeGoverningLaws,
  normalizeSectionCode,
  resolveCommitteeLaws,
} from "./graphRouting.ts";
import {
  buildOwnerLinkIndex,
  formatOwnerLinkStats,
  newOwnerLinkStats,
  ownerLinkEdges,
  type OwnerLinkIndex,
  type OwnerLinkStats,
} from "./graphOwnerLinks.ts";

export const DEFAULT_QUIET_WINDOW_MS = 180_000; // 3 minutes settle time after last library write
export const MIN_SAFE_LAWS_COUNT = 10; // Mid-wipe safety guard

/** Free-tier quota pause: first wait 15 min, doubling up to 6 h (daily quotas reset once a day). */
export const QUOTA_BACKOFF_MIN_MS = 15 * 60_000;
export const QUOTA_BACKOFF_MAX_MS = 6 * 60 * 60_000;

/** After a failed pass (or an embed-only pass that stored nothing): 1 min, doubling up to 1 h. */
export const FAILURE_BACKOFF_MIN_MS = 60_000;
export const FAILURE_BACKOFF_MAX_MS = 60 * 60_000;

/** The next pause after a failed or stuck pass: 1 min, then doubling, capped at 1 h. */
export function nextFailureBackoffMs(previousMs: number): number {
  if (!Number.isFinite(previousMs) || previousMs <= 0) return FAILURE_BACKOFF_MIN_MS;
  return Math.min(FAILURE_BACKOFF_MAX_MS, Math.max(FAILURE_BACKOFF_MIN_MS, previousMs * 2));
}

/** Thrown between batches once the daemon is asked to stop; the run is then recorded as failed. */
export class SyncStoppedError extends Error {
  constructor() {
    super("stopped: the watchdog is shutting down");
    this.name = "SyncStoppedError";
  }
}

/** Vertex reports a project spend cap as 403. Other permission failures must still fail. */
export function isEmbeddingQuotaError(err: unknown): boolean {
  if (err === null || err === undefined) return false;
  const msg = err instanceof Error ? err.message : String(err);
  if (/Embedding HTTP 403\b/i.test(msg)) return /Spend cap breached for project\b/i.test(msg);
  return /Embedding HTTP 429\b|RESOURCE_EXHAUSTED|exceeded (?:your )?(?:current )?quota|rate limit/i.test(msg);
}

/**
 * Classify only errors from an embedding request. A library read can fail
 * with the same message while the graph is still incomplete.
 */
export function isEmbeddingUnreachableError(err: unknown): boolean {
  if (err === null || err === undefined) return false;
  const e = err as { name?: unknown; message?: unknown; cause?: { code?: unknown } };
  const msg = `${typeof e.name === "string" ? e.name : ""} ${typeof e.message === "string" ? e.message : String(err)} ${String(e.cause?.code ?? "")}`;
  return /fetch failed|Embedding HTTP 5\d\d\b|Embedding request failed|AbortError|aborted|ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|UND_ERR/i.test(msg);
}

/** The next pause after a quota error: 15 min, then doubling, capped at 6 h. */
export function nextQuotaBackoffMs(previousMs: number): number {
  if (!Number.isFinite(previousMs) || previousMs <= 0) return QUOTA_BACKOFF_MIN_MS;
  return Math.min(QUOTA_BACKOFF_MAX_MS, Math.max(QUOTA_BACKOFF_MIN_MS, previousMs * 2));
}

export interface SyncDecisionInput {
  dirty: boolean;
  lastWriteAt: string | null;
  libraryLawsCount: number;
  missingVectors: number;
  hasCredentials: boolean;
  nowMs?: number;
  quietWindowMs?: number;
  force?: boolean;
  allowEmptyCorpus?: boolean;
}

export interface SyncDecision {
  trigger: boolean;
  reason:
    | "mid_wipe_guard"
    | "quiet_window_debounce"
    | "forced"
    | "dirty_settled"
    | "missing_embeddings"
    | "up_to_date";
}

export function shouldTriggerSync(input: SyncDecisionInput): SyncDecision {
  const nowMs = input.nowMs ?? Date.now();
  const quietMs = input.quietWindowMs ?? DEFAULT_QUIET_WINDOW_MS;

  if (!input.allowEmptyCorpus && input.libraryLawsCount < MIN_SAFE_LAWS_COUNT) {
    return { trigger: false, reason: "mid_wipe_guard" };
  }

  if (input.force) {
    return { trigger: true, reason: "forced" };
  }

  if (input.dirty) {
    const lastWriteMs = input.lastWriteAt ? Date.parse(input.lastWriteAt) : 0;
    if (Number.isFinite(lastWriteMs) && lastWriteMs > 0 && nowMs - lastWriteMs < quietMs) {
      return { trigger: false, reason: "quiet_window_debounce" };
    }
    return { trigger: true, reason: "dirty_settled" };
  }

  if (input.missingVectors > 0 && input.hasCredentials) {
    return { trigger: true, reason: "missing_embeddings" };
  }

  return { trigger: false, reason: "up_to_date" };
}

export interface MissingEmbeddingRow {
  node_key: string;
  node_type: string;
  content_sha256: string;
  contextual_header: string;
  display_text: string;
}

export interface GraphStatusSnapshot {
  default_model_id: string | null;
  library_laws_count: number;
  embeddable_nodes: number;
  /** Embeddable nodes with no vector for the default model (20261114_10); absent on the first migration. */
  missing_vectors?: number;
  sync_state: {
    dirty?: boolean;
    include_feqh_vectors?: boolean;
    last_write_at?: string | null;
  } | null;
  models: Array<{
    model_id: string;
    provider: string;
    api_model: string;
    dimensions: number;
    task_document?: string | null;
    task_query?: string | null;
    is_default?: boolean;
    active_vectors?: number;
  }>;
}

export interface GraphWatchdogBackend {
  getStatus(): Promise<GraphStatusSnapshot>;
  startRun(payload: { trigger_source: string; model_id: string }): Promise<{
    ok: boolean;
    reason?: string;
    run_id?: number;
    started_at?: string;
  }>;
  finishRun(payload: Record<string, unknown>): Promise<void>;
  streamLawBundles(): AsyncIterable<{
    law: RawLawRow;
    chaptersById: ReadonlyMap<string, string>;
    articles: readonly RawArticleRow[];
    regulationsByArticleId: ReadonlyMap<string, readonly RawRegulationRow[]>;
    amendmentsByArticleId: ReadonlyMap<string, readonly RawAmendmentRow[]>;
    /** l21 regs (§2.3): the law was loaded with --regulation-sections (false / absent before the reload). */
    regulationSections?: boolean;
  }>;
  streamPrincipleBundles(): AsyncIterable<{
    collection: RawCollectionRow;
    principles: readonly RawPrincipleRow[];
  }>;
  streamDecreeBundles(): AsyncIterable<readonly { decree: RawDecreeRow; pages: readonly RawDecreePageRow[] }[]>;
  streamFeqhBundles(): AsyncIterable<{
    book: RawFeqhBookRow;
    chaptersById: ReadonlyMap<string, string>;
    sectionsById: ReadonlyMap<string, string>;
    blocks: readonly RawFeqhBlockRow[];
  }>;
  upsertNodes(rows: readonly GraphNodePayload[], touchTime: string): Promise<number>;
  upsertEdges(rows: readonly GraphEdgePayload[], touchTime: string): Promise<number>;
  /** `skipped` (20261114_10): a library write landed during the pass, so nothing was deleted. */
  pruneStale(syncStartedAt: string): Promise<{ deleted_nodes: number; deleted_edges: number; skipped?: boolean }>;
  relinkVault(modelId: string): Promise<{ relinked: number; pruned: number; missing: number }>;
  fetchMissingEmbeddings(modelId: string, afterKey: string, limit: number): Promise<MissingEmbeddingRow[]>;
  storeEmbeddings(
    modelId: string,
    rows: readonly { node_key: string; content_sha256: string; embedding: string }[],
  ): Promise<number>;
  /**
   * `graph_rag_build_similarity` (20261116_10): the links found from the vectors
   * (`SIMILAR_TO`, `REPLACED_BY`) for up to `limit` nodes whose vector is new or
   * changed. Optional: absent before the migration, and in tests that skip it.
   */
  buildSimilarity?(modelId: string, limit: number, params: SimilarityParams): Promise<SimilarityPageResult>;
  /**
   * `graph_rag_refresh_replacements` (20261118_10): when the laws' successors
   * (SUPERSEDES_LAW) changed since the last call, the repealed articles of the
   * affected laws are queued for the vector pass again. Optional: absent before
   * the migration (the backend then answers `{ reset: 0 }`).
   */
  refreshReplacements?(): Promise<{ changed_laws: number; reset: number }>;
  /**
   * `graph_rag_resolve_owner_edges` (20261130_40): the owner's links
   * (library_graph.owner_edges, keyed by his edge_id) mapped again to node keys
   * and reconciled into library_graph.edges as `owner_curated`. Called after
   * every prune, so a link whose article was re-keyed comes back on the new
   * key. Optional: absent before the migration (the backend then answers null).
   */
  resolveOwnerEdges?(): Promise<OwnerEdgeResolveResult | null>;
}

/** What `graph_rag_resolve_owner_edges` answers (20261130_40). */
export interface OwnerEdgeResolveResult {
  owner_edges: number;
  by_status: Record<string, number>;
  graph_edges: number;
  upserted: number;
  removed: number;
  status_changed: number;
}

/** Thresholds (cosine similarity, 0–1) the database applies; unset keys keep the SQL defaults. */
export interface SimilarityParams {
  article_min?: number;
  principle_min?: number;
  replaced_successor_min?: number;
  replaced_any_min?: number;
}

export interface SimilarityPageResult {
  /** Nodes whose links were (re)computed in this call. */
  processed: number;
  similar: number;
  replaced: number;
  /** Why the database built nothing yet: "graph_not_ready", "vectors_incomplete". */
  skipped?: string;
  /** Repealed articles queued again because their law's successors changed (runSimilarityStep only). */
  refreshed?: number;
  /** Why the replacement refresh failed this step (runSimilarityStep only; retried next step). */
  refreshError?: string;
}

const SIMILARITY_ENV: Readonly<Record<keyof SimilarityParams, string>> = {
  article_min: "GRAPH_RAG_SIMILAR_ARTICLE_MIN",
  principle_min: "GRAPH_RAG_SIMILAR_PRINCIPLE_MIN",
  replaced_successor_min: "GRAPH_RAG_REPLACED_SUCCESSOR_MIN",
  replaced_any_min: "GRAPH_RAG_REPLACED_ANY_MIN",
};

/** Threshold overrides from the environment: only numbers strictly between 0 and 1. */
export function similarityParamsFrom(env: Record<string, string | undefined>): SimilarityParams {
  const out: SimilarityParams = {};
  for (const [key, name] of Object.entries(SIMILARITY_ENV) as [keyof SimilarityParams, string][]) {
    const raw = env[name];
    if (raw === undefined || raw.trim() === "") continue;
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0 && n < 1) out[key] = n;
  }
  return out;
}

/** Nodes per `graph_rag_build_similarity` call: small enough to stay well under the statement timeout. */
export const SIMILARITY_PAGE_DEFAULT = 150;
const SIMILARITY_PAGE_MAX = 500;

export function similarityPageFrom(raw: string | number | undefined): number {
  const n = Math.trunc(Number(raw));
  return Number.isFinite(n) && n > 0 ? Math.min(n, SIMILARITY_PAGE_MAX) : SIMILARITY_PAGE_DEFAULT;
}

/**
 * The Supabase URL the watchdog talks to. On the server the daemon sits next to
 * the database: GRAPH_WATCHDOG_SUPABASE_URL (set for it alone in
 * ecosystem.config.js) is the local gateway, so a pass never leaves the
 * machine. Elsewhere (npm run graph:sync) the public URL, as before.
 */
export function watchdogSupabaseUrl(env: Record<string, string | undefined>): string {
  for (const name of ["GRAPH_WATCHDOG_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_URL"]) {
    const value = (env[name] ?? "").trim();
    if (value) return value;
  }
  return "";
}

/**
 * One bounded run of the vector-link step: pages of `graph_rag_build_similarity`
 * until no node is pending (`done`), the time budget is spent, or a stop is
 * asked for. Pending state lives in the database, so a stopped step resumes
 * where it left off, and only nodes with a new or changed vector are redone.
 */
export async function runSimilarityStep(
  backend: Pick<GraphWatchdogBackend, "buildSimilarity" | "refreshReplacements">,
  options: {
    modelId: string;
    timeBudgetMs: number;
    pageSize?: number;
    params?: SimilarityParams;
    shouldStop?: () => boolean;
    now?: () => number;
  },
): Promise<SimilarityPageResult & { done: boolean; calls: number }> {
  const total: SimilarityPageResult & { done: boolean; calls: number } = { processed: 0, similar: 0, replaced: 0, done: false, calls: 0 };
  if (!backend.buildSimilarity) return { ...total, done: true };
  // The repealed articles of a law whose successors changed get their
  // replacement found again (20261118_10): the stamps alone never notice.
  // A failed refresh does not hold up the links: the pairs stay as they were,
  // so the next step sees the same change and tries again.
  if (backend.refreshReplacements) {
    try {
      const r = await backend.refreshReplacements();
      if (r.reset > 0) total.refreshed = r.reset;
    } catch (e) {
      total.refreshError = e instanceof Error ? e.message : String(e);
    }
  }
  const now = options.now ?? Date.now;
  const pageSize = options.pageSize ?? SIMILARITY_PAGE_DEFAULT;
  const started = now();
  while (!options.shouldStop?.()) {
    const page = await backend.buildSimilarity(options.modelId, pageSize, options.params ?? {});
    total.calls++;
    total.processed += page.processed;
    total.similar += page.similar;
    total.replaced += page.replaced;
    if (page.skipped) total.skipped = page.skipped;
    if (page.processed < pageSize) {
      total.done = true;
      break;
    }
    if (now() - started >= options.timeBudgetMs) break;
  }
  return total;
}

export interface SyncRunSummary {
  status: "succeeded" | "skipped_wipe" | "already_running" | "failed";
  modelId: string;
  nodesUpserted: number;
  nodesDeleted: number;
  edgesUpserted: number;
  vaultRelinked: number;
  apiEmbedded: number;
  errorMessage?: string;
  /** The embedding provider's quota/rate limit stopped this pass; stored vectors were kept. */
  quotaPaused?: true;
  /** A library write landed during the pass, so stale nodes were kept for the next pass. */
  pruneSkipped?: true;
}

/**
 * Nodes still missing a vector, from a status snapshot: the server's exact
 * count when it has one, else embeddable nodes minus the default model's
 * active vectors (an over-count: repealed texts' vectors are not "active").
 */
export function missingVectorsFrom(status: GraphStatusSnapshot): number {
  if (typeof status.missing_vectors === "number" && Number.isFinite(status.missing_vectors)) {
    return Math.max(0, status.missing_vectors);
  }
  const dbModel = status.models?.find((m) => m.is_default) ?? status.models?.[0];
  return Math.max(0, Number(status.embeddable_nodes ?? 0) - Number(dbModel?.active_vectors ?? 0));
}

const NODE_BATCH_LIMIT = 350;
const EDGE_BATCH_LIMIT = 900;
const EMBED_CURSOR_PAGE = 100;
/** The most rows `graph_rag_missing_embeddings` / one store call handle at once. */
const MISSING_PAGE_MAX = 250;
/** Upper bound for GRAPH_RAG_EMBED_CONCURRENCY (embedding calls in flight per round). */
const MAX_EMBED_CONCURRENCY = 16;

/** Embedding calls per round from GRAPH_RAG_EMBED_CONCURRENCY: 1 (one call at a time) unless set higher. */
export function embedConcurrencyFrom(raw: string | number | undefined): number {
  const n = Math.trunc(Number(raw));
  return Number.isFinite(n) && n > 1 ? Math.min(n, MAX_EMBED_CONCURRENCY) : 1;
}

/** Bound encoded PostgREST filters even for long Arabic article IDs. */
export function articleIdBatches(ids: string[]): string[][] {
  const batches: string[][] = [];
  let size = 0;
  for (const id of ids) {
    const bytes = encodeURIComponent(id).length + 9;
    if (!size || size + bytes > 5000 || batches[batches.length - 1].length >= 200) {
      batches.push([]);
      size = 0;
    }
    batches[batches.length - 1].push(id);
    size += bytes;
  }
  return batches;
}

/** Retry only idempotent reads. Never advance a failed page or expose its URL. */
export async function graphPageRead<T extends { error?: { message: string; details?: string } | null; status?: number }>(
  stage: string, read: () => PromiseLike<T>, pause = sleep,
): Promise<T> {
  const transient = /fetch failed|ECONNRESET|ETIMEDOUT/i;
  for (let attempt = 0; ; attempt++) {
    let reason = "network";
    try {
      const result = await read();
      if (!result.error) return result;
      if (![502, 503, 504].includes(result.status ?? 0) && !transient.test(result.error.message)) return result;
      reason = result.error.details?.match(/\b(?:E[A-Z_]{3,30}|UND_ERR_[A-Z_]+)\b/)?.[0] ?? String(result.status || "network");
    } catch (err) {
      if (!transient.test(String(err))) throw err;
    }
    if (attempt >= 2) throw new Error(`${stage}: fetch failed (${reason}) after 3 attempts`);
    await pause(500 * 2 ** attempt);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runGraphSyncPass(
  backend: GraphWatchdogBackend,
  options: {
    triggerSource?: string;
    includeFeqhVectors?: boolean;
    allowSmallCorpus?: boolean;
    maxEmbedNodes?: number;
    batchDelayMs?: number;
    /** Embedding calls sent at once per round (default: GRAPH_RAG_EMBED_CONCURRENCY, else 1). */
    embedConcurrency?: number;
    /** After a provider pause, send one normal batch before resuming parallel work. */
    recoveringProvider?: boolean;
    /** Catch-up mode: the graph is current, so skip every library stream and only embed missing vectors. */
    embedOnly?: boolean;
    /** Quota pause: rebuild the graph (+ $0 vault relink) but call no embedding API. */
    skipEmbedding?: boolean;
    env?: Record<string, string | undefined>;
    embedFn?: (texts: readonly string[], profile: EmbeddingModelProfile) => Promise<number[][]>;
    onProgress?: (msg: string) => void;
    /** Checked between batches: true stops the pass, which is then recorded as failed (SIGTERM). */
    shouldStop?: () => boolean;
  } = {},
): Promise<SyncRunSummary> {
  const env = options.env ?? process.env;
  const log = options.onProgress ?? (() => {});
  const checkStop = () => {
    if (options.shouldStop?.()) throw new SyncStoppedError();
  };
  const status = await backend.getStatus();

  const dbDefault = status.models?.find((m) => m.is_default) ?? status.models?.[0];
  const profile: EmbeddingModelProfile = dbDefault
    ? profileFromDbRow(dbDefault)
    : resolveEmbeddingModelProfile(status.default_model_id, env);

  if (!options.allowSmallCorpus && status.library_laws_count < MIN_SAFE_LAWS_COUNT) {
    log(
      `[graph-watchdog] Skipping sync: library.laws has ${status.library_laws_count} rows (< ${MIN_SAFE_LAWS_COUNT} mid-wipe guard).`,
    );
    return {
      status: "skipped_wipe",
      modelId: profile.modelId,
      nodesUpserted: 0,
      nodesDeleted: 0,
      edgesUpserted: 0,
      vaultRelinked: 0,
      apiEmbedded: 0,
    };
  }

  const started = await backend.startRun({
    trigger_source: options.triggerSource ?? "watchdog",
    model_id: profile.modelId,
  });
  if (!started.ok || !started.run_id || !started.started_at) {
    return {
      status: "already_running",
      modelId: profile.modelId,
      nodesUpserted: 0,
      nodesDeleted: 0,
      edgesUpserted: 0,
      vaultRelinked: 0,
      apiEmbedded: 0,
    };
  }

  const touchTime = started.started_at;
  const includeFeqhVectors =
    options.includeFeqhVectors ?? Boolean(status.sync_state?.include_feqh_vectors);

  let nodesUpserted = 0;
  let nodesDeleted = 0;
  let edgesUpserted = 0;
  let vaultRelinked = 0;
  let apiEmbedded = 0;
  // The owner-link reading of a full pass, kept in the run's details for the
  // explorer's status tab (graph_rag_explore_status, 20261119_10).
  let ownerLinkStats: OwnerLinkStats | null = null;
  // The owner's own links (20261130_40), re-resolved after the prune.
  let ownerEdgeStats: OwnerEdgeResolveResult | { error: string } | null = null;

  let nodeBuffer: GraphNodePayload[] = [];
  let edgeBuffer: GraphEdgePayload[] = [];

  const flushNodes = async () => {
    checkStop();
    while (nodeBuffer.length > 0) {
      const slice = nodeBuffer.slice(0, NODE_BATCH_LIMIT);
      nodeBuffer = nodeBuffer.slice(NODE_BATCH_LIMIT);
      nodesUpserted += await backend.upsertNodes(slice, touchTime);
    }
  };

  const flushEdges = async () => {
    checkStop();
    while (edgeBuffer.length > 0) {
      const slice = edgeBuffer.slice(0, EDGE_BATCH_LIMIT);
      edgeBuffer = edgeBuffer.slice(EDGE_BATCH_LIMIT);
      edgesUpserted += await backend.upsertEdges(slice, touchTime);
    }
  };

  try {
    // embedOnly (catch-up): the graph is already current, so embed until the missing-vector cursor is empty.
    let missingAfterRelink = Number.POSITIVE_INFINITY;
    let quotaPaused = false;
    let pauseReason = "";
    let pruneSkipped = false;

    if (options.embedOnly) {
      log(`[graph-watchdog] Catch-up mode: graph is current, embedding missing vectors only...`);
    } else {
      // ── Pass 1: Stream Laws, Articles, Active Regulations & Amendments ────────
      const lawMap: LawIndexMap = new Map();
      // Only the references each article makes (small records), never the article texts:
      // holding ~100k texts until Pass 6 cost >200 MB and got the daemon restarted mid-pass.
      const articleEdgeStubs: Array<{
        node_key: string;
        law_slug: string | null;
        is_page_numbered: boolean;
        refs: ArticleRefCandidate[];
      }> = [];

      // Small records kept until every law is known: each definition (≤ 320 chars)
      // and each law's repeal-clause titles.
      const definitionRecords: DefinitionRecord[] = [];
      const repealCoresByLaw = new Map<string, string[]>();
      // The library's own article → regulation references (title + number), resolved in Pass 6.
      const regulationLinks: RegulationLinkCandidate[] = [];
      // l21 regs (§2.3): any law loaded with --regulation-sections switches the
      // regulation links to link_basis only (plan §4 step 10). False until the reload.
      let regulationSectionsLoaded = false;
      // The owner's own links (laws.owner_links, 20261118_10): small lists, resolved once every law is known.
      const ownerLinksByLaw = new Map<string, unknown>();
      const deferredOwnerEdges: GraphEdgePayload[] = [];
      const ownerStats = newOwnerLinkStats();
      let ownerIdx: OwnerLinkIndex<LawIndexEntry> | null = null;

      log(`[graph-watchdog] Streaming laws & articles...`);
      for await (const bundle of backend.streamLawBundles()) {
        if (bundle.regulationSections === true) regulationSectionsLoaded = true;
        const built = buildArticleGraphNodes(bundle);
        const artKeyByNumber = new Map<number, string>();
        for (const n of built) {
          if (n.article_number !== null && !artKeyByNumber.has(n.article_number)) {
            artKeyByNumber.set(n.article_number, n.node_key);
          }
        }
        const rootNodeKey = artKeyByNumber.get(1) ?? built[0]?.node_key ?? null;
        // The law's outline: law + chapter nodes, PART_OF and NEXT_ARTICLE edges.
        // Written per law (nodes first, so both ends of every edge exist) instead of
        // held until Pass 6: ~200k structural edges would cost the memory Pass 1 saves.
        const structure = buildLawStructure({
          law: bundle.law,
          chaptersById: bundle.chaptersById,
          articles: bundle.articles,
          articleNodes: built,
        });
        const lawNodeKey = structure.nodes.find((n) => n.node_type === "law")?.node_key ?? null;
        lawMap.set(bundle.law.slug, {
          slug: bundle.law.slug,
          title: bundle.law.title,
          normalizedTitle: normalizeArabicKey(bundle.law.title),
          status: bundle.law.status ?? null,
          sectionCode: normalizeSectionCode(bundle.law.section_code),
          lawNodeKey,
          parentLawId: bundle.law.parent_law_id ?? null,
          instrumentId: bundle.law.instrument_id ?? null,
          lawGuid: bundle.law.law_guid ?? null,
          issuingInstrument: bundle.law.issuing_instrument ?? null,
          supersedesLawSlug: bundle.law.supersedes_law_slug ?? null,
          enablingArticle: bundle.law.enabling_article ?? null,
          articleKeyByNumber: artKeyByNumber,
          rootNodeKey,
        });

        if (Array.isArray(bundle.law.owner_links) && bundle.law.owner_links.length > 0) {
          ownerLinksByLaw.set(bundle.law.slug, bundle.law.owner_links);
        }

        const repealCores: string[] = [];
        for (const n of built) {
          nodeBuffer.push(n);
          // Page-numbered documents (decision compendia, guides) quote other laws'
          // penalties and definitions: they get no definition or penalty links.
          if (n.is_page_numbered) continue;
          for (const r of bundle.regulationsByArticleId.get(n.source_id) ?? []) {
            if (!r.ref || r.reg_num === null || r.reg_num === undefined) continue;
            regulationLinks.push({
              article_key: n.node_key,
              law_slug: bundle.law.slug,
              ref: r.ref,
              reg_num: r.reg_num,
              status: r.status ?? null,
              link_basis: r.link_basis ?? null,
            });
          }
          const refs = scanArticleRefs(n.display_text);
          if (refs.length > 0 || n.node_key === rootNodeKey) {
            articleEdgeStubs.push({
              node_key: n.node_key,
              law_slug: n.law_slug,
              is_page_numbered: n.is_page_numbered,
              refs,
            });
          }
          for (const d of extractDefinitions(n.display_text)) {
            definitionRecords.push({ ...d, articleKey: n.node_key, lawSlug: bundle.law.slug, lawTitle: bundle.law.title });
          }
          if (lawNodeKey && isPenaltyArticle(n.display_text)) {
            edgeBuffer.push(lawPenaltyEdge(n.node_key, lawNodeKey, n.display_text));
          }
          for (const core of scanRepealClauses(n.display_text)) {
            if (!repealCores.includes(core)) repealCores.push(core);
          }
        }
        if (repealCores.length > 0) repealCoresByLaw.set(bundle.law.slug, repealCores);
        nodeBuffer.push(...structure.nodes);
        edgeBuffer.push(...structure.edges);
        if (edgeBuffer.length >= EDGE_BATCH_LIMIT) {
          await flushNodes();
          await flushEdges();
        } else if (nodeBuffer.length >= NODE_BATCH_LIMIT) {
          await flushNodes();
        }
      }
      await flushNodes();
      await flushEdges();
      // `parent_law_id` is a registry instrument_id: map it to the parent's slug.
      resolveParentLawSlugs(lawMap);

      // ── Pass 2: Stream Judicial Principles & Extract `INTERPRETS_ARTICLE` ─────
      // Each collection's governing laws (node metadata, read by retrieve's routing):
      // a committee's known laws by title, plus the laws its principles cite.
      log(`[graph-watchdog] Streaming judicial principles...`);
      const lawTitles = [...lawMap.values()].map((l) => ({ slug: l.slug, title: l.title }));
      const lawOfArticle = new Map<string, string>();
      for (const law of lawMap.values()) {
        for (const key of law.articleKeyByNumber.values()) lawOfArticle.set(key, law.slug);
      }
      // The backend pages a collection (250 principles a page); its governing
      // laws are learned from ALL its pages, so the pages of one collection are
      // gathered first (they arrive one after another) and stamped together.
      let current: { collection: RawCollectionRow; principles: RawPrincipleRow[] } | null = null;
      const finishCollection = async (): Promise<void> => {
        if (!current) return;
        const { collection, principles } = current;
        current = null;
        const routing = classifyTrack({
          track: collection.track,
          court: [collection.court, collection.court_body].filter(Boolean).join(" "),
          title: collection.title,
        });
        const families = routing.track_class === "semi" ? committeeFamilies(collection.court ?? collection.court_body, collection.title) : [];
        const pNodes = buildPrincipleGraphNodes({ collection, principles, committeeFamilies: families });
        const pEdges: GraphEdgePayload[] = [];
        for (const p of pNodes) {
          if (mayNameArticle(p.display_text)) pEdges.push(...extractPrincipleInterpretationEdges(p, lawMap));
        }
        const governing = mergeGoverningLaws(
          resolveCommitteeLaws(families, lawTitles),
          learnCollectionLaws(pEdges.filter((e) => e.edge_type === "INTERPRETS_ARTICLE").map((e) => lawOfArticle.get(e.target_key))),
        );
        for (const p of pNodes) {
          if (governing.length > 0) p.metadata = { ...p.metadata, governing_laws: governing };
          nodeBuffer.push(p);
        }
        edgeBuffer.push(...pEdges);
        if (nodeBuffer.length >= NODE_BATCH_LIMIT) await flushNodes();
      };
      for await (const bundle of backend.streamPrincipleBundles()) {
        if (current && current.collection.id === bundle.collection.id) {
          current.principles.push(...bundle.principles);
          continue;
        }
        await finishCollection();
        current = { collection: bundle.collection, principles: [...bundle.principles] };
      }
      await finishCollection();
      lawOfArticle.clear();
      await flushNodes();

      // ── Pass 3: Stream Royal Decrees & Extract `AMENDS_ARTICLE` ───────────────
      log(`[graph-watchdog] Streaming decrees & circulars...`);
      ownerIdx = buildOwnerLinkIndex(lawMap.values());
      for await (const batch of backend.streamDecreeBundles()) {
        const dNodes = buildDecreeGraphNodes(batch);
        const dKeys = new Set(dNodes.map((d) => d.node_key));
        for (const d of dNodes) {
          nodeBuffer.push(d);
          if (mayNameArticle(d.display_text)) {
            edgeBuffer.push(...extractDecreeAmendmentEdges(d, lawMap));
          }
        }
        // The owner's «affected_laws»: decree → each article it names (written in Pass 6 with the other edges).
        for (const { decree } of batch) {
          const nodeKey = `decree:${decree.id}`;
          if (!dKeys.has(nodeKey) || !Array.isArray(decree.owner_links) || decree.owner_links.length === 0) continue;
          deferredOwnerEdges.push(...ownerLinkEdges({ kind: "decree", nodeKey }, decree.owner_links, lawMap, ownerIdx, ownerStats));
        }
        if (nodeBuffer.length >= NODE_BATCH_LIMIT) await flushNodes();
      }
      await flushNodes();

      // ── Pass 4: Stream Fiqh Jurisprudence Blocks (bounded RAM) ────────────────
      log(`[graph-watchdog] Streaming fiqh jurisprudence blocks (embedVectors=${includeFeqhVectors})...`);
      for await (const bundle of backend.streamFeqhBundles()) {
        const fNodes = buildFeqhGraphNodes({
          ...bundle,
          includeFeqhVectors,
        });
        for (const f of fNodes) {
          nodeBuffer.push(f);
          if (nodeBuffer.length >= NODE_BATCH_LIMIT) {
            await flushNodes();
          }
        }
      }
      await flushNodes();

      // ── Pass 5: Curated Saudi Legal Concept Bridge Nodes + Defined Terms ─────
      const conceptNodes = buildCuratedConceptNodes();
      nodeBuffer.push(...conceptNodes);
      const termGraph = buildTermGraph(definitionRecords);
      definitionRecords.length = 0;
      nodeBuffer.push(...termGraph.nodes);
      await flushNodes();

      // ── Pass 6: Upsert All Typed Legal Graph Edges (after all target nodes exist!) ─
      log(`[graph-watchdog] Extracting & upserting typed legal graph edges...`);
      for (const stub of articleEdgeStubs) {
        edgeBuffer.push(...resolveArticleEdges(stub, lawMap));
        if (edgeBuffer.length >= EDGE_BATCH_LIMIT) {
          await flushEdges();
        }
      }
      edgeBuffer.push(...extractConceptEdges(lawMap));
      edgeBuffer.push(...termGraph.edges);
      // System article → the executive-regulation article the library says implements it.
      edgeBuffer.push(...resolveRegulationEdges(regulationLinks, lawMap, buildNormalizedTitleIndex(lawMap), {
        requireLinkBasis: regulationSectionsLoaded,
      }));
      regulationLinks.length = 0;
      // Law → the law it replaced: `supersedes_law_slug` and «يلغي هذا النظام …».
      const coreIndex = buildTitleCoreIndex(lawMap);
      for (const law of lawMap.values()) {
        const cores = repealCoresByLaw.get(law.slug) ?? [];
        if (cores.length === 0 && !law.supersedesLawSlug) continue;
        edgeBuffer.push(...resolveLawSupersession(law.slug, cores, lawMap, coreIndex));
        if (edgeBuffer.length >= EDGE_BATCH_LIMIT) await flushEdges();
      }
      // The owner's own links: what replaced / repealed each law, what it affects.
      ownerIdx ??= buildOwnerLinkIndex(lawMap.values());
      for (const [slug, links] of ownerLinksByLaw) {
        const law = lawMap.get(slug);
        if (!law) continue;
        edgeBuffer.push(...ownerLinkEdges({ kind: "law", law }, links, lawMap, ownerIdx, ownerStats));
        if (edgeBuffer.length >= EDGE_BATCH_LIMIT) await flushEdges();
      }
      ownerLinksByLaw.clear();
      edgeBuffer.push(...deferredOwnerEdges);
      deferredOwnerEdges.length = 0;
      if (ownerStats.links > 0) log(`[graph-watchdog] ${formatOwnerLinkStats(ownerStats)}`);
      ownerLinkStats = ownerStats;
      await flushEdges();

      // ── Pass 7: Prune Stale Nodes/Auto-Edges & Instant SQL Vault Relink ($0) ──
      checkStop();
      const pruned = await backend.pruneStale(touchTime);
      nodesDeleted = pruned.deleted_nodes;
      if (pruned.skipped) {
        pruneSkipped = true;
        log(`[graph-watchdog] Prune skipped: the library changed during this pass; the next pass re-checks.`);
      }
      const relink = await backend.relinkVault(profile.modelId);
      vaultRelinked = relink.relinked;
      missingAfterRelink = relink.missing;
      // The owner's links (owner file 19 Nov §2): after the prune, so an edge
      // dropped with a re-keyed node comes back on its new key. A failure is
      // logged and retried next pass; it never fails the graph pass.
      if (backend.resolveOwnerEdges) {
        try {
          const resolved = await backend.resolveOwnerEdges();
          if (resolved) {
            ownerEdgeStats = resolved;
            log(
              `[graph-watchdog] Owner edges: ${resolved.owner_edges} rows, ${resolved.graph_edges} in the graph ` +
                `(+${resolved.upserted} / -${resolved.removed}), by status ${JSON.stringify(resolved.by_status)}`,
            );
          }
        } catch (e) {
          ownerEdgeStats = { error: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
          log(`[graph-watchdog] Owner edges not resolved this pass (retried next pass): ${ownerEdgeStats.error}`);
        }
      }
      log(
        `[graph-watchdog] Graph synced: upserted=${nodesUpserted}, pruned=${nodesDeleted}, edges=${edgesUpserted}, vaultRelinked=${vaultRelinked}, missingVectors=${relink.missing}`,
      );
    }

    // ── Pass 8: Incremental Delta Embedding (deduplicated by content_sha256) ──
    // A provider quota/rate-limit error pauses here: every vector already stored is kept,
    // the graph stays valid, and the daemon backs off before retrying (catch-up mode).
    const canEmbed = Boolean(options.embedFn) || hasEmbeddingCredentials(profile, env);
    if (options.skipEmbedding) {
      if (missingAfterRelink > 0) {
        log(`[graph-watchdog] Embedding paused (quota backoff): ${missingAfterRelink} nodes await vectors. Graph + FTS retrieval remain active.`);
      }
    } else if (missingAfterRelink > 0 && canEmbed) {
      const maxEmbed = options.maxEmbedNodes ?? Number.POSITIVE_INFINITY;
      const delayMs = options.batchDelayMs ?? Number(env.GRAPH_RAG_BATCH_DELAY_MS ?? 0);
      // Texts per embedding call. Free tiers cap tokens/minute (~30k), so ~20–25 Arabic
      // articles per call fits; paid tiers can use the provider maximum of 100.
      const rawPage = Math.trunc(Number(env.GRAPH_RAG_EMBED_BATCH_SIZE));
      const pageSize = Number.isFinite(rawPage) && rawPage > 0 ? Math.min(rawPage, EMBED_CURSOR_PAGE) : EMBED_CURSOR_PAGE;
      // Calls in flight per round. 1 = the original one-call-at-a-time loop; a paid
      // backend with high limits (Vertex) can send several batches at once.
      const concurrency = embedConcurrencyFrom(options.embedConcurrency ?? env.GRAPH_RAG_EMBED_CONCURRENCY);
      let cursor = "";

      let providerFailure = false;
      try {
        while (apiEmbedded < maxEmbed) {
          checkStop();
          // One round: up to `concurrency` calls' worth of missing rows (the DB hands out ≤250 per page).
          const width = options.recoveringProvider && apiEmbedded === 0 ? 1 : concurrency;
          const want = Math.min(pageSize * width, maxEmbed - apiEmbedded);
          const missingBatch: Awaited<ReturnType<GraphWatchdogBackend["fetchMissingEmbeddings"]>> = [];
          let exhausted = false;
          while (missingBatch.length < want) {
            const page = await backend.fetchMissingEmbeddings(
              profile.modelId,
              cursor,
              Math.min(MISSING_PAGE_MAX, want - missingBatch.length),
            );
            if (page.length === 0) {
              exhausted = true;
              break;
            }
            cursor = page[page.length - 1].node_key;
            missingBatch.push(...page);
          }
          if (missingBatch.length === 0) break;

          // Deduplicate identical content_sha256 within the round so duplicate texts embed once!
          const uniqueShaList: string[] = [];
          const textBySha = new Map<string, string>();
          for (const row of missingBatch) {
            if (!textBySha.has(row.content_sha256)) {
              uniqueShaList.push(row.content_sha256);
              textBySha.set(
                row.content_sha256,
                [row.contextual_header.trim(), row.display_text.trim()].filter(Boolean).join("\n"),
              );
            }
          }

          // Split into calls of `pageSize` texts and send them together.
          const calls: string[][] = [];
          for (let i = 0; i < uniqueShaList.length; i += pageSize) calls.push(uniqueShaList.slice(i, i + pageSize));
          const settled = await Promise.allSettled(
            calls.map((shas) => {
              const texts = shas.map((sha) => textBySha.get(sha) ?? " ");
              return options.embedFn
                ? options.embedFn(texts, profile)
                : embedTexts(texts, { profile, mode: "document", env });
            }),
          );

          const literalBySha = new Map<string, string>();
          let callError: unknown = null;
          settled.forEach((result, callIdx) => {
            if (result.status === "rejected") {
              // A transient error must not hide a permanent error in a sibling call.
              const reason = result.reason ?? new Error("Embedding call rejected without a reason");
              if (callError === null || (!isEmbeddingQuotaError(reason) && !isEmbeddingUnreachableError(reason))) {
                callError = reason;
              }
              return;
            }
            calls[callIdx].forEach((sha, idx) => {
              literalBySha.set(sha, formatHalfvecLiteral(result.value[idx]));
            });
          });

          // Store what succeeded, even when another call in the round failed.
          const toStore = missingBatch
            .map((row) => ({
              node_key: row.node_key,
              content_sha256: row.content_sha256,
              embedding: literalBySha.get(row.content_sha256) ?? "",
            }))
            .filter((r) => r.embedding !== "");
          for (let i = 0; i < toStore.length; i += MISSING_PAGE_MAX) {
            apiEmbedded += await backend.storeEmbeddings(profile.modelId, toStore.slice(i, i + MISSING_PAGE_MAX));
          }
          if (toStore.length > 0) {
            log(`[graph-watchdog] Embedded +${toStore.length} vectors (total apiEmbedded=${apiEmbedded})...`);
          }
          if (callError !== null) {
            // The surrounding loop also reads and writes Supabase. Only a
            // rejection from the provider can defer vectors without failing sync.
            providerFailure = true;
            throw callError;
          }
          if (exhausted) break;

          if (delayMs > 0) {
            await sleep(delayMs);
          }
        }
      } catch (embedErr) {
        if (!providerFailure) throw embedErr;
        checkStop();
        const unreachable = !isEmbeddingQuotaError(embedErr) && isEmbeddingUnreachableError(embedErr);
        if (!unreachable && !isEmbeddingQuotaError(embedErr)) throw embedErr;
        // Same pause and backoff as a quota: stored vectors are kept, the rest wait.
        quotaPaused = true;
        const cause = String((embedErr as { cause?: { code?: unknown } } | null)?.cause?.code ?? "");
        const http = /Embedding HTTP \d{3}/.exec(String(embedErr))?.[0];
        const reason = http ?? (/^[A-Z0-9_]{2,48}$/.test(cause) ? cause : "provider request failed");
        const spendCap = /Spend cap breached for project\b/i.test(String(embedErr));
        pauseReason = spendCap
          ? "Embedding paused because the provider project reached its spending cap. Stored vectors are kept and retries back off."
          : unreachable
          ? `Embedding service unreachable (${reason}); the graph is synced and embedding resumes automatically.`
          : "";
        log(`[graph-watchdog] Embedding ${spendCap ? "spending cap reached" : unreachable ? "service unreachable" : "quota reached"} after +${apiEmbedded} vectors; pausing (stored vectors are kept). Provider said: ${reason}`);
      }
    } else if (missingAfterRelink > 0 && !canEmbed) {
      log(
        `[graph-watchdog] Note: nodes await vectors, but no API key is set for ${profile.modelId}. Graph + FTS retrieval remain active.`,
      );
    }

    await backend.finishRun({
      run_id: started.run_id,
      started_at: touchTime,
      status: "succeeded",
      nodes_upserted: nodesUpserted,
      nodes_deleted: nodesDeleted,
      edges_upserted: edgesUpserted,
      vault_relinked: vaultRelinked,
      api_embedded: apiEmbedded,
      ...(quotaPaused
        ? { error_message: pauseReason || "Embedding quota/rate limit reached; vectors so far are kept and embedding resumes automatically." }
        : {}),
      details: {
        include_feqh_vectors: includeFeqhVectors,
        model_id: profile.modelId,
        embed_only: Boolean(options.embedOnly),
        quota_paused: quotaPaused,
        prune_skipped: pruneSkipped,
        ...(ownerLinkStats ? { owner_links: ownerLinkStats } : {}),
        ...(ownerEdgeStats ? { owner_edges: ownerEdgeStats } : {}),
      },
    });

    return {
      status: "succeeded",
      modelId: profile.modelId,
      nodesUpserted,
      nodesDeleted,
      edgesUpserted,
      vaultRelinked,
      apiEmbedded,
      ...(quotaPaused ? { quotaPaused: true as const } : {}),
      ...(pruneSkipped ? { pruneSkipped: true as const } : {}),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await backend
      .finishRun({
        run_id: started.run_id,
        started_at: touchTime,
        status: "failed",
        nodes_upserted: nodesUpserted,
        nodes_deleted: nodesDeleted,
        edges_upserted: edgesUpserted,
        vault_relinked: vaultRelinked,
        api_embedded: apiEmbedded,
        error_message: msg.slice(0, 500),
      })
      .catch(() => {});

    return {
      status: "failed",
      modelId: profile.modelId,
      nodesUpserted,
      nodesDeleted,
      edgesUpserted,
      vaultRelinked,
      apiEmbedded,
      errorMessage: msg,
    };
  }
}
