/**
 * targetedOffersServer.ts — the database half of «منحة من الإدارة» (owner v9
 * OWN16-04, 16 Dec 2026; the rules are ./targetedOffers.ts). Every read and
 * write is the SERVICE client's: offer_targets has RLS on with no policy and
 * no session privilege (20270119_30), so an account learns of a grant only
 * through these readers, which ask for its own rows alone.
 *
 * Before 20270119_30 runs there are no grants: the account's reads answer
 * "none" and the admin's say the feature is not active yet.
 */

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { staffCan, type StaffAccess, type StaffRole } from "@/lib/auth/staffRoles";
import { STAFF_ONLY_AR } from "@/lib/auth/staffDecision";
import { highCouponIssue } from "@/lib/payments/couponGrantRules";
import { PAYABLE_ITEMS } from "@/lib/payments/catalog";
import { ACCOUNTS_AUDIENCE, OFFER_COLUMNS, type OfferCardDto, type OfferGiftKind, type OfferRow, type OfferStatus } from "./offerRules";
import {
  TARGET_COLUMNS,
  giftLineAr,
  couponGiftLineAr,
  grantActionFor,
  pickManagementPopup,
  targetState,
  targetedCardDto,
  type OfferTargetRow,
  type TargetCoupon,
  type TargetState,
} from "./targetedOffers";

type Db = SupabaseClient;
type DbError = { code?: string } | null;

/** The table or the functions of 20270119_30 are not there yet. */
export const isTargetedMissing = (error: DbError): boolean =>
  ["42P01", "PGRST205", "42883", "PGRST202"].includes(error?.code ?? "");

type AccountTarget = OfferTargetRow & { offer_id: string; claimed_at: string | null };
type CouponRead = { id: string; code: string; discount_type: string; discount_value: number | string | null; plan_granted: string | null; active: boolean };

async function readCoupons(db: Db, ids: readonly string[]): Promise<Map<string, TargetCoupon & { active: boolean }> | null> {
  const out = new Map<string, TargetCoupon & { active: boolean }>();
  if (ids.length === 0) return out;
  const { data, error } = await db.from("coupons").select("id, code, discount_type, discount_value, plan_granted, active").in("id", [...ids]);
  if (error) return null;
  for (const c of (data ?? []) as CouponRead[]) {
    const planLabelAr = c.plan_granted && Object.hasOwn(PAYABLE_ITEMS, c.plan_granted) ? PAYABLE_ITEMS[c.plan_granted].labelAr : null;
    out.set(c.id, { code: c.code, discount_type: c.discount_type, discount_value: c.discount_value, planLabelAr, active: c.active });
  }
  return out;
}

/** Which of these codes each account used («coupon:user»): an activation, or a paid order that carried one. null = could not tell. */
async function readUsedCoupons(db: Db, couponIds: readonly string[], userId: string | null): Promise<Set<string> | null> {
  if (couponIds.length === 0) return new Set();
  const usage = db.from("coupon_usage").select("coupon_id, user_id").in("coupon_id", [...couponIds]);
  const redemptions = db.from("coupon_redemptions").select("coupon_id, user_id").in("coupon_id", [...couponIds]).eq("status", "granted");
  const [u, r] = await Promise.all([userId ? usage.eq("user_id", userId) : usage, userId ? redemptions.eq("user_id", userId) : redemptions]);
  if (u.error || r.error) return null;
  return new Set([...(u.data ?? []), ...(r.data ?? [])].map((x) => `${x.coupon_id}:${x.user_id}`));
}

/**
 * The grants this account has not taken yet, newest first, and the one that
 * pops up now (once per offer: never after it was shown or closed). Never
 * throws: a failed read shows no grant and leaves the ordinary offers alone.
 */
export async function readTargetedCards(db: Db, userId: string, now: Date): Promise<{ cards: OfferCardDto[]; popupId: string | null }> {
  const none = { cards: [], popupId: null };
  const failed = (what: string, error: DbError) => {
    console.error(`[offers] reading the management grants failed (${what}):`, error?.code);
    return none;
  };
  const mine = await db.from("offer_targets").select(TARGET_COLUMNS).eq("user_id", userId).is("claimed_at", null).order("created_at", { ascending: false }).limit(50);
  if (mine.error) return isTargetedMissing(mine.error) ? none : failed("targets", mine.error);
  const targets = (mine.data ?? []) as unknown as AccountTarget[];
  if (targets.length === 0) return none;

  const offerIds = targets.map((t) => t.offer_id);
  const couponIds = targets.flatMap((t) => (t.coupon_id ? [t.coupon_id] : []));
  const [offers, coupons, used, shown, closed] = await Promise.all([
    db.from("offers").select(OFFER_COLUMNS).in("id", offerIds).eq("status", "active"),
    readCoupons(db, couponIds),
    readUsedCoupons(db, couponIds, userId),
    db.from("offer_events").select("offer_id").eq("user_id", userId).eq("kind", "impression").in("offer_id", offerIds).limit(1000),
    db.from("offer_dismissals").select("offer_id").eq("user_id", userId).in("offer_id", offerIds),
  ]);
  if (offers.error) return failed("offers", offers.error);

  const byId = new Map(((offers.data ?? []) as unknown as OfferRow[]).map((o) => [o.id, o]));
  const open: Array<{ id: string; created_at: string; card: OfferCardDto }> = [];
  for (const t of targets) {
    const row = byId.get(t.offer_id);
    if (!row) continue;
    const coupon = t.coupon_id ? coupons?.get(t.coupon_id) ?? null : null;
    // an unreadable, stopped or already used code: no card
    if (t.coupon_id && (!coupon?.active || !used || used.has(`${t.coupon_id}:${userId}`))) continue;
    const card = targetedCardDto(row, t, coupon, now.getTime());
    if (card) open.push({ id: row.id, created_at: row.created_at, card });
  }
  // a failed read of what was shown keeps the cards and opens no popup
  const seen = shown.error || closed.error ? null : new Set([...(shown.data ?? []), ...(closed.data ?? [])].map((e) => e.offer_id as string));
  return { cards: open.map((o) => o.card), popupId: seen ? pickManagementPopup(open, seen)?.id ?? null : null };
}

/** Is this account one of the offer's? A failed read is a no. */
export async function isTargetOf(db: Db, offerId: string, userId: string): Promise<boolean> {
  const { data, error } = await db.from("offer_targets").select("offer_id").eq("offer_id", offerId).eq("user_id", userId).maybeSingle();
  if (error && !isTargetedMissing(error)) console.error("[offers] reading an offer's account failed:", error.code);
  return !error && !!data;
}

/**
 * Stopping a grant stops its code too, and restarting it brings the code back.
 * Restarting gives again, so it asks for what giving asks for: the grant's own
 * permission, and the coupon engine's rule on who may hold a management code.
 * After review (17 Dec 2026), two steps around the offer's own write: this
 * check reads and decides and writes nothing; setTargetedCode follows the
 * offer row, and the route puts the offer back if the code cannot follow.
 */
export async function checkTargetedSwitch(
  db: Db,
  offerId: string,
  active: boolean,
  who: { role: StaffRole; access: StaffAccess },
): Promise<{ ok: true; couponId: string | null } | { ok: false; status: 403 | 503; error: string }> {
  const unavailable = { ok: false as const, status: 503 as const, error: SWITCH_FAILED_AR };
  const targets = await db.from("offer_targets").select("grant_kind, coupon_id").eq("offer_id", offerId).limit(1);
  const first = targets.data?.[0] as { grant_kind: OfferGiftKind; coupon_id: string | null } | undefined;
  if (targets.error || !first) return unavailable;
  if (first.grant_kind === "library_days" || first.grant_kind === "points") {
    return active && !staffCan(who.access, grantActionFor(first.grant_kind)) ? { ok: false, status: 403, error: STAFF_ONLY_AR } : { ok: true, couponId: null };
  }
  if (!first.coupon_id) return { ok: true, couponId: null };
  if (active) {
    const { data, error } = await db.from("coupons").select("*").eq("id", first.coupon_id).maybeSingle();
    if (error || !data) return unavailable;
    const issue = highCouponIssue({ ...(data as Record<string, unknown>), active: true } as Parameters<typeof highCouponIssue>[0], who.role);
    if (issue) return { ok: false, status: 403, error: issue };
  }
  return { ok: true, couponId: first.coupon_id };
}

export const SWITCH_FAILED_AR = "تعذّر تغيير حالة المنحة الآن. لم يتغيّر شيء — أعد المحاولة.";

/** The grant's code follows its offer; false when the write failed. */
export async function setTargetedCode(db: Db, couponId: string, active: boolean): Promise<boolean> {
  const { error } = await db.from("coupons").update({ active }).eq("id", couponId);
  if (error) console.error("[offers] switching a grant's code failed:", error.code);
  return !error;
}

// ── the admin's list ────────────────────────────────────────────────────────

export interface AdminTargetedOffer {
  id: string;
  title: string;
  body: string;
  status: OfferStatus;
  createdAt: string;
  endsAt: string | null;
  giftLineAr: string | null;
  reason: string;
  grantedByName: string | null;
  accounts: Array<{ userId: string; name: string; state: TargetState; claimedAt: string | null }>;
}

type AdminTarget = {
  offer_id: string; user_id: string; grant_kind: OfferGiftKind; grant_amount: number | null; coupon_id: string | null;
  reason: string; granted_by: string | null; claimed_at: string | null;
};

/** The newest management offers shown to the admin at once (20 offers × 50 accounts = one page of rows). */
export const ADMIN_TARGETED_LIMIT = 20;

/** The newest management offers — all, or one account's. `missing`: 20270119_30 has not run. Throws on a failed read. */
export async function adminTargetedOffers(db: Db, userId: string | null, now: Date): Promise<{ missing: true } | { missing: false; offers: AdminTargetedOffer[] }> {
  const fail = (what: string, error: DbError): never => {
    throw new Error(`targeted offers (${what}): ${error?.code}`);
  };
  let onlyIds: string[] | null = null;
  if (userId) {
    const own = await db.from("offer_targets").select("offer_id").eq("user_id", userId).order("created_at", { ascending: false }).limit(ADMIN_TARGETED_LIMIT);
    if (own.error) return isTargetedMissing(own.error) ? { missing: true } : fail("account", own.error);
    onlyIds = (own.data ?? []).map((r) => r.offer_id as string);
    if (onlyIds.length === 0) return { missing: false, offers: [] };
  }
  const base = db.from("offers").select(OFFER_COLUMNS).contains("audience_account_types", [ACCOUNTS_AUDIENCE]).order("created_at", { ascending: false }).limit(ADMIN_TARGETED_LIMIT);
  const rows = await (onlyIds ? base.in("id", onlyIds) : base);
  if (rows.error) return isTargetedMissing(rows.error) ? { missing: true } : fail("offers", rows.error);
  const offers = (rows.data ?? []) as unknown as OfferRow[];

  const read = db.from("offer_targets").select("offer_id, user_id, grant_kind, grant_amount, coupon_id, reason, granted_by, claimed_at").in("offer_id", offers.map((o) => o.id)).limit(1000);
  const targetRows = await (userId ? read.eq("user_id", userId) : read);
  if (targetRows.error) return isTargetedMissing(targetRows.error) ? { missing: true } : fail("targets", targetRows.error);
  const targets = (targetRows.data ?? []) as AdminTarget[];

  const couponIds = [...new Set(targets.flatMap((t) => (t.coupon_id ? [t.coupon_id] : [])))];
  const people = [...new Set(targets.flatMap((t) => [t.user_id, ...(t.granted_by ? [t.granted_by] : [])]))];
  const [coupons, used, names] = await Promise.all([
    readCoupons(db, couponIds),
    readUsedCoupons(db, couponIds, userId),
    people.length ? db.from("profiles").select("id, display_name").in("id", people) : Promise.resolve({ data: [], error: null }),
  ]);
  if (!coupons || !used) return fail("codes", null);
  const nameOf = new Map(((names.data ?? []) as Array<{ id: string; display_name: string | null }>).map((p) => [p.id, p.display_name?.trim() || "بدون اسم"]));

  return {
    missing: false,
    offers: offers.flatMap((o) => {
      const own = targets.filter((t) => t.offer_id === o.id);
      const first = own[0];
      if (!first) return [];
      const coupon = first.coupon_id ? coupons.get(first.coupon_id) : undefined;
      return [{
        id: o.id,
        title: o.title,
        body: o.body,
        status: o.status,
        createdAt: o.created_at,
        endsAt: o.ends_at,
        giftLineAr: first.grant_kind === "coupon" ? (coupon ? couponGiftLineAr(coupon) : "كود خاص بالحساب") : giftLineAr(first.grant_kind, first.grant_amount),
        reason: first.reason,
        grantedByName: first.granted_by ? nameOf.get(first.granted_by) ?? null : null,
        accounts: own.map((t) => ({
          userId: t.user_id,
          name: nameOf.get(t.user_id) ?? "بدون اسم",
          state: targetState(t, o, !!t.coupon_id && used.has(`${t.coupon_id}:${t.user_id}`), now.getTime()),
          claimedAt: t.claimed_at,
        })),
      }];
    }),
  };
}
