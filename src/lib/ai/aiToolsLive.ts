/**
 * aiToolsLive.ts — W-08 follow-up (owner package 12-10; the owner's rule
 * «لا تُباع ميزة «قريباً»»): may /pricing sell a tool as available?
 *
 * A tool is live for customers only when its effective mode is "live": the
 * setting platform_settings.ai_tools merged with the registry defaults by
 * resolveToolRuntime, exactly as the run path does (runCore, toolStatus).
 * "staff", "off", a stored "review" and a read error are all not live.
 *
 * GET /api/v1/public/ai-tools-live reads the setting (readAiToolsSetting) and
 * answers aiToolsLiveFrom for every priced tool; the price list
 * (LawyerServicesTable) asks once and labels a gated row «قريباً» while its
 * tool is not live, or while the answer is not known. The number stays.
 *
 * Pure (relative `.ts` imports of pure modules, no runCore), so the client may
 * import it and `node --test` runs it.
 */
import { AI_TOOLS } from "./tools.ts";
import { resolveToolRuntime } from "./aiToolsConfig.ts";
import type { PricedAiToolRef } from "./toolPointsDisplay.ts";

export const AI_TOOL_SOON_AR = "قريباً";

/**
 * The rows the label applies to: the four contract tools W-08 added (the lead's
 * ruling, 11 Dec). Every other row keeps today's look; the route already answers
 * for every priced tool, so widening this is one line.
 */
export const LIVE_GATED_PRICE_ROWS: readonly string[] = ["contracts-pro", "contract-drafter", "contract-review", "simple-contract"];

/** id → true only when its effective mode is "live". An id the registry lacks is left out. */
export function aiToolsLiveFrom(setting: unknown, ids: readonly string[]): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const id of ids) {
    if (!Object.prototype.hasOwnProperty.call(AI_TOOLS, id)) continue;
    out[id] = resolveToolRuntime(AI_TOOLS[id], setting).mode === "live";
  }
  return out;
}

/** The route's answer, `{ live: { id: boolean } }`: the booleans only, or null when it is anything else. */
export function aiToolsLiveFromBody(body: unknown): Record<string, boolean> | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const live = (body as Record<string, unknown>).live;
  if (typeof live !== "object" || live === null || Array.isArray(live)) return null;
  const out: Record<string, boolean> = {};
  for (const [id, v] of Object.entries(live)) if (typeof v === "boolean") out[id] = v;
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * «قريباً» for a gated row whose tool is not live (or not known yet: `live`
 * null), else null. A row selling several tools is live only when all are.
 */
export function pricingRowSoonLabel(ref: PricedAiToolRef, live: Readonly<Record<string, boolean>> | null): string | null {
  const ids: readonly string[] = typeof ref === "string" ? [ref] : ref;
  if (!ids.some((id) => LIVE_GATED_PRICE_ROWS.includes(id))) return null;
  return ids.every((id) => live?.[id] === true) ? null : AI_TOOL_SOON_AR;
}
