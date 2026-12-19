"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useRouter } from "next/navigation";
import {
  Users, MagnifyingGlass, Check, X, Warning, Question,
  Clock, CheckCircle, Pencil, Trash, Crown, User, ArrowCounterClockwise,
  Buildings, Gavel, Robot, ArrowsDownUp, CaretDown,
  SealCheck, LockSimple, DotsThree, Eye, SpinnerGap, ShieldCheck,
  Scales, Storefront, Bank, Handshake, Stamp, Prohibit
} from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { countPhraseAr, countTileAr, toArabicDigits, type ArabicCountForms } from "@/lib/services/arabicCount";

/** «مستخدم» — shot 07 printed «10 مستخدم», the singular for a count of ten. */
const USERS_COUNT: ArabicCountForms = {
  zero: "لا مستخدمين",
  one: "مستخدم واحد",
  two: "مستخدمان",
  few: "مستخدمين",
  many: "مستخدماً",
};
import { DB_USER_TYPES, isDbUserType, type DbUserType } from "@/lib/auth/userTypes";
import { useUser } from "@/hooks/useUser";
import { NO_EMAIL_LABEL_AR, realEmailOrNull } from "@/lib/auth/noEmail";
import type { StaffRole, StaffWho } from "@/lib/auth/staffRoles";
import { staffMaySee } from "@/lib/auth/adminNavAccess";
import { apiErrorText } from "@/lib/services/apiErrorText";
import {
  ADMIN_FREEZE_ACTION_AR,
  ADMIN_FREEZE_KEEPS_IDS_AR,
  ADMIN_PURGE_ACTION_AR,
  ADMIN_PURGE_CONFIRM_AR,
  ADMIN_PURGE_FREES_IDS_AR,
} from "@/lib/auth/accountFreeze";
import { adminToast } from "@/components/admin/adminToast";
import { ADMIN_BAN_ACTION_AR } from "@/lib/auth/accountBan";
import SuspendAccountDialog from "./SuspendAccountDialog";
import DeleteAndBanDialog from "./DeleteAndBanDialog";
import ReasonDialog from "@/components/admin/ReasonDialog";
import AccountBansPanel from "./AccountBansPanel";
import { AccountFactsPanel } from "@/components/admin/AccountFactsPanel";
import type { AccountFacts } from "@/lib/admin/accountFacts";
import {
  ACCOUNT_KIND_SHORT_LABEL_AR,
  accountKindKey,
  accountTypeLabelAr,
  baseAccountTypeLabelAr,
} from "@/lib/admin/accountTypeConvert";
import {
  NO_PLAN,
  PLAN_TIERS,
  chipParams,
  listStatusOf,
  planKeyOf,
  type ChipValue,
  type LawyerKindFilter,
  type ListStatus,
  type PlanKey,
  type PlanTier,
} from "@/lib/admin/userListFilters";

// ─── Types & Data ─────────────────────────────────────────────────────────────

/**
 * The four list statuses and the plan keys come from
 * src/lib/admin/userListFilters.ts — the module the route filters with
 * (l24, owner item ١٤): the server narrows on exactly the value a badge shows.
 *
 * `subscriptions.tier` can hold five values (the CHECK constraint of
 * 20260603_phase1_003 — free, ai, pro, corp, max; no «enterprise»), and an
 * account with no subscriptions row at all is its own bucket, «بدون اشتراك»,
 * never folded into «المجانية». Labels are the plans' own `name_ar`.
 */
type UserStatus = ListStatus;
type PlanFilter = "all" | PlanKey;

interface PlatformUser {
  id: string;
  display_name: string;
  display_name_en: string;
  email: string;
  phone: string | null;
  user_type: string;
  /**
   * l24 (owner item ١٤): lawyer_profiles.practice_kind / provider_profiles.sub_role.
   * `account_kind` is absent when it was not read (the badge then makes no
   * claim), null when the account has no sector row («غير مصنّف»).
   */
  practice_kind?: string | null;
  provider_type?: string | null;
  account_kind?: string | null;
  account_type_label?: string;
  avatar_url: string | null;
  verified_at: string | null;
  created_at: string;
  subscription: {
    id: string;
    tier: string;
    plan_id: string;
    status: string;
    billing_cycle: string;
    current_period_end: string | null;
  } | null;
  /** null when the balance read failed — shown as «—». */
  credit_balance: number | null;
  /**
   * TODO 3.5: banned now (GoTrue), from the API's admin_suspended_user_ids read.
   * null when that could not be known (20261124_60 not run, a failed read).
   */
  suspended?: boolean | null;
  /** Owner س٢١٥: an appeal against the suspension is waiting. */
  appeal_pending?: boolean;
  /** LIVE-29-01 (batch l20): admin_account_facts (20261215_71); null when unknown. */
  facts?: AccountFacts | null;
}

interface UsersApiResponse {
  data: PlatformUser[];
  total: number;
  page: number;
  limit: number;
  /**
   * How many profiles carry each `user_type`, narrowed by the search box alone.
   *
   * Optional because the route only computes it when asked with
   * `include_counts=1` (this page asks; the entitlements screen, the other
   * caller of that route, does not). Absent is not zero — see `roleCounts`.
   */
  counts?: Partial<Record<DbUserType, number>>;
  /** l24: the lawyer chips — practice kind, or no lawyer_profiles row. */
  lawyer_kind_counts?: Record<LawyerKindFilter, number>;
  /** l24: the KPI tiles over the whole matching set (absent before 20261224_50). */
  status_counts?: Record<ListStatus, number>;
}

function formatArabicDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("ar-SA", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });
  } catch {
    return iso;
  }
}

/** The row's plan bucket — the same function the server's filter mirrors. */
function planKeyOfUser(user: PlatformUser): PlanKey | null {
  return planKeyOf(user.subscription);
}

/** The row's status — the same function the server's filter mirrors. */
function statusOf(user: PlatformUser): UserStatus {
  return listStatusOf(user.subscription, user.verified_at, user.suspended);
}

type RoleCfg = { label: string; color: string; bg: string; icon: React.ElementType };

/**
 * Badge, colour and icon for every `profiles.user_type`.
 *
 * Typed as a total `Record<DbUserType, RoleCfg>` — the whole point of the type.
 * What stood here was a four-key map over a hand-written
 * `"lawyer" | "firm" | "judge" | "admin"`, and it was wrong in both directions
 * at once:
 *
 *   - Six real account types had no entry. Because the `mapRole` that fed it
 *     ended in `?? "lawyer"`, a `corporate`, `individual`, `micro`, `provider`,
 *     `government` or `ngo` account did not render as unlabelled — it rendered
 *     as «محامي» with a gavel in a blue tile. Silently mislabelled, which is
 *     worse than blank, and it is why this was reported as a bug rather than
 *     as a gap.
 *
 *   - `judge` was not an account type at all. It is a `government_profiles.role`
 *     (supabase/migrations/20260603_phase1_002_entities.sql:408) and is absent
 *     from the `profiles.user_type` CHECK constraint, so no profile can carry
 *     it and its filter chip could only ever return an empty list.
 *
 * Keying off `DbUserType` closes both: a tenth value added to `DB_USER_TYPES`
 * is a compile error here, and a value that is not one of the nine cannot be
 * written in. `userTypes.test.ts` already pins that list against the CHECK
 * constraint, so the badge vocabulary now inherits that guarantee.
 *
 * The labels come from src/lib/admin/accountTypeConvert.ts — the ONE
 * vocabulary of the admin console (l24, owner item ١٤), also used by the
 * account page one click away, so a badge here and the header there can
 * never disagree. `lawyer` reads «محامٍ أو مستشار قانوني» only when the
 * practice kind was not read; a row normally shows «محامٍ مرخّص» /
 * «مستشار قانوني» / «محامٍ/مستشار (غير مصنّف)» (LAWYER_KIND_CFG below).
 */
const ROLE_CFG: Record<DbUserType, RoleCfg> = {
  individual: { label: baseAccountTypeLabelAr("individual"), color: "text-sky-500",    bg: "bg-sky-500/10",    icon: User },
  lawyer:     { label: baseAccountTypeLabelAr("lawyer"),     color: "text-blue-500",   bg: "bg-blue-500/10",   icon: Gavel },
  firm:       { label: baseAccountTypeLabelAr("firm"),       color: "text-violet-500", bg: "bg-violet-500/10", icon: Scales },
  corporate:  { label: baseAccountTypeLabelAr("corporate"),  color: "text-indigo-500", bg: "bg-indigo-500/10", icon: Buildings },
  micro:      { label: baseAccountTypeLabelAr("micro"),      color: "text-orange-500", bg: "bg-orange-500/10", icon: Storefront },
  provider:   { label: baseAccountTypeLabelAr("provider"),   color: "text-teal-500",   bg: "bg-teal-500/10",   icon: Stamp },
  government: { label: baseAccountTypeLabelAr("government"), color: "text-amber-500",  bg: "bg-amber-500/10",  icon: Bank },
  ngo:        { label: baseAccountTypeLabelAr("ngo"),        color: "text-pink-500",   bg: "bg-pink-500/10",   icon: Handshake },
  admin:      { label: baseAccountTypeLabelAr("admin"),      color: "text-red-500",    bg: "bg-red-500/10",    icon: Crown },
};

/**
 * Owner item ١٤ (2 Dec): a legal consultant is not «محامي». Each practice kind
 * has its own badge colour, and a lawyer with no lawyer_profiles row is a
 * visible warning instead of a silent «محامي».
 */
const LAWYER_KIND_CFG: Record<"advocate" | "consultant" | "lawyer_unclassified", RoleCfg> = {
  advocate:            { label: ACCOUNT_KIND_SHORT_LABEL_AR.advocate,            color: "text-blue-500",  bg: "bg-blue-500/10",  icon: Gavel },
  consultant:          { label: ACCOUNT_KIND_SHORT_LABEL_AR.consultant,          color: "text-cyan-500",  bg: "bg-cyan-500/10",  icon: Scales },
  lawyer_unclassified: { label: ACCOUNT_KIND_SHORT_LABEL_AR.lawyer_unclassified, color: "text-amber-500", bg: "bg-amber-500/10", icon: Warning },
};

/**
 * What a row renders when `user_type` is none of the nine.
 *
 * The CHECK constraint says this cannot happen, and that is exactly why it gets
 * an honest badge instead of a guess: if it ever does happen — a constraint
 * dropped in a migration, a row written by a service-role script that bypasses
 * it — the admin looking at the row is the only person who can act on it, and
 * they can only act if the screen says so. The previous `?? "lawyer"` chose the
 * opposite and made such a row indistinguishable from a real lawyer.
 *
 * Zinc rather than a gray-* token on purpose: globals.css redefines
 * gray-50/100/200 as dark SURFACES, so `text-gray-100` on a badge is invisible
 * in dark mode. `text-zinc-400` reads in both themes.
 */
const UNKNOWN_ROLE_CFG: RoleCfg = {
  label: "نوع غير معروف",
  color: "text-zinc-400",
  bg: "bg-zinc-500/10",
  icon: Question,
};

/**
 * The badge for a row, never `undefined`, never a guess: the practice kind for
 * a lawyer, the sub-type for a provider (accountTypeConvert.ts), the type for
 * everyone else.
 */
function roleCfgFor(user: PlatformUser): RoleCfg {
  const key = accountKindKey(user.user_type, user.account_kind);
  if (key === "advocate" || key === "consultant" || key === "lawyer_unclassified") return LAWYER_KIND_CFG[key];
  const base = isDbUserType(user.user_type) ? ROLE_CFG[user.user_type] : UNKNOWN_ROLE_CFG;
  return { ...base, label: accountTypeLabelAr(user.user_type, user.account_kind) };
}

const STATUS_CFG: Record<UserStatus, { label: string; color: string; bg: string }> = {
  active:    { label: "نشط",          color: "text-emerald-500", bg: "bg-emerald-500/10 border-emerald-500/20" },
  suspended: { label: "موقوف",        color: "text-red-500",     bg: "bg-red-500/10 border-red-500/20" },
  pending:   { label: "بانتظار التحقق", color: "text-amber-500", bg: "bg-amber-500/10 border-amber-500/20" },
  trial:     { label: "تجربة مجانية", color: "text-blue-500",   bg: "bg-blue-500/10 border-blue-500/20" },
};

/**
 * Badge label, colour and pill background per real tier — `name_ar` from the
 * plan seed. Owner item ٧٢: this badge used to be plain coloured text while
 * the role and status badges beside it were rounded pills — the exact field
 * this screen cannot filter on (until the plan control above) was the one
 * that looked least like a control. `bg` closes that gap.
 */
const PLAN_CFG: Record<PlanTier, { label: string; color: string; bg: string }> = {
  free: { label: "المجانية",    color: "text-slate-400",  bg: "bg-slate-400/10" },
  ai:   { label: "الذكية",      color: "text-sky-500",    bg: "bg-sky-500/10" },
  pro:  { label: "الاحترافية",  color: "text-blue-500",   bg: "bg-blue-500/10" },
  corp: { label: "المؤسسية",    color: "text-indigo-500", bg: "bg-indigo-500/10" },
  max:  { label: "الحد الأقصى", color: "text-violet-500", bg: "bg-violet-500/10" },
};

/** Every value the plan control can hold, in the order it lists them. */
const PLAN_FILTERS: { value: PlanFilter; label: string }[] = [
  { value: "all", label: "الخطة: الكل" },
  ...PLAN_TIERS.map((t) => ({ value: t as PlanFilter, label: PLAN_CFG[t].label })),
  { value: NO_PLAN, label: "بدون اشتراك" },
];

/**
 * The plan badge on a row. Never a default, for the reason spelled out on
 * `UNKNOWN_ROLE_CFG` above: a bucket an account was silently swept into reads
 * exactly like a bucket it was put in, and only the admin looking at the row
 * can act on the difference. Zinc, not a gray-* token — globals.css redefines
 * gray-50/100/200 as dark SURFACES.
 */
function planBadgeFor(user: PlatformUser): { label: string; color: string; bg: string; title?: string } {
  const key = planKeyOfUser(user);
  if (key === NO_PLAN) {
    return { label: "بدون اشتراك", color: "text-zinc-400", bg: "bg-zinc-500/10", title: "لا يوجد سجل اشتراك لهذا الحساب" };
  }
  if (key === null) {
    return {
      label: "خطة غير معروفة",
      color: "text-zinc-400",
      bg: "bg-zinc-500/10",
      title: `قيمة tier غير معروفة: ${String(user.subscription?.tier)}`,
    };
  }
  return PLAN_CFG[key];
}

/**
 * The lawyer chips (owner item ١٤). A chip's value (`ChipValue`) and the
 * role / kind params it sends (`chipParams`) live in userListFilters.ts, beside
 * the parser that must accept them (l26).
 */
const LAWYER_CHIPS: readonly LawyerKindFilter[] = ["advocate", "consultant", "unclassified"];

// ─── User Row ─────────────────────────────────────────────────────────────────

function UserRow({
  user,
  isDark,
  card,
  onUpdate,
  onBanAnswered,
  selected,
  onToggleSelect,
  staffRole,
  staffAccess,
}: {
  user: PlatformUser;
  isDark: boolean;
  card: string;
  onUpdate: () => void;
  /** Release 29 E5: a «حذف نهائي + حظر دائم» was answered — the list of bans may have changed. */
  onBanAnswered: () => void;
  /** Owner item ٦٦ — checked state for the bulk-verify selector. */
  selected: boolean;
  onToggleSelect: (id: string) => void;
  /**
   * Owner ٢١٠: the viewing admin's staff role, read once by the page. The
   * delete affordance is shown only to a role that may delete (null — not
   * readable yet — shows it; the server refuses a role that may not).
   */
  staffRole: StaffRole | null;
  staffAccess: StaffWho;
}) {
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [actionLoading, setActionLoading] = useState(false);
  // F-09 (audit 2026-12-10): each control only for a role its route accepts —
  // verifying needs verifications.decide, suspending users.suspend, a plan
  // change subscriptions.write (PATCH /api/v1/admin/users/[id] and the
  // subscription routes check the same actions).
  const canVerify = staffMaySee(staffAccess, "verifications.decide");
  const canSuspend = staffMaySee(staffAccess, "users.suspend");
  const canChangePlan = staffMaySee(staffAccess, "subscriptions.write");

  const uStatus = statusOf(user);
  const role    = roleCfgFor(user);
  const status  = STATUS_CFG[uStatus];
  const plan    = planBadgeFor(user);
  const RoleIcon = role.icon;
  const roleKnown = isDbUserType(user.user_type);

  // Owner v10 (19 Dec 2026): verifying by hand and lifting a suspension need a written reason.
  const [reasonFor, setReasonFor] = useState<"verify" | "lift" | null>(null);
  const handleVerify = () => setReasonFor("verify");
  const sendWithReason = async (reason: string) => {
    const lift = reasonFor === "lift";
    const res = await fetch(`/api/v1/admin/users/${user.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(lift ? { status: "active", reason } : { verified: true, reason }),
    });
    // The API's own reason on a refusal («هذا الإجراء لقيادة المنصة فقط»…).
    if (!res.ok) throw new Error(apiErrorText(res.status, await res.json().catch(() => null), lift ? "فشل رفع الإيقاف" : "فشل التحقق من المستخدم"));
    setReasonFor(null);
    onUpdate();
  };

  // Owner س٢١٥: the suspension form (template or custom end + reason).
  const [suspendOpen, setSuspendOpen] = useState(false);
  const handleSuspend = () => setSuspendOpen(true);
  // Release 29 E5 (owner v9, decision 5): «حذف نهائي + حظر دائم», its own dialog.
  const [banOpen, setBanOpen] = useState(false);

  // TODO 3.5: «رفع الإيقاف» lifts the GoTrue ban (PATCH status "active").
  const handleUnsuspend = () => setReasonFor("lift");

  // D6 (owner ٢٩٨): «حذف» freezes the account for 60 days by default; the
  // daily purge job deletes it after that. «حذف نهائي الآن» is a super-admin
  // action that needs the typed phrase. Before 20261026_70 runs the freeze
  // answers with the API's own reason, and the immediate delete still works.
  const deletionCall = async (mode: "freeze" | "cancel" | "purge", body?: unknown, fallback = "فشل الإجراء") => {
    setActionLoading(true);
    try {
      const res = await fetch(`/api/v1/admin/users/${user.id}?mode=${mode}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(apiErrorText(res.status, json, fallback));
      if (json && typeof json.message === "string") adminToast(json.message, "success");
      onUpdate();
    } catch (err) {
      adminToast(err instanceof Error ? err.message : "حدث خطأ");
    } finally {
      setActionLoading(false);
    }
  };

  const handleDelete = async () => {
    // Owner v3 (L-27 reversed, 20270107_40): the freeze keeps the e-mail, mobile and licence reserved.
    if (!confirm(`تجميد الحساب بقرار من الإدارة ثم حذفه نهائياً بعد ٦٠ يوماً؟ يُخفى ملفه العام فوراً، و${ADMIN_FREEZE_KEEPS_IDS_AR} لا يستطيع صاحبه رفع هذا التجميد بنفسه (يرى «تم تجميد الحساب بقرار من الإدارة — تواصل مع الدعم»)؛ تُرفعه الإدارة فقط بـ«استعادة حساب مجمّد» خلال المهلة. ملفات المكتب تنتقل لصاحبه والفواتير الضريبية تبقى. وصاحب مكتب أو شركة أو جهة فيها أعضاء آخرون يُجمَّد فقط: حذفه النهائي موقوف حتى نقل الملكية، ولا شاشة لنقل الملكية بعد.`)) return;
    await deletionCall("freeze", undefined, "فشل تجميد الحساب");
  };

  const handleRestore = async () => {
    if (!confirm("استعادة هذا الحساب المجمّد وإلغاء طلب حذفه؟")) return;
    await deletionCall("cancel", undefined, "فشل استعادة الحساب");
  };

  const handlePurgeNow = async () => {
    const typed = prompt(`⚠️ حذف نهائي فوري لا يمكن التراجع عنه. ملفات المكتب تنتقل لصاحبه والفواتير الضريبية تبقى، وكل ما سواها يُحذف، ${ADMIN_PURGE_FREES_IDS_AR} صاحب كيان فيه أعضاء آخرون لا يُحذف قبل نقل الملكية. إن تعذّر الحذف يبقى الحساب مجمّداً بقرار الإدارة ومعرّفاته محجوزة.
اكتب «${ADMIN_PURGE_CONFIRM_AR}» للتأكيد:`);
    if (typed === null) return;
    await deletionCall("purge", { confirm: typed }, "فشل حذف المستخدم");
  };

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}
      className={`${card} p-4 flex items-center gap-4 hover:border-royal/20 transition-all relative`}>
      {suspendOpen && (
        <SuspendAccountDialog
          userId={user.id}
          userLabel={user.display_name || user.email}
          onClose={() => setSuspendOpen(false)}
          onDone={() => { setSuspendOpen(false); onUpdate(); }}
        />
      )}
      {reasonFor && (
        <ReasonDialog
          title={reasonFor === "lift" ? "رفع الإيقاف" : "توثيق الحساب يدويًا"}
          userLabel={user.display_name || user.email}
          note={reasonFor === "lift"
            ? "سيتمكن من الدخول من جديد، وتُمدَّد اشتراكاته ومنحه المجمّدة بقدر مدة الإيقاف. يُحفظ السبب في سجل الإدارة مع اسمك."
            : "يُعلَّم الحساب موثّقًا بقرارك. يُحفظ السبب في سجل الإدارة مع اسمك."}
          confirmLabel={reasonFor === "lift" ? "ارفع الإيقاف" : "وثّق الحساب"}
          onClose={() => setReasonFor(null)}
          onSubmit={sendWithReason}
        />
      )}
      {banOpen && (
        <DeleteAndBanDialog
          userId={user.id}
          userLabel={user.display_name || user.email}
          onClose={() => setBanOpen(false)}
          onAnswered={onBanAnswered}
          onDone={() => { setBanOpen(false); onUpdate(); }}
        />
      )}

      {/* Owner item ٦٦ — bulk-verify selector. Only a pending row can be
          selected: the bulk button below fires the same PATCH the per-row
          «تحقق» button already sends, once per selected account, and there is
          nothing to batch on a row that already has no verification to do.
          A blank spacer keeps every other row's avatar aligned to the same
          column instead of shifting left by one checkbox width. */}
      {uStatus === "pending" && canVerify ? (
        <input type="checkbox" checked={selected} onChange={() => onToggleSelect(user.id)}
          aria-label="تحديد للتحقق الجماعي"
          className="w-4 h-4 flex-shrink-0 rounded border-slate-300 accent-emerald-500 cursor-pointer" />
      ) : (
        <span className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
      )}

      {/* Avatar — the account-type tile. `title` carries the raw stored value so
          an unknown type is not just flagged but identifiable. */}
      <div title={roleKnown ? role.label : `${role.label}: ${user.user_type}`}
        className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${role.bg}`}>
        <RoleIcon size={18} weight="duotone" className={role.color} />
      </div>

      {/* Info */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap mb-0.5">
          <p className={`text-[14px] font-bold truncate ${isDark ? "text-zinc-100" : "text-slate-800"}`}>{user.display_name || user.email}</p>
          {/* The account type in words. The tile above carried it as an icon
              alone, which was already a guess to read with four types and is
              unreadable with nine — a bank and a handshake at 18px do not tell
              a جهة حكومية from a جمعية. */}
          <span title={roleKnown ? undefined : user.user_type}
            className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${role.bg} ${role.color}`}>
            {role.label}
          </span>
          <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${status.bg} ${status.color}`}>
            {status.label}
          </span>
          <span title={plan.title} className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${plan.bg} ${plan.color}`}>{plan.label}</span>
          {user.appeal_pending === true && (
            <span title="قدّم صاحب الحساب اعتراضاً على الإيقاف — راجعه في صفحة الحساب"
              className="text-[9px] font-bold px-1.5 py-0.5 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-400">
              اعتراض بانتظار المراجعة
            </span>
          )}
        </div>
        {/* Owner answer ٢٣٥ §4 (27 Nov): name + e-mail + mobile for every member. */}
        <p className={`text-[11px] truncate ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
          {/* release 18: an e-mail-less account (no real address) reads the label */}
          <span>{realEmailOrNull(user.email) ?? NO_EMAIL_LABEL_AR}</span>
          <span className="mx-1.5">·</span>
          <span>الجوال: </span>
          <span dir="ltr" className="font-mono">{user.phone || "—"}</span>
        </p>
        {/* LIVE-29-01 (batch l20): confirmed mobile, created / last sign-in,
            the library subscription, and a warning on a shared number. */}
        <AccountFactsPanel phone={user.phone} facts={user.facts} />
        <div className={`flex items-center gap-3 mt-1 text-[10px] ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
          <span><Robot size={9} className="inline me-1" />{user.credit_balance == null ? "—" : toArabicDigits(user.credit_balance.toLocaleString())} طلب AI</span>
          <span>انضم: {formatArabicDate(user.created_at)}</span>
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2 flex-shrink-0">
        {actionLoading ? (
          <SpinnerGap size={14} className="animate-spin text-zinc-400" />
        ) : (
          <>
            {uStatus === "pending" && canVerify && (
              <button onClick={handleVerify}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/10 text-emerald-500 text-[11px] font-bold border border-emerald-500/20 hover:bg-emerald-500/20">
                <Check size={11} weight="bold" /> تحقق
              </button>
            )}
            {canSuspend && uStatus !== "suspended" && user.user_type !== "admin" && (
              <button onClick={handleSuspend}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-500/10 text-red-500 text-[11px] font-bold border border-red-500/20 hover:bg-red-500/20">
                <LockSimple size={11} /> إيقاف
              </button>
            )}
            {canSuspend && uStatus === "suspended" && (
              <button onClick={handleUnsuspend}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500/10 text-emerald-500 text-[11px] font-bold border border-emerald-500/20 hover:bg-emerald-500/20">
                <CheckCircle size={11} /> رفع الإيقاف
              </button>
            )}
          </>
        )}
        <div className="relative">
          <button onClick={() => setMenuOpen(!menuOpen)}
            className={`w-7 h-7 rounded-lg flex items-center justify-center border ${isDark ? "border-white/[0.06] text-zinc-500 hover:bg-zinc-800" : "border-slate-200 text-slate-400 hover:bg-slate-50"}`}>
            <DotsThree size={14} weight="bold" />
          </button>
          <AnimatePresence>
            {menuOpen && (
              <motion.div initial={{ opacity: 0, scale: 0.95, y: -4 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95 }}
                className={`absolute left-0 top-9 z-10 min-w-[140px] rounded-xl border shadow-xl overflow-hidden ${isDark ? "bg-zinc-800 border-white/[0.08]" : "bg-white border-slate-200"}`}>
                {[
                  { label: "عرض الملف", icon: Eye, onClick: () => router.push(`/dashboard/admin/users/${user.id}`) },
                  ...(canChangePlan
                    ? [{ label: "تعديل الخطة", icon: Crown, onClick: () => router.push(`/dashboard/admin/users/${user.id}?tab=subscription`) }]
                    : []),
                  // Owner ٢١٠: deleting a user is a super_admin action.
                  ...(staffMaySee(staffAccess, "users.delete")
                    ? [
                        // Owner L-27 labels (kept by v3, 12-11): what each does to the e-mail, mobile and licence.
                        { label: ADMIN_FREEZE_ACTION_AR, icon: Trash, danger: true, onClick: handleDelete },
                        { label: "استعادة حساب مجمّد", icon: ArrowCounterClockwise, onClick: handleRestore },
                        ...(staffRole === "super_admin" || staffRole === null
                          ? [{ label: ADMIN_PURGE_ACTION_AR, icon: Trash, danger: true, onClick: handlePurgeNow }]
                          : []),
                        // Release 29 E5: the delete that also bans — never on a team account.
                        ...(staffRole === "super_admin" && user.user_type !== "admin"
                          ? [{ label: ADMIN_BAN_ACTION_AR, icon: Prohibit, danger: true, onClick: () => setBanOpen(true) }]
                          : []),
                      ]
                    : []),
                ].map(item => {
                  const Icon = item.icon;
                  return (
                    <button key={item.label} onClick={() => { setMenuOpen(false); item.onClick(); }}
                      className={`flex items-center gap-2 w-full px-3 py-2.5 text-[12px] font-semibold transition-colors ${
                        item.danger
                          ? "text-red-500 hover:bg-red-500/10"
                          : isDark ? "text-zinc-300 hover:bg-zinc-700" : "text-slate-600 hover:bg-slate-50"
                      }`}>
                      <Icon size={12} /> {item.label}
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </motion.div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function AdminUsersPage() {
  const { isDark } = useTheme();
  // Owner ٢١٠: read once here and handed to every row (each useUser() call
  // makes its own reads).
  const { staffRole, staffAccess } = useUser();
  const [bansVersion, setBansVersion] = useState(0);
  // F-09: bulk verification is for a role that may decide verifications.
  const canVerify = staffMaySee(staffAccess, "verifications.decide");
  const [search, setSearch]         = useState("");
  const [roleFilter, setRoleFilter] = useState<ChipValue>("all");
  // «frozen» (owner L-27, kept by v3): an option of the same control; it sends frozen=1, not a status.
  const [statusFilter, setStatusFilter] = useState<UserStatus | "all" | "frozen">("all");
  const [planFilter, setPlanFilter] = useState<PlanFilter>("all");

  const [users, setUsers]           = useState<PlatformUser[]>([]);
  /**
   * Per-type totals for the chip bar, or `null` before the first response.
   *
   * `null` and `0` are kept apart on purpose: a chip shows no number until the
   * server has actually counted, rather than flashing «٠» for every type while
   * the first request is in flight and then correcting itself.
   */
  const [roleCounts, setRoleCounts] = useState<Partial<Record<DbUserType, number>> | null>(null);
  /** l24: advocate / consultant / no-row counts for the lawyer chips (null: not known). */
  const [kindCounts, setKindCounts] = useState<Record<LawyerKindFilter, number> | null>(null);
  /** l24: the KPI tiles over the whole matching set (null: not known — fall back to the loaded rows). */
  const [statusCounts, setStatusCounts] = useState<Record<ListStatus, number> | null>(null);
  const [total, setTotal]           = useState(0);
  const [page, setPage]             = useState(1);
  const [loading, setLoading]       = useState(true);
  const [error, setError]           = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  /**
   * Owner item ٦٦ — the verification queue's bulk action.
   *
   * `selected` holds the ids a checkbox has actually been ticked for
   * (UserRow only offers one on a pending row), so it can only ever contain
   * accounts the per-row «تحقق» button could also verify one at a time —
   * there is no separate bulk-verify endpoint, just this loop of the same
   * PATCH.
   */
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkLoading, setBulkLoading] = useState(false);
  /**
   * «تحديد الكل للتحقق الجماعي» pressed while another status was shown: the
   * status control re-fetches (server-side, l24), and the fresh pending list
   * is selected when it arrives instead of the selection being cleared.
   */
  const selectPendingOnLoad = useRef(false);
  /**
   * l26 (owner, 4 Dec): chips clicked quickly start overlapping requests, and
   * an older one answering last overwrote the newer list and tiles. Every
   * fetchUsers call takes the next number; only the latest may touch state.
   */
  const reqSeq = useRef(0);
  const LIMIT = 20;

  const card = isDark
    ? "rounded-2xl border border-white/[0.06] bg-zinc-900/60"
    : "rounded-2xl border border-slate-100 bg-white shadow-[0_2px_12px_-4px_rgba(0,0,0,0.06)]";

  const fetchUsers = useCallback(async (pageNum: number, append = false) => {
    const seq = ++reqSeq.current;
    if (append) setLoadingMore(true); else setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(pageNum));
      params.set("limit", String(LIMIT));
      if (search) params.set("search", search);
      // l24 (owner item ١٤): every filter narrows on the SERVER — kind
      // (practice kind / no lawyer_profiles row), status and plan (computed
      // fields of 20261224_50). Before l24 `status` / `tier` were applied to
      // the embedded subscriptions and narrowed nothing, so this page filtered
      // only the rows it had loaded.
      const chip = chipParams(roleFilter);
      if (chip.role) params.set("role", chip.role);
      if (chip.kind) params.set("kind", chip.kind);
      if (statusFilter === "frozen") params.set("frozen", "1");
      else if (statusFilter !== "all") params.set("status", statusFilter);
      if (planFilter !== "all") params.set("tier", planFilter);
      // Counts are for the chip bar, which is not paginated — asking for them
      // again on "load more" would be nine redundant COUNT(*)s for numbers that
      // have not moved.
      if (!append) params.set("include_counts", "1");

      const res = await fetch(`/api/v1/admin/users?${params.toString()}`);
      // The route's own Arabic reason (a 503 before 20261224_50 runs says the
      // plan / status filters need a database update).
      if (!res.ok) throw new Error(apiErrorText(res.status, await res.json().catch(() => null), `خطأ في تحميل البيانات (${res.status})`));
      const json: UsersApiResponse = await res.json();
      // A newer request owns the screen; this answer is for filters no longer shown.
      if (seq !== reqSeq.current) return;

      setUsers(prev => append ? [...prev, ...json.data] : json.data);
      // A non-append fetch replaces `users` outright (new search, new role
      // chip, or the refresh a bulk verify triggers) — any id still ticked in
      // `selected` from the PREVIOUS list may no longer be on screen, or may
      // no longer even be pending. Left uncleared, «تحقق جماعي» could verify
      // an account the admin can no longer see and never meant to touch.
      if (!append) {
        if (selectPendingOnLoad.current && statusFilter === "pending") {
          setSelected(new Set(json.data.filter(u => statusOf(u) === "pending").map(u => u.id)));
        } else {
          setSelected(new Set());
        }
        selectPendingOnLoad.current = false;
      }
      setTotal(json.total);
      if (!append) {
        setRoleCounts(json.counts ?? null);
        setKindCounts(json.lawyer_kind_counts ?? null);
        setStatusCounts(json.status_counts ?? null);
      }
      setPage(pageNum);
    } catch (err) {
      if (seq !== reqSeq.current) return;
      setError(err instanceof Error ? err.message : "حدث خطأ غير متوقع");
      // A failed load-more keeps the rows and counts it had: they are still
      // the current filters' and still valid.
      if (!append) {
        // A failed first-page load: the rows, tiles and total belonged to the
        // previous filters. Clear all of them so the header and the tiles
        // agree («لا مستخدمين», zero tiles), and the selection with the rows
        // so the bulk bar never offers accounts that are not listed.
        setUsers([]);
        setSelected(new Set());
        setStatusCounts(null);
        setTotal(0);
      }
    } finally {
      // A stale request must not stop the newer one's spinner.
      if (seq === reqSeq.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [search, roleFilter, statusFilter, planFilter]);

  // Fetch on filter/search change — reset to page 1
  useEffect(() => {
    const debounce = setTimeout(() => {
      fetchUsers(1);
    }, search ? 400 : 0);
    return () => clearTimeout(debounce);
  }, [fetchUsers]);

  const toggleSelect = useCallback((id: string) => {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  /**
   * Owner item ٦٦ — verify every selected account.
   *
   * No batch endpoint exists, so this is `Promise.allSettled` over the exact
   * PATCH the per-row «تحقق» button already sends, one call per selected id.
   * `allSettled` rather than `all`: one account failing to verify must not
   * abandon the rest mid-batch. The one reason written for the batch (owner
   * v10) is kept on every account of it.
   */
  const [bulkReasonOpen, setBulkReasonOpen] = useState(false);
  const handleBulkVerify = useCallback(async (reason: string) => {
    setBulkReasonOpen(false);
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    setBulkLoading(true);
    try {
      const results = await Promise.allSettled(
        ids.map(id =>
          fetch(`/api/v1/admin/users/${id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ verified: true, reason }),
          }).then(res => {
            if (!res.ok) throw new Error(id);
          }),
        ),
      );
      const failed = results.filter(r => r.status === "rejected").length;
      if (failed > 0) {
        adminToast(`تعذّر التحقق من ${toArabicDigits(failed)} من أصل ${toArabicDigits(ids.length)} حسابات محدَّدة`);
      }
      setSelected(new Set());
      fetchUsers(1);
    } finally {
      setBulkLoading(false);
    }
  }, [selected, fetchUsers]);

  /**
   * l24: «نشط» / «انتظار تحقق» / «موقوف» are the server's counts over the
   * whole matching set (search + account type + plan; not the status
   * control, so the tiles keep showing the breakdown). Only when the server
   * could not count them (20261224_50 not run, a failed count) do they fall
   * back to the loaded rows — and `scopeNotice` then says so.
   */
  const loadedCount = (st: UserStatus) => users.filter(u => statusOf(u) === st).length;
  const stats = {
    total:     total,
    active:    statusCounts ? statusCounts.active : loadedCount("active"),
    pending:   statusCounts ? statusCounts.pending : loadedCount("pending"),
    suspended: statusCounts ? statusCounts.suspended : loadedCount("suspended"),
  };

  /**
   * The number on the «الكل» chip: the sum of the nine per-type counts, and
   * deliberately NOT `total`.
   *
   * `total` is the count for the request that was actually made, so the moment
   * a type chip is selected it becomes that type's count — an «الكل» chip
   * wearing it would appear to say the platform had shrunk to the size of
   * whatever you just clicked. The per-type counts come back narrowed by the
   * search box, the plan and the status (l24 — the same predicates as the
   * list) and do not move when a type chip is selected, so their sum
   * stays put while an admin clicks between types. It is the whole matching
   * set: `profiles.user_type` is NOT NULL and CHECK-constrained to these nine,
   * so no row can be outside the sum.
   */
  const totalAcrossRoles = roleCounts
    ? Object.values(roleCounts).reduce<number>((sum, n) => sum + (n ?? 0), 0)
    : null;

  const hasMore = users.length < total;

  /**
   * Whether a number on this screen is computed from a partial list: only the
   * three status tiles, and only when the server did not count them
   * (`statusCounts` null) while rows are still unloaded. Every filter narrows
   * on the server since l24, so the list itself is never «the loaded rows».
   */
  const scopeNotice = hasMore && statusCounts === null;

  /** The account-type chips: «الكل», each type, and the lawyer split (owner item ١٤). */
  const chips: { value: ChipValue; label: string; n: number | null | undefined }[] = [
    { value: "all", label: "الكل", n: totalAcrossRoles },
    ...DB_USER_TYPES.flatMap((t): { value: ChipValue; label: string; n: number | null | undefined }[] =>
      t === "lawyer"
        ? LAWYER_CHIPS.filter((k) => k !== "unclassified" || roleFilter === "kind:unclassified" || (kindCounts?.unclassified ?? 0) > 0).map((k) => ({
            value: `kind:${k}` as ChipValue,
            label: k === "unclassified" ? ACCOUNT_KIND_SHORT_LABEL_AR.lawyer_unclassified : ACCOUNT_KIND_SHORT_LABEL_AR[k],
            n: kindCounts?.[k],
          }))
        : [{ value: t, label: ROLE_CFG[t].label, n: roleCounts?.[t] }],
    ),
  ];

  return (
    <div className="max-w-5xl mx-auto space-y-5" dir="rtl">

      {/* Header */}
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex items-center justify-between gap-4">
        <div>
          <h1 className={`text-2xl font-bold mb-1 ${isDark ? "text-white" : "text-slate-800"}`} style={{ fontFamily: "var(--font-brand)" }}>
            إدارة المستخدمين
          </h1>
          <p className={`text-sm ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
            {/* Was `{stats.total} مستخدم · …` — «10 مستخدم» in Western digits
                beside Arabic-Indic join dates on the same rows (shot 07).
                Arabic takes the plural at 10, and this console writes ٠-٩. */}
            {countPhraseAr(stats.total, USERS_COUNT)} · {countTileAr(stats.active)} نشط · {countTileAr(stats.pending)} بانتظار التحقق
          </p>
        </div>
        {/* F-06 (audit 2026-12-10): no account-creation button — accounts are
            created by signing up; no console route creates one. */}
      </motion.div>

      {/* KPI Strip */}
      <div className="grid grid-cols-4 gap-3">
        {[
          // «إجمالي» was the wrong word for this number and the screen said so
          // out loud: the «الكل» chip read 17 while this tile, labelled
          // «إجمالي», read 10 (shot 07). Both are correct — the chip is the sum
          // across roles, this is the count for the request that was actually
          // made — but only one of them can be called the total. This one is
          // the result set, so it is named that.
          { label: "إجمالي النتائج", value: stats.total,     color: "text-royal",       bg: "bg-royal/8",        icon: Users },
          { label: "نشط",          value: stats.active,    color: "text-emerald-500", bg: "bg-emerald-500/8",  icon: CheckCircle },
          { label: "انتظار تحقق", value: stats.pending,   color: "text-amber-500",   bg: "bg-amber-500/8",    icon: Clock },
          { label: "موقوف",        value: stats.suspended, color: "text-red-500",     bg: "bg-red-500/8",      icon: Warning },
        ].map((k, i) => {
          const Icon = k.icon;
          return (
            <motion.div key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
              className={`${card} p-4 flex items-center gap-3`}>
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${k.bg}`}>
                <Icon size={17} weight="duotone" className={k.color} />
              </div>
              <div>
                <p className={`text-[10px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>{k.label}</p>
                {/* Owner item ٦٨ — these four tiles were the last Western
                    digits on a page whose header and join dates already write
                    Arabic-Indic. */}
                <p className={`text-[18px] font-bold font-mono ${k.color}`}>{countTileAr(k.value)}</p>
              </div>
            </motion.div>
          );
        })}
      </div>

      {staffRole === "super_admin" && <AccountBansPanel isDark={isDark} card={card} version={bansVersion} />}

      {/* Filters — search + status + plan on one line, the account-type chips
          on their own. Ten chips share a row with the search box far worse than
          four did; giving them a line stops the status control being shoved off
          the edge on a narrow screen. */}
      <div className="space-y-2.5">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className={`flex items-center gap-2 flex-1 px-3 py-2.5 rounded-xl border ${isDark ? "border-white/[0.06] bg-zinc-900/60" : "border-slate-200 bg-white"}`}>
            <MagnifyingGlass size={15} className={isDark ? "text-zinc-500" : "text-slate-400"} />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="بحث بالاسم أو البريد أو الجوال..."
              className={`flex-1 bg-transparent text-sm outline-none ${isDark ? "text-zinc-200 placeholder:text-zinc-600" : "text-slate-700 placeholder:text-slate-400"}`} />
          </div>
          <select value={statusFilter} onChange={e => setStatusFilter(e.target.value as UserStatus | "all" | "frozen")}
            className={`px-3 py-2 rounded-xl border text-[11px] font-bold outline-none cursor-pointer ${isDark ? "bg-zinc-900 border-white/[0.06] text-zinc-400" : "bg-white border-slate-100 text-slate-500"}`}>
            <option value="all">الحالة: الكل</option>
            <option value="active">نشط</option>
            <option value="pending">انتظار تحقق</option>
            <option value="trial">تجربة</option>
            <option value="suspended">موقوف</option>
            <option value="frozen">المجمَّدون</option>
          </select>
          {/* Owner item ٣٤ — the plan filter. The screen had a `planFilter`
              state and shipped it to the server as `?tier=`; what it never had
              was a control, so the value was permanently "all" and no admin
              could answer «مين المشتركين في الاحترافية؟» from this list at all.
              The options are the five tiers the CHECK constraint allows plus
              «بدون اشتراك» — no «Enterprise», which the old badge map offered
              and no subscription row can hold. */}
          <select value={planFilter} onChange={e => setPlanFilter(e.target.value as PlanFilter)}
            className={`px-3 py-2 rounded-xl border text-[11px] font-bold outline-none cursor-pointer ${isDark ? "bg-zinc-900 border-white/[0.06] text-zinc-400" : "bg-white border-slate-100 text-slate-500"}`}>
            {PLAN_FILTERS.map(p => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </select>
        </div>

        {/* Account-type chips: one per `profiles.user_type`, plus «الكل» —
            and since l24 (owner item ١٤) the lawyer type is split into
            «محامٍ مرخّص» / «مستشار قانوني» (lawyer_profiles.practice_kind), plus
            «محامٍ/مستشار (غير مصنّف)» while any lawyer has no lawyer_profiles row.
            Driven off `DB_USER_TYPES` rather than a hand-written list, so a type
            added to the CHECK constraint appears here without anyone
            remembering to add it — the four-item list this replaced is what let
            six real types go unfilterable and a seventh, `judge`, exist here
            and nowhere else.

            Scrolls sideways below `sm` and wraps above it: nine chips plus
            «الكل» is two or three rows on a phone, which pushes the whole list
            below the fold. `flex-shrink-0` keeps each chip its natural width
            inside the scroller instead of being squeezed to an unreadable
            sliver. The container is inside the page's `dir="rtl"`, so the
            scroller starts at the right — «الكل» and «عميل فرد» are what a
            phone shows without scrolling. */}
        <div className="flex gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-x-visible sm:pb-0">
          {chips.map(f => {
            const active = roleFilter === f.value;
            // `undefined` / null until a response has carried counts, which is
            // why the badge is conditional rather than defaulting to 0.
            const n = f.n;
            return (
              <button key={f.value} onClick={() => setRoleFilter(f.value)}
                className={`flex-shrink-0 whitespace-nowrap flex items-center gap-1.5 px-3 py-2 rounded-xl border text-[11px] font-bold transition-all ${
                  active
                    ? "bg-royal text-white border-royal"
                    : isDark
                      ? "border-white/[0.06] text-zinc-400 hover:bg-zinc-800/60"
                      : "border-slate-100 text-slate-500 hover:bg-slate-50"
                }`}>
                {/* «الكل (N)», N the live count of accounts (owner ٢١٤); plain
                    «الكل» until the counts arrive. Its number is in the label,
                    so the badge below is for the type chips only. */}
                {f.value === "all" && n !== undefined && n !== null ? `الكل (${countTileAr(n)})` : f.label}
                {/* zinc-500 in dark, not the zinc-600 the row-meta line below
                    uses: this is a number an admin reads off the chip, not
                    decoration. No gray-* token anywhere on this bar —
                    globals.css redefines gray-50/100/200 as dark SURFACES, so
                    text in those goes invisible in dark mode. */}
                {f.value !== "all" && n !== undefined && n !== null && (
                  <span className={`text-[10px] font-mono ${active ? "text-white/70" : isDark ? "text-zinc-500" : "text-slate-400"}`}>
                    {countTileAr(n)}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* l24: every filter narrows on the server, so only the three status
            tiles can ever be «the loaded rows» — when the server could not
            count them. Amber: it qualifies numbers an admin acts on. */}
        {scopeNotice && (
          <p className={`text-[11px] leading-6 ${isDark ? "text-amber-400/80" : "text-amber-700"}`}>
            عدادات «نشط» و«انتظار تحقق» و«موقوف» أعلاه تُحتسب الآن على الحسابات
            المحمّلة فقط ({countTileAr(users.length)} من {countTileAr(total)}).
          </p>
        )}

        {/* Owner ٢٥ (20261127_60): «موقوف» is real (TODO 3.5 — a GoTrue ban read
            through admin_suspended_user_ids), and a suspension FREEZES what
            the account holds instead of cancelling it. */}
        {statusFilter === "suspended" && (
          <p className={`text-[11px] leading-6 ${isDark ? "text-amber-400/80" : "text-amber-700"}`}>
            الإيقاف يمنع الدخول وينهي الجلسات المفتوحة، ويجمّد الاشتراكات والمنح
            والنقاط ولا يلغيها؛ وعند رفعه تُمدَّد بقدر مدة الإيقاف.
          </p>
        )}
      </div>

      {/* Pending alerts */}
      {stats.pending > 0 && (
        <div className={`${card} p-4 flex items-center gap-3 border-amber-500/20 bg-amber-500/[0.03]`}>
          <Clock size={16} weight="duotone" className="text-amber-500 flex-shrink-0" />
          <p className={`flex-1 text-[12px] ${isDark ? "text-zinc-400" : "text-slate-600"}`}>
            {/* Batch 2 routed the header and the KPI tiles of this very page
                through the Arabic count helper and did not touch this banner,
                so one screen kept printing «10 مستخدم» in Western digits with
                the singular noun while the line above it read «١٠ مستخدمين».
                A half-fix of our own, in the file the fix was made in. */}
            يوجد <strong>{countPhraseAr(stats.pending, USERS_COUNT)}</strong> {stats.pending === 1 ? "ينتظر" : "ينتظرون"} التحقق من الهوية الوظيفية
          </p>
          <div className="flex items-center gap-2 flex-shrink-0">
            <button onClick={() => setStatusFilter("pending")}
              className="px-3 py-1.5 rounded-xl bg-amber-500/10 text-amber-500 text-[11px] font-bold border border-amber-500/20 hover:bg-amber-500/20">
              عرضهم
            </button>
            {/* Owner item ٦٦ — the verification queue had no bulk action, only
                a زر «تحقق» per row. This selects every currently-loaded
                pending account for the bulk-verify bar below, instead of a
                separate batch endpoint: the bar fires the same PATCH the
                per-row button already calls, once per selected account.
                Same rule this file already applies to `scopeNotice`: with
                `hasMore` true, «loaded» rows are not the whole queue, so the
                button says exactly that instead of promising «الكل». */}
            {canVerify && (
            <button onClick={() => {
              // l24: the status control now re-fetches (server-side), and a
              // fresh list clears the selection — so when the filter changes,
              // the pending rows are selected once that list has arrived.
              if (statusFilter === "pending") {
                setSelected(new Set(users.filter(u => statusOf(u) === "pending").map(u => u.id)));
              } else {
                selectPendingOnLoad.current = true;
                setStatusFilter("pending");
              }
            }}
              title={hasMore ? "يحدّد الحسابات المعلَّقة المحمَّلة فقط — اضغط «تحميل المزيد» أولاً لتشمل الباقي" : undefined}
              className="px-3 py-1.5 rounded-xl bg-royal/10 text-royal text-[11px] font-bold border border-royal/20 hover:bg-royal/20">
              {hasMore ? "تحديد المُحمَّل للتحقق الجماعي" : "تحديد الكل للتحقق الجماعي"}
            </button>
            )}
          </div>
        </div>
      )}

      {/* Bulk verify bar — appears once a checkbox is ticked on a pending
          row (or via «تحديد الكل» above). Owner item ٦٦: the only action the
          verification queue offered was one account at a time. */}
      {canVerify && selected.size > 0 && (
        <div className={`${card} p-3 flex items-center justify-between gap-3 border-emerald-500/20 bg-emerald-500/[0.03]`}>
          <p className={`text-[12px] font-semibold ${isDark ? "text-zinc-300" : "text-slate-600"}`}>
            تم تحديد {countTileAr(selected.size)} {selected.size === 1 ? "حساب" : "حسابات"} للتحقق
          </p>
          <div className="flex items-center gap-2">
            <button onClick={() => setSelected(new Set())} disabled={bulkLoading}
              className={`px-3 py-1.5 rounded-xl text-[11px] font-bold border disabled:opacity-40 ${isDark ? "border-white/[0.06] text-zinc-400 hover:bg-zinc-800" : "border-slate-200 text-slate-500 hover:bg-slate-50"}`}>
              إلغاء التحديد
            </button>
            <button onClick={() => setBulkReasonOpen(true)} disabled={bulkLoading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/10 text-emerald-500 text-[11px] font-bold border border-emerald-500/20 hover:bg-emerald-500/20 disabled:opacity-40">
              {bulkLoading ? <SpinnerGap size={12} className="animate-spin" /> : <Check size={12} weight="bold" />}
              تحقق جماعي ({countTileAr(selected.size)})
            </button>
          </div>
        </div>
      )}

      {bulkReasonOpen && (
        <ReasonDialog
          title="توثيق الحسابات المحدَّدة يدويًا"
          userLabel={`${countTileAr(selected.size)} ${selected.size === 1 ? "حساب" : "حسابات"}`}
          note="تُعلَّم الحسابات المحدَّدة موثّقة بقرارك. يُحفظ السبب في سجل الإدارة على كل حساب مع اسمك."
          confirmLabel="وثّق الحسابات"
          onClose={() => setBulkReasonOpen(false)}
          onSubmit={handleBulkVerify}
        />
      )}

      {/* Users list */}
      <div className="space-y-2">
        {/* Error state */}
        {error && (
          <div className={`${card} p-6 text-center border-red-500/20`}>
            <Warning size={28} weight="duotone" className="mx-auto mb-2 text-red-500" />
            <p className={`text-[13px] text-red-500 mb-3`}>{error}</p>
            <button onClick={() => fetchUsers(1)}
              className="px-4 py-2 rounded-xl bg-red-500/10 text-red-500 text-[12px] font-bold border border-red-500/20 hover:bg-red-500/20">
              إعادة المحاولة
            </button>
          </div>
        )}

        {/* Loading skeleton */}
        {loading && !error && (
          Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className={`${card} p-4 flex items-center gap-4 animate-pulse`}>
              <div className={`w-10 h-10 rounded-xl flex-shrink-0 ${isDark ? "bg-zinc-800" : "bg-slate-100"}`} />
              <div className="flex-1 space-y-2">
                <div className={`h-4 rounded-lg w-1/3 ${isDark ? "bg-zinc-800" : "bg-slate-100"}`} />
                <div className={`h-3 rounded-lg w-1/2 ${isDark ? "bg-zinc-800/60" : "bg-slate-50"}`} />
                <div className={`h-2.5 rounded-lg w-2/5 ${isDark ? "bg-zinc-800/40" : "bg-slate-50"}`} />
              </div>
              <div className={`w-16 h-7 rounded-lg flex-shrink-0 ${isDark ? "bg-zinc-800" : "bg-slate-100"}`} />
            </div>
          ))
        )}

        {/* Empty state. Every filter narrows on the server (l24), so an empty
            answer is a statement about the platform, not about a loaded page. */}
        {!loading && !error && users.length === 0 && (
          <div className={`${card} p-8 text-center`}>
            <Users size={28} weight="duotone" className={`mx-auto mb-2 ${isDark ? "text-zinc-700" : "text-slate-300"}`} />
            <p className={`text-[13px] ${isDark ? "text-zinc-400" : "text-slate-400"}`}>لا توجد نتائج مطابقة</p>
          </div>
        )}

        {!loading && !error && users.map((u, i) => (
          <motion.div key={u.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
            <UserRow user={u} isDark={isDark} card={card} onUpdate={() => fetchUsers(1, false)} onBanAnswered={() => setBansVersion((v) => v + 1)}
              selected={selected.has(u.id)} onToggleSelect={toggleSelect} staffRole={staffRole} staffAccess={staffAccess} />
          </motion.div>
        ))}


        {/* Load more pagination */}
        {!loading && !error && hasMore && (
          <div className="flex justify-center pt-2">
            <button onClick={() => fetchUsers(page + 1, true)} disabled={loadingMore}
              className={`flex items-center gap-2 px-5 py-2.5 rounded-xl border text-[12px] font-bold transition-all ${
                isDark
                  ? "border-white/[0.06] text-zinc-400 hover:bg-zinc-800 disabled:opacity-40"
                  : "border-slate-200 text-slate-500 hover:bg-slate-50 disabled:opacity-40"
              }`}>
              {loadingMore ? (
                <>
                  <span className="w-3 h-3 rounded-full border-2 border-current border-t-transparent animate-spin" />
                  جاري التحميل...
                </>
              ) : (
                <>
                  <ArrowsDownUp size={13} />
                  تحميل المزيد ({countTileAr(users.length)} من {countTileAr(total)})
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
