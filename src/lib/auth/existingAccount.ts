/**
 * Inviting a team member whose e-mail already has an account (v9 OWN16-02).
 *
 * The invite creates the account first and, when GoTrue refuses because the
 * address is registered, promotes the account that is already there. The old
 * check looked for "already registered" in the message; GoTrue answers
 * "A user with this email address has already BEEN registered", so every such
 * invite stopped at a 400 and the account got no role.
 *
 * Pure, with no imports, so `node --test` can load it.
 */

/** True only when the refusal says the E-MAIL already has an account. */
export function isExistingAccountError(error: { code?: unknown; message?: unknown } | null | undefined): boolean {
  if (!error) return false;
  if (typeof error.code === "string" && error.code !== "") {
    return error.code === "email_exists" || error.code === "user_already_exists";
  }
  const message = typeof error.message === "string" ? error.message : "";
  return /already (been )?registered|already exists/i.test(message);
}

/**
 * profiles.metadata for an invited member: the invite's own fields over what
 * the profile already held, so promoting an existing account loses nothing.
 */
export function inviteeMetadata(
  before: unknown,
  invite: { role: string; department: string },
): Record<string, unknown> {
  const kept =
    typeof before === "object" && before !== null && !Array.isArray(before) ? (before as Record<string, unknown>) : {};
  return {
    ...kept,
    role: invite.role,
    department: invite.department,
    status: "invited",
    description: "",
    access_list: [],
    tabs_list: [],
  };
}
