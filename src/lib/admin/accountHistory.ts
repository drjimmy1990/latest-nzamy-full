/**
 * accountHistory.ts — «سجل الحساب» (owner v9 OWN15-02, ENH-13, L-32; 16 Dec
 * 2026): ONE history of everything given to or taken from an account — orders,
 * refunds and credit notes, plans, library days, points, codes, management
 * grants, and the decisions about the account — with who, when and why.
 *
 * Nothing here is a new record: every line comes from the table that already
 * holds the fact. The admin audit only adds who and why where the fact's own
 * row does not say; it never makes a second line for the same grant. Points
 * spent on the tools are left out (neither given nor taken by anyone).
 *
 * Pure: relative imports only, so `node --test` loads it (accountHistory.test.ts).
 * The reads are ./accountHistoryServer.ts.
 */

import { STAFF_ROLE_LABELS_AR } from "../auth/staffManagement.ts";
import { toStaffRole } from "../auth/staffRoles.ts";
import { formatSar } from "../finance/invoiceVat.ts";
import { LIBRARY_PLAN_LABEL_AR, LIBRARY_SOURCE_LABEL_AR } from "../libraryAccessAdmin.ts";
import { orderLabelAr } from "../payments/catalog.ts";
import { countPhraseAr } from "../services/arabicCount.ts";
import { baseAccountTypeLabelAr } from "./accountTypeConvert.ts";

export const HISTORY_KIND_AR = Object.freeze({
  order: "طلب مدفوع",
  refund: "استرداد",
  plan: "باقة",
  library: "المكتبة",
  points: "نقاط",
  coupon: "كود",
  offer: "منحة",
  account: "قرار على الحساب",
});
export type HistoryKind = keyof typeof HISTORY_KIND_AR;

export interface HistoryEntry {
  id: string;
  at: string;
  kind: HistoryKind;
  /** in: given to the account; out: taken from it; note: neither. */
  sign: "in" | "out" | "note";
  titleAr: string;
  detailAr: string | null;
  by: string | null;
  reasonAr: string | null;
}

export interface OrderRow { id: string; item_id: string; kind: string; billing: string | null; status: string; total_halalas: number; vat_halalas: number; refunded_halalas: number | null; receipt_number: string | null; paid_at: string | null; refunded_at: string | null; live: boolean | null; source: string | null }
export interface CreditNoteRow { order_id: string; number: string; total_halalas: number; vat_halalas: number; issued_at: string }
export interface PaymentLinkRow { id: string; title: string; status: string; total_halalas: number; vat_halalas: number; receipt_number: string | null; paid_at: string | null; refunded_at: string | null; mode: string }
export interface SubscriptionRow { id: string; plan_id: string | null; tier: string; status: string; started_at: string | null; current_period_end: string | null; cancelled_at: string | null; metadata: Record<string, unknown> | null }
export interface LibraryGrantRow { id: string; plan_ref: string; source: string; starts_at: string; ends_at: string; granted_by: string | null; revoked_at: string | null; revoked_by: string | null; created_at: string }
export interface LibraryNoteRow { grant_id: string; reason: string | null; revoke_reason: string | null; original_starts_at: string | null; original_ends_at: string | null; adjusted_at: string | null; adjusted_by: string | null; adjust_reason: string | null }
export interface PointsRow { id: number; delta: number; reason: string; ref: string | null; created_at: string }
export interface RedemptionRow { id: string; coupon_code: string; kind: string; item_id: string | null; points: number | null; library_days: number | null; status: string; receipt_number: string | null; granted_at: string | null; created_at: string }
export interface CouponUseRow { id: number; discount_applied: number | string | null; created_at: string; code: string | null }
export interface AuditRow { id: string; actor_id: string | null; action: string; target_id: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null; metadata: Record<string, unknown> | null; created_at: string }
export interface OfferHistoryRow { id: string; title: string; giftLineAr: string | null; createdAt: string; endsAt: string | null; reason: string; grantedByName: string | null; stateAr: string }

export interface HistoryRows {
  orders: OrderRow[];
  creditNotes: CreditNoteRow[];
  links: PaymentLinkRow[];
  subscriptions: SubscriptionRow[];
  libraryGrants: LibraryGrantRow[];
  libraryNotes: LibraryNoteRow[];
  points: PointsRow[];
  redemptions: RedemptionRow[];
  couponUses: CouponUseRow[];
  audits: AuditRow[];
  offers: OfferHistoryRow[];
}

export const EMPTY_HISTORY_ROWS: HistoryRows = Object.freeze({
  orders: [], creditNotes: [], links: [], subscriptions: [], libraryGrants: [], libraryNotes: [], points: [], redemptions: [], couponUses: [], audits: [], offers: [],
}) as HistoryRows;

const OWNER_AR = "صاحب الحساب";
const AUTO_AR = "تلقائيًا";
const FORMER_ADMIN_AR = "مسؤول سابق";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIER_AR: Readonly<Record<string, string>> = { free: "المجانية", ai: "الذكية", pro: "الاحترافية", corp: "المؤسسية", max: "الحد الأقصى", enterprise: "المؤسسات" };

const POINTS = { zero: "بلا نقاط", one: "نقطة واحدة", two: "نقطتان", few: "نقاط", many: "نقطة" };
const DAYS = { zero: "أقل من يوم", one: "يوم واحد", two: "يومان", few: "أيام", many: "يومًا" };

const dayAr = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString("ar-SA-u-ca-gregory-nu-arab", { timeZone: "Asia/Riyadh", day: "numeric", month: "long", year: "numeric" }) : null;
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const uuid = (v: unknown): string | null => (typeof v === "string" && UUID.test(v) ? v : null);
const join = (parts: ReadonlyArray<string | null | undefined | false>): string | null => parts.filter(Boolean).join(" · ") || null;
/** An amount that was charged or given back, saying whether it holds VAT. */
const charged = (total: number, vat: number) => `${formatSar(total)} ${vat > 0 ? "شاملة الضريبة" : "بلا ضريبة مضافة"}`;
const itemAr = (id: string | null): string | null => (id ? orderLabelAr(id) ?? null : null);

/** «admin:<uuid>:<why>» and «grant:<uuid>:<why>» — the references points_lots keeps for a management movement. */
function pointsRef(ref: string | null): { byId: string | null; by: string | null; reasonAr: string | null } {
  const managed = /^(?:admin|grant):([^:]*):([\s\S]*)$/.exec(ref ?? "");
  if (managed) return { byId: uuid(managed[1]), by: uuid(managed[1]) ? null : "الإدارة", reasonAr: text(managed[2]) };
  if (ref?.startsWith("order:")) return { byId: null, by: OWNER_AR, reasonAr: "مع طلب مدفوع" };
  if (ref?.startsWith("offer:")) return { byId: null, by: "الإدارة", reasonAr: "منحة من الإدارة استلمها صاحب الحساب" };
  if (ref?.startsWith("migrated:")) return { byId: null, by: AUTO_AR, reasonAr: "رصيد منقول من السجل السابق" };
  return { byId: null, by: AUTO_AR, reasonAr: null };
}

type Draft = Omit<HistoryEntry, "by"> & { by?: string | null; byId?: string | null };

/** Audit actions that are a fact of their own; every other action stays in the audit log. */
const ACCOUNT_ACTIONS: Readonly<Record<string, string>> = Object.freeze({
  staff_member_invited: "ضمّ الحساب إلى فريق نظامي",
  staff_member_promoted: "ضمّ الحساب إلى فريق نظامي",
  staff_role_updated: "تغيير دور الحساب في فريق نظامي",
  user_type_updated: "تغيير نوع الحساب",
  user_suspended: "إيقاف الحساب",
  user_unsuspended: "رفع إيقاف الحساب",
  user_unsuspended_auto: "رفع إيقاف الحساب بانتهاء مدته",
  user_verified: "توثيق الحساب",
  user_verification_revoked: "سحب توثيق الحساب",
  team_account_prepared: "تجهيز الحساب من الإدارة",
  team_phone: "توثيق الجوال من الإدارة",
  phone_verified_manually: "توثيق الجوال من الإدارة",
  team_restore_phone: "فك الإيقاف وتوثيق الجوال من الإدارة",
  team_email: "توثيق البريد من الإدارة",
  team_license: "اعتماد رخصة المحامي من الإدارة",
  team_plan: "تفعيل الباقة التجريبية من الإدارة",
  team_arrears: "رفع تعثّر الباقة من الإدارة",
  user_deletion_requested: "طلب حذف الحساب",
  user_deletion_cancelled: "إلغاء طلب حذف الحساب",
});

function auditReason(a: AuditRow): string | null {
  return text(a.metadata?.reason) ?? text(a.after?.reason) ?? text(a.metadata?.description) ?? text(a.metadata?.note);
}

function auditChange(a: AuditRow): string | null {
  const roles = [toStaffRole(a.before?.staff_role), toStaffRole(a.after?.staff_role)].map((r) => (r ? STAFF_ROLE_LABELS_AR[r] : null));
  if (roles[1]) return roles[0] ? `من ${roles[0]} إلى ${roles[1]}` : `الدور: ${roles[1]}`;
  if (a.action === "user_type_updated" && a.after?.user_type) {
    return `من ${baseAccountTypeLabelAr(a.before?.user_type)} إلى ${baseAccountTypeLabelAr(a.after.user_type)}`;
  }
  return null;
}

function drafts(rows: HistoryRows, codes = false): Draft[] {
  const out: Draft[] = [];
  const auditOf = (targetId: string, ...actions: string[]) => rows.audits.find((a) => a.target_id === targetId && actions.includes(a.action));
  const whoWhy = (a: AuditRow | undefined) => (a ? { byId: a.actor_id, by: a.actor_id ? null : AUTO_AR, reasonAr: auditReason(a) } : { by: null, reasonAr: null });

  // ── orders, refunds and credit notes ──
  for (const o of rows.orders) {
    const test = o.live === false && "دفعة تجريبية";
    const label = itemAr(o.item_id) ?? "طلب من المنصة";
    if (o.paid_at) {
      out.push({ id: `order:${o.id}`, at: o.paid_at, kind: "order", sign: "in", titleAr: label, detailAr: join([charged(o.total_halalas, o.vat_halalas), o.receipt_number && `إيصال ${o.receipt_number}`, test]), by: OWNER_AR, reasonAr: null });
    }
    const notes = rows.creditNotes.filter((n) => n.order_id === o.id);
    // who: the row every refund writes with the money (finish_payment_refund).
    // why: the written reason, on every refund since 19 Dec 2026 (owner v10).
    const asked = auditOf(o.id, "payment_refund_eligibility_override") ?? auditOf(o.id, "payment_refund_requested");
    const why = { ...whoWhy(auditOf(o.id, "payment_refunded") ?? asked), reasonAr: asked ? auditReason(asked) : null };
    const refund = (id: string, at: string, halalas: number, number: string | null) =>
      out.push({ id, at, kind: "refund", sign: "out", titleAr: `استرداد: ${label}`, detailAr: join([charged(halalas, o.vat_halalas), number && `إشعار دائن ${number}`, test]), ...why });
    for (const n of notes) refund(`note:${n.number}`, n.issued_at, n.total_halalas, n.number);
    if (notes.length === 0 && (o.status === "refunded" || o.status === "voided")) {
      refund(`refund:${o.id}`, o.refunded_at ?? o.paid_at ?? "", o.refunded_halalas || o.total_halalas, null);
    }
  }
  for (const l of rows.links) {
    const test = l.mode === "test" && "دفعة تجريبية";
    if (l.paid_at) out.push({ id: `link:${l.id}`, at: l.paid_at, kind: "order", sign: "in", titleAr: `رابط دفع: ${l.title}`, detailAr: join([charged(l.total_halalas, l.vat_halalas), l.receipt_number && `إيصال ${l.receipt_number}`, test]), by: OWNER_AR, reasonAr: null });
    // owner v10: a link is refunded at the provider only; the super admin writes why on the payments page
    const why = auditOf(l.id, "payment_refund_reason_recorded");
    if (l.refunded_at) out.push({ id: `link-refund:${l.id}`, at: l.refunded_at, kind: "refund", sign: "out", titleAr: `استرداد رابط دفع: ${l.title}`, detailAr: join([charged(l.total_halalas, l.vat_halalas), test]), by: null, reasonAr: why ? auditReason(why) : "السبب غير مسجّل" });
  }

  // ── plans ──
  for (const s of rows.subscriptions) {
    const label = itemAr(s.plan_id) ?? `الباقة ${TIER_AR[s.tier] ?? "غير المسماة"}`;
    const meta = s.metadata ?? {};
    const giverId = uuid(meta.granted_by) ?? uuid(meta.assigned_by);
    if (s.started_at) {
      const started = Date.parse(s.started_at);
      const why = giverId
        ? rows.audits.find((a) => a.action === "entitlement_granted" && a.after?.action === "plan" && a.actor_id === giverId && Math.abs(Date.parse(a.created_at) - started) < 120_000)
        : undefined;
      out.push({
        id: `sub:${s.id}`, at: s.started_at, kind: "plan", sign: "in", titleAr: label,
        detailAr: s.current_period_end ? `حتى ${dayAr(s.current_period_end)}` : null,
        ...(giverId ? { byId: giverId } : meta.order_id ? { by: OWNER_AR } : { by: null }),
        reasonAr: giverId ? (why ? auditReason(why) : null) : meta.order_id ? "طلب مدفوع" : null,
      });
    }
    if (s.cancelled_at) {
      const at = Date.parse(s.cancelled_at);
      const ended = auditOf(s.id, "subscription_revoked", "subscription_cancelled");
      const replaced = rows.subscriptions.some((x) => x.id !== s.id && x.started_at && Math.abs(Date.parse(x.started_at) - at) < 60_000);
      const why = whoWhy(ended);
      out.push({ id: `sub-end:${s.id}`, at: s.cancelled_at, kind: "plan", sign: "out", titleAr: `إلغاء ${label}`, detailAr: null, ...why, reasonAr: why.reasonAr ?? (replaced ? "حلّت محلها باقة أخرى" : null) });
    }
  }
  for (const a of rows.audits) {
    if (a.action === "subscription_updated") {
      out.push({ id: `audit:${a.id}`, at: a.created_at, kind: "plan", sign: "note", titleAr: "تعديل بيانات الباقة", detailAr: a.after?.current_period_end ? `حتى ${dayAr(text(a.after.current_period_end))}` : null, ...whoWhy(a) });
    }
  }

  // ── library days ──
  for (const g of rows.libraryGrants) {
    const n = rows.libraryNotes.find((x) => x.grant_id === g.id);
    const from = n?.original_starts_at ?? g.starts_at;
    const to = n?.original_ends_at ?? g.ends_at;
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
    out.push({
      id: `lib:${g.id}`, at: g.created_at, kind: "library", sign: "in", titleAr: `المكتبة القانونية: ${countPhraseAr(days, DAYS) ?? ""}`,
      detailAr: join([LIBRARY_PLAN_LABEL_AR[g.plan_ref], g.plan_ref !== "lib-admin" && LIBRARY_SOURCE_LABEL_AR[g.source] && `المصدر: ${LIBRARY_SOURCE_LABEL_AR[g.source]}`, `من ${dayAr(from)} إلى ${dayAr(to)}`]),
      ...(g.granted_by ? { byId: g.granted_by } : { by: g.source === "purchase" ? OWNER_AR : AUTO_AR }),
      reasonAr: text(n?.reason),
    });
    if (n?.adjusted_at) out.push({ id: `lib-end:${g.id}`, at: n.adjusted_at, kind: "library", sign: "note", titleAr: "تعديل تاريخ انتهاء المكتبة", detailAr: g.revoked_at ? null : `ينتهي ${dayAr(g.ends_at)}`, byId: n.adjusted_by, reasonAr: text(n.adjust_reason) });
    if (g.revoked_at) out.push({ id: `lib-off:${g.id}`, at: g.revoked_at, kind: "library", sign: "out", titleAr: "سحب مدة من المكتبة القانونية", detailAr: null, ...(g.revoked_by ? { byId: g.revoked_by } : { by: AUTO_AR }), reasonAr: text(n?.revoke_reason) });
  }

  // ── points: a movement over several lots is several rows of one moment ──
  const moves = new Map<string, PointsRow>();
  for (const p of rows.points) {
    const key = `${p.reason}|${p.ref}|${p.created_at}`;
    const seen = moves.get(key);
    moves.set(key, seen ? { ...seen, delta: seen.delta + p.delta } : p);
  }
  for (const p of moves.values()) {
    const ref = pointsRef(p.ref);
    const taken = p.delta < 0;
    const fixed = p.reason === "expiry" ? { by: AUTO_AR, byId: null, reasonAr: "انتهت صلاحية النقاط" } : p.reason === "refund_revoke" ? { by: AUTO_AR, byId: null, reasonAr: "بعد استرداد الطلب" } : ref;
    out.push({ id: `pts:${p.id}`, at: p.created_at, kind: "points", sign: taken ? "out" : "in", titleAr: `${taken ? "خصم" : "إضافة"} ${countPhraseAr(Math.abs(p.delta), POINTS) ?? ""}`, detailAr: null, ...fixed });
  }
  for (const a of rows.audits) {
    if (a.action === "entitlement_granted" && a.after?.action === "wallet") {
      out.push({ id: `audit:${a.id}`, at: a.created_at, kind: "points", sign: "in", titleAr: "إضافة رصيد إلى المحفظة", detailAr: typeof a.after.amount === "number" ? formatSar(Math.round(a.after.amount * 100)) : null, ...whoWhy(a) });
    }
  }

  // ── codes and management grants ──
  for (const r of rows.redemptions) {
    if (r.status !== "granted") continue;
    const gave = join([itemAr(r.item_id), r.library_days ? `${countPhraseAr(r.library_days, DAYS)} من المكتبة` : null, r.points ? countPhraseAr(r.points, POINTS) : null]);
    // after review (17 Dec 2026): a code's name only for a role that manages codes (the coupon pages' settings.write)
    out.push({ id: `code:${r.id}`, at: r.granted_at ?? r.created_at, kind: "coupon", sign: "in", titleAr: codes ? `تفعيل الكود ${r.coupon_code}` : "تفعيل كود", detailAr: join([gave, r.receipt_number && `إيصال ${r.receipt_number}`]), by: OWNER_AR, reasonAr: null });
  }
  for (const u of rows.couponUses) {
    const sar = Number(u.discount_applied ?? 0);
    out.push({ id: `use:${u.id}`, at: u.created_at, kind: "coupon", sign: "in", titleAr: !codes ? "خصم بكود" : u.code ? `خصم بالكود ${u.code}` : "خصم بكود محذوف", detailAr: sar > 0 ? `${formatSar(Math.round(sar * 100))} قبل الضريبة` : null, by: OWNER_AR, reasonAr: null });
  }
  for (const o of rows.offers) {
    out.push({ id: `offer:${o.id}`, at: o.createdAt, kind: "offer", sign: "note", titleAr: `منحة من الإدارة: ${o.title}`, detailAr: join([o.giftLineAr, o.stateAr, o.endsAt && `آخر يوم ${dayAr(o.endsAt)}`]), by: o.grantedByName ?? FORMER_ADMIN_AR, reasonAr: text(o.reason) });
  }

  // ── decisions about the account ──
  for (const a of rows.audits) {
    if (!Object.hasOwn(ACCOUNT_ACTIONS, a.action)) continue;
    out.push({ id: `audit:${a.id}`, at: a.created_at, kind: "account", sign: "note", titleAr: ACCOUNT_ACTIONS[a.action], detailAr: auditChange(a), ...whoWhy(a) });
  }
  return out;
}

/** Every admin the lines name by id, once each: the caller reads their names in one query. */
export function historyActorIds(rows: HistoryRows): string[] {
  return [...new Set(drafts(rows).flatMap((d) => (d.byId ? [d.byId] : [])))];
}

/** The whole history, newest first. `names` maps an admin's id to his name; `codes` shows the codes' names (settings.write). */
export function buildAccountHistory(rows: HistoryRows, names: ReadonlyMap<string, string>, view: { codes?: boolean } = {}): HistoryEntry[] {
  return drafts(rows, view.codes === true)
    .filter((d) => Number.isFinite(Date.parse(d.at)))
    .map(({ byId, by, ...d }) => ({ ...d, by: byId ? names.get(byId) ?? FORMER_ADMIN_AR : by ?? null }))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
