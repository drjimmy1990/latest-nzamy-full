/**
 * noteScopeRules.ts — when the «كل المكتب» / «للمكتب» note scope can be
 * picked (profile audit 2026-12-10, A-35). Pure, relative imports only, so
 * `node --test` loads it directly.
 *
 * The server refuses a firm-scoped note from a writer with no active firm
 * membership (`_resolveFirmVisibility.ts`, `clients/[id]/notes/route.ts`), so
 * the picker does not offer it then. It is blocked only when the session's
 * membership reads all answered (`membershipState === "ok"`): an undercount
 * is not a reason to hide a scope — the server still decides.
 */

/**
 * Owner v10 (19 Dec 2026), R30 Q17: a case or a client card with no firm is not
 * the office's, so a note on it is its writer's alone and the two office scopes
 * are not offered (the server and the database refuse them). `undefined` = not
 * known yet, or a note on no case: nothing is hidden. The firm account has one
 * space, so what it holds is the office's whatever the row says.
 */
export function isPrivateParent(userType: string | null | undefined, parentFirmId: string | null | undefined): boolean {
  return parentFirmId === null && userType !== "firm";
}

export const FIRM_SCOPE_SOLO_REASON_AR = "لست عضوًا نشطًا في مكتب، فلا مكتب تشاركه الملاحظة.";

export function firmScopeUnavailableReason(input: {
  userType: string | null | undefined;
  membershipState: "ok" | "degraded" | "unavailable" | undefined;
  hasFirmMembership: boolean;
}): string | null {
  if (input.userType === "firm") return null;
  if (input.membershipState !== "ok") return null;
  return input.hasFirmMembership ? null : FIRM_SCOPE_SOLO_REASON_AR;
}
