"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowClockwise,
  CalendarBlank,
  Check,
  FloppyDisk,
  PencilSimple,
  Plus,
  Prohibit,
  Tag,
  Warning,
  WarningCircle,
  X,
  FileText,
  User,
} from "@phosphor-icons/react";
import { motion, AnimatePresence } from "framer-motion";
import { useTheme } from "@/components/ThemeProvider";
import { useUser } from "@/hooks/useUser";
import { listFailed, listFromApi, listOk, listViewState, itemsOf, type ListRead } from "@/lib/services/listRead";
import type { AdminCoupon, AdminCouponStatus, AdminDiscountType, AdminEligibleRole, AdminCouponType } from "@/types/adminBackendReady";
import {
  COUPON_USER_TYPE_TO_ROLE,
  PER_ACCOUNT_LIMIT_AR,
  adminCapField,
  adminCouponDbType,
  couponDateInput,
  draftAudienceIssue,
  lawyerScopeRoleOff,
  storedLawyerScope,
} from "@/lib/payments/couponAdminRules";
import { couponPatchRequest, otherFirstOrderCodes } from "@/lib/payments/couponAdminDiff";
import { excludedItemsOf } from "@/lib/payments/couponRules";
import { couponProducts, couponScopeState, PICK_PRODUCTS_AR, previewProducts, scopeLabelAr, SERVICES_LABEL_AR, SERVICES_SCOPE, storedScope, type CouponScopeState } from "@/lib/payments/couponProducts";
import { BILLING_LABEL_AR, isOnSale, PRICE_BOOK } from "@/lib/pricing/priceBook";
import { COUPON_USAGE_LIMIT, couponUsageDateAr, type CouponUsageView } from "@/lib/payments/couponUsageView";
import { grantablePlans, LIBRARY_DAYS_PRESETS, MAX_COUPON_LIBRARY_DAYS, MAX_GIFT_POINTS_VALID_DAYS, newCouponDates, NEW_COUPON_MIN_ORDER_SAR } from "@/lib/payments/couponGrantRules";

/** l16 (A-07): the plans a free-plan code may grant (on sale, no library part). */
const GRANTABLE_PLANS = grantablePlans();

/** The usage log of the coupon whose panel is open: «empty» is said only after a read that worked. */
/** l24 (owner item ١٤): usedByLabel — the buyer's kind-aware account type (lawyer / provider only). */
type UsageRead = { state: "loading" | "error" } | { state: "ready"; rows: Array<CouponUsageView & { usedByLabel?: string }> };

// ─── DB row → AdminCoupon mapping ──────────────────────────────────────────────
// The coupons table (20260603_phase1_003_subscriptions_billing.sql) uses
// discount_type ('percentage'|'fixed'|'points_grant'|'plan_upgrade') and
// eligible_user_types (profiles.user_type values: "individual" where the page
// says "client", "corporate" where it says "business"; S6-T11). An EMPTY list
// means everyone and stays [] here («الجميع»).

/** L-28 (release 30): a discount code's scope as listed here; null for a gift code (it has none). */
function scopeOf(coupon: AdminCoupon): CouponScopeState | null {
  if (coupon.couponType !== "discount") return null;
  return coupon.allowedItems !== undefined
    ? "listed"
    : couponScopeState({ excluded_kinds: coupon.excludedKinds, metadata: { excluded_items: coupon.excludedItems } });
}

const OLD_RULE_AR = "كود قديم بقاعدة الاستثناء";
const NO_PRODUCTS_AR = "بلا منتجات محددة: لا يُقبل عند الدفع";

/** The ticks an older code opens with: what its rule leaves — and nothing for a code with no rule (never «everything»). */
function productsToReview(coupon: AdminCoupon): string[] {
  return scopeOf(coupon) === "none" ? [] : previewProducts(coupon.excludedKinds, coupon.excludedItems);
}

const USER_TYPE_TO_ROLE = COUPON_USER_TYPE_TO_ROLE as Readonly<Record<string, AdminEligibleRole>>;

/** The kinds an admin may exclude (topup is always excluded, shown fixed). */
const EXCLUDABLE_KINDS: Array<[string, string]> = [
  ["plan", "الباقات"],
  ["library", "المكتبة"],
  ["service", "الخدمات"],
];

/** Price-book items on sale today — what «منتجات مستثناة» can name (metadata.excluded_items). */
const ON_SALE_ITEMS = Object.values(PRICE_BOOK).filter(isOnSale);

// Review M7: the Riyadh calendar date — the routes store a date-only startsAt
// as 00:00 and expiresAt as 23:59:59 Riyadh time (21:00Z / 20:59:59Z), so a
// UTC slice would show the day before. Runs on the client, after the fetch.
function toDateInput(value: unknown): string {
  return couponDateInput(value);
}

function deriveStatus(row: Record<string, unknown>): AdminCouponStatus {
  const metaStatus = ((row.metadata as Record<string, unknown> | null)?.status) as string | undefined;
  if (metaStatus === "disabled") return "disabled";
  if (row.active === false) return "disabled";

  const now = Date.now();
  const validUntil = typeof row.valid_until === "string" ? Date.parse(row.valid_until) : NaN;
  if (!Number.isNaN(validUntil) && validUntil < now) return "expired";

  const validFrom = typeof row.valid_from === "string" ? Date.parse(row.valid_from) : NaN;
  if (!Number.isNaN(validFrom) && validFrom > now) return "scheduled";

  return "active";
}

function mapRowToCoupon(row: Record<string, unknown>): AdminCoupon {
  const dbType = String(row.discount_type ?? "percentage");

  let couponType: AdminCouponType;
  let discountType: AdminDiscountType = "percentage";
  if (dbType === "points_grant") {
    couponType = "points";
  } else if (dbType === "library_days") {
    // l20 (L20-09, 20261215_30)
    couponType = "library_days";
  } else if (dbType === "bundle_grant") {
    couponType = "bundle";
  } else if (dbType === "plan_upgrade") {
    couponType = "free_plan";
  } else {
    couponType = "discount";
    discountType = dbType === "fixed" ? "fixed" : "percentage";
  }

  const userTypes = Array.isArray(row.eligible_user_types) ? (row.eligible_user_types as unknown[]) : [];
  const metadata = (row.metadata as Record<string, unknown> | null) ?? null;
  // l20: a lawyer audience limited to one practice kind shows as «المحامون المرخّصون» / «المستشارون»
  const scope = storedLawyerScope(metadata);
  const eligibleRoles = [
    ...new Set(
      userTypes
        .map((t) => (Object.hasOwn(USER_TYPE_TO_ROLE, String(t)) ? USER_TYPE_TO_ROLE[String(t)] : undefined))
        .map((r) => (r === "lawyer" && scope ? scope : r))
        .filter((r): r is AdminEligibleRole => Boolean(r)),
    ),
  ];
  const pct = Number(row.max_discount_pct);

  return {
    code: String(row.code ?? ""),
    couponType,
    discountType,
    value: Number(row.discount_value ?? 0),
    minOrderAmount: Number(row.min_order_amount ?? 0),
    pointsGranted: Number(row.points_granted ?? 0),
    planGranted: typeof row.plan_granted === "string" ? row.plan_granted : undefined,
    planBilling: typeof metadata?.grant_billing === "string" ? metadata.grant_billing : undefined,
    // l20: undefined before 20261215_30 (no column) — the diff then never sends it
    libraryDays: row.library_days_granted === undefined ? undefined : Number(row.library_days_granted ?? 0),
    giftPointsValidDays: row.gift_points_valid_days === undefined ? undefined : Number(row.gift_points_valid_days ?? 0),
    usedCount: Number(row.used_count ?? 0),
    usageLimit: Number(row.max_uses ?? 0) || 0,
    startsAt: toDateInput(row.valid_from),
    expiresAt: toDateInput(row.valid_until),
    status: deriveStatus(row),
    // S6-T12: [] is «الجميع» — it used to become ["client"], and the whole-draft
    // save then narrowed NZAMY50 to individuals
    eligibleRoles,
    // undefined before 20261026_20 (no column): the editor hides the field and the diff never sends it
    maxDiscountPct: Number.isFinite(pct) && pct > 0 ? pct : undefined,
    excludedKinds: Array.isArray(row.excluded_kinds) ? (row.excluded_kinds as unknown[]).map(String) : undefined,
    firstPaidOrderOnly: metadata?.first_paid_order_only === true,
    excludedItems: excludedItemsOf({ metadata }),
    allowedItems: storedScope(metadata),
    // l14: «الغرض» (null on a code saved before 20261204_60)
    purpose: typeof row.purpose === "string" ? row.purpose : "",
    createdAt: toDateInput(row.created_at),
    updatedAt: typeof row.updated_at === "string" ? row.updated_at : undefined,
  };
}

const ROLE_LABEL: Record<AdminEligibleRole, string> = {
  client: "الأفراد",
  business: "الشركات",
  micro: "المنشآت الصغيرة",
  // l24 (owner item ١٤): user_type 'lawyer' holds BOTH practice kinds.
  lawyer: "المحامون والمستشارون القانونيون",
  firm: "المكاتب",
  provider: "مقدمو الخدمات",
  government: "الجهات الحكومية",
  ngo: "الجمعيات",
  // l20 (L20-09): library-days / bundle codes only — the server refuses them on
  // discount, free-plan and points codes (D4: the form turns them off there)
  advocate: "المحامون المرخّصون الممارسون",
  consultant: "المستشارون القانونيون",
};

const STATUS_LABEL: Record<AdminCouponStatus, string> = {
  active: "نشط",
  scheduled: "مجدول",
  expired: "منتهي",
  disabled: "معطل",
};

/* ── No demo coupons ─────────────────────────────────────────────────────────
 *
 * `INITIAL_COUPONS` — NZAMY25, LAWYER100, GOV2026 — used to be this page's
 * initial state AND its fallback, shown whenever the fetch failed or the table
 * came back empty, under a toast reading «تُعرض بيانات تجريبية».
 *
 * Three separate problems, on a screen that decides what money the office gives
 * away. The codes looked real and an admin could read one out to a client who
 * would then find it invalid at checkout. The «استخدامات» figures (143 of 500,
 * 52 of 100) were invented usage of coupons that do not exist. And NZAMY25
 * carried a two-row usage log naming «أحمد العبدالله» and «شركة النماء» with
 * timestamps, devices and amounts — a fabricated audit trail about named
 * customers, sitting under a heading that literally says «سجل الاستخدام (Audit
 * Log)».
 *
 * GET /api/v1/admin/coupons now returns 500 + {error} on a failed read, so the
 * page can tell "no coupons saved" from "could not read" and say which.
 */

/**
 * l16 (A-06, owner §1.2): a new code opens ready to save — minimum 100 SAR
 * (the server refuses 0), from today in Riyadh for 30 days, active. Built
 * when the editor opens (newCouponDraft), so the dates are never stale.
 */
const EMPTY_COUPON: AdminCoupon = {
  code: "",
  couponType: "discount",
  discountType: "percentage",
  value: 10,
  minOrderAmount: NEW_COUPON_MIN_ORDER_SAR,
  pointsGranted: 0,
  // l20: a library-days / bundle code starts at 30 days; 0 = the platform's points validity
  libraryDays: 30,
  giftPointsValidDays: 0,
  usedCount: 0,
  usageLimit: 100,
  startsAt: "",
  expiresAt: "",
  status: "active",
  // l18 (ق٢٦-١١): a new code is for everyone ([] = every account type) unless narrowed
  eligibleRoles: [],
  maxDiscountPct: 25,
  excludedKinds: ["topup"],
  firstPaidOrderOnly: false,
  excludedItems: [],
  purpose: "",
};

export default function AdminCouponsPage() {
  const { isDark } = useTheme();
  // D5: the super admin's discount code takes its cap from the code (superAdminCap)
  const { staffRole } = useUser();
  const [read, setRead] = useState<ListRead<AdminCoupon> | null>(null);
  // Starts `true`: nothing may be asserted about the coupon table before the
  // first response, least of all that it is empty.
  const [loading, setLoading] = useState(true);
  // Maps the page's coupon `code` → the DB row `id` so mutations can target it.
  const [codeToId, setCodeToId] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<AdminCoupon | null>(null);
  // S6-T12: the coupon as it was read and its row id, while an EXISTING one is
  // edited (null for a new one). The save sends couponPatchDiff(original, draft)
  // to that id — never a lookup by the draft's code, which used to POST a
  // duplicate when the code was edited.
  const [original, setOriginal] = useState<AdminCoupon | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [selectedCoupon, setSelectedCoupon] = useState<AdminCoupon | null>(null);
  const [usage, setUsage] = useState<UsageRead>({ state: "loading" });
  const currentUsageCode = useRef<string | null>(null);
  // Now only ever reports what a WRITE did. The read has its own three states
  // below; a toast could not distinguish them and was the reason a failed load
  // could sit above three fake coupons saying «تُعرض بيانات تجريبية».
  const [toast, setToast] = useState("");

  const loadCoupons = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/v1/admin/coupons");
      if (!res.ok) {
        setRead(listFailed<AdminCoupon>());
        setCodeToId({});
        return;
      }
      const json = await res.json();
      const base = listFromApi<Record<string, unknown>>(json);
      if (!base.ok) {
        setRead(listFailed<AdminCoupon>());
        setCodeToId({});
        return;
      }
      const idMap: Record<string, string> = {};
      const mapped = base.items.map((row) => {
        const coupon = mapRowToCoupon(row);
        if (typeof row.id === "string") idMap[coupon.code] = row.id;
        return coupon;
      });
      setCodeToId(idMap);
      setRead(listOk(mapped, base.total));
    } catch (err) {
      console.error("[coupons] load failed:", err);
      setRead(listFailed<AdminCoupon>());
      setCodeToId({});
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCoupons();
  }, [loadCoupons]);

  const state = listViewState(loading, read);
  const coupons = itemsOf(read);
  // Only meaningful once a read succeeded. Rendered as «—» otherwise: «٠
  // كوبونات نشطة» over a failed read tells the office no discount is live,
  // which is a decision-grade claim about money.
  const countsKnown = state === "empty" || state === "ready";
  const activeCount = coupons.filter((coupon) => coupon.status === "active").length;
  const totalUsage = useMemo(() => coupons.reduce((sum, coupon) => sum + coupon.usedCount, 0), [coupons]);
  const card = `rounded-2xl border ${isDark ? "bg-[#161b22] border-white/10" : "bg-white border-gray-200 shadow-sm"}`;
  const muted = isDark ? "text-gray-400" : "text-gray-500";

  // S6-T13: the panel reads coupon_usage when it opens (a stale answer for
  // another coupon, opened meanwhile, is dropped).
  async function loadUsage(coupon: AdminCoupon) {
    const id = codeToId[coupon.code];
    setUsage({ state: "loading" });
    if (!id) {
      setUsage({ state: "error" });
      return;
    }
    try {
      const res = await fetch(`/api/v1/admin/coupons/${id}/usage`);
      const json = (await res.json().catch(() => null)) as { data?: unknown } | null;
      if (!res.ok || !json || !Array.isArray(json.data)) throw new Error(`usage ${res.status}`);
      const rows = json.data as Array<CouponUsageView & { usedByLabel?: string }>;
      setUsage((prev) => (currentUsageCode.current === coupon.code ? { state: "ready", rows } : prev));
    } catch (err) {
      console.error("[coupons] usage read failed:", err);
      setUsage((prev) => (currentUsageCode.current === coupon.code ? { state: "error" } : prev));
    }
  }

  function openCouponPanel(coupon: AdminCoupon) {
    currentUsageCode.current = coupon.code;
    setSelectedCoupon(coupon);
    void loadUsage(coupon);
  }

  function closeCouponPanel() {
    currentUsageCode.current = null;
    setSelectedCoupon(null);
  }

  function openNewCoupon() {
    setOriginal(null);
    setEditingId(null);
    setDraft({ ...EMPTY_COUPON, ...newCouponDates(new Date()), code: `NZ-${coupons.length + 1}00` });
  }

  function openEditCoupon(coupon: AdminCoupon) {
    const id = codeToId[coupon.code];
    if (!id) {
      setToast(`تعذّر تحديد ${coupon.code} على الخادم — لا يمكن تعديله الآن.`);
      return;
    }
    setOriginal(coupon);
    setEditingId(id);
    setDraft(coupon);
  }

  // L-28: one older code at a time — the editor opens with the products ticked for review; only «حفظ» changes the code
  function openProductChoice(coupon: AdminCoupon) {
    const id = codeToId[coupon.code];
    openEditCoupon(coupon);
    if (id) setDraft({ ...coupon, allowedItems: productsToReview(coupon) });
  }

  function closeDraft() {
    setDraft(null);
    setOriginal(null);
    setEditingId(null);
  }

  async function saveDraft() {
    if (!draft) return;
    const code = draft.code.trim().toUpperCase();
    if (!code) {
      setToast("الكوبون يحتاج كود واضح قبل حفظه.");
      return;
    }

    const normalized = { ...draft, code };
    if (draft.couponType === "discount" && (draft.allowedItems !== undefined || !editingId)) {
      if (!draft.allowedItems?.length) {
        setToast(PICK_PRODUCTS_AR);
        return;
      }
      delete normalized.excludedKinds;
      delete normalized.excludedItems;
    } else {
      delete normalized.allowedItems;
    }
    // D4: the audience the server would refuse for this type — said here, nothing sent.
    // An edit is judged on its stored type (the PATCH route reads that one).
    const audienceIssue = draftAudienceIssue(
      editingId && original ? adminCouponDbType(original.couponType, original.discountType) : adminCouponDbType(normalized.couponType, normalized.discountType),
      normalized.eligibleRoles,
    );
    if (audienceIssue) {
      setToast(audienceIssue);
      return;
    }

    try {
      let res: Response;
      if (editingId && original) {
        // An existing coupon: only what changed (S6-T12) — an untouched
        // audience or date is never rewritten — plus the updated_at this page
        // loaded, so a change since then is a 409 (review M1).
        const patch = couponPatchRequest(original, normalized);
        if (!patch) {
          setToast("لا تغييرات للحفظ.");
          return;
        }
        res = await fetch(`/api/v1/admin/coupons/${editingId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
      } else {
        // Create a new coupon.
        res = await fetch("/api/v1/admin/coupons", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(normalized),
        });
      }

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setToast(err.error ?? `تعذّر حفظ ${code} على الخادم.`);
        if (res.status === 409) {
          // changed meanwhile (another edit, or a use bumped it): reload, the draft closes
          closeDraft();
          await loadCoupons();
        }
        return;
      }

      closeDraft();
      setToast(`تم حفظ ${code} في قاعدة البيانات.`);
      await loadCoupons();
    } catch (err) {
      console.error("[coupons] save failed:", err);
      // NO optimistic local insert. This used to push the unsaved coupon into
      // the list, so a code that exists nowhere but in this browser tab sat in
      // the table looking exactly like a live one — and an admin could hand it
      // to a client. The draft is deliberately LEFT OPEN so the work is not
      // lost and the failure is visibly unresolved.
      setToast(`تعذّر الاتصال بالخادم — لم يُحفظ ${code}. الكوبون غير موجود بعد.`);
    }
  }

  async function toggleDisabled(code: string) {
    const current = coupons.find((coupon) => coupon.code === code);
    const nextStatus: AdminCouponStatus = current?.status === "disabled" ? "active" : "disabled";
    const id = codeToId[code];

    if (!id) {
      // Every row on screen now comes from the database, so this only fires if
      // the row arrived without an id. Previously it flipped the badge in local
      // state and said so quietly — the coupon then read as «معطل» to anyone
      // looking, while remaining fully active at checkout.
      setToast(`تعذّر تحديد ${code} على الخادم — لم يتغيّر شيء.`);
      return;
    }

    try {
      const res = await fetch(`/api/v1/admin/coupons/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          active: nextStatus !== "disabled",
          status: nextStatus,
          ...(current?.updatedAt ? { expectedUpdatedAt: current.updatedAt } : {}),
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setToast(err.error ?? `تعذّر تغيير حالة ${code} على الخادم.`);
        if (res.status === 409) await loadCoupons();
        return;
      }
      setToast(`تم ${nextStatus === "disabled" ? "تعطيل" : "تفعيل"} ${code}.`);
      await loadCoupons();
    } catch (err) {
      console.error("[coupons] toggle failed:", err);
      setToast(`تعذّر الاتصال بالخادم لتغيير حالة ${code}.`);
    }
  }

  // D4 (owner emergency package 2026-12-07): «المحامون المرخّصون الممارسون» /
  // «المستشارون القانونيون» only where the server takes them (library-days and
  // bundle codes) — off for the other types, with the server's reason. A chip
  // already chosen stays clickable so it can be unticked (never a silent widening).
  const scopeOff = draft
    ? lawyerScopeRoleOff(
        editingId && original ? adminCouponDbType(original.couponType, original.discountType) : adminCouponDbType(draft.couponType, draft.discountType),
      )
    : null;
  const lawyerChipOff = (role: AdminEligibleRole): boolean =>
    !!scopeOff && (role === "advocate" || role === "consultant") && !draft?.eligibleRoles.includes(role);

  // D5 (owner emergency package 2026-12-07): the cap field agrees with the
  // server. Staff type it and it is stored as typed; for the super admin the
  // server stores the code's own cap (owner ق٢٦-١١: fixed → 100 %, a percentage
  // → its value, at least 25 %) whatever he types, so he is shown that figure,
  // read-only, instead of a field the server would ignore.
  const capField: ReturnType<typeof adminCapField> = draft
    ? adminCapField(
        staffRole,
        adminCouponDbType(draft.couponType, draft.discountType),
        draft.value,
        editingId && original ? { value: original.value, pct: original.maxDiscountPct } : null,
      )
    : { editable: true };
  const shownCap = capField.editable ? draft?.maxDiscountPct ?? 25 : capField.pct ?? 25;

  function toggleRole(role: AdminEligibleRole) {
    if (!draft) return;
    const nextRoles = draft.eligibleRoles.includes(role)
      ? draft.eligibleRoles.filter((item) => item !== role)
      : [...draft.eligibleRoles, role];
    // Un-ticking the last role keeps it: an empty list means EVERYONE, which
    // only the «الجميع» chip may choose (never a widening by accident).
    setDraft({ ...draft, eligibleRoles: nextRoles.length ? nextRoles : [role] });
  }

  function toggleListValue(key: "excludedKinds" | "excludedItems" | "allowedItems", value: string) {
    if (!draft) return;
    const current = draft[key] ?? [];
    const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
    setDraft({ ...draft, [key]: next });
  }

  return (
    <div className={`${isDark ? "bg-[#0c0f12]" : "bg-gray-50"} min-h-screen relative`} dir="rtl">
      <div className="max-w-6xl mx-auto p-4 md:p-8 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-3">
              <div className={`w-11 h-11 rounded-2xl flex items-center justify-center ${isDark ? "bg-amber-500/10" : "bg-amber-50"}`}>
                <Tag size={22} weight="duotone" className={isDark ? "text-amber-400" : "text-amber-600"} />
              </div>
              <div>
                <h1 className={`text-2xl font-black ${isDark ? "text-white" : "text-gray-900"}`}>الكوبونات والخصومات</h1>
                {/* The old subtitle said «واجهة إدارة محلية … بدون باك إند»,
                    which stopped being true when /api/v1/admin/coupons landed.
                    A screen that writes real coupons while describing itself as
                    a local mock invites an admin to treat a live change as a
                    rehearsal. */}
                <p className={`text-xs ${muted}`}>كوبونات محفوظة في قاعدة البيانات — أي تغيير هنا يسري على العملاء.</p>
              </div>
            </div>
          </div>
          <button onClick={openNewCoupon} className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 text-white font-bold text-sm hover:bg-amber-600 transition">
            <Plus size={16} weight="bold" />
            كوبون جديد
          </button>
        </div>

        {/* Owner v10 (19 Dec 2026, live note 2): LAWYER30 is a campaign, not a row here. */}
        <p data-note="lawyer30" className={`${card} px-4 py-3 text-xs leading-6 ${muted}`}>
          <bdi className="font-mono font-bold">LAWYER30</bdi> عرض وليس كوبوناً، فلا يظهر في هذه القائمة ولا يُعدَّل منها.{" "}
          <Link href="/dashboard/admin/offers#lawyer30-title" className={`font-bold underline underline-offset-4 ${isDark ? "text-amber-400" : "text-amber-700"}`}>
            بطاقته في صفحة العروض
          </Link>
        </p>

        {countsKnown && coupons.some(c => c.couponType === "discount") && (
          <details className={`rounded-2xl border p-4 ${card}`}>
            <summary className="cursor-pointer text-sm font-bold">مراجعة نطاق كوبونات الخصم</summary>
            <p className={`my-3 text-xs leading-6 ${muted}`}>تُعرض المنتجات المطروحة حاليًا حسب قيود كل كوبون. تبقى شروط الحساب والمدة والحد الأدنى سارية. هذه المعاينة لا تغيّر الأكواد.</p>
            <ul className="divide-y divide-current/10 text-sm">
              {coupons.filter(c => c.couponType === "discount").map(c => {
                const scope = scopeOf(c);
                const products = c.allowedItems ?? productsToReview(c);
                const names = scopeLabelAr(couponProducts.filter(item => products.includes(item.id)), products.includes(SERVICES_SCOPE));
                return <li key={c.code} className="grid gap-1 py-3">
                  <div><bdi className="font-mono font-bold">{c.code}</bdi> · {scope === "listed" ? "قائمة محددة" : scope === "exclusions" ? OLD_RULE_AR : NO_PRODUCTS_AR}</div>
                  <p className={`text-xs leading-6 ${muted}`}>{names || (scope === "none" ? "لا يشمل أي منتج حتى تختار منتجاته." : "لا يوجد منتج متاح. راجع نطاق الكود.")}</p>
                </li>;
              })}
            </ul>
          </details>
        )}

        {/* Only rendered when a write actually said something. It used to be
            permanent, and its default text («جارٍ تحميل الكوبونات…») was the
            page's only loading signal — under a table already full of demo
            coupons. */}
        {toast && (
          <div className={`flex items-start gap-2 text-sm p-4 rounded-2xl border ${isDark ? "border-blue-500/20 bg-blue-500/10 text-blue-100" : "border-blue-100 bg-blue-50 text-blue-800"}`}>
            <WarningCircle size={18} weight="fill" className="mt-0.5 flex-shrink-0" />
            <span>{toast}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {([
            ["إجمالي الكوبونات", coupons.length],
            ["كوبونات نشطة", activeCount],
            // Was «استخدامات محفوظة محلياً» — nothing is stored locally any
            // more, and the figure is the sum of used_count off the rows.
            ["إجمالي مرات الاستخدام", totalUsage],
          ] as [string, number][]).map(([label, value]) => (
            <div key={label} className={`${card} p-5`}>
              <p className={`text-xs mb-2 ${muted}`}>{label}</p>
              <p className={`text-2xl font-black font-mono ${
                countsKnown ? (isDark ? "text-white" : "text-gray-900") : (isDark ? "text-gray-600" : "text-gray-300")
              }`}>{countsKnown ? value : "—"}</p>
            </div>
          ))}
        </div>

        {draft && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={`${card} p-5 space-y-4`}>
            <div className="flex items-center justify-between gap-3">
              {/* S6-T12: no readiness badge — this editor writes the live
                  coupons table, and a save reaches checkout at once. */}
              <h2 className={`font-black ${isDark ? "text-white" : "text-gray-900"}`}>{editingId ? `تعديل ${draft.code}` : "كوبون جديد"}</h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <Field label={editingId ? "الكود (لا يتغيّر بعد الإنشاء)" : "الكود"}>
                <input value={draft.code} readOnly={editingId !== null} onChange={(event) => setDraft({ ...draft, code: event.target.value.toUpperCase() })} className={inputClass(isDark)} />
              </Field>
              <Field label="نوع الكوبون">
                <select value={draft.couponType || "discount"} onChange={(event) => setDraft({ ...draft, couponType: event.target.value as AdminCouponType })} className={inputClass(isDark)}>
                  <option value="discount">خصم خدمة/باقة</option>
                  <option value="points">منح نقاط</option>
                  <option value="free_plan">ترقية باقة مجانية</option>
                  {/* l20 (L20-09, 20261215_30) */}
                  <option value="library_days">أيام مكتبة إضافية</option>
                  <option value="bundle">حزمة مركّبة (أيام مكتبة + نقاط)</option>
                </select>
              </Field>
              {draft.couponType === "points" || draft.couponType === "library_days" || draft.couponType === "bundle" ? (
                <>
                  {draft.couponType !== "points" && (
                    <Field label="أيام المكتبة الممنوحة (تُضاف بعد نهاية اشتراكه الحالي)">
                      <div className="flex gap-2">
                        <select
                          value={LIBRARY_DAYS_PRESETS.includes(draft.libraryDays ?? 0) ? String(draft.libraryDays) : ""}
                          onChange={(event) => event.target.value && setDraft({ ...draft, libraryDays: Number(event.target.value) })}
                          className={inputClass(isDark)}
                        >
                          <option value="">مدة أخرى</option>
                          {LIBRARY_DAYS_PRESETS.map((d) => <option key={d} value={d}>{d} يوماً</option>)}
                        </select>
                        <NumberBox value={draft.libraryDays ?? 0} min={1} max={MAX_COUPON_LIBRARY_DAYS} onValue={(n) => setDraft({ ...draft, libraryDays: n })} isDark={isDark} />
                      </div>
                    </Field>
                  )}
                  {draft.couponType !== "library_days" && (
                    <>
                      <Field label="النقاط الممنوحة">
                        <NumberBox value={draft.pointsGranted} min={1} onValue={(n) => setDraft({ ...draft, pointsGranted: n })} isDark={isDark} />
                      </Field>
                      <Field label="صلاحية النقاط بالأيام — اتركها صفراً لتأخذ المدة العامة لنقاط الهدايا">
                        <NumberBox value={draft.giftPointsValidDays ?? 0} min={0} max={MAX_GIFT_POINTS_VALID_DAYS} onValue={(n) => setDraft({ ...draft, giftPointsValidDays: n })} isDark={isDark} />
                      </Field>
                    </>
                  )}
                </>
              ) : draft.couponType === "discount" ? (
                <>
                  <Field label="نوع الخصم">
                    <select value={draft.discountType} onChange={(event) => setDraft({ ...draft, discountType: event.target.value as AdminDiscountType })} className={inputClass(isDark)}>
                      <option value="percentage">نسبة</option>
                      <option value="fixed">مبلغ ثابت</option>
                    </select>
                  </Field>
                  <Field label="القيمة">
                    <NumberBox value={draft.value} min={1} max={draft.discountType === "percentage" ? 100 : undefined} onValue={(n) => setDraft({ ...draft, value: n })} isDark={isDark} />
                  </Field>
                  {/* P7 review: checkout honours every active discount coupon;
                      the server refuses one without a minimum and any coupon
                      on point top-ups. l14: the cap goes up to 100 % (default
                      25), above 25 only with a purpose. */}
                  {/* l18 (ق٢٦-١١): the minimum is optional; when set, the buyer is told it */}
                  <Field label="الحد الأدنى للطلب قبل الضريبة (ر.س) — اختياري، اتركه فارغًا إن لم يكن له حد">
                    <NumberBox value={draft.minOrderAmount} min={0} onValue={(n) => setDraft({ ...draft, minOrderAmount: n })} isDark={isDark} />
                  </Field>
                  {draft.maxDiscountPct !== undefined &&
                    (capField.editable ? (
                      <Field label="سقف الخصم ٪ من صافي الطلب (الافتراضي ٢٥)">
                        <NumberBox value={draft.maxDiscountPct} min={1} max={100} onValue={(n) => setDraft({ ...draft, maxDiscountPct: n })} isDark={isDark} />
                      </Field>
                    ) : (
                      <Field label="سقف الخصم ٪ من صافي الطلب">
                        <span className={`block text-sm font-bold leading-7 ${isDark ? "text-white" : "text-gray-900"}`}>
                          {capField.pct === null ? "يُحدَّد بعد إدخال القيمة" : `${capField.pct}٪`}
                        </span>
                        <span className={`block text-xs leading-6 ${muted}`}>
                          كود المشرف الأعلى يأخذ سقفه من قيمته عند الحفظ: المبلغ الثابت يُخصم كاملًا، والنسبة بقيمتها ولا تقل عن ٢٥٪. وعند التعديل يبقى السقف المحفوظ ما لم تتغير القيمة.
                        </span>
                      </Field>
                    ))}
                </>
              ) : (
                <>
                  {/* l16 (A-07): the select is bound — a plan on sale and one of its billings */}
                  <Field label="الباقة الممنوحة">
                    <select
                      value={draft.planGranted ?? ""}
                      onChange={(event) => {
                        const plan = GRANTABLE_PLANS.find((p) => p.id === event.target.value);
                        setDraft({ ...draft, planGranted: event.target.value || undefined, planBilling: plan?.billings[plan.billings.length - 1] });
                      }}
                      className={inputClass(isDark)}
                    >
                      <option value="">— اختر الباقة —</option>
                      {GRANTABLE_PLANS.map((p) => <option key={p.id} value={p.id}>{p.labelAr}</option>)}
                    </select>
                  </Field>
                  <Field label="مدة الباقة الممنوحة">
                    <select
                      value={draft.planBilling ?? ""}
                      onChange={(event) => setDraft({ ...draft, planBilling: event.target.value || undefined })}
                      className={inputClass(isDark)}
                    >
                      <option value="">— اختر المدة —</option>
                      {(GRANTABLE_PLANS.find((p) => p.id === draft.planGranted)?.billings ?? []).map((b) => (
                        <option key={b} value={b}>{BILLING_LABEL_AR[b]}</option>
                      ))}
                    </select>
                  </Field>
                </>
              )}
              
              <Field label="حد الاستخدام">
                <NumberBox value={draft.usageLimit} min={1} onValue={(n) => setDraft({ ...draft, usageLimit: n })} isDark={isDark} />
              </Field>
              <Field label="يبدأ في">
                <input type="date" value={draft.startsAt} onChange={(event) => setDraft({ ...draft, startsAt: event.target.value })} className={inputClass(isDark)} />
              </Field>
              <Field label="ينتهي في">
                <input type="date" value={draft.expiresAt} onChange={(event) => setDraft({ ...draft, expiresAt: event.target.value })} className={inputClass(isDark)} />
              </Field>
              <Field label="الحالة">
                <select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as AdminCouponStatus })} className={inputClass(isDark)}>
                  {Object.entries(STATUS_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </Field>
            </div>
            {/* l14 (owner item 67أ): the purpose is mandatory for every new code */}
            <Field label="الغرض من الكود — مطلوب">
              <textarea
                value={draft.purpose ?? ""}
                maxLength={500}
                rows={2}
                placeholder="مثال: تجربة مجانية لمكتب شريك، أو تعويض عميل عن خلل"
                onChange={(event) => setDraft({ ...draft, purpose: event.target.value })}
                className={inputClass(isDark)}
              />
            </Field>
            {draft.couponType === "discount" && shownCap > 25 && (
              <p className={`flex items-start gap-1.5 text-xs font-bold leading-6 ${isDark ? "text-amber-400" : "text-amber-700"}`}>
                <Warning size={14} weight="fill" className="mt-1 shrink-0" />
                سقف الخصم فوق ٢٥٪ (القاعدة العامة ٢٥٪): كود إدارة يحفظه المشرف الأعلى وحده، مع الغرض وتاريخ انتهاء وحدّ لعدد مرات الاستخدام. وكود ١٠٠٪ لمنتجات المنصة ونقاطها فقط ولا يسري على خدمات المحامين والمكاتب. والكود الذي يغطي المبلغ كاملًا عند الدفع يُفعِّل المنتج فورًا دون بطاقة ودون دفع، ويصدر للمشتري إيصال تفعيل مجاني بقيمة صفر.
              </p>
            )}
            {(draft.couponType === "points" || draft.couponType === "free_plan") && (
              <p className={`flex items-start gap-1.5 text-xs font-bold leading-6 ${isDark ? "text-amber-400" : "text-amber-700"}`}>
                <Warning size={14} weight="fill" className="mt-1 shrink-0" />
                كود الباقة المجانية أو النقاط كود إدارة: يحفظه المشرف الأعلى وحده، مع الغرض وتاريخ انتهاء وحدّ لعدد مرات الاستخدام. ويُفعّله صاحب الحساب من خانة الكود في صفحة الدفع أو من «تفعيل كود» في صفحة الاشتراك، ويصدر له إيصال تفعيل مجاني بثلاثة أسطر: السعر الكامل، ثم خصم ١٠٠٪، ثم الصافي صفر.
              </p>
            )}
            {(draft.couponType === "library_days" || draft.couponType === "bundle") && (
              <p className={`flex items-start gap-1.5 text-xs font-bold leading-6 ${isDark ? "text-amber-400" : "text-amber-700"}`}>
                <Warning size={14} weight="fill" className="mt-1 shrink-0" />
                كود أيام المكتبة أو الحزمة كود إدارة: يحفظه المشرف الأعلى وحده، مع الغرض وتاريخ انتهاء وحدّ لعدد مرات الاستخدام. يُفعّله صاحب الحساب من «هل لديك كود هدية أو عرض؟» في صفحة الفوترة أو الاشتراك، فتُضاف الأيام بعد نهاية اشتراكه الحالي في المكتبة دون أن يضيع منها يوم، وتُضاف نقاط الحزمة إلى رصيده، ويصدر له إيصال تفعيل مجاني. ولا يُفعَّل لحساب لا تُتاح له المكتبة.
              </p>
            )}
            <p className={`text-xs ${muted}`}>{PER_ACCOUNT_LIMIT_AR}</p>
            <div>
              <p className={`text-xs font-bold mb-2 ${muted}`}>الأدوار المستهدفة</p>
              <div className="flex flex-wrap gap-2">
                {/* [] = every account type (eligible_user_types '{}') */}
                <button type="button" onClick={() => setDraft({ ...draft, eligibleRoles: [] })} className={`text-xs px-3 py-2 rounded-xl border font-bold transition ${draft.eligibleRoles.length === 0 ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400" : isDark ? "border-white/10 text-gray-400 hover:bg-white/5" : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}>
                  الجميع
                </button>
                {(Object.keys(ROLE_LABEL) as AdminEligibleRole[]).map((role) => (
                  <button key={role} type="button" onClick={() => toggleRole(role)} disabled={lawyerChipOff(role)} title={lawyerChipOff(role) ? scopeOff ?? undefined : undefined} className={`text-xs px-3 py-2 rounded-xl border font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${draft.eligibleRoles.includes(role) ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400" : isDark ? "border-white/10 text-gray-400 hover:bg-white/5" : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}>
                    {ROLE_LABEL[role]}
                  </button>
                ))}
              </div>
              {scopeOff ? (
                <p className={`mt-2 flex items-start gap-1.5 text-xs font-bold leading-6 ${isDark ? "text-amber-400" : "text-amber-700"}`}>
                  <Warning size={14} weight="fill" className="mt-1 shrink-0" />
                  {scopeOff}
                </p>
              ) : null}
            </div>
            {draft.couponType === "discount" && (
              <div className="space-y-3">
                <label className={`flex items-center gap-2 text-sm font-bold ${isDark ? "text-gray-300" : "text-gray-700"}`}>
                  <input type="checkbox" checked={draft.firstPaidOrderOnly === true} onChange={(event) => setDraft({ ...draft, firstPaidOrderOnly: event.target.checked })} />
                  للطلب المدفوع الأول فقط
                  <span className={`text-[11px] font-normal ${muted}`}>(يُرفض لمن سبق له طلب مدفوع على المنصة)</span>
                </label>
                {draft.firstPaidOrderOnly === true && otherFirstOrderCodes(coupons, draft.code).length > 0 && (
                  <p className={`flex items-center gap-1.5 text-xs font-bold ${isDark ? "text-amber-400" : "text-amber-700"}`}>
                    <Warning size={14} weight="fill" />
                    تنبيه: {otherFirstOrderCodes(coupons, draft.code).join("، ")} يحمل هذا الشرط أيضاً — قيد «مرة واحدة» لكل كوبون على حدة، فقد يُستخدم كوبونان منها في طلبين يُفتحان معاً قبل اكتمال الدفع الأول.
                  </p>
                )}
                {(draft.allowedItems !== undefined || !editingId) ? (
                  <fieldset className="space-y-2">
                    <legend className="font-bold text-sm">يصلح له · اختر منتجًا واحدًا على الأقل</legend>
                    <p className={`text-xs ${muted}`}>الشحن مستثنى دائماً. لا يجتمع الخصم مع سعر عرض. الخدمات غير متاحة مع سقف ١٠٠٪.</p>
                    <div className="grid sm:grid-cols-2 gap-2">
                      {[...couponProducts, { id: SERVICES_SCOPE, labelAr: SERVICES_LABEL_AR }].map(item => (
                        <label key={item.id} className="flex gap-2 items-center text-xs p-2 rounded-lg border">
                          <input type="checkbox" checked={draft.allowedItems?.includes(item.id) ?? false}
                            onChange={() => toggleListValue("allowedItems", item.id)} />
                          {item.labelAr}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                ) : <>
                <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-bold leading-6 ${isDark ? "text-amber-400" : "text-amber-700"}`}>
                  <span>{scopeOf(draft) === "none" ? NO_PRODUCTS_AR : OLD_RULE_AR}.</span>
                  <button type="button" className="underline" onClick={() => setDraft({ ...draft, allowedItems: productsToReview(draft) })}>
                    اختيار المنتجات · لا يتغيّر الكود قبل الحفظ
                  </button>
                </div>
                {draft.excludedKinds !== undefined && (
                  <div>
                    <p className={`text-xs font-bold mb-2 ${muted}`}>أنواع الطلبات المستثناة</p>
                    <div className="flex flex-wrap items-center gap-2">
                      {EXCLUDABLE_KINDS.map(([kind, label]) => (
                        <button type="button" key={kind} onClick={() => toggleListValue("excludedKinds", kind)} className={`text-xs px-3 py-2 rounded-xl border font-bold transition ${draft.excludedKinds?.includes(kind) ? "border-rose-500/30 bg-rose-500/10 text-rose-400" : isDark ? "border-white/10 text-gray-400 hover:bg-white/5" : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}>
                          {label}
                        </button>
                      ))}
                      <span className={`text-[11px] ${muted}`}>الشحن مستثنى دائماً</span>
                    </div>
                  </div>
                )}
                <div>
                  <p className={`text-xs font-bold mb-2 ${muted}`}>منتجات مستثناة (لا يُخصم عليها هذا الكوبون)</p>
                  <div className="flex flex-wrap gap-2">
                    {ON_SALE_ITEMS.map((item) => (
                      <button type="button" key={item.id} title={item.id} onClick={() => toggleListValue("excludedItems", item.id)} className={`text-xs px-3 py-2 rounded-xl border font-bold transition ${draft.excludedItems?.includes(item.id) ? "border-rose-500/30 bg-rose-500/10 text-rose-400" : isDark ? "border-white/10 text-gray-400 hover:bg-white/5" : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}>
                        {item.labelAr}
                      </button>
                    ))}
                    {/* an id stored earlier that is no longer on sale stays visible, so it can be removed */}
                    {(draft.excludedItems ?? []).filter((id) => !ON_SALE_ITEMS.some((item) => item.id === id)).map((id) => (
                      <button type="button" key={id} onClick={() => toggleListValue("excludedItems", id)} className="text-xs px-3 py-2 rounded-xl border font-bold border-rose-500/30 bg-rose-500/10 text-rose-400">
                        {id}
                      </button>
                    ))}
                  </div>
                </div>
                </>}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button onClick={closeDraft} className={`px-4 py-2 rounded-xl text-sm font-bold border ${isDark ? "border-white/10 text-gray-300 hover:bg-white/5" : "border-gray-200 text-gray-700 hover:bg-gray-50"}`}>
                إلغاء
              </button>
              <button onClick={saveDraft} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0B3D2E] text-white text-sm font-bold hover:bg-[#0a3328]">
                <FloppyDisk size={16} />
                {/* It has POSTed/PATCHed to the server since the coupons API
                    landed; the label «حفظ محلي» outlived the behaviour. */}
                حفظ
              </button>
            </div>
          </motion.div>
        )}

        <div className={`${card} overflow-hidden`}>
          <div className={`grid grid-cols-12 text-xs font-bold px-5 py-3 border-b ${isDark ? "border-white/10 text-gray-500 bg-[#0c0f12]" : "border-gray-100 text-gray-400 bg-gray-50"}`}>
            <span className="col-span-2">الكود</span>
            <span className="col-span-2">التأثير</span>
            <span className="col-span-2">الاستخدام</span>
            <span className="col-span-2">الصلاحية</span>
            <span className="col-span-2">الأدوار</span>
            <span className="col-span-1">الحالة</span>
            <span className="col-span-1"></span>
          </div>
          <div className={`divide-y ${isDark ? "divide-white/10" : "divide-gray-100"}`}>
            {state === "loading" && (
              <div className={`px-5 py-12 text-center text-sm ${muted}`}>جارٍ تحميل الكوبونات…</div>
            )}

            {state === "unreadable" && (
              <div className="px-5 py-12 text-center">
                <Warning size={24} weight="fill" className="mx-auto mb-2 text-amber-500" />
                <p className={`text-sm font-bold ${isDark ? "text-white" : "text-gray-900"}`}>تعذّرت قراءة الكوبونات</p>
                <p className={`text-xs mt-1 ${muted}`}>
                  هذه ليست قائمة فارغة — لم نتمكن من القراءة. قد تكون هناك كوبونات فعّالة لا تظهر هنا، فلا تُنشئ كوبوناً جديداً بناءً على هذه الشاشة.
                </p>
                <button type="button" onClick={() => { void loadCoupons(); }}
                  className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 text-white font-bold text-xs hover:bg-amber-600 transition">
                  <ArrowClockwise size={12} weight="bold" /> إعادة المحاولة
                </button>
              </div>
            )}

            {state === "empty" && (
              <div className={`px-5 py-12 text-center text-sm ${muted}`}>لا توجد كوبونات محفوظة بعد.</div>
            )}

            {state === "ready" && coupons.map((coupon, index) => (
              <motion.div key={coupon.code} onClick={() => openCouponPanel(coupon)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: index * 0.04 }} className={`grid grid-cols-12 items-center gap-2 px-5 py-4 cursor-pointer transition ${isDark ? "hover:bg-white/[0.04]" : "hover:bg-gray-50"}`}>
                <span className={`col-span-2 font-mono text-sm font-black ${isDark ? "text-[#C8A762]" : "text-amber-600"}`}>{coupon.code}</span>
                
                <span className={`col-span-2 text-sm font-bold ${isDark ? "text-white" : "text-gray-900"}`}>
                  {coupon.couponType === "points" ? `+${coupon.pointsGranted} نقطة` :
                   coupon.couponType === "library_days" ? `+${coupon.libraryDays ?? 0} يوماً مكتبة` :
                   coupon.couponType === "bundle" ? `+${coupon.libraryDays ?? 0} يوماً + ${coupon.pointsGranted} نقطة` :
                   coupon.couponType === "free_plan" ? "ترقية باقة" :
                   `${coupon.value}${coupon.discountType === "percentage" ? "%" : " ر.س"}`}
                </span>

                {/* `max_uses` is nullable and maps to 0 here, which means "no
                    cap" — not "a cap of zero". Read the other way, this column
                    printed «٥/٠» in red with a full bar over a coupon that is
                    working perfectly, i.e. it reported a live coupon as
                    exhausted. Now an uncapped coupon says so and draws no bar,
                    because a progress bar with no denominator has nothing to
                    show. */}
                <div className="col-span-2">
                  {coupon.usageLimit > 0 ? (
                    <>
                      <span className={`text-xs font-bold ${coupon.usedCount >= coupon.usageLimit ? "text-rose-500" : isDark ? "text-gray-300" : "text-gray-700"}`}>{coupon.usedCount}</span>
                      <span className={`text-xs ${muted}`}>/{coupon.usageLimit}</span>
                      <div className={`h-1 rounded-full mt-1 ${isDark ? "bg-gray-800" : "bg-gray-200"} w-20`}>
                        <div className="h-full rounded-full bg-amber-500" style={{ width: `${Math.min((coupon.usedCount / coupon.usageLimit) * 100, 100)}%` }} />
                      </div>
                    </>
                  ) : (
                    <>
                      <span className={`text-xs font-bold ${isDark ? "text-gray-300" : "text-gray-700"}`}>{coupon.usedCount}</span>
                      <span className={`text-xs ${muted}`}> — بلا حد</span>
                    </>
                  )}
                </div>
                <div className={`col-span-2 flex items-center gap-1 text-xs ${muted}`}>
                  <CalendarBlank size={12} />
                  {coupon.expiresAt}
                </div>
                <div className="col-span-2 flex flex-wrap gap-1">
                  {coupon.eligibleRoles.length === 0 && (
                    <span className={`text-[10px] px-2 py-0.5 rounded-full ${isDark ? "bg-white/5 text-gray-300" : "bg-gray-100 text-gray-600"}`}>الجميع</span>
                  )}
                  {coupon.eligibleRoles.slice(0, 2).map((role) => (
                    <span key={role} className={`text-[10px] px-2 py-0.5 rounded-full ${isDark ? "bg-white/5 text-gray-300" : "bg-gray-100 text-gray-600"}`}>{ROLE_LABEL[role]}</span>
                  ))}
                  {coupon.eligibleRoles.length > 2 && <span className={`text-[10px] ${muted}`}>+{coupon.eligibleRoles.length - 2}</span>}
                </div>
                <div className="col-span-1">
                  <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-full ${coupon.status === "active" ? "bg-emerald-500/10 text-emerald-500" : coupon.status === "disabled" ? "bg-rose-500/10 text-rose-500" : "bg-amber-500/10 text-amber-500"}`}>
                    {coupon.status === "active" ? <Check size={8} weight="bold" /> : <X size={8} weight="bold" />}
                    {STATUS_LABEL[coupon.status]}
                  </span>
                </div>
                <div className="col-span-1 flex justify-end gap-1">
                  <button title="تعديل" onClick={(e) => { e.stopPropagation(); openEditCoupon(coupon); }} className={`p-2 rounded-lg ${isDark ? "bg-white/5 text-gray-300 hover:bg-white/10" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}>
                    <PencilSimple size={14} />
                  </button>
                  <button title="تعطيل/تفعيل" onClick={(e) => { e.stopPropagation(); toggleDisabled(coupon.code); }} className={`p-2 rounded-lg ${isDark ? "bg-white/5 text-gray-300 hover:bg-white/10" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`}>
                    <Prohibit size={14} />
                  </button>
                </div>
                {(scopeOf(coupon) === "exclusions" || scopeOf(coupon) === "none") && (
                  <div className={`col-span-12 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-bold leading-6 ${isDark ? "text-amber-400" : "text-amber-700"}`}>
                    <span className="inline-flex items-center gap-1.5">
                      <Warning size={14} weight="fill" className="shrink-0" />
                      {scopeOf(coupon) === "none" ? NO_PRODUCTS_AR : OLD_RULE_AR}
                    </span>
                    <button type="button" className="underline" onClick={(e) => { e.stopPropagation(); openProductChoice(coupon); }}>
                      اختيار المنتجات
                    </button>
                  </div>
                )}
              </motion.div>
            ))}
          </div>
        </div>
      </div>

      <AnimatePresence>
        {selectedCoupon && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={closeCouponPanel} className="fixed inset-0 bg-black/40 backdrop-blur-sm z-40" />
            <motion.div initial={{ x: "100%" }} animate={{ x: 0 }} exit={{ x: "100%" }} transition={{ type: "spring", damping: 25, stiffness: 200 }} className={`fixed top-0 right-0 bottom-0 w-full max-w-md shadow-2xl z-50 flex flex-col ${isDark ? "bg-[#0d1117] border-l border-white/10" : "bg-white border-l border-gray-200"}`}>
              <div className={`p-5 flex items-center justify-between border-b ${isDark ? "border-white/10" : "border-gray-100"}`}>
                <h2 className={`text-lg font-black font-mono ${isDark ? "text-white" : "text-gray-900"}`}>{selectedCoupon.code}</h2>
                <button onClick={closeCouponPanel} className={`p-2 rounded-full ${isDark ? "hover:bg-white/10 text-gray-400" : "hover:bg-gray-100 text-gray-600"}`}>
                  <X size={20} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-6">
                <div>
                  <h3 className={`text-sm font-bold mb-3 ${isDark ? "text-white" : "text-gray-900"}`}>بيانات الإنشاء والتتبع</h3>
                  <div className={`p-4 rounded-xl space-y-3 text-sm ${isDark ? "bg-white/5" : "bg-gray-50"}`}>
                    <div className="flex justify-between items-center">
                      <span className={muted}>تاريخ الإنشاء</span>
                      <span className={`font-mono font-bold ${isDark ? "text-gray-300" : "text-gray-700"}`}>{selectedCoupon.createdAt || "—"}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className={muted}>بواسطة الأدمن</span>
                      <span className={`flex items-center gap-1 font-bold ${isDark ? "text-gray-300" : "text-gray-700"}`}>
                        <User size={14} />
                        {selectedCoupon.createdByAdmin || "—"}
                      </span>
                    </div>
                    {/* S6-T13: the «الجهاز المستخدم» row is gone — no device is ever recorded for a coupon. */}
                    <div className="flex justify-between items-start gap-3">
                      <span className={`shrink-0 ${muted}`}>الغرض</span>
                      <span className={`text-left font-bold leading-6 ${isDark ? "text-gray-300" : "text-gray-700"}`}>{selectedCoupon.purpose || "— (كود قديم بلا غرض مسجّل)"}</span>
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-3">
                    {/* S6-T13: read from coupon_usage (GET …/[id]/usage) when the panel opens.
                        The dead CSV button is gone. */}
                    <h3 className={`text-sm font-bold ${isDark ? "text-white" : "text-gray-900"}`}>سجل الاستخدام</h3>
                    <span className={`text-[11px] ${muted}`}>الطلبات المدفوعة فقط</span>
                  </div>

                  {usage.state === "loading" && (
                    <div className={`p-8 text-center text-sm rounded-xl border border-dashed ${isDark ? "border-white/10 text-gray-500" : "border-gray-200 text-gray-400"}`}>
                      جارٍ قراءة السجل…
                    </div>
                  )}
                  {usage.state === "error" && (
                    <div className={`p-6 text-center rounded-xl border border-dashed ${isDark ? "border-white/10" : "border-gray-200"}`}>
                      <Warning size={24} weight="fill" className="mx-auto mb-2 text-amber-500" />
                      <p className={`text-sm font-bold ${isDark ? "text-white" : "text-gray-900"}`}>تعذّرت قراءة السجل</p>
                      <p className={`text-xs mt-1 ${muted}`}>هذا ليس سجلاً فارغاً — لم نتمكن من القراءة.</p>
                      <button type="button" onClick={() => { void loadUsage(selectedCoupon); }}
                        className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-500 text-white font-bold text-xs hover:bg-amber-600 transition">
                        <ArrowClockwise size={12} weight="bold" /> إعادة المحاولة
                      </button>
                    </div>
                  )}
                  {usage.state === "ready" && usage.rows.length === 0 && (
                    <div className={`p-8 text-center rounded-xl border border-dashed ${isDark ? "border-white/10 text-gray-500" : "border-gray-200 text-gray-400"}`}>
                      <FileText size={32} weight="duotone" className="mx-auto mb-2 opacity-50" />
                      <p className="text-sm">لم يُسجَّل استخدام بعد</p>
                    </div>
                  )}
                  {usage.state === "ready" && usage.rows.length > 0 && (
                    <div className="space-y-3">
                      {usage.rows.length >= COUPON_USAGE_LIMIT && (
                        <p className={`text-[11px] ${muted}`}>تُعرض أحدث {COUPON_USAGE_LIMIT} استخدام فقط.</p>
                      )}
                      {usage.rows.map((log, idx) => (
                        <div key={`${log.orderId ?? "none"}-${idx}`} className={`p-4 rounded-xl border ${isDark ? "border-white/10 bg-white/[0.02]" : "border-gray-100 bg-white"}`}>
                          <div className="flex justify-between items-start mb-2">
                            <div>
                              <p className={`text-sm font-bold ${isDark ? "text-white" : "text-gray-900"}`}>{log.usedBy}</p>
                              <p className={`text-[11px] ${muted}`}>{log.usedByLabel ?? (Object.hasOwn(ROLE_LABEL, log.usedByRole) ? ROLE_LABEL[log.usedByRole as AdminEligibleRole] : log.usedByRole)}</p>
                            </div>
                            <span className={`text-xs font-mono font-bold ${isDark ? "text-emerald-400" : "text-emerald-600"}`}>-{log.discountApplied.toLocaleString("ar-SA")} ر.س</span>
                          </div>
                          <div className={`flex items-center justify-between text-[11px] ${muted} mt-3 pt-3 border-t ${isDark ? "border-white/10" : "border-gray-50"}`}>
                            <span className="font-mono" dir="ltr">{log.orderId ?? "—"}</span>
                            <span>{couponUsageDateAr(log.createdAt)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="space-y-1">
      <span className="text-xs font-bold text-gray-500">{label}</span>
      {children}
    </label>
  );
}

/**
 * A number box of the coupon form (owner, 26 Nov: «يُكتب مبلغ كبير»). The
 * form opens with ready values (10, 100, 25, 100). With a plain controlled
 * number input, typing after a click APPENDED to them (10 → 1050) and an
 * emptied box jumped back to 0. Here a click selects the whole number, so
 * typing replaces it; an empty box stays empty while typing (stored as 0,
 * which every field refuses on save via min=1); the mouse wheel does not
 * change the number. type="number" stays, so Arabic digits still convert.
 */
function NumberBox({ value, onValue, min, max, required, isDark }: {
  value: number | undefined;
  onValue: (n: number) => void;
  min?: number;
  max?: number;
  required?: boolean;
  isDark: boolean;
}) {
  return (
    <input
      type="number"
      inputMode="decimal"
      value={value && Number.isFinite(value) ? value : ""}
      min={min}
      max={max}
      required={required}
      onFocus={(event) => event.currentTarget.select()}
      onWheel={(event) => event.currentTarget.blur()}
      onChange={(event) => {
        const n = Number(event.target.value);
        onValue(event.target.value === "" || !Number.isFinite(n) ? 0 : n);
      }}
      className={inputClass(isDark)}
    />
  );
}

function inputClass(isDark: boolean) {
  return `w-full rounded-xl border px-3 py-2 text-sm outline-none ${
    isDark ? "bg-[#0d1117] border-white/10 text-white" : "bg-white border-gray-200 text-gray-900"
  }`;
}
