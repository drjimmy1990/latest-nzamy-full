/**
 * governmentRole — validates the role a government account carries.
 * ─────────────────────────────────────────────────────────────────────────
 * The session reads it from `user_metadata.government_role`, which the account
 * holder can write, and passed it through unchecked. The government dashboard
 * then indexed four role maps with it (`ROLE_META[role].iconEl`), so any value
 * outside the app's four keys crashed the page. The database allows more than
 * four: `government_members.role` accepts judge, prosecutor, officer, counsel,
 * clerk and admin (supabase/migrations/20260603_phase1_002_entities.sql).
 *
 * Rules:
 *   - the app's four keys pass through (trimmed, case-insensitive);
 *   - `counsel` is the database's name for the app's `gov_counsel`;
 *   - anything else — clerk, admin, junk, a non-string — is `undefined`, so
 *     every caller's existing default (`?? "gov_counsel"`, the same default
 *     registration uses) applies instead of a lookup miss.
 *
 * Pure module: the only import is `import type`, which Node's type stripping
 * erases, so `node --test` loads it without the "@/" alias.
 */

import type { GovernmentRole } from "@/hooks/useUser";

export const GOVERNMENT_ROLES: readonly GovernmentRole[] = [
  "judge",
  "prosecutor",
  "officer",
  "gov_counsel",
];

/** Database role names that mean one of the app's roles. A Map, not an object
 *  literal, so a key like "constructor" can never resolve to a prototype member. */
const DB_ROLE_ALIASES: ReadonlyMap<string, GovernmentRole> = new Map([
  ["counsel", "gov_counsel"],
]);

/** The app role a raw value names, or `undefined` when it names none of them. */
export function normalizeGovernmentRole(raw: unknown): GovernmentRole | undefined {
  if (typeof raw !== "string") return undefined;
  const key = raw.trim().toLowerCase();
  if ((GOVERNMENT_ROLES as readonly string[]).includes(key)) return key as GovernmentRole;
  return DB_ROLE_ALIASES.get(key);
}

/** The role to render: a recognised role, otherwise the app-wide default. */
export function resolveGovernmentRole(raw: unknown): GovernmentRole {
  return normalizeGovernmentRole(raw) ?? "gov_counsel";
}

/** The signup trigger's stand-in when no entity name was given (handle_new_user). */
export const GOVERNMENT_ENTITY_PLACEHOLDER = "جهة حكومية جديدة";

/**
 * Profile review E-10: what the government home's chip may say.
 *   role       — government_members.role when the account is a member (a
 *                database role the app has no screen for gives none), else the
 *                role chosen at signup; null when neither names one — never a
 *                default;
 *   entityName — the entity's own name, never the signup stand-in.
 */
export function governmentChipParts(input: {
  memberRole: unknown;
  declaredRole: unknown;
  entityName: unknown;
}): { role: GovernmentRole | null; entityName: string | null } {
  const hasMemberRole = typeof input.memberRole === "string" && input.memberRole.trim() !== "";
  const role = (hasMemberRole ? normalizeGovernmentRole(input.memberRole) : normalizeGovernmentRole(input.declaredRole)) ?? null;
  const name = typeof input.entityName === "string" ? input.entityName.trim() : "";
  return { role, entityName: name && name !== GOVERNMENT_ENTITY_PLACEHOLDER ? name : null };
}

/**
 * Profile review E-10, the menus: the government role the sidebar and the
 * floating menu are built with.
 *   identity null — the account's own government row is not read yet, the
 *                   read failed, or the account is not a government one: the
 *                   role the session already carries, unchanged;
 *   identity read — the role the home's chip names (governmentChipParts): his
 *                   government_members role when he is a member, else the role
 *                   chosen at signup. None (a database role the app has no
 *                   menu for) is `undefined`, so the menu's own default applies.
 */
export function governmentMenuRole(input: {
  declaredRole: GovernmentRole | null | undefined;
  identity: { memberRole: unknown } | null;
}): GovernmentRole | undefined {
  if (!input.identity) return input.declaredRole ?? undefined;
  return governmentChipParts({ memberRole: input.identity.memberRole, declaredRole: input.declaredRole, entityName: null }).role ?? undefined;
}
