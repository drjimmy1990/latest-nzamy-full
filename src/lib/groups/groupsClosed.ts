/**
 * Owner question ح١٤ (package v3, 11 Dec 2026): «ربعي» (the client group plan)
 * is not for sale until its price, benefits and delivery are settled. Until
 * then every entry point reads «قريباً» and nothing creates, joins or invites:
 *   - /dashboard/client/my-group and /group/join/[code] show the notice;
 *   - POST /api/v1/groups, /api/v1/groups/join and /api/v1/groups/[id]/invite
 *     answer 403 with this body before touching the database.
 * Reading a group a member already belongs to (GET) is unchanged.
 *
 * To open groups, set GROUPS_OPEN to true and bring the create / join / invite
 * controls back to the page in the same commit (groupsClosed.test.ts pins both).
 *
 * Pure, no imports: node --test runs it.
 */

export const GROUPS_OPEN = false as boolean;

export const GROUPS_CLOSED_CODE = "groups_closed";

export const GROUPS_CLOSED_AR = "«ربعي» قريباً: لا يمكن إنشاء مجموعة أو الانضمام إليها أو الدعوة إليها الآن.";

/** The JSON body the three POST routes answer with while groups are closed. */
export function groupsClosedBody(): { error: string; code: string } {
  return { error: GROUPS_CLOSED_AR, code: GROUPS_CLOSED_CODE };
}
