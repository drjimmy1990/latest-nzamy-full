/**
 * l26 (owner B6/B7) — the firm / company row an admin type change creates.
 *
 * The owner saw 403/404 on the company dashboard (/api/v1/business/members,
 * /delegations, /profile) and on the firm dashboard: an admin had changed the
 * account's type to `corporate` / `firm` through /api/v1/admin/users/[id]
 * PATCH, which wrote profiles.user_type alone, so the account had no
 * business_profiles / firm_profiles row and every "the caller's company /
 * firm" lookup answered «none».
 *
 * `ensureEntityRowWith` creates that row with the signup claim's own values
 * (`entityRowForAdminTypeChange` → `sectorRowValuesFor`). Read-then-insert,
 * keyed on owner_user_id: neither table has a unique index on that column, so
 * an upsert / ON CONFLICT has nothing to conflict on (the same reason as the
 * onboarding route's provisionSectorRow). A retried PATCH finds the row and
 * inserts nothing. The insert fires the tables' own triggers — the owner
 * membership (managing_partner / owner) that RLS and the dashboards read.
 *
 * The route calls it right AFTER the type write and, when it fails, puts the
 * type back (`typeChangeUndo`) and answers 500 — never a type change that
 * silently left the account without its row. The row is not created first on
 * purpose: a firm row for an account whose type write then failed would give a
 * non-firm account a managing-partner membership.
 *
 * Relative imports only, so `node --test` loads it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { entityRowForAdminTypeChange } from "../auth/accountTypeClaim.ts";

export type EntityRowOutcome =
  | { ok: true; table: string | null; created: boolean }
  | { ok: false; table: string; detail: string };

export async function ensureEntityRowWith(
  service: SupabaseClient,
  userType: string,
  userId: string,
): Promise<EntityRowOutcome> {
  const spec = entityRowForAdminTypeChange(userType, userId);
  if (spec === null) return { ok: true, table: null, created: false };

  const { data: existing, error: readError } = await service
    .from(spec.table)
    .select("id")
    .eq(spec.ownerColumn, userId)
    .limit(1);
  // A failed read is not «no row»: inserting on it could make a second firm.
  if (readError) {
    return { ok: false, table: spec.table, detail: `${readError.code ?? "?"} ${readError.message}` };
  }
  if ((existing?.length ?? 0) > 0) return { ok: true, table: spec.table, created: false };

  const { error: insertError } = await service.from(spec.table).insert(spec.row);
  if (insertError) {
    return { ok: false, table: spec.table, detail: `${insertError.code ?? "?"} ${insertError.message}` };
  }
  return { ok: true, table: spec.table, created: true };
}

export type MemberElsewhereOutcome =
  | { ok: true; memberElsewhere: boolean }
  | { ok: false; table: string; detail: string };

/**
 * Fix round 1 (controller ruling, data safety): is this account an ACTIVE
 * member of another firm / company while owning none of its own? Then the
 * type change must be refused BEFORE any write: resolveCallerFirm /
 * resolveCallerBusinessScope prefer an owned row, so the empty firm /
 * company ensureEntityRowWith would make would switch the account's whole
 * dashboard away from the firm / company it works in. The account-type
 * converter refuses the same (20261206_80, blocker `firm_membership`), and
 * 20261226_10 skips such accounts.
 *
 * Same kind only: a firm target reads firm_members, a corporate target reads
 * business_members — the tables the matching resolver reads. An account that
 * already owns its row is never refused (nothing new would be made). A failed
 * read is a failure, never «not a member».
 */
export async function memberElsewhereWith(
  service: SupabaseClient,
  userType: string,
  userId: string,
): Promise<MemberElsewhereOutcome> {
  const spec = entityRowForAdminTypeChange(userType, userId);
  if (spec === null) return { ok: true, memberElsewhere: false };

  const { data: owned, error: ownedError } = await service
    .from(spec.table)
    .select("id")
    .eq(spec.ownerColumn, userId)
    .limit(1);
  if (ownedError) {
    return { ok: false, table: spec.table, detail: `${ownedError.code ?? "?"} ${ownedError.message}` };
  }
  if ((owned?.length ?? 0) > 0) return { ok: true, memberElsewhere: false };

  const membersTable = spec.table === "firm_profiles" ? "firm_members" : "business_members";
  const { data: memberships, error: membersError } = await service
    .from(membersTable)
    .select("id")
    .eq("user_id", userId)
    .eq("status", "active")
    .limit(1);
  if (membersError) {
    return { ok: false, table: membersTable, detail: `${membersError.code ?? "?"} ${membersError.message}` };
  }
  return { ok: true, memberElsewhere: (memberships?.length ?? 0) > 0 };
}

/** 409: the account works in another firm / company — no second, empty one. */
export function memberElsewhereAr(userType: string): string {
  return userType === "firm"
    ? "هذا الحساب عضو نشط في مكتب محاماة آخر، فلا يُنشأ له مكتب جديد ولم يُغيَّر نوع الحساب. أنهِ عضويته في ذلك المكتب أولاً."
    : "هذا الحساب عضو نشط في شركة أخرى، فلا تُنشأ له شركة جديدة ولم يُغيَّر نوع الحساب. أنهِ عضويته في تلك الشركة أولاً.";
}

/** 503: the membership read failed — refused rather than guessed. */
export const membershipCheckFailedAr =
  "تعذّر التحقق من عضويات هذا الحساب في المكاتب والشركات، فلم يُغيَّر نوع الحساب. حاول مرة أخرى.";

/**
 * The profile write that undoes the PATCH's own: every field it changed goes
 * back to what the route read before writing (a field the read did not return
 * goes back to null, never stays at the new value).
 */
export function typeChangeUndo(
  prior: Record<string, unknown>,
  body: { user_type?: unknown; metadata?: unknown; verified?: unknown },
): Record<string, unknown> {
  const undo: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (body.user_type !== undefined) undo.user_type = prior.user_type ?? null;
  if (body.metadata !== undefined) undo.metadata = prior.metadata ?? null;
  if (body.verified !== undefined) undo.verified_at = prior.verified_at ?? null;
  return undo;
}

function recordAr(userType: string): string {
  return userType === "firm" ? "سجل المكتب" : "سجل الشركة";
}

/** The row could not be made and the type write was undone. */
export function entityRowFailedAr(userType: string): string {
  return `تعذّر إنشاء ${recordAr(userType)} لهذا الحساب، فلم يُغيَّر نوع الحساب. حاول مرة أخرى.`;
}

/** The row could not be made and the undo failed too: the type changed without its row. */
export function entityRowHalfDoneAr(userType: string): string {
  return `تغيّر نوع الحساب لكن تعذّر إنشاء ${recordAr(userType)} — أعد الحفظ بالنوع نفسه لإكماله.`;
}
