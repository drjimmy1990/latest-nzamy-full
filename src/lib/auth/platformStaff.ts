/**
 * Marketing role unlock (2026-12-07): may this account act as platform staff
 * outside the admin console?
 *
 * Inside the console every handler asks requireStaff(<action>) and the matrix
 * (./staffRoles.ts STAFF_MATRIX) confines a `marketing` account to
 * outreach.manage. Outside it, code has always read profiles.user_type
 * 'admin' as "full staff": signed links to any client's request files, the
 * paid library, staff AI runs with no charge, test-mode payments, the admins'
 * notifications. A marketing account is an admin (it signs in to the console,
 * with the admin MFA rule), so every such site asks this module instead:
 *
 *   - not an admin                      → not_staff
 *   - platform_staff missing (42P01)    → staff (today's rule, as requireStaff)
 *   - the role read failed              → unavailable (fail closed: never staff;
 *                                          a route may answer 503)
 *   - otherwise the row's role, no row or a value outside the union being an
 *     auditor (as requireStaff), through ACTS_AS_PLATFORM_STAFF.
 *
 * Pure, with only a relative import, so `node --test` can load it. The server
 * half is staffMayActAsPlatformStaff() in src/lib/access-control.ts, which
 * passes the real reads to platformStaffStandingWith().
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { ACTS_AS_PLATFORM_STAFF, toStaffRole } from "./staffRoles.ts";
import { isMissingStaffTable } from "./staffDecision.ts";

export type PlatformStaffStanding = "staff" | "not_staff" | "unavailable";

export interface PlatformStaffInput {
  /** profiles.user_type is 'admin'. */
  isAdmin: boolean;
  /** platform_staff.staff_role as read, or null (no row). */
  role: unknown;
  /** platform_staff does not exist yet (20261019_30 has not run). */
  tableMissing: boolean;
  /** The platform_staff read errored or threw. */
  readFailed: boolean;
}

export function platformStaffStanding(input: PlatformStaffInput): PlatformStaffStanding {
  if (input.isAdmin !== true) return "not_staff";
  if (input.tableMissing === true) return "staff";
  if (input.readFailed === true) return "unavailable";
  return ACTS_AS_PLATFORM_STAFF[toStaffRole(input.role) ?? "auditor"] ? "staff" : "not_staff";
}

/**
 * The account type the gates outside the console should see: an admin that is
 * not platform staff (marketing, or a role that could not be read) has none —
 * '', the value assertRole already gives a profile without a type — so it
 * matches no role list and no `=== "admin"` branch. Any other type is itself.
 */
export function staffAwareUserType(userType: string, standing: PlatformStaffStanding): string {
  if (userType !== "admin") return userType;
  return standing === "staff" ? "admin" : "";
}

/** The two reads the standing needs; the server passes service-client reads. */
export interface PlatformStaffReads {
  /** profiles.user_type of the account (null: no row); `failed` when the read errored. */
  userType(userId: string): Promise<{ userType: string | null; failed: boolean }>;
  /** platform_staff.staff_role, as access-control's readStaffRole() reads it. */
  staffRole(userId: string): Promise<{ role: unknown; tableMissing: boolean; readFailed: boolean }>;
}

/**
 * The standing of `userId`. `knownUserType` is the caller's own read of
 * profiles.user_type, when it has one, so it is not read twice. A null id is
 * not staff; a read that fails or throws is unavailable. Never throws.
 */
export async function platformStaffStandingWith(
  reads: PlatformStaffReads,
  userId: string | null,
  knownUserType?: string | null,
): Promise<PlatformStaffStanding> {
  if (!userId) return "not_staff";
  try {
    let userType: string | null;
    if (knownUserType !== undefined) {
      userType = knownUserType;
    } else {
      const read = await reads.userType(userId);
      if (read.failed) return "unavailable";
      userType = read.userType;
    }
    if (userType !== "admin") return "not_staff";
    const staff = await reads.staffRole(userId);
    return platformStaffStanding({ isAdmin: true, ...staff });
  } catch {
    return "unavailable";
  }
}

// ─── the reads, over a client (the service client on the server) ────────────

export interface StaffRoleRead {
  role: unknown;
  tableMissing: boolean;
  readFailed: boolean;
  /** platform_staff.extra_actions / revoked_actions; absent before 20270118_10. */
  extra?: unknown;
  revoked?: unknown;
}

let staffTableMissingLogged = false;

/**
 * The admin's platform_staff.staff_role (null: no row). Never throws. The one
 * role read: requireStaff's readStaffRole() (src/lib/access-control.ts) and
 * the shared check both use it. Logs as requireStaff always did.
 */
export async function readStaffRoleWith(client: SupabaseClient, userId: string): Promise<StaffRoleRead> {
  try {
    const { data, error } = await client
      .from("platform_staff")
      // "*", not a column list: extra_actions / revoked_actions arrive with
      // 20270118_10, and naming a missing column would fail every staff check.
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();
    if (error) {
      if (isMissingStaffTable(error.code)) {
        if (!staffTableMissingLogged) {
          staffTableMissingLogged = true;
          console.warn(
            "[access-control] requireStaff: public.platform_staff does not exist yet (20261019_30 not applied); every admin keeps full access",
          );
        }
        return { role: null, tableMissing: true, readFailed: false };
      }
      console.error(
        "[access-control] requireStaff: platform_staff read failed; treating the admin as auditor (503 on a refusal):",
        error.code,
        error.message,
      );
      return { role: null, tableMissing: false, readFailed: true };
    }
    const row = data as { staff_role?: unknown; extra_actions?: unknown; revoked_actions?: unknown } | null;
    return {
      role: row?.staff_role ?? null,
      tableMissing: false,
      readFailed: false,
      extra: row?.extra_actions,
      revoked: row?.revoked_actions,
    };
  } catch (err) {
    console.error(
      "[access-control] requireStaff: platform_staff read threw; treating the admin as auditor (503 on a refusal):",
      err instanceof Error ? err.message : err,
    );
    return { role: null, tableMissing: false, readFailed: true };
  }
}

/** profiles.user_type and the staff role, both through `client` (the service client). */
export function staffReadsFrom(client: SupabaseClient): PlatformStaffReads {
  return {
    async userType(userId) {
      const { data, error } = await client.from("profiles").select("user_type").eq("id", userId).maybeSingle();
      if (error) {
        console.error("[platformStaff] profile read failed:", error.code, error.message);
        return { userType: null, failed: true };
      }
      const t = (data as { user_type?: unknown } | null)?.user_type;
      return { userType: typeof t === "string" ? t : null, failed: false };
    },
    staffRole: (userId) => readStaffRoleWith(client, userId),
  };
}

/**
 * The account type a gate outside the console should see, for a caller that
 * has read profiles.user_type itself (`rawUserType`): '' for an admin that is
 * not platform staff (marketing, or an unread role), else the type as read.
 * A non-admin type is returned without a read.
 */
export async function staffAwareUserTypeWith(client: SupabaseClient, userId: string, rawUserType: string): Promise<string> {
  if (rawUserType !== "admin") return rawUserType;
  return staffAwareUserType(rawUserType, await platformStaffStandingWith(staffReadsFrom(client), userId, rawUserType));
}

// ─── assertRole's decision (src/lib/auth/assertRole.ts) ─────────────────────

export type RoleGateOutcome = { ok: true; userType: string } | { ok: false; reason: "role" | "unavailable" };

/**
 * The role-list half of assertRole, after its MFA gate (which stays on the raw
 * 'admin' type: a marketing account meets the admin MFA rule everywhere).
 * `standing` is the shared check's answer for an admin, null for anybody else.
 *
 *   - Platform staff passes every role list and is reported as 'admin', as
 *     every admin always was.
 *   - A marketing account is reported as '' — an account with no type — so it
 *     passes no role list (not even one naming 'admin') and no route's
 *     `auth.userType === "admin"` branch; with no list it is an ordinary
 *     signed-in account.
 *   - An admin whose role could not be read is refused as unavailable (the
 *     route answers 503), the same fail-closed rule as ruling R2.
 *   - Everybody else is unchanged.
 */
export function roleGateOutcome(input: {
  userType: string;
  standing: PlatformStaffStanding | null;
  allowed?: readonly string[];
}): RoleGateOutcome {
  let userType = input.userType;
  if (userType === "admin") {
    if (input.standing === "unavailable") return { ok: false, reason: "unavailable" };
    userType = staffAwareUserType(userType, input.standing ?? "not_staff");
  }
  const allowed = input.allowed;
  if (allowed && allowed.length > 0 && userType !== "admin" && (userType === "" || !allowed.includes(userType))) {
    return { ok: false, reason: "role" };
  }
  return { ok: true, userType };
}
