/**
 * accountCouponAdmin.ts — what the admin coupons routes save for the kinds
 * batch l20 adds (owner package of 28 Nov, L20-09; 20261215_30): extra
 * library days ('library_days') and a bundle of days + points
 * ('bundle_grant'), a code's own points validity, the lawyer's practice
 * kind, and the one per-account limit there is. One place for POST and
 * PATCH; the discount rules (25 % cap, minimum order, top-ups never) stay in
 * couponAdminRules.adminDiscountFields, untouched.
 *
 * Pure: relative imports only, so `node --test` loads it.
 */

import {
  GIFT_DAYS_INVALID_AR,
  LIBRARY_DAYS_INVALID_AR,
  POINTS_GRANT_INVALID_AR,
  couponGiftValidDays,
  couponLibraryDays,
  couponPoints,
} from "./couponGrantRules.ts";
import { LAWYER_SCOPE_KEY, couponLawyerScope, lawyerScopeIssue, perAccountLimitIssue, type LawyerScope } from "./couponAdminRules.ts";

/** The page's coupon type → the database discount_type (null for the page's own discount / plan / points mapping). */
export function accountCouponDbType(couponType: unknown): "library_days" | "bundle_grant" | null {
  if (couponType === "library_days") return "library_days";
  if (couponType === "bundle") return "bundle_grant";
  return null;
}

export const NEW_KINDS_MIGRATION_AR = "أكواد أيام المكتبة والحزمة غير متاحة قبل ترحيل 20261215_30 — لم يُحفظ الكود.";

export type AccountGrantFields = { ok: true; fields: Record<string, unknown> } | { ok: false; error: string };

/**
 * A CREATE's grant columns for the account-box kinds: library days (1..3660)
 * for library_days and bundle_grant, the points (1..100,000) for a bundle,
 * the points validity (empty = the platform's) for a points or bundle code.
 * Other kinds → {} (their own rules apply).
 */
export function accountGrantCreateFields(dbType: string, body: Record<string, unknown>): AccountGrantFields {
  const fields: Record<string, unknown> = {};
  if (dbType === "library_days" || dbType === "bundle_grant") {
    const days = couponLibraryDays(body.libraryDays);
    if (days === null) return { ok: false, error: LIBRARY_DAYS_INVALID_AR };
    fields.library_days_granted = days;
  }
  if (dbType === "bundle_grant") {
    const points = couponPoints(body.pointsGranted);
    if (points === null) return { ok: false, error: POINTS_GRANT_INVALID_AR };
    fields.points_granted = points;
  }
  if (dbType === "points_grant" || dbType === "bundle_grant") {
    const gift = couponGiftValidDays(body.giftPointsValidDays);
    if (gift === undefined) return { ok: false, error: GIFT_DAYS_INVALID_AR };
    // only sent when set, so a points code still saves before 20261215_30
    if (gift !== null || dbType === "bundle_grant") fields.gift_points_valid_days = gift;
  }
  return { ok: true, fields };
}

/** A PATCH's grant columns for the stored kind (only the keys the body sends). */
export function accountGrantPatchFields(dbType: string, body: Record<string, unknown>): AccountGrantFields {
  const fields: Record<string, unknown> = {};
  if (body.libraryDays !== undefined && (dbType === "library_days" || dbType === "bundle_grant")) {
    const days = couponLibraryDays(body.libraryDays);
    if (days === null) return { ok: false, error: LIBRARY_DAYS_INVALID_AR };
    fields.library_days_granted = days;
  }
  if (body.pointsGranted !== undefined && dbType === "bundle_grant") {
    const points = couponPoints(body.pointsGranted);
    if (points === null) return { ok: false, error: POINTS_GRANT_INVALID_AR };
    fields.points_granted = points;
  }
  if (body.giftPointsValidDays !== undefined && (dbType === "points_grant" || dbType === "bundle_grant")) {
    const gift = couponGiftValidDays(body.giftPointsValidDays);
    if (gift === undefined) return { ok: false, error: GIFT_DAYS_INVALID_AR };
    fields.gift_points_valid_days = gift;
  }
  return { ok: true, fields };
}

/**
 * The practice-kind limit a save writes: the scope of the sent roles (null =
 * every lawyer), refused on a kind that cannot honour it, and the per-account
 * limit (only 1). `roles` is the body's eligibleRoles, already checked by
 * couponAudience; undefined (a PATCH that does not touch the audience) → no
 * change.
 */
export function accountAudienceRules(
  dbType: string,
  body: Record<string, unknown>,
): { ok: true; scope: LawyerScope | null | undefined } | { ok: false; error: string } {
  const limit = perAccountLimitIssue(body.maxUsesPerUser);
  if (limit) return { ok: false, error: limit };
  if (body.eligibleRoles === undefined) return { ok: true, scope: undefined };
  const roles = Array.isArray(body.eligibleRoles) ? (body.eligibleRoles as unknown[]).filter((r): r is string => typeof r === "string") : [];
  const scope = couponLawyerScope(roles);
  const issue = lawyerScopeIssue(dbType, scope);
  if (issue) return { ok: false, error: issue };
  return { ok: true, scope };
}

/** The metadata a CREATE stores: lawyer_scope only when there is one. */
export function withCreateScope(metadata: Record<string, unknown>, scope: LawyerScope | null | undefined): Record<string, unknown> {
  return scope ? { ...metadata, [LAWYER_SCOPE_KEY]: scope } : metadata;
}

/**
 * The metadata flag a PATCH merges (buildCouponPatchMetadata merges, never
 * deletes): {lawyer_scope: scope} — null clears it — when the audience was
 * sent and the scope changes; null when nothing changes.
 */
export function patchScopeFlag(prior: Record<string, unknown> | null, scope: LawyerScope | null | undefined): Record<string, unknown> | null {
  if (scope === undefined) return null;
  const before = prior?.[LAWYER_SCOPE_KEY] === "advocate" || prior?.[LAWYER_SCOPE_KEY] === "consultant" ? prior[LAWYER_SCOPE_KEY] : null;
  return before === scope ? null : { [LAWYER_SCOPE_KEY]: scope };
}

/** A Postgres CHECK failure on a save of a new kind before 20261215_30 ran (the old discount_type CHECK). */
export function isPreMigrationKindError(error: { code?: string; message?: string } | null | undefined, dbType: string): boolean {
  if (!error || (dbType !== "library_days" && dbType !== "bundle_grant" && dbType !== "points_grant")) return false;
  if (error.code === "23514") return /discount_type/i.test(String(error.message ?? ""));
  if (error.code === "42703" || error.code === "PGRST204") return /library_days_granted|gift_points_valid_days/.test(String(error.message ?? ""));
  return false;
}
