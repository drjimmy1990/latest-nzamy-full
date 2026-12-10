/**
 * leaveFirm.ts — who sees «مغادرة المكتب» (B-04).
 *
 * POST /api/v1/me/firm/leave (public.leave_firm) is open to any ACTIVE
 * non-owner member of a firm. The session's `affiliation` is built from active
 * memberships only (src/hooks/userSession.ts). A member keeps his own account
 * type (lawyer or individual); the firm account itself owns the firm and does
 * not leave it, and an admin is no member.
 */

export function canLeaveFirm(user: {
  userType?: string | null;
  /** The session's Affiliation; `role` is not read — every role may leave. */
  affiliation?: { entityType?: string | null; role?: string | null } | null;
}): boolean {
  if (user.userType === "firm" || user.userType === "admin") return false;
  return user.affiliation?.entityType === "firm";
}
