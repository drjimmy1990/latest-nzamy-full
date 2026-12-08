/**
 * ownRedemption.ts — D3 (owner emergency package 2026-12-07): a signed-in
 * user who enters a code HE already used is told so, not «كود الخصم غير صالح
 * أو منتهي الصلاحية».
 *
 *   - he activated it (a granted coupon_redemptions row of his — a free-plan,
 *     points, library-days or bundle code, or a 100 % discount code):
 *     «لقد فعّلت هذا الكود من قبل — اشتراكك نشط الآن» while what it granted
 *     still runs (its library grant or its plan row), else «لقد فعّلت هذا
 *     الكود من قبل»; with «عرض الإيصال» → his free-activation receipt;
 *   - he paid with it (a discount code consumed by a paid order of his —
 *     couponServer.alreadyUsed): «لقد استخدمت هذا الكود من قبل في عملية دفع
 *     سابقة» with «عرض الفواتير» → /dashboard/billing.
 *
 * 409 {code: already_redeemed}. Only HIS rows are read (user_id = the
 * authenticated user), so a code he never used answers exactly as before:
 * the generic sentence for an unknown, expired or someone else's code — the
 * code's existence never leaks. Anonymous callers never get here (401).
 *
 * Relative imports only (type-only for Supabase), so `node --test` loads it.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingPaymentsObject } from "./fulfillDecision.ts";
import { freeActivationReceiptHref } from "./checkoutView.ts";

export const ALREADY_REDEEMED_CODE = "already_redeemed";
export const REDEEMED_ACTIVE_AR = "لقد فعّلت هذا الكود من قبل — اشتراكك نشط الآن";
export const REDEEMED_BEFORE_AR = "لقد فعّلت هذا الكود من قبل";
export const USED_IN_ORDER_AR = "لقد استخدمت هذا الكود من قبل في عملية دفع سابقة";
export const RECEIPT_LINK_AR = "عرض الإيصال";
export const BILLING_LINK_AR = "عرض الفواتير";
export const BILLING_HREF = "/dashboard/billing";

export interface OwnRedemption {
  redemptionId: string;
  /** What it granted still runs (its library grant, or its plan row). */
  active: boolean;
}

export interface AlreadyRedeemedBody {
  error: string;
  code: typeof ALREADY_REDEEMED_CODE;
  href: string;
  hrefLabel: string;
}

/** The answer for a code he activated before. Pure. */
export function alreadyRedeemedBody(own: OwnRedemption): AlreadyRedeemedBody {
  return {
    error: own.active ? REDEEMED_ACTIVE_AR : REDEEMED_BEFORE_AR,
    code: ALREADY_REDEEMED_CODE,
    href: freeActivationReceiptHref(own.redemptionId),
    hrefLabel: RECEIPT_LINK_AR,
  };
}

/** The answer for a discount code a paid order of his consumed. Pure. */
export function usedInOrderBody(): AlreadyRedeemedBody {
  return { error: USED_IN_ORDER_AR, code: ALREADY_REDEEMED_CODE, href: BILLING_HREF, hrefLabel: BILLING_LINK_AR };
}

type Row = { id?: unknown; library_grant_id?: unknown; subscription_id?: unknown };

/**
 * His granted redemption of this coupon, and whether what it granted still
 * runs. {ok: false} = could not tell (the caller answers 503); a missing
 * coupon_redemptions object (before 20261206_30) is no redemption. A failed
 * read of the grant itself only drops «نشط الآن» (the receipt link stays).
 */
export async function readOwnRedemption(
  admin: SupabaseClient,
  userId: string,
  couponId: string,
  now: Date,
): Promise<{ ok: true; found: OwnRedemption | null } | { ok: false }> {
  const { data, error } = await admin
    .from("coupon_redemptions")
    .select("id, library_grant_id, subscription_id")
    .eq("user_id", userId)
    .eq("coupon_id", couponId)
    .eq("status", "granted")
    .limit(1);
  if (error) {
    if (isMissingPaymentsObject(error.code)) return { ok: true, found: null };
    console.error("[coupons] reading the user's own redemption failed:", error.code);
    return { ok: false };
  }
  const row = (Array.isArray(data) ? data[0] : null) as Row | null | undefined;
  if (!row || typeof row.id !== "string" || !row.id) return { ok: true, found: null };
  const nowIso = now.toISOString();
  let active = false;
  if (typeof row.library_grant_id === "string" && row.library_grant_id) {
    const { data: g, error: gErr } = await admin
      .from("library_access_grants")
      .select("id")
      .eq("id", row.library_grant_id)
      .eq("user_id", userId)
      .is("revoked_at", null)
      .gt("ends_at", nowIso)
      .limit(1);
    if (!gErr && Array.isArray(g) && g.length > 0) active = true;
  }
  if (!active && typeof row.subscription_id === "string" && row.subscription_id) {
    const { data: s, error: sErr } = await admin
      .from("subscriptions")
      .select("id, current_period_end")
      .eq("id", row.subscription_id)
      .eq("user_id", userId)
      .eq("status", "active")
      .limit(1);
    const sub = !sErr && Array.isArray(s) ? (s[0] as { current_period_end?: unknown } | undefined) : undefined;
    if (sub) {
      const end = typeof sub.current_period_end === "string" ? Date.parse(sub.current_period_end) : Number.POSITIVE_INFINITY;
      active = Number.isNaN(end) || end > now.getTime();
    }
  }
  return { ok: true, found: { redemptionId: row.id, active } };
}
