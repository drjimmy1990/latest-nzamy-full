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
 *   - Lower plans wait behind «عرض الكل»: a book plan whose rank is BELOW
 *     the current one (review M1, 18 Dec 2026: the member's own plan stays,
 *     with its button, for a renewal). Rank = the tier (TIER_RANK, as the
 *     grant guard ranks it) and, at the same tier, a plan that brings the
 *     library (the lawyer bundle, the firm bundles) above one that does not.
 *     A library pass is lower only when the current plan already brings the
 *     library. Top-ups and the cards the book does not rank (company,
 *     provider, government and association plans, one service) are never
 *     hidden, and a current row outside the book (a legacy tier, a staff
 *     grant by tier) hides nothing.
 *   - A firm bundle is recorded as its office plan (grantPurchase writes
 *     `grantsPlan`); the row's metadata.order_id names the order, whose
 *     item_id is the bundle (review M2): bundleOrderToRead / withBundleOrder.
 *     The same order says whether the plain plan was paid (withPaidPlanOrder):
 *     then its bundle starts the day it is paid, with the rest of the plan off
 *     the price (owner v10, 19 Dec 2026, R30 Q10 — upgradeProration.ts).
 *   - Beside the plan: the library grants (a library-only member's
 *     «باقتك الحالية») and the plans paid and held for the licence
 *     («قيد التوثيق», heldPlanActivation.ts) — review L5.
 *
 * Pure: relative imports only, so `node --test` loads it (memberPlans.test.ts).
 */
import { currentPlanRow, type ActivePlanRow } from "../../lib/entitlementGrantRules.ts";
import { libraryCoverage, type LibraryGrantRow } from "../../lib/libraryAccess.ts";
import { FIRM_BUNDLE_IDS } from "../../lib/pricing/librarySeats.ts";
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
  | {
      kind: "plan";
      planId: string | null;
      tier: string;
      endsAt: string | null;
      billing: string | null;
      /** The paid order that wrote the row (metadata.order_id), or null (a staff grant). */
      orderId: string | null;
      /** The order is this very plan's, paid for real money (withPaidPlanOrder): the server credits its unused days to its bundle. */
      paid?: true;
      /** The row starts in the future: a plan renewed early, whose running period is an earlier row. */
      startsLater?: true;
    };

/** A library-only member's line: the covering pass's name and the end of the stacked chain. */
export interface MemberLibraryLine {
  nameAr: string;
  untilAr: string;
}

/** Everything «باقتك الحالية» states: the plan, the library grants, the plans held for the licence. */
export interface MemberView {
  plan: MemberPlanRead;
  /** null: no running grant, or the read failed (then nothing is claimed). */
  library: MemberLibraryLine | null;
  /** Item ids of the plans paid and waiting for the licence approval. */
  held: readonly string[];
}

/** Under the full list when the plan could not be read: it says nothing about the plan. */
export const MEMBER_PLAN_READ_FAILED_AR = "تعذّر التحقق من باقتك الحالية الآن، لذا نعرض كل الباقات.";

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);

/** The account's own active `subscriptions` rows (data + error of the select) → the plan the server grants now. */
export function memberPlanFromRows(result: { data: unknown; error: unknown }, nowMs: number): MemberPlanRead {
  if (result.error || !Array.isArray(result.data)) return { kind: "failed" };
  const row = currentPlanRow(result.data as (ActivePlanRow & { metadata?: unknown })[], nowMs, TIER_RANK);
  if (!row) return { kind: "none" };
  const meta = row.metadata && typeof row.metadata === "object" ? (row.metadata as Record<string, unknown>) : null;
  return {
    kind: "plan",
    planId: text(row.plan_id),
    tier: text(row.tier) ?? "free",
    endsAt: text(row.current_period_end),
    billing: text(row.billing_cycle),
    orderId: text(meta?.order_id),
    ...(Date.parse(text(row.current_period_start) ?? "") > nowMs ? { startsLater: true as const } : {}),
  };
}

/** The order to read when the plan is one a firm bundle grants (firm-basic / firm-enterprise), else null. */
export function bundleOrderToRead(read: MemberPlanRead): string | null {
  if (read.kind !== "plan" || !read.orderId || !read.planId) return null;
  return FIRM_BUNDLE_IDS.some((id) => bookEntry(id)?.grantsPlan === read.planId) ? read.orderId : null;
}

/** The plan named after the order's item when that item is the firm bundle that granted this row. */
export function withBundleOrder(read: MemberPlanRead, itemId: unknown): MemberPlanRead {
  if (read.kind !== "plan" || typeof itemId !== "string") return read;
  const entry = (FIRM_BUNDLE_IDS as readonly string[]).includes(itemId) ? bookEntry(itemId) : undefined;
  return entry && entry.grantsPlan === read.planId ? { ...read, planId: itemId } : read;
}

/** The plan marked as paid when its order (`bundleOrderToRead`) is a live paid one for this very plan — never a bundle, a test payment or a refunded one. */
export function withPaidPlanOrder(read: MemberPlanRead, order: unknown): MemberPlanRead {
  const o = (order ?? {}) as { item_id?: unknown; status?: unknown; live?: unknown };
  return read.kind === "plan" && read.planId !== null && o.item_id === read.planId && o.status === "paid" && o.live === true ? { ...read, paid: true } : read;
}

/** The account's own library grants → the covering pass and the chain's end; "failed" when the read failed. */
export function memberLibraryFromRows(result: { data: unknown; error: unknown }, nowMs: number): MemberLibraryLine | null | "failed" {
  if (result.error || !Array.isArray(result.data)) return "failed";
  const cover = libraryCoverage(result.data as LibraryGrantRow[], new Date(nowMs));
  if (cover.status !== "active") return null;
  const entry = bookEntry(cover.planRef);
  return {
    nameAr: entry?.kind === "library" ? entry.labelAr : "المكتبة القانونية",
    untilAr: `سارية حتى ${billingDateAr(cover.endsAt)}`,
  };
}

/** my_licence_held_orders() → the held plans' item ids (book plans only, once each); a failed read → none. */
export function heldPlansFromRows(result: { data: unknown; error: unknown }): string[] {
  if (result.error || !Array.isArray(result.data)) return [];
  const ids = result.data
    .map((r) => (r && typeof r === "object" ? (r as { item_id?: unknown }).item_id : null))
    .filter((id): id is string => typeof id === "string" && bookEntry(id) !== undefined);
  return [...new Set(ids)];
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
  // review M1: a current row outside the book (a legacy tier, a staff grant) hides nothing
  if (!own || own.kind !== "plan") return { shown: [...plans], lower: [] };
  const rank = tierScore(read.tier) ?? tierScore(own.tier);
  if (rank === null) return { shown: [...plans], lower: [] };
  const current = rank * 2 + (bringsLibrary(own) ? 1 : 0);
  const shown: T[] = [];
  const lower: T[] = [];
  for (const p of plans) {
    const entry = bookEntry(p.id);
    const score = cardScore(p.id);
    // review M1: BELOW the plan only; his own card stays for a renewal
    const isLower = p.id !== read.planId && (entry?.kind === "library" ? bringsLibrary(own) : score !== null && score < current);
    (isLower ? lower : shown).push(p);
  }
  return { shown, lower };
}

/** A section with every card below the plan: the line drawn instead of an empty section (review M1). */
export function sectionCoveredLineAr(read: MemberPlanRead, shown: readonly { id: string }[], lower: readonly { id: string }[]): string | null {
  if (read.kind !== "plan" || shown.length > 0 || lower.length === 0) return null;
  const own = read.planId ? bookEntry(read.planId) : undefined;
  if (bringsLibrary(own) && lower.every((p) => bookEntry(p.id)?.kind === "library")) return "المكتبة القانونية مشمولة في باقتك الحالية.";
  return "أنت على أعلى باقة في هذا القسم.";
}

/**
 * Whether the named library seats can be bought now, as the seats' own API
 * answers the signed-in viewer (GET /api/v1/library-seats): "open"; the
 * entity's own account buys, not this manager ("owner-only", B's canBuy);
 * the seat SQL is not run or the read failed ("unavailable", the same 503
 * checkout answers); not an entity manager ("not-manager"); a guest or not
 * read yet ("unknown"). Checkout decides every sale regardless.
 */
export type SeatSaleState = "open" | "owner-only" | "unavailable" | "not-manager" | "unknown";

export const NOT_YET_AVAILABLE_AR = "غير متاح بعد";
export const HELD_FOR_LICENCE_AR = "قيد التوثيق";

/** What a card adds for this member: a line above its button, or no buy button and why (the label). */
export function memberCardMark(cardId: string, view: MemberView, seats: SeatSaleState): { memberNote?: string; unavailableLabel?: string } {
  if (view.held.includes(cardId)) {
    return { memberNote: "باقتك الحالية — قيد التوثيق: دفعتها وتُفعَّل بعد اعتماد التوثيق، وتبدأ مدتها يوم الاعتماد.", unavailableLabel: HELD_FOR_LICENCE_AR };
  }
  const entry = bookEntry(cardId);
  const bundle = (FIRM_BUNDLE_IDS as readonly string[]).includes(cardId);
  const mark: { memberNote?: string; unavailableLabel?: string } = {};
  if (bundle && seats === "unavailable") mark.unavailableLabel = NOT_YET_AVAILABLE_AR;
  if (bundle && seats === "owner-only") mark.unavailableLabel = "يشتريها حساب المكتب وحده";
  const read = view.plan;
  if (read.kind !== "plan") return mark;
  const endMs = read.endsAt ? Date.parse(read.endsAt) : NaN;
  const endAr = Number.isFinite(endMs) ? billingDateAr(read.endsAt as string) : null;
  if (cardId === read.planId) {
    mark.memberNote = endAr ? `باقتك الحالية، سارية حتى ${endAr}. إن جدّدتها الآن تبدأ المدة الجديدة بعد انتهائها${bundle ? "، ومعها مقعد المكتبة بالاسم" : ""}.` : "باقتك الحالية.";
    return mark;
  }
  // owner v10 (19 Dec 2026, R30 Q10): a firm's bundle bought on its own PAID plain plan starts the day
  // it is paid and the rest of that plan comes off the price (upgradeProration.ts). A plan nobody paid
  // for credits nothing: the bundle stacks after it, its named seat with it (planWindow, grantBundleSeats)
  const own = read.planId ? bookEntry(read.planId) : undefined;
  if (bundle && endAr && entry && own && own.tier === entry.tier) {
    const creditable = read.paid === true && entry.grantsPlan === read.planId;
    mark.memberNote = !creditable
      ? `إن اشتريتها الآن تبدأ مدتها ومقعد المكتبة بالاسم بعد انتهاء باقتك الحالية في ${endAr}.`
      : read.startsLater
        ? `إن اشتريتها الآن يظهر في صفحة الدفع ما يُخصم من باقتك الحالية. إن وُجد الخصم بدأت الباقة ومقعد المكتبة بالاسم من يوم الدفع، وإلا بدآ بعد انتهاء باقتك الحالية في ${endAr}.`
        // the price of the chosen period decides (creditAtPrice): a year left covers a quarter's whole price
        : `إن اشتريتها الآن تبدأ مدتها ومقعد المكتبة بالاسم من يوم الدفع، ويُخصم المتبقي من باقتك الحالية من السعر. وإن غطّى المتبقي سعر المدة التي تختارها كاملًا فلا يُخصم شيء، وتبدأ بعد انتهاء باقتك الحالية في ${endAr}.`;
  }
  return mark;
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

/**
 * The block's lines: `main` is «باقتك الحالية» (the plan; for a library-only
 * member his pass), `extra` the library beside an office plan that does not
 * bring it, then each plan held for the licence. A failed plan read states
 * no plan (the quiet note says why), only the held plans.
 */
export function memberBlockLines(
  view: MemberView,
  userType: UserType | null | undefined,
  practiceKind: PracticeKind | null | undefined,
): { main: { nameAr: string; cycleAr: string | null; untilAr: string } | null; extra: string[] } {
  const extra: string[] = [];
  let main: { nameAr: string; cycleAr: string | null; untilAr: string } | null = null;
  const read = view.plan;
  if (read.kind === "plan") {
    main = memberPlanLines(read, userType, practiceKind);
    if (view.library && !bringsLibrary(read.planId ? bookEntry(read.planId) : undefined)) extra.push(`${view.library.nameAr}، ${view.library.untilAr}`);
  } else if (read.kind === "none" && view.library) {
    main = { nameAr: view.library.nameAr, cycleAr: null, untilAr: view.library.untilAr };
  }
  for (const id of view.held) {
    extra.push(`باقتك الحالية — قيد التوثيق: ${bookEntry(id)?.labelAr ?? id}. تُفعَّل بعد اعتماد التوثيق، وتبدأ مدتها يوم الاعتماد.`);
  }
  return { main, extra };
}
