/**
 * userListFilters.ts — batch l24 (owner item ١٤ §1, 2 Dec): the filters of
 * GET /api/v1/admin/users and the ONE definition of «the account's current
 * plan» and «its status» that both the server filter and the row badge use.
 *
 * Before l24 the `tier` / `status` params were applied to the EMBEDDED
 * `subscriptions!left(...)` rows, so they narrowed nothing (the route said so
 * under «NOT LOAD-BEARING») and the page filtered only the loaded rows. Now:
 *
 *   tier   → `admin_user_plan_key`   (a PostgREST computed field, 20261224_50)
 *   status → `admin_user_status_key` (same)
 *   kind   → an `!inner` embed of lawyer_profiles on practice_kind, or the
 *            anti-join `lawyer_profiles=is.null` for «غير مصنّف»
 *
 * The SQL functions mirror `pickCurrentSubscription` / `planKeyOf` /
 * `listStatusOf` below; supabase/tests/rls/admin_user_filters_l24.test.sql
 * runs the same case table as userListFilters.test.ts, so a chip and a badge
 * cannot disagree.
 *
 * Pure (relative imports only): `node --test` loads it, and so can the page.
 */
import { DB_USER_TYPES, type DbUserType } from "../auth/userTypes.ts";

export const PLAN_TIERS = ["free", "ai", "pro", "corp", "max"] as const;
export type PlanTier = (typeof PLAN_TIERS)[number];
/** The plan key of an account with no `subscriptions` row at all. */
export const NO_PLAN = "none" as const;
export type PlanKey = PlanTier | typeof NO_PLAN;

export const LIST_STATUSES = ["active", "pending", "trial", "suspended"] as const;
export type ListStatus = (typeof LIST_STATUSES)[number];

/** The lawyer chips: practice_kind, or «no lawyer_profiles row». */
export const LAWYER_KIND_FILTERS = ["advocate", "consultant", "unclassified"] as const;
export type LawyerKindFilter = (typeof LAWYER_KIND_FILTERS)[number];

/** The PostgREST computed fields (20261224_50). */
export const PLAN_KEY_FIELD = "admin_user_plan_key";
export const STATUS_KEY_FIELD = "admin_user_status_key";
/**
 * Owner L-27 (kept by v3, 12-11): «المجمَّدون» — the accounts with an open
 * deletion request (a freeze; 20270107_40's computed field). `frozen=1`.
 */
export const FROZEN_KEY_FIELD = "admin_user_frozen";

/** `frozen=1` → only the frozen accounts; anything else → no such filter. */
export function parseFrozenFilter(params: { get(name: string): string | null }): boolean {
  return params.get("frozen") === "1";
}

export function isPlanTier(v: unknown): v is PlanTier {
  return typeof v === "string" && (PLAN_TIERS as readonly string[]).includes(v);
}
export function isPlanKey(v: unknown): v is PlanKey {
  return v === NO_PLAN || isPlanTier(v);
}
export function isListStatus(v: unknown): v is ListStatus {
  return typeof v === "string" && (LIST_STATUSES as readonly string[]).includes(v);
}
export function isLawyerKindFilter(v: unknown): v is LawyerKindFilter {
  return typeof v === "string" && (LAWYER_KIND_FILTERS as readonly string[]).includes(v);
}

export interface UserListFilters {
  /** profiles.user_type; `lawyer` whenever `kind` is set. */
  role: DbUserType | null;
  kind: LawyerKindFilter | null;
  tier: PlanKey | null;
  status: ListStatus | null;
}

/**
 * Reads role / kind / tier / status. An empty value means «no filter»; an
 * unknown one is a 400 — never handed to the database, where it would match
 * nothing and read as «no such accounts».
 * `role=lawyer` alone keeps its old meaning: every lawyer, both kinds.
 */
export function parseUserListFilters(
  params: { get(name: string): string | null },
): { ok: true; value: UserListFilters } | { ok: false; error: string } {
  const role = params.get("role") || null;
  const kind = params.get("kind") || null;
  const tier = params.get("tier") || null;
  const status = params.get("status") || null;

  if (role !== null && !(DB_USER_TYPES as readonly string[]).includes(role)) {
    return { ok: false, error: `قيمة role غير معروفة — القيم المقبولة: ${DB_USER_TYPES.join("، ")}` };
  }
  if (kind !== null) {
    if (!isLawyerKindFilter(kind)) {
      return { ok: false, error: `قيمة kind غير معروفة — القيم المقبولة: ${LAWYER_KIND_FILTERS.join("، ")}` };
    }
    if (role !== null && role !== "lawyer") {
      return { ok: false, error: "التصفية حسب صفة الممارسة (kind) للمحامين فقط — role=lawyer أو بلا role" };
    }
  }
  if (tier !== null && !isPlanKey(tier)) {
    return { ok: false, error: `قيمة tier غير معروفة — القيم المقبولة: ${[...PLAN_TIERS, NO_PLAN].join("، ")}` };
  }
  if (status !== null && !isListStatus(status)) {
    return { ok: false, error: `قيمة status غير معروفة — القيم المقبولة: ${LIST_STATUSES.join("، ")}` };
  }
  return {
    ok: true,
    value: {
      role: kind !== null ? "lawyer" : (role as DbUserType | null),
      kind: kind as LawyerKindFilter | null,
      tier: tier as PlanKey | null,
      status: status as ListStatus | null,
    },
  };
}

/**
 * A chip on the admin users page: «الكل», a `profiles.user_type`, or — for
 * lawyers (owner item ١٤) — a practice kind.
 */
export type ChipValue = "all" | DbUserType | `kind:${LawyerKindFilter}`;

/**
 * The role / kind params a chip sends — always a pair parseUserListFilters
 * accepts. l26 (owner, 4 Dec): the page also sent the chip value itself as
 * `role` («role=kind:consultant»), which the parser rejects, so «مستشار»
 * answered 400. A kind chip is `role=lawyer` + `kind`.
 */
export function chipParams(v: ChipValue): { role: DbUserType | null; kind: LawyerKindFilter | null } {
  if (v === "all") return { role: null, kind: null };
  if (v.startsWith("kind:")) return { role: "lawyer", kind: v.slice(5) as LawyerKindFilter };
  return { role: v as DbUserType, kind: null };
}

// ─── the select ────────────────────────────────────────────────────────────

const PROFILE_COLUMNS = "id, display_name, display_name_en, email, phone, user_type, avatar_url, verified_at, created_at";
const SUBSCRIPTION_EMBED = "subscriptions!left(id, tier, plan_id, status, billing_cycle, current_period_end, created_at)";
const PROVIDER_EMBED = "provider_profiles!left(sub_role)";

/**
 * The list's select. lawyer_profiles is `!inner` only for the advocate /
 * consultant chips (so the practice_kind filter narrows the PROFILES and the
 * count); `!left` otherwise, so an account with no row still comes back.
 */
export function userListSelect(kind: LawyerKindFilter | null): string {
  const lawyer = kind === "advocate" || kind === "consultant" ? "lawyer_profiles!inner(practice_kind)" : "lawyer_profiles!left(practice_kind)";
  return `${PROFILE_COLUMNS}, ${SUBSCRIPTION_EMBED}, ${lawyer}, ${PROVIDER_EMBED}`;
}

/** The head-count select for a filter set (the embed only when a kind needs it). */
export function userCountSelect(kind: LawyerKindFilter | null): string {
  if (kind === "advocate" || kind === "consultant") return "id, lawyer_profiles!inner(practice_kind)";
  if (kind === "unclassified") return "id, lawyer_profiles!left(practice_kind)";
  return "id";
}

/** The subset of a PostgREST filter builder this module calls. */
export interface FilterBuilder<B> {
  eq(column: string, value: string): B;
  is(column: string, value: null): B;
}

/**
 * Applies role / kind / tier / status to a builder whose select came from
 * userListSelect / userCountSelect with the same `kind`. Search is the
 * caller's (adminUserSearchClause).
 */
export function applyUserListFilters<B extends FilterBuilder<B>>(
  query: B,
  f: Pick<UserListFilters, "role" | "kind" | "tier" | "status">,
): B {
  let q = query;
  if (f.kind !== null || f.role !== null) q = q.eq("user_type", f.kind !== null ? "lawyer" : (f.role as string));
  if (f.kind === "advocate" || f.kind === "consultant") q = q.eq("lawyer_profiles.practice_kind", f.kind);
  if (f.kind === "unclassified") q = q.is("lawyer_profiles", null);
  if (f.tier !== null) q = q.eq(PLAN_KEY_FIELD, f.tier);
  if (f.status !== null) q = q.eq(STATUS_KEY_FIELD, f.status);
  return q;
}

/**
 * A PostgREST error meaning «20261224_50 has not run yet»: the computed
 * field is not a column PostgREST knows. postgrest v12.2.3 answers
 * `42703 column profiles.admin_user_plan_key does not exist` (probed in the
 * l24 report); any error whose text names one of the two fields counts.
 */
export function isFilterFieldMissing(error: { code?: unknown; message?: unknown } | null | undefined): boolean {
  if (!error) return false;
  const msg = typeof error.message === "string" ? error.message : "";
  return msg.includes(PLAN_KEY_FIELD) || msg.includes(STATUS_KEY_FIELD);
}

// ─── the row's current subscription, plan and status ─────────────────────────

export interface SubscriptionLike {
  id?: unknown;
  tier?: unknown;
  status?: unknown;
  created_at?: unknown;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

/**
 * The account's «current» subscription — the same order as the SQL
 * (20261224_50): an `active` row first, then a `trialing` one, then the
 * newest by created_at, ties by id (both compared as text, which is how
 * PostgREST prints them: same-offset ISO timestamps and lowercase uuids sort
 * as text exactly as they sort in Postgres).
 * Accepts the embed as an array, a single object (one-to-one) or null.
 */
export function pickCurrentSubscription<T extends SubscriptionLike>(subs: T[] | T | null | undefined): T | null {
  const list: T[] = Array.isArray(subs) ? subs : subs && typeof subs === "object" ? [subs] : [];
  let best: T | null = null;
  const rank = (s: T) => (s.status === "active" ? 2 : s.status === "trialing" ? 1 : 0);
  for (const s of list) {
    if (!s || typeof s !== "object") continue;
    if (best === null) { best = s; continue; }
    const dr = rank(s) - rank(best);
    if (dr !== 0) { if (dr > 0) best = s; continue; }
    const c = str(s.created_at) > str(best.created_at) ? 1 : str(s.created_at) < str(best.created_at) ? -1 : 0;
    if (c !== 0) { if (c > 0) best = s; continue; }
    if (str(s.id) > str(best.id)) best = s;
  }
  return best;
}

/** The plan key of a current subscription: its tier, «none» without one, null for a tier the CHECK forbids. */
export function planKeyOf(current: SubscriptionLike | null): PlanKey | null {
  if (current === null) return NO_PLAN;
  return isPlanTier(current.tier) ? current.tier : null;
}

/**
 * The list status — the SQL's order: a GoTrue ban (banned_until in the
 * future) wins, then a trialing current subscription, then «pending» while
 * profiles.verified_at is empty, else «active».
 * `suspended` null (the ban could not be read) is not a ban.
 */
export function listStatusOf(current: SubscriptionLike | null, verifiedAt: unknown, suspended: boolean | null | undefined): ListStatus {
  if (suspended === true) return "suspended";
  if (current?.status === "trialing") return "trial";
  if (verifiedAt === null || verifiedAt === undefined || verifiedAt === "") return "pending";
  return "active";
}

/** A one-to-one embed comes back as an object (or null); older shapes as an array. */
export function embeddedOne(v: unknown): Record<string, unknown> | null {
  if (Array.isArray(v)) return (v[0] as Record<string, unknown> | undefined) ?? null;
  return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
}
