/**
 * queryStart.ts — L-26 (owner package 12-10): what a link into
 * /register/provider names, and the step the form opens on. Pure (relative
 * imports only), so `node --test` loads it.
 *
 *   - `?type=` names a card (parseProviderTypeParam); `?plan=` (and
 *     `?billing=`) from a /pricing card names a plan of one role, which
 *     names the card when `?type=` does not (LIVE-04, batch l18). Unchanged.
 *   - L-26: when the link named the role, the form opens on step 2 (the
 *     professional details) — the /laws-offer button «سجّل كمحامٍ مرخّص وابدأ»
 *     used to land on step 1 with «محامي» already ticked, one click too many.
 *     An unknown or missing type stays on step 1. Only step 1 is moved, so
 *     «السابق» on step 2 goes back to step 1 with the role kept.
 */

import { parseProviderTypeParam, type ProviderTypeId } from "./signupMetadata.ts";
import { cycleFromParam, providerPlanFromParams } from "../../../lib/pricing/signupPlan.ts";
import type { Cycle } from "../../../lib/pricing/priceBook.ts";
import type { Step } from "./types.ts";

export interface ProviderQueryChoice {
  /** The card the link names, or null. */
  role: ProviderTypeId | null;
  /** The plan to preselect on step 4, or null. */
  planId: string | null;
  /** The cycle the visitor was looking at on /pricing, or null. */
  cycle: Cycle | null;
}

/** The card, plan and cycle a /register/provider link names. */
export function providerQueryChoice(params: { get(name: string): string | null }): ProviderQueryChoice {
  const type = parseProviderTypeParam(params.get("type"));
  const fromPlan = providerPlanFromParams(params.get("plan"), type);
  return {
    role: type ?? fromPlan?.role ?? null,
    planId: fromPlan?.planId ?? null,
    cycle: cycleFromParam(params.get("billing")),
  };
}

/** The step once the link's role is known: step 1 → 2; any other step stays. */
export function stepOnQueryRole(current: Step, role: ProviderTypeId | null): Step {
  return current === 1 && role !== null ? 2 : current;
}
