"use client";

/**
 * Firm team roster — rewritten 2026-09-04 (Phase 2, backend build
 * `members-api-and-team-page`).
 *
 * ── WHAT CHANGED ─────────────────────────────────────────────────────────
 * This page used to render `MOCK_TEAM` — seven invented lawyers with
 * fabricated ratings, active-case counts, specializations, phone numbers and
 * an "available/busy/leave" status nothing tracks — and `AddMemberModal`
 * wrote the new member into local state only, closing on a toast that said
 * so ("Backend-ready: هذا تأكيد واجهة فقط"). None of it reached a database.
 *
 * It now reads and writes `public.firm_members` through
 * `/api/v1/firm/members` (GET, POST) and `/api/v1/firm/members/[memberId]`
 * (PATCH) — see `@/lib/services/firmMembersService`. A member here is a real
 * account (`firm_members.user_id`), not a person the firm merely describes:
 * "add a member" looks up an EXISTING lawyer account by e-mail and links it.
 * Inviting someone with no platform account yet is a later step
 * (`team_invitations` exists in the schema, unused) — the add-member form
 * says so rather than pretending an e-mail alone is enough.
 *
 * ── ADDING SOMEBODY IS AN INVITATION (review 2026-09-21 A5/F03) ────────
 * The POST used to write `status: 'active'`, so a firm owner who knew an
 * e-mail address put that account on the roster without asking. It now writes
 * `status: 'invited'` and notifies them; they accept or decline on their own
 * dashboard (`PendingInvitationsBanner` → `/api/v1/me/invitations/…`). An
 * «بانتظار القبول» card therefore shows no role menu and no «تعليق»
 * — neither means anything before the person has joined — only
 * «إلغاء الدعوة».
 *
 * ── WHAT WAS REMOVED, AND WHY IT HAS NO REPLACEMENT HERE ───────────────────
 * Nothing in `firm_members` (or anywhere else) backs these, so they are gone
 * rather than re-mocked:
 *   • rating, activeCases          — no case-assignment-to-member link exists.
 *   • specialization                — no such column; it was a free-typed
 *                                      string in the old add-member form.
 *   • availability (available/busy/leave) — no presence/availability table.
 *   • phone                         — `firm_members` has no phone column, and
 *                                      `profiles.phone` is not exposed by this
 *                                      route (only display_name/email are —
 *                                      see the route's own comment on why).
 *   • the "Backend-ready" toast      — replaced by real honest states
 *                                      (loading/unreadable/empty/ready) plus
 *                                      the route's own Arabic error banner.
 *
 * `ROLE_CONFIG` (labels/colours/icons for the 13 real `FirmRole` values) is
 * kept as-is — it already mapped real roles, nothing about it was mock.
 */

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import {
  Users, Plus, MagnifyingGlass, Gavel, Star, Envelope, CheckCircle,
  Warning, Key, Student, X, UserPlus, CaretDown, Crown, PauseCircle, PlayCircle,
  UserMinus, ClockCounterClockwise,
} from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import { useUser } from "@/hooks/useUser";
import FirmInviteLinks from "./_components/FirmInviteLinks";
import { FIRM_TEAM_MANAGE_ROLES, teamRoleChoices, teamRowAccess } from "@/lib/auth/firmMembershipAccess";
import OfficePlanNotice from "@/components/limits/OfficePlanNotice";
import EmptyState from "@/components/ui/EmptyState";
import {
  getFirmMembers, addFirmMember, updateFirmMember,
  type FirmMember, type FirmRole, type FirmMemberStatus,
} from "@/lib/services/firmMembersService";
import { type ListRead, listViewState, itemsOf } from "@/lib/services/listRead";
import { toArabicDigits, countPhraseAr } from "@/lib/services/arabicCount";
import { handoverLineAr, type MemberHandover } from "@/lib/firm/memberHandover";
import LimitRefusalLink from "@/components/limits/LimitRefusalLink";
import { FIRM_ROLE_LABEL } from "@/constants/firmProfileReadiness";
import { getEntityGuardDecision } from "@/constants/entityRouteAccess";

// ─── Role & status presentation ────────────────────────────────────────────
// B-15: role names come from FIRM_ROLE_LABEL (Arabic), as on every other firm screen.

const ROLE_CONFIG: Record<FirmRole, { label: string; color: string; bg: string; icon: React.ElementType }> = {
  managing_partner: { label: FIRM_ROLE_LABEL.managing_partner, color: "text-[#C8A762]", bg: "bg-[#C8A762]/10", icon: Star },
  partner: { label: FIRM_ROLE_LABEL.partner, color: "text-[#C8A762]", bg: "bg-[#C8A762]/10", icon: Star },
  senior_lawyer: { label: FIRM_ROLE_LABEL.senior_lawyer, color: "text-emerald-500", bg: "bg-emerald-500/10", icon: Gavel },
  lawyer: { label: FIRM_ROLE_LABEL.lawyer, color: "text-royal", bg: "bg-royal/10", icon: Gavel },
  trainee: { label: FIRM_ROLE_LABEL.trainee, color: "text-blue-500", bg: "bg-blue-500/10", icon: Student },
  legal_secretary: { label: FIRM_ROLE_LABEL.legal_secretary, color: "text-pink-500", bg: "bg-pink-500/10", icon: Key },
  office_admin: { label: FIRM_ROLE_LABEL.office_admin, color: "text-purple-500", bg: "bg-purple-500/10", icon: Key },
  finance_manager: { label: FIRM_ROLE_LABEL.finance_manager, color: "text-emerald-500", bg: "bg-emerald-500/10", icon: Key },
  hr_manager: { label: FIRM_ROLE_LABEL.hr_manager, color: "text-cyan-500", bg: "bg-cyan-500/10", icon: Users },
  compliance_manager: { label: FIRM_ROLE_LABEL.compliance_manager, color: "text-red-500", bg: "bg-red-500/10", icon: Warning },
  external_of_counsel: { label: FIRM_ROLE_LABEL.external_of_counsel, color: "text-orange-500", bg: "bg-orange-500/10", icon: Gavel },
  legal_consultant: { label: FIRM_ROLE_LABEL.legal_consultant, color: "text-teal-500", bg: "bg-teal-500/10", icon: Users },
  in_house_counsel: { label: FIRM_ROLE_LABEL.in_house_counsel, color: "text-sky-500", bg: "bg-sky-500/10", icon: Users },
};

const ROLE_OPTIONS: { value: FirmRole; label: string }[] = (Object.keys(ROLE_CONFIG) as FirmRole[])
  .map(value => ({ value, label: ROLE_CONFIG[value].label }));

const STATUS_STYLE: Record<FirmMemberStatus, { label: string; dot: string; text: string }> = {
  active: { label: "نشط", dot: "bg-emerald-400", text: "text-emerald-500" },
  invited: { label: "بانتظار القبول", dot: "bg-amber-400 animate-pulse", text: "text-amber-500" },
  suspended: { label: "معلَّق", dot: "bg-orange-400", text: "text-orange-500" },
  removed: { label: "مُزال", dot: "bg-zinc-400", text: "text-zinc-500" },
};

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    return d.toLocaleDateString("ar-SA", { year: "numeric", month: "long", day: "numeric" });
  } catch {
    return String(iso);
  }
}

// ─── Add Member Modal ───────────────────────────────────────────────────────

interface AddMemberModalProps {
  isDark: boolean;
  /** B-07: the roles this caller may invite (teamRoleChoices) — what the server and the database accept. */
  roleOptions: { value: FirmRole; label: string }[];
  onClose: () => void;
  onAdd: (input: { email: string; role: FirmRole }) => Promise<void>;
}

function AddMemberModal({ isDark, roleOptions, onClose, onAdd }: AddMemberModalProps) {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<FirmRole>(
    roleOptions.some(o => o.value === "lawyer") ? "lawyer" : roleOptions[0]?.value ?? "lawyer",
  );
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");

  const inputCls = `w-full rounded-xl border px-3 py-2.5 text-sm outline-none transition-colors ${
    isDark
      ? "bg-zinc-800 border-white/[0.08] text-zinc-100 placeholder:text-zinc-600 focus:border-royal/50"
      : "bg-zinc-50 border-zinc-200 text-zinc-800 placeholder:text-zinc-400 focus:border-royal/60"
  }`;
  const labelCls = `block text-[11px] font-bold mb-1 ${isDark ? "text-zinc-400" : "text-zinc-500"}`;

  const handleSubmit = async () => {
    setError("");
    if (!email.trim()) {
      setError("يرجى إدخال البريد الإلكتروني.");
      return;
    }
    setSubmitting(true);
    try {
      await onAdd({ email: email.trim(), role });
      setSubmitted(true);
      setTimeout(onClose, 1100);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّرت إضافة العضو.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, y: 40, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 20, scale: 0.97 }}
        transition={{ type: "spring", stiffness: 300, damping: 28 }}
        onClick={e => e.stopPropagation()}
        className={`w-full max-w-md rounded-3xl shadow-2xl overflow-hidden ${isDark ? "bg-zinc-900 border border-white/[0.08]" : "bg-white border border-zinc-100"}`}
      >
        {/* Header */}
        <div className={`flex items-center justify-between px-6 py-5 border-b ${isDark ? "border-white/[0.07]" : "border-zinc-100"}`}>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#0B3D2E]/10 flex items-center justify-center">
              <UserPlus size={17} weight="duotone" className="text-[#0B3D2E] dark:text-emerald-400" />
            </div>
            <div>
              <h2 className={`text-[15px] font-bold ${isDark ? "text-white" : "text-zinc-800"}`}>دعوة عضو</h2>
              <p className={`text-[11px] ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>يجب أن يملك المحامي حسابًا على المنصّة بهذا البريد بالفعل</p>
            </div>
          </div>
          <button onClick={onClose}
            className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${isDark ? "hover:bg-white/[0.07] text-zinc-500" : "hover:bg-zinc-100 text-zinc-400"}`}
          >
            <X size={15} />
          </button>
        </div>

        {submitted ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
            className="p-10 text-center"
          >
            <motion.div
              initial={{ scale: 0 }} animate={{ scale: 1 }}
              transition={{ type: "spring", stiffness: 200, delay: 0.1 }}
              className="w-16 h-16 bg-emerald-500/10 rounded-full flex items-center justify-center mx-auto mb-3"
            >
              <CheckCircle size={32} weight="fill" className="text-emerald-500" />
            </motion.div>
            <p className={`font-bold text-[15px] ${isDark ? "text-white" : "text-zinc-800"}`}>تمّ إرسال الدعوة</p>
            {/* Not «أصبح العضو نشطًا» any more: the POST writes `invited`. */}
            <p className={`text-[12px] mt-1 ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>وصلت الدعوة إلى لوحة المدعوّ؛ لن ينضمّ إلى فريق المكتب ولن يطّلع على شيء قبل أن يقبلها.</p>
          </motion.div>
        ) : (
          <div className="p-6 space-y-4">
            <div>
              <label className={labelCls}>البريد الإلكتروني <span className="text-red-400">*</span></label>
              <input
                type="email"
                dir="ltr"
                className={inputCls}
                placeholder="example@firm.sa"
                value={email}
                onChange={e => setEmail(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div>
              <label className={labelCls}>الدور <span className="text-red-400">*</span></label>
              <div className="relative">
                <select
                  value={role}
                  onChange={e => setRole(e.target.value as FirmRole)}
                  className={`${inputCls} appearance-none cursor-pointer`}
                  disabled={submitting}
                >
                  {roleOptions.map(o => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
                <CaretDown size={13} className="absolute top-1/2 left-3 -translate-y-1/2 pointer-events-none text-zinc-400" />
              </div>
            </div>

            {error && (
              <p className="text-[12px] text-red-400 flex items-center gap-1 flex-wrap">
                <Warning size={12} /> {error} <LimitRefusalLink message={error} />
              </p>
            )}

            <div className="flex gap-2 pt-1">
              <motion.button
                whileHover={{ scale: submitting ? 1 : 1.02 }} whileTap={{ scale: submitting ? 1 : 0.97 }}
                onClick={handleSubmit}
                disabled={submitting}
                className="flex-1 flex items-center justify-center gap-2 py-3 rounded-xl bg-[#0B3D2E] text-white font-bold text-[13px] hover:bg-[#0d5238] transition-colors cursor-pointer shadow-md disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <UserPlus size={15} /> {submitting ? "جارٍ الإضافة…" : "إضافة العضو"}
              </motion.button>
              <button
                onClick={onClose}
                disabled={submitting}
                className={`px-4 py-3 rounded-xl font-bold text-[13px] cursor-pointer transition-colors ${isDark ? "bg-zinc-800 text-zinc-400 hover:bg-zinc-700" : "bg-zinc-100 text-zinc-500 hover:bg-zinc-200"}`}
              >
                إلغاء
              </button>
            </div>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}

// ─── Remove-member confirmation (N03-34) ────────────────────────────────────

/**
 * «إزالة عضو» writes `status: 'removed'` through PATCH /api/v1/firm/members/[id]
 * (the firm owner only). It never deletes the account. In the database the
 * removal fires `firm_member_removed_transfer` (20261026_70 / 20261030_12 /
 * 20270122_50): the firm rows he owns or wrote move to the firm owner, whether
 * the office's plan runs or has ended, and every firm policy keys on an ACTIVE
 * membership, so he stops seeing the office's data at once. The dialog says
 * both before anything is written, and what moved once it is done (owner v10,
 * 19 Dec 2026).
 */
function RemoveMemberDialog({ m, isDark, onClose, onConfirm }: {
  m: FirmMember;
  isDark: boolean;
  onClose: () => void;
  onConfirm: () => Promise<FirmMember>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** Set once he is removed: what came back (null = the numbers could not be read). */
  const [done, setDone] = useState<{ handover: MemberHandover | null } | null>(null);

  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      const removed = await onConfirm();
      setDone({ handover: removed.handover ?? null });
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّرت إزالة العضو.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      onClick={() => { if (!busy) onClose(); }}
      role="dialog" aria-modal="true" aria-labelledby="remove-member-title"
    >
      <motion.div
        initial={{ opacity: 0, y: 30, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 20, scale: 0.97 }}
        onClick={e => e.stopPropagation()}
        className={`w-full max-w-md rounded-3xl shadow-2xl p-6 space-y-4 ${isDark ? "bg-zinc-900 border border-white/[0.08]" : "bg-white border border-zinc-100"}`}
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-red-500/10 flex items-center justify-center">
            <UserMinus size={18} weight="duotone" className="text-red-500" />
          </div>
          <h2 id="remove-member-title" className={`text-[15px] font-bold ${isDark ? "text-white" : "text-zinc-800"}`}>
            {done ? <>أُزيل {m.displayName} من فريق المكتب</> : <>إزالة {m.displayName} من فريق المكتب؟</>}
          </h2>
        </div>
        {done ? (
          <>
            <div role="status" className={`text-[12px] leading-6 ${isDark ? "text-zinc-300" : "text-zinc-600"}`}>
              {done.handover === null ? (
                <p>انتقل عمله في المكتب إلى حساب المكتب، وتعذّر عرض الأعداد الآن. تظهر في «أعضاء سابقون» بعد تحديث الصفحة.</p>
              ) : done.handover.items.length === 0 ? (
                <p>لم يكن لديه عمل في المكتب لينتقل.</p>
              ) : (
                <>
                  <p>انتقل إلى حساب المكتب، ولم يُحذف منه شيء:</p>
                  <p className="font-semibold">{handoverLineAr(done.handover)}</p>
                </>
              )}
            </div>
            <button
              onClick={onClose}
              className="w-full py-2.5 rounded-xl bg-[#0B3D2E] text-white font-bold text-[13px] hover:bg-[#0d5238] transition-colors cursor-pointer"
            >
              تم
            </button>
          </>
        ) : (
        <>
        <ul className={`text-[12px] leading-6 list-disc pr-5 space-y-1 ${isDark ? "text-zinc-300" : "text-zinc-600"}`}>
          <li>لن يرى بعد الآن أي شيء من بيانات المكتب: القضايا والجلسات والمهام والعملاء.</li>
          <li>ما يملكه أو كتبه من ملفات المكتب ينتقل إلى صاحب المكتب، ولا يعود إليه هذا النقل لاحقاً.</li>
          <li>لا يُحذف حسابه على المنصّة؛ يبقى حساباً مستقلاً، وما حفظه في مساحته الشخصية يبقى له وحده.</li>
        </ul>
        {error && (
          <p className="text-[12px] text-red-500 flex items-center gap-1"><Warning size={12} /> {error}</p>
        )}
        <div className="flex gap-2 pt-1">
          <button
            onClick={confirm}
            disabled={busy}
            className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-red-600 text-white font-bold text-[13px] hover:bg-red-700 transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            <UserMinus size={15} /> {busy ? "جارٍ الإزالة…" : "تأكيد الإزالة"}
          </button>
          <button
            onClick={onClose}
            disabled={busy}
            className={`px-4 py-2.5 rounded-xl font-bold text-[13px] cursor-pointer transition-colors ${isDark ? "bg-zinc-800 text-zinc-300 hover:bg-zinc-700" : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"}`}
          >
            إلغاء
          </button>
        </div>
        </>
        )}
      </motion.div>
    </motion.div>
  );
}

// ─── Member card ────────────────────────────────────────────────────────────

interface MemberCardProps {
  m: FirmMember;
  isDark: boolean;
  card: string;
  /**
   * B-07: whether this row gets write controls and which roles its menu lists
   * (teamRowAccess — the server's teamWriteRefusal plus the database's
   * senior-role rule). A viewer (office_admin) never gets controls.
   */
  access: { editable: boolean; roleChoices: FirmRole[] };
  onChangeRole: (memberId: string, role: FirmRole) => Promise<void>;
  onToggleStatus: (memberId: string, next: "active" | "suspended" | "removed") => Promise<void>;
  onAskRemove: (m: FirmMember) => void;
}

function MemberCard({ m, isDark, card, access, onChangeRole, onToggleStatus, onAskRemove }: MemberCardProps) {
  const role = ROLE_CONFIG[m.role];
  const status = STATUS_STYLE[m.status];
  const RoleIcon = role?.icon ?? Users;
  const [busy, setBusy] = useState<"role" | "status" | null>(null);
  const [rowError, setRowError] = useState("");

  const handleRoleChange = async (next: FirmRole) => {
    if (next === m.role) return;
    setBusy("role");
    setRowError("");
    try {
      await onChangeRole(m.id, next);
    } catch (err) {
      setRowError(err instanceof Error ? err.message : "تعذّر تغيير الدور.");
    } finally {
      setBusy(null);
    }
  };

  const handleToggleStatus = async () => {
    setBusy("status");
    setRowError("");
    try {
      await onToggleStatus(m.id, m.status === "suspended" ? "active" : "suspended");
    } catch (err) {
      setRowError(err instanceof Error ? err.message : "تعذّر تغيير الحالة.");
    } finally {
      setBusy(null);
    }
  };

  /** Withdraw an unanswered invitation — `removed`, the roster's own convention. */
  const handleCancelInvite = async () => {
    setBusy("status");
    setRowError("");
    try {
      await onToggleStatus(m.id, "removed");
    } catch (err) {
      setRowError(err instanceof Error ? err.message : "تعذّر إلغاء الدعوة.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={`group ${card} p-5 hover:border-royal/20 transition-all`}>
      {/* Top row */}
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-3">
          <div className="relative">
            <div className={`w-11 h-11 rounded-2xl flex items-center justify-center font-bold text-white text-sm ${m.role === "managing_partner" || m.role === "partner" ? "bg-gradient-to-br from-[#0B3D2E] to-[#1a5c45]" : "bg-royal"}`}>
              {m.displayName.charAt(0)}
            </div>
            <span className={`absolute -bottom-0.5 -left-0.5 w-3 h-3 rounded-full border-2 ${isDark ? "border-zinc-900" : "border-white"} ${status.dot}`} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <p className={`text-[14px] font-bold truncate ${isDark ? "text-zinc-100" : "text-slate-800"}`}>{m.displayName}</p>
              {m.isOwner && <Crown size={13} weight="fill" className="text-[#C8A762] flex-shrink-0" />}
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-md ${role?.bg ?? ""} ${role?.color ?? ""}`}>
                <RoleIcon size={9} />
                {role?.label ?? m.role}
              </span>
              <span className={`text-[10px] font-semibold ${status.text}`}>
                {m.isOwner ? "صاحب المكتب" : status.label}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Contact */}
      <div className={`flex items-center gap-1 text-[11px] mb-3 pb-3 border-b truncate ${isDark ? "border-white/[0.06] text-zinc-500" : "border-slate-100 text-slate-500"}`}>
        <Envelope size={10} className="flex-shrink-0" />
        <span dir="ltr" className="truncate">{m.email ?? "—"}</span>
      </div>

      {/* Joined date — or, for an unanswered invitation, the date it was sent */}
      <p className={`text-[11px] mb-3 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
        {m.status === "invited"
          ? `دُعي في ${formatDate(m.createdAt)} — بانتظار القبول`
          : `عضو منذ ${formatDate(m.acceptedAt ?? m.createdAt)}`}
      </p>

      {rowError && (
        <p className="text-[11px] text-red-400 flex items-center gap-1 mb-2">
          <Warning size={11} /> {rowError}
        </p>
      )}

      {/* An INVITED row is not a membership: the person has not answered, sees
          nothing of this office, and may still say no. The only control is
          withdrawing the invitation. */}
      {access.editable && !m.isOwner && m.status === "invited" && (
        <div className="space-y-2">
          <p className={`text-[11px] leading-5 ${isDark ? "text-amber-400/80" : "text-amber-600"}`}>
            بانتظار قبول الدعوة — لا يطّلع هذا الحساب على شيء من بيانات المكتب قبل أن يقبل.
          </p>
          <button
            onClick={handleCancelInvite}
            disabled={busy !== null}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${isDark ? "text-zinc-500 hover:text-red-400" : "text-zinc-400 hover:text-red-500"}`}
          >
            <X size={12} weight="bold" /> إلغاء الدعوة
          </button>
        </div>
      )}

      {/* Actions — never on the owner's own row, never on an invitation, never
          on a row the server refuses this caller (own row, a managing partner,
          a senior role for an HR manager) */}
      {access.editable && !m.isOwner && m.status !== "invited" && m.status !== "removed" && (
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <select
              value={m.role}
              onChange={e => handleRoleChange(e.target.value as FirmRole)}
              disabled={busy !== null}
              className={`w-full appearance-none cursor-pointer rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold outline-none disabled:opacity-60 ${
                isDark ? "bg-zinc-800 border-white/[0.08] text-zinc-200" : "bg-zinc-50 border-zinc-200 text-zinc-700"
              }`}
            >
              {access.roleChoices.map(r => (
                <option key={r} value={r}>{ROLE_CONFIG[r].label}</option>
              ))}
            </select>
            <CaretDown size={11} className="absolute top-1/2 left-2 -translate-y-1/2 pointer-events-none text-zinc-400" />
          </div>
          {/* `removed` rows never reach this block (see the condition above). */}
          {(
            <button
              onClick={handleToggleStatus}
              disabled={busy !== null}
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
                m.status === "suspended"
                  ? "bg-emerald-500/10 text-emerald-500 hover:bg-emerald-500/20"
                  : "bg-orange-500/10 text-orange-500 hover:bg-orange-500/20"
              }`}
            >
              {m.status === "suspended" ? <PlayCircle size={13} /> : <PauseCircle size={13} />}
              {m.status === "suspended" ? "تفعيل" : "تعليق"}
            </button>
          )}
          <button
            onClick={() => onAskRemove(m)}
            disabled={busy !== null}
            title="إزالة العضو من فريق المكتب"
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-60 disabled:cursor-not-allowed bg-red-500/10 text-red-500 hover:bg-red-500/20"
          >
            <UserMinus size={13} />
            إزالة عضو
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────

export default function FirmTeamPage() {
  const { isDark } = useTheme();
  const user = useUser();
  // Active office_admin / hr_manager members may read this roster. D-53 (l16):
  // the managing partner and the HR manager also manage it (the API and the
  // database hold the same list, FIRM_TEAM_MANAGE_ROLES); invitation links stay
  // with the owner and the managing partner (POST /api/v1/firm/invitations).
  const memberRole = user.affiliation?.entityType === "firm" ? user.affiliation.role : null;
  const canManage = user.userType === "firm" || user.userType === "admin"
    || (memberRole !== null && FIRM_TEAM_MANAGE_ROLES.has(memberRole));
  const canInviteLinks = user.userType === "firm" || user.userType === "admin" || memberRole === "managing_partner";
  // B-08: «الأدوار والصلاحيات» only for a role the roles page admits — the
  // same decision EntityRouteGuard takes on that page (an HR manager opens
  // this roster but not the roles page).
  const canOpenRoles = getEntityGuardDecision({
    scope: "firm",
    pathname: "/dashboard/firm/team/roles",
    isAdmin: user.userType === "admin",
    firmRole: memberRole,
  }).allowed;
  // B-07: who writes, as the server sees him — the owner account (an admin
  // keeps the owner's view), or a member in his firm role. Each row's controls
  // and every role menu come from teamRowAccess / teamRoleChoices.
  const teamCaller = useMemo(
    () => (user.userType === "firm" || user.userType === "admin"
      ? { isOwner: true, role: "managing_partner" }
      : canManage && memberRole !== null ? { isOwner: false, role: memberRole } : null),
    [user.userType, canManage, memberRole],
  );
  const callerUserId = user.userId ?? null;
  const rowAccess = useCallback(
    (m: FirmMember) => teamRowAccess({
      caller: teamCaller,
      callerUserId,
      target: { userId: m.userId, role: m.role },
      roles: ROLE_OPTIONS.map(o => o.value),
    }),
    [teamCaller, callerUserId],
  );
  const addRoleOptions = useMemo(
    () => {
      if (!teamCaller) return [];
      const allowed = teamRoleChoices({
        caller: teamCaller,
        callerUserId: callerUserId ?? "",
        target: null,
        roles: ROLE_OPTIONS.map(o => o.value),
      });
      return ROLE_OPTIONS.filter(o => allowed.includes(o.value));
    },
    [teamCaller, callerUserId],
  );

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<FirmRole | "all">("all");
  const [showAddModal, setShowAddModal] = useState(false);
  const [removing, setRemoving] = useState<FirmMember | null>(null);
  const [showFormer, setShowFormer] = useState(false);

  const [loading, setLoading] = useState(true);
  const [read, setRead] = useState<ListRead<FirmMember> | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const loadMembers = useCallback(async () => {
    setLoading(true);
    try {
      const result = await getFirmMembers();
      setRead(result);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMembers();
  }, [loadMembers, reloadKey]);

  const viewState = listViewState(loading, read);
  const allRows = itemsOf(read);
  // N03-34: a removed member leaves the roster for «أعضاء سابقون» (read-only).
  // A withdrawn invitation is `removed` too, but it was never a membership
  // (accepted_at null), so it is listed nowhere.
  const members = useMemo(() => allRows.filter(m => m.status !== "removed"), [allRows]);
  const formerMembers = useMemo(() => allRows.filter(m => m.status === "removed" && m.acceptedAt !== null), [allRows]);

  const card = isDark
    ? "rounded-2xl border border-white/[0.06] bg-zinc-900/60"
    : "rounded-2xl border border-slate-100 bg-white shadow-[0_2px_12px_-4px_rgba(0,0,0,0.06)]";

  const filtered = useMemo(() => members.filter(m => {
    const matchRole = roleFilter === "all" || m.role === roleFilter;
    const q = search.trim();
    const matchSearch = !q || m.displayName.includes(q) || (m.email ?? "").toLowerCase().includes(q.toLowerCase());
    return matchRole && matchSearch;
  }), [members, roleFilter, search]);

  const activeCount = useMemo(() => members.filter(m => m.status === "active").length, [members]);

  const handleAdd = async (input: { email: string; role: FirmRole }) => {
    await addFirmMember(input);
    setReloadKey(k => k + 1);
  };

  const handleChangeRole = async (memberId: string, role: FirmRole) => {
    const updated = await updateFirmMember(memberId, { role });
    setRead(prev => prev && prev.ok
      ? { ...prev, items: prev.items.map(m => (m.id === memberId ? updated : m)) }
      : prev);
  };

  const handleToggleStatus = async (memberId: string, next: "active" | "suspended" | "removed") => {
    const updated = await updateFirmMember(memberId, { status: next });
    setRead(prev => prev && prev.ok
      ? { ...prev, items: prev.items.map(m => (m.id === memberId ? updated : m)) }
      : prev);
  };

  const handleRemove = async (memberId: string) => {
    const updated = await updateFirmMember(memberId, { status: "removed" });
    setRead(prev => prev && prev.ok
      ? { ...prev, items: prev.items.map(m => (m.id === memberId ? updated : m)) }
      : prev);
    return updated;
  };

  const retryLoad = useCallback(() => setReloadKey(k => k + 1), []);

  const subtitle = viewState === "loading"
    ? "جاري تحميل الفريق…"
    : viewState === "unreadable"
      ? "تعذّر تحميل الفريق"
      : countPhraseAr(members.length, { zero: "لا يوجد أعضاء", one: "عضو واحد", two: "عضوان", few: "أعضاء", many: "عضواً" })
        + (members.length > 0 ? ` — ${toArabicDigits(activeCount)} ${activeCount === 1 ? "نشط" : "نشطون"}` : "");

  return (
    <div className="max-w-[1200px] mx-auto space-y-5" dir="rtl">

      {/* س٢١٢: the team and its seats are «إدارة المكتب» — said before an invitation is refused */}
      <OfficePlanNotice isDark={isDark} />

      {/* Header */}
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className={`text-2xl font-bold mb-1 ${isDark ? "text-white" : "text-slate-800"}`}
            style={{ fontFamily: "var(--font-brand)" }}>
            فريق المكتب
          </h1>
          <p className={`text-sm ${viewState === "unreadable" ? "text-red-500 font-semibold" : isDark ? "text-zinc-500" : "text-slate-400"}`}>
            {subtitle}
          </p>
        </div>
        <div className="flex gap-2">
          {canOpenRoles && (
            <Link href="/dashboard/firm/team/roles" className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium border transition-colors cursor-pointer ${isDark ? "border-white/10 text-zinc-300 hover:bg-white/5" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>
              <Key size={15} />
              الأدوار والصلاحيات
            </Link>
          )}
          {canManage && (
            <motion.button
              whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}
              onClick={() => setShowAddModal(true)}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-[#0B3D2E] text-[#C8A762] hover:bg-[#0a3328] transition-colors cursor-pointer shadow-md"
            >
              <Plus size={15} weight="bold" />
              دعوة عضو
            </motion.button>
          )}
        </div>
      </motion.div>

      {/* Filters */}
      {viewState === "ready" && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}
          className="flex flex-col sm:flex-row gap-3">
          <div className={`flex items-center gap-2 flex-1 px-3 py-2.5 rounded-xl border ${isDark ? "border-white/[0.06] bg-zinc-900/60" : "border-slate-200 bg-white"}`}>
            <MagnifyingGlass size={16} className={isDark ? "text-zinc-500" : "text-slate-400"} />
            <input value={search} onChange={e => setSearch(e.target.value)}
              placeholder="بحث بالاسم أو البريد..."
              className={`flex-1 bg-transparent text-sm outline-none ${isDark ? "text-zinc-200 placeholder:text-zinc-600" : "text-slate-700 placeholder:text-slate-400"}`} />
          </div>
          <div className="flex gap-1.5 flex-wrap">
            <button onClick={() => setRoleFilter("all")}
              className={`px-3 py-2 rounded-xl border text-xs font-semibold flex-shrink-0 transition-all cursor-pointer ${roleFilter === "all"
                ? "bg-royal text-white border-royal"
                : isDark ? "border-white/[0.06] text-zinc-500 hover:text-zinc-300" : "border-slate-100 text-slate-500 hover:border-royal/20 hover:text-royal"
              }`}>
              الكل
            </button>
            {ROLE_OPTIONS.filter(o => members.some(m => m.role === o.value)).map(o => (
              <button key={o.value} onClick={() => setRoleFilter(o.value)}
                className={`px-3 py-2 rounded-xl border text-xs font-semibold flex-shrink-0 transition-all cursor-pointer ${roleFilter === o.value
                  ? "bg-royal text-white border-royal"
                  : isDark ? "border-white/[0.06] text-zinc-500 hover:text-zinc-300" : "border-slate-100 text-slate-500 hover:border-royal/20 hover:text-royal"
                }`}>
                {o.label}
              </button>
            ))}
          </div>
        </motion.div>
      )}

      {/* Body — four states kept apart: loading, unreadable, empty, ready */}
      {viewState === "loading" ? (
        <div className={`${card} p-4 space-y-2`}>
          {[0, 1, 2].map(i => (
            <div key={i} className={`h-16 rounded-2xl animate-pulse ${isDark ? "bg-white/[0.04]" : "bg-slate-100"}`} />
          ))}
        </div>
      ) : viewState === "unreadable" ? (
        <div className={`${card} p-6 text-center space-y-3`}>
          <Warning size={26} weight="duotone" className="mx-auto text-red-500" />
          <p className={`text-[14px] font-bold ${isDark ? "text-zinc-200" : "text-slate-700"}`}>تعذّرت قراءة فريق المكتب</p>
          <p className={`text-[12px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
            لم يستجب الخادم لطلب القائمة. هذه ليست قائمة فارغة — قد يكون للمكتب أعضاء لم تُقرأ بيانتهم بعد.
          </p>
          <button onClick={retryLoad}
            className="px-4 py-2 rounded-xl text-[12px] font-bold bg-[#0B3D2E] text-[#C8A762] hover:bg-[#0a3328] transition-colors cursor-pointer">
            إعادة المحاولة
          </button>
        </div>
      ) : filtered.length === 0 ? (
        members.length === 0 ? (
          <EmptyState
            icon={<Users />}
            title="لا يوجد أعضاء بعد"
            description="أضِف زملاءك المحامين المسجَّلين على المنصّة إلى فريق المكتب."
            action={canManage ? { label: "دعوة عضو", onClick: () => setShowAddModal(true) } : undefined}
          />
        ) : (
          <EmptyState
            icon={<Users />}
            title="لا توجد نتائج مطابقة"
            description="لم يُعثر على أعضاء يطابقون شروط البحث الحالية."
            action={{ label: "إعادة ضبط الفلاتر", onClick: () => { setSearch(""); setRoleFilter("all"); } }}
          />
        )
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((m, i) => (
            <motion.div key={m.id}
              initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
              <MemberCard
                m={m}
                isDark={isDark}
                card={card}
                access={rowAccess(m)}
                onChangeRole={handleChangeRole}
                onToggleStatus={handleToggleStatus}
                onAskRemove={setRemoving}
              />
            </motion.div>
          ))}
        </div>
      )}

      {/* «أعضاء سابقون» — removed members, read-only (N03-34) */}
      {viewState === "ready" && formerMembers.length > 0 && (
        <div className={`${card} p-4`}>
          <button
            onClick={() => setShowFormer(v => !v)}
            className={`w-full flex items-center justify-between text-[13px] font-bold cursor-pointer ${isDark ? "text-zinc-300" : "text-slate-700"}`}
            aria-expanded={showFormer}
          >
            <span className="flex items-center gap-2">
              <ClockCounterClockwise size={15} />
              أعضاء سابقون ({toArabicDigits(formerMembers.length)})
            </span>
            <CaretDown size={13} className={`transition-transform ${showFormer ? "rotate-180" : ""}`} />
          </button>
          {showFormer && (
            <ul className="mt-3 space-y-2">
              {formerMembers.map(m => (
                <li key={m.id} className={`rounded-xl px-3 py-2 text-[12px] ${isDark ? "bg-white/[0.03] text-zinc-400" : "bg-slate-50 text-slate-500"}`}>
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate">
                      <span className={`font-semibold ${isDark ? "text-zinc-200" : "text-slate-700"}`}>{m.displayName}</span>
                      {" · "}{ROLE_CONFIG[m.role]?.label ?? m.role}
                    </span>
                    <span dir="ltr" className="truncate text-[11px]">{m.email ?? "—"}</span>
                  </div>
                  {m.handover && m.handover.items.length > 0 && (
                    <p className="mt-1 leading-5">
                      انتقل منه إلى حساب المكتب في {formatDate(m.handover.movedAt)}: {handoverLineAr(m.handover)}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* F7: invitation links (owner, managing partner). «مغادرة المكتب» is on
          /settings, tab «الملف الشخصي», for every member (B-04). */}
      {canInviteLinks && <FirmInviteLinks isDark={isDark} card={card} canInviteManagingPartner={user.userType === "firm"} />}

      <AnimatePresence>
        {removing && canManage && (
          <RemoveMemberDialog
            m={removing}
            isDark={isDark}
            onClose={() => setRemoving(null)}
            onConfirm={() => handleRemove(removing.id)}
          />
        )}
      </AnimatePresence>

      {/* Add Member Modal */}
      <AnimatePresence>
        {showAddModal && canManage && (
          <AddMemberModal
            isDark={isDark}
            roleOptions={addRoleOptions}
            onClose={() => setShowAddModal(false)}
            onAdd={handleAdd}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
