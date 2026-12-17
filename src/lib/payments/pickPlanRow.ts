/**
 * pickPlanRow.ts — which subscription_plans row a (tier, audience) grant
 * points at, when more than one row matches.
 *
 * Why: 20261022_10 added the plans sold online (ind-ai, ind-preventive,
 * ind-litigation, lawyer-pro, consultant-independent, firm-basic,
 * firm-enterprise) next to the 2026-06 catalog rows. (ai, individual),
 * (pro, individual), (pro, provider) and (corp, firm) now match two rows, and
 * `.limit(1).maybeSingle()` with no order returned whichever the planner
 * found first. The rule here is deterministic:
 *   1. among the candidates (sorted by id, ascending), the first whose id is a
 *      plan on sale today (sellableItem — a retired plan no longer wins);
 *   2. otherwise the lowest id;
 *   3. no candidate → null (the caller keeps its own fallback).
 * A row only a founder plan activates (`biz-sm-pro`, 20270119_10) comes last:
 * adding it changes no tier grant an admin makes today.
 *
 * Callers: grantEntitlement (src/lib/entitlements.ts) and
 * POST /api/v1/admin/subscriptions.
 *
 * Pure: relative imports only, so `node --test` loads it directly.
 */

import { PAYABLE_ITEMS, resolveItem, sellableItem } from "./catalog.ts";

/** The plan rows founder plans activate; ind-ai is sold on its own too, so rule 1 still picks it. */
const FOUNDER_GRANTED_PLAN_IDS: ReadonlySet<string> = new Set(
  Object.values(PAYABLE_ITEMS).flatMap((i) => (i.founderCampaign && i.grantsPlan ? [i.grantsPlan] : [])),
);

export function pickPlanRow(
  rows: ReadonlyArray<{ id: string | null | undefined }> | null | undefined,
): string | null {
  const ids = (rows ?? [])
    .map((r) => r?.id)
    .filter((id): id is string => typeof id === "string" && id.length > 0)
    // Batch l14: a bundle row (a plan that also brings a library pass, e.g.
    // lawyer-bundle) is never a grant target — a tier grant gives no library.
    .filter((id) => !resolveItem(id)?.libraryByBilling)
    // Release 30: nor a firm bundle (it brings named library seats a tier grant cannot)
    .filter((id) => !resolveItem(id)?.namedLibrarySeats)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  if (ids.length === 0) return null;
  const sold = ids.find((id) => sellableItem(id) !== undefined);
  return sold ?? ids.find((id) => !FOUNDER_GRANTED_PLAN_IDS.has(id)) ?? ids[0];
}
