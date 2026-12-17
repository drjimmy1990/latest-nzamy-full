/**
 * memberPlans.ts — the plans screen after sign-in (release 30, track F;
 * owner v9, 16 Dec 2026, OWN16-12 and its update «عرض الكل»).
 *
 *   - «باقتك الحالية» is the plan the SERVER grants now: the account's own
 *     `subscriptions` rows (RLS: users read their own), decided by the same
 *     currentPlanRow + TIER_RANK as getUserTier and GET /api/v1/profile — a
 *     row counts only while its period runs, the highest tier wins. Not
 *     useUser().tier: a failed read folds into "free" there, and a failed read
 *     must never claim «no plan».
 *   - A failed read → the full list with a quiet note; no running row → the
 *     normal list and no «باقتك الحالية» block (a lawyer founder holds his
 *     membership outside `subscriptions`, so the screen says nothing rather
 *     than «لا باقة»).
 *   - Lower plans wait behind «عرض الكل»: a book plan whose rank is at or
 *     under the current one. Rank = the tier (TIER_RANK, as the grant guard
 *     ranks it) and, at the same tier, a plan that brings the library (the
 *     lawyer bundle, the firm bundles) above one that does not. A library
 *     pass is lower only when the current plan already brings the library.
 *     Top-ups and the cards the book does not rank (company, provider,
 *     government and association plans, one service) are never hidden.
 *
 * Pure: relative imports only, so `node --test` loads it (memberPlans.test.ts).
 */
import { currentPlanRow, type ActivePlanRow } from "../../lib/entitlementGrantRules.ts";
import { TIER_RANK } from "../../hooks/featureAccess.ts";
import { BILLING_LABEL_AR, bookEntry, isBilling, type BookEntry } from "../../lib/pricing/priceBook.ts";
import { billingDateAr } from "../../lib/payments/billingView.ts";
import { currentPlanLabelAr } from "../../lib/pricing/currentPlanLabel.ts";
import type { UserTier } from "../../hooks/useUser.ts";
import type { UserType } from "../../types/database.ts";
import type { PracticeKind } from "../../lib/auth/practiceKind.ts";

export type MemberPlanRead =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "none" }
  | { kind: "plan"; planId: string | null; tier: string; endsAt: string | null; billing: string | null };

/** Under the full list when the plan could not be read: it says nothing about the plan. */
export const MEMBER_PLAN_READ_FAILED_AR = "تعذّر التحقق من باقتك الحالية الآن، لذا نعرض كل الباقات.";

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

/** The account's own active `subscriptions` rows (data + error of the select) → the plan the server grants now. */
export function memberPlanFromRows(result: { data: unknown; error: unknown }, nowMs: number): MemberPlanRead {
  if (result.error || !Array.isArray(result.data)) return { kind: "failed" };
  const row = currentPlanRow(result.data as ActivePlanRow[], nowMs, TIER_RANK);
  if (!row) return { kind: "none" };
  return {
    kind: "plan",
    planId: text(row.plan_id),
    tier: text(row.tier) ?? "free",
    endsAt: text(row.current_period_end),
    billing: text(row.billing_cycle),
  };
}

const bringsLibrary = (e: BookEntry | undefined): boolean => !!e && (!!e.libraryByCycle || (e.namedLibrarySeats ?? 0) > 0);
const tierScore = (tier: string | null | undefined): number | null => {
  const rank = tier ? TIER_RANK[tier as UserTier] : undefined;
  return typeof rank === "number" ? rank : null;
};

/** A card's rank: a book plan's tier, plus one at the same tier when it brings the library. null = not ranked. */
function cardScore(id: string): number | null {
  const e = bookEntry(id);
  if (!e || e.kind !== "plan") return null;
  const rank = tierScore(e.tier);
  return rank === null ? null : rank * 2 + (bringsLibrary(e) ? 1 : 0);
}

/** The cards in their order: the ones to show, and the lower ones behind «عرض الكل». */
export function splitMemberPlans<T extends { id: string }>(plans: readonly T[], read: MemberPlanRead): { shown: T[]; lower: T[] } {
  if (read.kind !== "plan") return { shown: [...plans], lower: [] };
  const own = read.planId ? bookEntry(read.planId) : undefined;
  const rank = tierScore(read.tier) ?? tierScore(own?.tier);
  if (rank === null) return { shown: [...plans], lower: [] };
  const current = rank * 2 + (bringsLibrary(own) ? 1 : 0);
  const shown: T[] = [];
  const lower: T[] = [];
  for (const p of plans) {
    const entry = bookEntry(p.id);
    const score = cardScore(p.id);
    const isLower = entry?.kind === "library" ? bringsLibrary(own) : score !== null && score <= current;
    (isLower ? lower : shown).push(p);
  }
  return { shown, lower };
}

/** «باقتك الحالية»: its name (the book's, else the account family's name for the tier), cycle and last day. */
export function memberPlanLines(
  read: Extract<MemberPlanRead, { kind: "plan" }>,
  userType: UserType | null | undefined,
  practiceKind: PracticeKind | null | undefined,
): { nameAr: string; cycleAr: string | null; untilAr: string } {
  const entry = read.planId ? bookEntry(read.planId) : undefined;
  const cycle = read.billing && isBilling(read.billing) && read.billing !== "once" ? BILLING_LABEL_AR[read.billing] : null;
  const until = read.endsAt && Number.isFinite(Date.parse(read.endsAt)) ? `سارية حتى ${billingDateAr(read.endsAt)}` : "سارية دون تاريخ انتهاء";
  return {
    nameAr: entry?.labelAr ?? currentPlanLabelAr(userType, practiceKind, read.tier as UserTier),
    cycleAr: cycle,
    untilAr: until,
  };
}
