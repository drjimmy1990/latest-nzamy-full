/**
 * l28 Track M item C (owner ٩): «المحاكي الشامل للقضايا» with two paths.
 *
 * The owner merged «محلل قوة الموقف» (/ai/analyze-strength) into the
 * simulator: «تقييم قوة الموقف السريع» runs `analyze-strength`, «محاكاة الخصم
 * والمحكمة الشاملة» runs `wargaming`. Both tool ids, inputs, reports, prices
 * and daily limits are unchanged; only the page moved.
 *
 * Pure, so _paths.test.ts loads it under `node --test`.
 */
import { ANALYZE_STRENGTH_PRICE, wargamingPrice } from "../../../lib/ai/tools.ts";

export const SIMULATOR_TITLE_AR = "المحاكي الشامل للقضايا";

export type SimPath = "strength" | "full";

export const SIM_PATHS: ReadonlyArray<{ id: SimPath; label: string; tool: "analyze-strength" | "wargaming" }> = [
  { id: "strength", label: "تقييم قوة الموقف السريع", tool: "analyze-strength" },
  { id: "full", label: "محاكاة الخصم والمحكمة الشاملة", tool: "wargaming" },
];

/** `?path=strength` opens the strength path; anything else the full simulation, the page as it was. */
export function simPathFor(param: string | null): SimPath {
  return param === "strength" ? "strength" : "full";
}

/** The address of a path on this page (/ai/wargaming, or /ai/memo-studio, which re-exports it). */
export function simPathHref(pathname: string, path: SimPath): string {
  return `${pathname}?path=${path}`;
}

/**
 * What each path's tab says it costs, from the functions the server charges
 * with. Ruling: the owner's «١٥٠» is the simulation with two or more targets
 * (wargamingPrice); one target is 75, and the tab says so.
 */
export function simPathPrices(): { strength: number; full: number; fullOneTarget: number } {
  return {
    strength: ANALYZE_STRENGTH_PRICE,
    full: wargamingPrice(["opponent", "court"]),
    fullOneTarget: wargamingPrice(["opponent"]),
  };
}
