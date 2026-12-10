/**
 * caseRowRights.ts — what the viewer may do with one hearing or task row on a
 * case page (A-09, profile audit 2026-12-10). Pure, no imports, so
 * `node --test` loads it.
 *
 * A case page lists every row the database lets the viewer read on that case;
 * the controls follow the PATCH rules:
 *   owner     edits everything.
 *   assignee  moves a hearing's outcome (complete / postpone / reopen) and a
 *             task's status and steps.
 *   viewer    a colleague on the same case: reads only.
 */

export type CaseRowRole = "owner" | "assignee" | "viewer";

export function caseRowRole(
  row: { isOwn?: boolean; ownerUserId?: string | null; assigneeUserId?: string | null },
  callerId: string | null | undefined,
): CaseRowRole {
  if (row.isOwn === true) return "owner";
  // A row that carries no ownership field at all keeps today's behaviour.
  if (row.isOwn === undefined && row.ownerUserId === undefined) return "owner";
  if (callerId && row.ownerUserId && row.ownerUserId === callerId) return "owner";
  if (callerId && row.assigneeUserId && row.assigneeUserId === callerId) return "assignee";
  return "viewer";
}

/** The outcome actions PATCH /api/v1/lawyer/hearings/[id] accepts from the assignee. */
const ASSIGNEE_HEARING_ACTIONS: ReadonlySet<string> = new Set(["complete", "postpone", "reopen"]);

export function hearingActionsForRole<A extends string>(role: CaseRowRole, actions: readonly A[]): A[] {
  if (role === "owner") return [...actions];
  if (role === "assignee") return actions.filter((a) => ASSIGNEE_HEARING_ACTIONS.has(a));
  return [];
}
