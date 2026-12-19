import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminTargetedOffers } from "@/lib/offers/targetedOffersServer";
import { TARGET_STATE_LABELS_AR } from "@/lib/offers/targetedOffers";
import { EMPTY_HISTORY_ROWS, buildAccountHistory, historyActorIds, type AuditRow, type CouponUseRow, type HistoryEntry, type HistoryRows, type OrderRow } from "./accountHistory";

/** The newest rows read from each table. */
export const HISTORY_SOURCE_LIMIT = 200;

type Read = PromiseLike<{ data: unknown; error: { code?: string } | null }>;

export interface AccountHistory {
  entries: HistoryEntry[];
  /** Arabic names of what could not be read now: the history is then incomplete and says so. */
  failed: string[];
  /** A source had more rows than HISTORY_SOURCE_LIMIT: older lines are not shown. */
  truncated: boolean;
  /** false: this staff role does not read payments, so the money lines are left out. */
  money: boolean;
}

/**
 * «سجل الحساب» for one account (the rules are ./accountHistory.ts). Bounded
 * reads, in parallel, then one for the order and plan audit rows and one for
 * the admins' names. A source that fails is named in `failed`, never shown as
 * «nothing happened».
 */
export async function readAccountHistory(db: SupabaseClient, userId: string, money: boolean, now: Date, codes = false): Promise<AccountHistory> {
  const failed: string[] = [];
  let truncated = false;
  const read = async <T>(what: string, query: Read): Promise<T[]> => {
    const { data, error } = await query;
    if (error) {
      console.error(`[admin account history] ${what} failed:`, error.code);
      if (!failed.includes(what)) failed.push(what);
      return [];
    }
    const rows = (Array.isArray(data) ? data : []) as T[];
    if (rows.length >= HISTORY_SOURCE_LIMIT) truncated = true;
    return rows;
  };
  const mine = (table: string, columns: string, newest: string, column = "user_id") =>
    db.from(table).select(columns).eq(column, userId).order(newest, { ascending: false }).limit(HISTORY_SOURCE_LIMIT);
  const none = Promise.resolve([]);

  const AUDIT = "id, actor_id, action, target_id, before:before_state, after:after_state, metadata, created_at";
  const [orders, creditNotes, links, subscriptions, libraryGrants, points, redemptions, uses, accountAudits, offers] = await Promise.all([
    money ? read<OrderRow>("الطلبات", mine("payment_orders", "id, item_id, kind, billing, status, total_halalas, vat_halalas, refunded_halalas, receipt_number, paid_at, refunded_at, live, source", "created_at").not("paid_at", "is", null)) : none,
    money ? read<HistoryRows["creditNotes"][number]>("الإشعارات الدائنة", mine("payment_credit_notes", "order_id, number, total_halalas, vat_halalas, issued_at", "issued_at")) : none,
    money ? read<HistoryRows["links"][number]>("روابط الدفع", mine("admin_payment_links", "id, title, status, total_halalas, vat_halalas, receipt_number, paid_at, refunded_at, mode", "created_at").not("paid_at", "is", null)) : none,
    read<HistoryRows["subscriptions"][number]>("الباقات", mine("subscriptions", "id, plan_id, tier, status, started_at, current_period_end, cancelled_at, metadata", "created_at")),
    read<HistoryRows["libraryGrants"][number]>("المكتبة", mine("library_access_grants", "id, plan_ref, source, starts_at, ends_at, granted_by, revoked_at, revoked_by, created_at", "created_at")),
    read<HistoryRows["points"][number]>("النقاط", mine("points_ledger", "id, delta, reason, ref, created_at", "created_at").not("reason", "in", "(usage,usage_refund)")),
    read<HistoryRows["redemptions"][number]>("الأكواد", mine("coupon_redemptions", "id, coupon_code, kind, item_id, points, library_days, status, receipt_number, granted_at, created_at", "created_at")),
    money ? read<Omit<CouponUseRow, "code"> & { coupons: { code: string } | null }>("الأكواد", mine("coupon_usage", "id, discount_applied, created_at, coupons ( code )", "created_at")) : none,
    read<AuditRow>("قرارات الإدارة", mine("admin_audit_events", AUDIT, "created_at", "target_id").in("target_type", ["profile", "user"])),
    adminTargetedOffers(db, userId, now).catch((e) => {
      console.error("[admin account history] offers failed:", e instanceof Error ? e.message : "error");
      failed.push("منح الإدارة");
      return { missing: true as const };
    }),
  ]);

  const others = [...orders.map((o) => o.id), ...links.map((l) => l.id), ...subscriptions.map((s) => s.id)];
  const grantIds = libraryGrants.map((g) => g.id);
  const [otherAudits, libraryNotes] = await Promise.all([
    others.length ? read<AuditRow>("قرارات الإدارة", db.from("admin_audit_events").select(AUDIT).in("target_type", ["payment_order", "subscription", "admin_payment_link"]).in("target_id", others).order("created_at", { ascending: false }).limit(1000)) : none,
    grantIds.length ? read<HistoryRows["libraryNotes"][number]>("أسباب منح المكتبة", db.from("library_access_grant_admin").select("grant_id, reason, revoke_reason, original_starts_at, original_ends_at, adjusted_at, adjusted_by, adjust_reason").in("grant_id", grantIds)) : none,
  ]);

  const rows: HistoryRows = {
    ...EMPTY_HISTORY_ROWS,
    orders, creditNotes, links, subscriptions, libraryGrants, libraryNotes, points, redemptions,
    couponUses: uses.map(({ coupons, ...u }) => ({ ...u, code: coupons?.code ?? null })),
    audits: [...accountAudits, ...otherAudits],
    offers: offers.missing
      ? []
      : offers.offers.map((o) => ({ ...o, stateAr: o.accounts[0] ? TARGET_STATE_LABELS_AR[o.accounts[0].state] : "" })),
  };

  const ids = historyActorIds(rows);
  const people = ids.length ? await read<{ id: string; display_name: string | null; email: string | null }>("أسماء المسؤولين", db.from("profiles").select("id, display_name, email").in("id", ids)) : [];
  const names = new Map(people.map((p) => [p.id, p.display_name?.trim() || p.email || "مسؤول"]));
  return { entries: buildAccountHistory(rows, names, { codes }), failed, truncated, money };
}
