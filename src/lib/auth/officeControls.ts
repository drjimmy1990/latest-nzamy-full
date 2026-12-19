/**
 * officeControls.ts — how a write control reads the office gate
 * (useOfficeGateFor("office")) on a page the free side may open (A-11,
 * profile audit 2026-12-10). Pure (relative imports), so `node --test`
 * loads it.
 *
 *   officeControlState   "locked" → a 🔒 link to the plans; "hidden" → not
 *                        offered while the gate loads; "open" → the control.
 *   marketLinkableCases  on the free side a hearing links only to a market
 *                        case assigned to him (owner ٢٤٩ / L20-06), the
 *                        rule POST /api/v1/lawyer/hearings applies.
 */

import { isMarketClaimedCase, officePageNeed } from "./officePages.ts";

export function officeControlState(gate: { locked: boolean; pending: boolean }): "open" | "locked" | "hidden" {
  if (gate.locked) return "locked";
  if (gate.pending) return "hidden";
  return "open";
}

export function marketLinkableCases<T extends { assignedTo?: string | null; requesterUserId?: string | null; firmId?: string | null }>(
  cases: readonly T[],
  userId: string | null | undefined,
  limited: boolean,
  /** Owner v10 (19 Dec 2026), R30 Q17: only his personal space is closed — the office's cases stay. */
  withOfficeCases = false,
): T[] {
  if (!limited) return [...cases];
  return cases.filter((c) => (withOfficeCases && !!c.firmId) || isMarketClaimedCase({ assigned_to: c.assignedTo, requester_user_id: c.requesterUserId }, userId));
}

/**
 * A-12: a link into a page OfficePlanGuard locks on the lawyer side; on the
 * free side it carries 🔒 and the plan's name (the href stays).
 */
export function officeLinkLocked(locked: boolean, href: string): boolean {
  return locked && officePageNeed("lawyer", href) !== null;
}
