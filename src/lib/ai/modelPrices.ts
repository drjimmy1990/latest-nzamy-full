/**
 * modelPrices.ts — owner ١٥٦ (batch l13): the ONE price table the admin AI
 * usage page turns tokens into money with («التكلفة الحقيقية لكل أداة»).
 *
 * USD per 1,000,000 tokens, the provider's paid Standard tier. A model that is
 * not in the table has no price: the page says «سعر النموذج غير مضبوط» for its
 * runs instead of guessing a number.
 *
 * To add or correct a model: copy the provider's published price here, with the
 * page and the date you read it, and keep the id exactly as the workflows
 * report it in `usage.model` (n8n/ai/workflows.mjs modelOf, without "models/").
 *
 * Owner س٢١٩ (batch l16): this table is also the allow-list of the admin
 * setting `ai_model` (aiModel.ts): a model with a row here can be chosen, and
 * the workflows report the chosen model, so its runs are priced at its row.
 *
 * Token meaning (n8n/ai/workflows.mjs USAGE_OF, from Gemini's usageMetadata):
 *   input_tokens       = promptTokenCount (it INCLUDES the cached part)
 *   cache_read_tokens  = cachedContentTokenCount
 *   output_tokens      = candidatesTokenCount + thoughtsTokenCount (both billed as output)
 * and from Claude's usage (owner, 8 Dec 2026):
 *   input_tokens       = input_tokens + cache_read_input_tokens + cache_creation_input_tokens
 *   cache_read_tokens  = cache_read_input_tokens
 *   output_tokens      = output_tokens (thinking included)
 * (no workflow writes Claude's prompt cache, so no cache-write rate is kept).
 *
 * Pure: `node --test` runs it.
 */

export interface ModelPrice {
  /** USD per 1M input tokens (text / image / video). */
  inputUsdPerM: number;
  /** USD per 1M output tokens, thinking included. */
  outputUsdPerM: number;
  /** USD per 1M cached input tokens; null = billed as ordinary input. */
  cachedUsdPerM: number | null;
  /** Where and when the price was read. */
  source: string;
}

/** The Saudi riyal's fixed peg to the US dollar. */
export const SAR_PER_USD = 3.75;

export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = Object.freeze({
  // Every AI tool's workflow since 2026-11-24 (n8n/ai/workflows.mjs MODEL): Google refused
  // gemini-3.1-flash-lite ("Service unavailable") on 2026-11-23/24, so all workflows moved here.
  "gemini-3.5-flash-lite": {
    inputUsdPerM: 0.3,
    outputUsdPerM: 2.5,
    cachedUsdPerM: 0.03,
    source: "https://aistudio.google.com/docs/pricing (Standard paid tier, read 2026-11-24; cached price assumed 10% of input as for 3.1)",
  },
  // Owner, 8 Dec 2026 (urgent): the paid Claude key — every text call goes to the
  // chosen Claude model (n8n/ai/workflows.mjs withClaudeBranches); since 10 Dec 2026 the document
  // reader too (withClaudeReadBranches), and the platform's own checks (src/lib/ai/claudeChecks.ts).
  "claude-haiku-5-5": {
    inputUsdPerM: 0.1,
    outputUsdPerM: 0.5,
    cachedUsdPerM: 0.01,
    // A single request over 100,000 prompt tokens is billed at $0.50 / $2.50 / $0.05. Not applied: a run's
    // usage is the sum of its requests, so the run total cannot tell one long prompt from many short ones.
    source: "https://platform.claude.com/docs/en/about-claude/pricing (prompts up to 100,000 tokens; read 2026-12-08)",
  },
  "claude-sonnet-5-5": {
    inputUsdPerM: 2,
    outputUsdPerM: 10,
    cachedUsdPerM: 0.1,
    source: "https://platform.claude.com/docs/en/about-claude/pricing (one rate at any length; read 2026-12-08)",
  },
  // The model before 2026-11-24 — kept so older runs are still priced.
  "gemini-3.1-flash-lite": {
    inputUsdPerM: 0.25,
    outputUsdPerM: 1.5,
    cachedUsdPerM: 0.025,
    source: "https://aistudio.google.com/docs/pricing (Standard paid tier, read 2026-11-23)",
  },
});

/** The table's entry for a reported model id ("models/…" prefix tolerated), or null. */
export function modelPriceOf(model: string | null | undefined): ModelPrice | null {
  if (typeof model !== "string" || !model) return null;
  const id = model.trim().replace(/^models\//, "");
  return Object.prototype.hasOwnProperty.call(MODEL_PRICES, id) ? MODEL_PRICES[id] : null;
}

export interface TokenUsage {
  input_tokens?: unknown;
  output_tokens?: unknown;
  cache_read_tokens?: unknown;
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

/** True when the run reported any token at all (every run before batch l13 reported 0 / 0). */
export function hasTokens(usage: TokenUsage | null | undefined): boolean {
  return !!usage && (n(usage.input_tokens) > 0 || n(usage.output_tokens) > 0);
}

/** The run's provider cost in USD at `price`; the cached part of the prompt at the cache rate. */
export function usageCostUsd(usage: TokenUsage, price: ModelPrice): number {
  const input = n(usage.input_tokens);
  const cached = Math.min(n(usage.cache_read_tokens), input);
  const cachedRate = price.cachedUsdPerM ?? price.inputUsdPerM;
  return ((input - cached) * price.inputUsdPerM + cached * cachedRate + n(usage.output_tokens) * price.outputUsdPerM) / 1_000_000;
}

// ── l21 T12: a run on several models (Sayegh v2: one model per stage) ───────

/** One stage's usage as the v2 workflow reports it (usage.stages[]). */
export interface StageUsage extends TokenUsage {
  stage?: unknown;
  model?: unknown;
}

/**
 * The run's cost when its stages ran on different models: each stage's tokens
 * at its own model's price, summed. Honest by construction (as aiCost.ts):
 *   - `null` when ANY stage that reported tokens names a model with no price
 *     row — the run is «بلا سعر», never priced at a guess or at another model;
 *   - a stage with no tokens adds nothing (its cost is unknown, not zero — the
 *     caller decides with hasTokens on the run's totals);
 *   - no usable `stages` → `null`: the single-model path (usageCostUsd) applies.
 */
export function stagesCostUsd(stages: unknown): number | null {
  if (!Array.isArray(stages) || stages.length === 0) return null;
  let total = 0;
  let priced = 0;
  for (const s of stages) {
    if (!s || typeof s !== "object") continue;
    const u = s as StageUsage;
    if (!hasTokens(u)) continue;
    const price = modelPriceOf(typeof u.model === "string" ? u.model : null);
    if (!price) return null;
    total += usageCostUsd(u, price);
    priced += 1;
  }
  return priced > 0 ? total : null;
}

/**
 * The run's cost in USD whatever its shape: per stage when the usage lists
 * stages with tokens, else the one model's price; null when unknown.
 */
export function runCostUsd(usage: (TokenUsage & { stages?: unknown }) | null | undefined, model: string | null | undefined): number | null {
  if (!usage || !hasTokens(usage)) return null;
  if (Array.isArray(usage.stages) && usage.stages.some((s) => s && typeof s === "object" && hasTokens(s as TokenUsage))) {
    return stagesCostUsd(usage.stages);
  }
  const price = modelPriceOf(model);
  return price ? usageCostUsd(usage, price) : null;
}
