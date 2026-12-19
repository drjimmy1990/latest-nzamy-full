"use client";

import { useCallback, useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ChatDots, Plus, CalendarCheck, User, CheckCircle,
  Sparkle, ArrowClockwise,
  Scales, Warning, ArrowLeft, BookOpen, Tray, FileText,
  XCircle, Clock,
} from "@phosphor-icons/react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useTheme } from "@/components/ThemeProvider";
import { useUser } from "@/hooks/useUser";
import { getLawyerConsultations, type LawyerConsultation } from "@/lib/services/lawyerConsultationsService";
import { RIYADH_ZONE_LABEL_AR, formatClockAr, riyadhWallClock } from "@/lib/services/consultationSchedule";
import {
  CONSULTATION_STATUS_AR, CONSULTATION_MODE_AR, canTransitionConsultation,
  type ConsultationStatus,
} from "@/lib/services/consultationVocabulary";
import { listViewState, itemsOf, type ListRead } from "@/lib/services/listRead";
import { toArabicDigits } from "@/lib/services/arabicCount";
import { formatGregorianAr } from "../_components/DeadlineCard";
import ConsultationActionModal, { type ConsultationAction } from "../_components/consultations/ConsultationActionModal";
import BookingModal, { MODE_CHIP_CLS, MODE_ICON } from "../_components/consultations/BookingModal";
import { saudiCalendarDate } from "@/lib/services/enactmentCountdown";
import TestAccountBadge from "@/components/ui/TestAccountBadge";
import { useOfficeGateFor } from "@/components/dashboard/OfficePlanGuard";
import { OfficeLockedAction, officeLockAudienceOf } from "@/components/limits/OfficeLockChip";
import { SpaceLockChip } from "@/components/limits/SpaceLockGate";
import { useSpaceLock } from "@/hooks/useSpaceLock";
import { officeControlState } from "@/lib/auth/officeControls";
import { NEZAMY_SERVICE_PATH_AR, WALK_IN_BOOKING_LOCKED_AR, convertLocked } from "@/lib/consultations/consultationOfficeLocks";

/**
 * Lawyer «الاستشارات» — on the real lifecycle (Phase 3,
 * lawyerConsultationsService / public.consultations), not the
 * service_requests sieve this page used to run itself: a bare
 * `receiver === "lawyer"` fetch, filtered to `type === "consultation"` in
 * the browser, with its own reinvented upcoming/completed/cancelled status
 * and its own reinvented video/phone/chat/inPerson mode — none of it backed
 * by a CHECK constraint, so a value here could silently drift from what the
 * database actually allows. getLawyerConsultations() reads the working
 * table directly; CONSULTATION_STATUS_AR / CONSULTATION_MODE_AR /
 * CONSULTATION_TRANSITIONS are the one vocabulary, shared with the detail
 * page and the action modal — nothing here re-types a label.
 *
 * The booking flow itself (../_components/consultations/BookingModal.tsx,
 * shared with the firm's page) is unchanged in shape: it still POSTs a
 * service_requests row (type "consultation") and the database trigger turns
 * it into a consultations row. What changed is the mode step, which now
 * sends one of the four CANONICAL modes instead of a UI-only enum: the old
 * `phone` UI value was translated to the metadata string "phone", which is
 * not in the trigger's allowed set ('ai','video','voice','text','in-person')
 * — so every "phone" consultation was silently stored as "مكتوبة" text.
 * Sending CONSULTATION_MODE values directly removes the translation layer
 * that caused that.
 */

const STATUS_CHIP_CLS: Record<ConsultationStatus, { light: string; dark: string }> = {
  requested: { light: "bg-amber-50 text-amber-700 border-amber-200", dark: "bg-amber-500/10 text-amber-400 border-amber-500/20" },
  scheduled: { light: "bg-blue-50 text-blue-600 border-blue-200", dark: "bg-blue-500/10 text-blue-400 border-blue-500/20" },
  completed: { light: "bg-emerald-50 text-emerald-700 border-emerald-200", dark: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20" },
  cancelled: { light: "bg-slate-100 text-slate-500 border-slate-200", dark: "bg-white/[0.06] text-zinc-400 border-white/[0.08]" },
  no_show: { light: "bg-red-50 text-red-600 border-red-200", dark: "bg-red-500/10 text-red-400 border-red-500/20" },
};

/**
 * «٢ سبتمبر ٢٠٢٦ · ٥:٣٠ م بتوقيت الرياض». Both halves come from the RIYADH
 * wall clock of the stored instant (LIVE-F37): this used to format in the
 * BROWSER's zone, so a consultation entered as 15:15 Riyadh showed 14:15 on a
 * machine set to UTC+2. The zone is named on screen so input, review and
 * display visibly agree.
 */
function formatScheduledAr(iso: string | null): string | null {
  const wc = riyadhWallClock(iso);
  if (!wc) return null;
  return `${formatGregorianAr(wc.date)} · ${formatClockAr(wc.time)} ${RIYADH_ZONE_LABEL_AR}`;
}

/** The RIYADH calendar day ("YYYY-MM-DD") a stored instant falls on. */
function localYMD(iso: string): string | null {
  return riyadhWallClock(iso)?.date ?? null;
}

// ─── Consultation card ──────────────────────────────────────────────────────

function quickBtnCls(isDark: boolean, variant: "primary" | "neutral" | "danger"): string {
  const base = "flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors";
  if (variant === "primary") return `${base} bg-[#0B3D2E] text-[#C8A762] hover:bg-[#092e22]`;
  if (variant === "danger") return `${base} ${isDark ? "bg-red-500/10 text-red-400 hover:bg-red-500/20" : "bg-red-50 text-red-600 hover:bg-red-100"}`;
  return `${base} ${isDark ? "bg-white/[0.06] text-zinc-300 hover:bg-white/[0.1]" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`;
}

/** Same rule the /opinion route applies: already-completed skips the transition check instead of refusing itself. */
function canDeliverOpinion(c: LawyerConsultation): boolean {
  if (c.opinionDeliveredAt) return false;
  return c.status === "completed" || canTransitionConsultation(c.status, "completed");
}

function ConsultCard({
  c, isDark, card, onAction, convertLock = null,
}: {
  c: LawyerConsultation;
  isDark: boolean;
  card: string;
  /** Rule ح٤: drawn instead of «تحويل لقضية» when the free side may not convert this one. */
  convertLock?: React.ReactNode;
  onAction: (action: ConsultationAction) => void;
}) {
  const ModeIcon = MODE_ICON[c.mode];
  const chipCls = MODE_CHIP_CLS[c.mode].split(" ");
  const scheduledAr = formatScheduledAr(c.scheduledAt);

  const showSchedule = canTransitionConsultation(c.status, "scheduled");
  const showComplete = canTransitionConsultation(c.status, "completed");
  const showCancel = canTransitionConsultation(c.status, "cancelled");
  const showOpinion = canDeliverOpinion(c);
  const showConvert = !c.convertedCaseRequestId;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={`${card} p-4 space-y-3`}>
      <div className="flex items-start gap-3">
        <div className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${chipCls[1]}`}>
          <ModeIcon size={18} weight="duotone" className={chipCls[0]} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-0.5">
            <p className={`text-[14px] font-bold truncate ${isDark ? "text-zinc-100" : "text-slate-800"}`}>{c.clientName}</p>
            <span className={`flex-shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full border ${isDark ? STATUS_CHIP_CLS[c.status].dark : STATUS_CHIP_CLS[c.status].light}`}>
              {CONSULTATION_STATUS_AR[c.status]}
            </span>
            {c.isTest && <TestAccountBadge />}
            {c.opinionDeliveredAt && (
              <span className={`flex-shrink-0 flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full ${isDark ? "bg-emerald-500/10 text-emerald-400" : "bg-emerald-50 text-emerald-700"}`}>
                <FileText size={10} /> رأي مُسلَّم
              </span>
            )}
          </div>
          <p className={`text-[12.5px] truncate ${isDark ? "text-zinc-400" : "text-slate-600"}`}>{c.title}</p>
          <div className={`flex items-center gap-2 flex-wrap mt-1.5 text-[11px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
            <span className={`px-1.5 py-0.5 rounded-md flex items-center gap-1 ${chipCls[1]} ${chipCls[0]}`}>
              <ModeIcon size={9} /> {CONSULTATION_MODE_AR[c.mode]}
            </span>
            {scheduledAr && (
              <>
                <span className="w-1 h-1 rounded-full bg-current opacity-40" />
                <span>{scheduledAr}</span>
              </>
            )}
            {c.durationMinutes !== null && (
              <>
                <span className="w-1 h-1 rounded-full bg-current opacity-40" />
                <span className="flex items-center gap-1"><Clock size={10} /> {toArabicDigits(c.durationMinutes)} د</span>
              </>
            )}
          </div>
          {c.convertedCaseRequestId && (
            <Link href={`/dashboard/lawyer/cases/${c.convertedCaseRequestId}`}
              className={`inline-flex items-center gap-1 mt-1.5 text-[11px] font-bold hover:underline ${isDark ? "text-emerald-300" : "text-emerald-700"}`}>
              <Scales size={11} /> حُوِّلت إلى قضية
            </Link>
          )}
        </div>
      </div>

      <div className={`flex items-center gap-1.5 flex-wrap pt-2.5 border-t ${isDark ? "border-white/[0.05]" : "border-slate-100"}`}>
        {showSchedule && (
          <button onClick={() => onAction("schedule")} className={quickBtnCls(isDark, "primary")}>
            <CalendarCheck size={12} /> {c.status === "scheduled" ? "إعادة الجدولة" : "جدولة"}
          </button>
        )}
        {showComplete && (
          <button onClick={() => onAction("complete")} className={quickBtnCls(isDark, "neutral")}>
            <CheckCircle size={12} /> إتمام
          </button>
        )}
        {showOpinion && (
          <button onClick={() => onAction("opinion")} className={quickBtnCls(isDark, "neutral")}>
            <FileText size={12} /> الرأي القانوني
          </button>
        )}
        {showConvert && (convertLock ?? (
          <button onClick={() => onAction("convert")} className={quickBtnCls(isDark, "neutral")}>
            <Scales size={12} /> تحويل لقضية
          </button>
        ))}
        {showCancel && (
          <button onClick={() => onAction("cancel")} className={quickBtnCls(isDark, "danger")}>
            <XCircle size={12} /> إلغاء
          </button>
        )}
        <Link href={`/dashboard/lawyer/consultations/${c.id}`}
          className={`ms-auto flex items-center gap-1 text-[11px] font-bold ${isDark ? "text-zinc-400 hover:text-zinc-200" : "text-slate-500 hover:text-royal"}`}>
          فتح <ArrowLeft size={11} />
        </Link>
      </div>
    </motion.div>
  );
}

// ─── Tabs / sort ────────────────────────────────────────────────────────────

type TabKey = "all" | "requested" | "scheduled" | "completed" | "cancelled_group";

function matchesTab(c: LawyerConsultation, tab: TabKey): boolean {
  if (tab === "all") return true;
  if (tab === "cancelled_group") return c.status === "cancelled" || c.status === "no_show";
  return c.status === tab;
}

/**
 * Scheduled first (soonest slot next), then requested (newest booking
 * first), then everything else — completed, cancelled, no_show — most
 * recently touched first. Three separate sort keys because "soonest" only
 * means something for a row that actually has a slot.
 */
function sortConsultations(items: LawyerConsultation[]): LawyerConsultation[] {
  const scheduled = items.filter((c) => c.status === "scheduled")
    .slice().sort((a, b) => (a.scheduledAt ?? "").localeCompare(b.scheduledAt ?? ""));
  const requested = items.filter((c) => c.status === "requested")
    .slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const rest = items.filter((c) => c.status !== "scheduled" && c.status !== "requested")
    .slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return [...scheduled, ...requested, ...rest];
}

const TABS: { key: TabKey; label: string }[] = [
  { key: "all", label: "الكل" },
  { key: "requested", label: CONSULTATION_STATUS_AR.requested },
  { key: "scheduled", label: CONSULTATION_STATUS_AR.scheduled },
  { key: "completed", label: CONSULTATION_STATUS_AR.completed },
  { key: "cancelled_group", label: `${CONSULTATION_STATUS_AR.cancelled} / ${CONSULTATION_STATUS_AR.no_show}` },
];

// ─── Page ───────────────────────────────────────────────────────────────────

export default function ConsultationsPage() {
  const { isDark } = useTheme();
  const user = useUser();
  const searchParams = useSearchParams();
  // `?book=1` — the deep link the lawyer dashboard's «استشارة جديدة» quick
  // action carries. Called bare, with no Suspense wrapper, matching the
  // established pattern for statically-prerendered client pages in this
  // tree (dashboard/client/my-group/page.tsx, dashboard/client/requests/new).
  const bookParam = searchParams?.get("book") ?? null;
  const [showBooking, setShowBooking] = useState(bookParam === "1");
  // Owner v9, rule ح١: booking a walk-in client is an office tool — said from the start.
  const officeGate = useOfficeGateFor("office");
  const personalLock = useSpaceLock("personal"); // R30 Q17: his own plan, not his office's
  const bookingControl = officeControlState(officeGate);
  const lockAudience = officeLockAudienceOf(user.userType);
  const [tab, setTab] = useState<TabKey>("all");

  const [consultsRead, setConsultsRead] = useState<ListRead<LawyerConsultation> | null>(null);
  const [loading, setLoading] = useState(true);

  const loadConsultations = useCallback(() => {
    setLoading(true);
    getLawyerConsultations({ status: "all", limit: 200 }).then(setConsultsRead).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadConsultations();
    const handler = () => loadConsultations();
    window.addEventListener("nzamy-workflow-updated", handler);
    return () => window.removeEventListener("nzamy-workflow-updated", handler);
  }, [loadConsultations]);

  const listState = listViewState(loading, consultsRead);
  const items = itemsOf(consultsRead);
  const countersReady = listState === "ready" || listState === "empty";

  // "Today", computed inside an effect rather than at render time or in a
  // useState initializer — the SSR cached-date trap: a value baked in at
  // build/prerender time would freeze "اليوم" at whatever day the page was
  // last rendered on the server, not the viewer's actual day.
  const [todayYMD, setTodayYMD] = useState<string | null>(null);
  useEffect(() => {
    // Riyadh's day, matching localYMD above — not the browser's.
    setTodayYMD(saudiCalendarDate());
  }, []);

  const requestedCount = items.filter((c) => c.status === "requested").length;
  const scheduledCount = items.filter((c) => c.status === "scheduled").length;
  const completedCount = items.filter((c) => c.status === "completed").length;
  // A-49: only a booking still on the calendar counts for «اليوم».
  const todayCount = todayYMD === null ? 0 : items.filter((c) => c.status === "scheduled" && c.scheduledAt && localYMD(c.scheduledAt) === todayYMD).length;

  // «الاستشارة القادمة» — the earliest scheduled slot still ahead of now.
  // "Now" is likewise read inside an effect, never at render time.
  const [nowMs, setNowMs] = useState<number | null>(null);
  useEffect(() => { setNowMs(Date.now()); }, []);
  let nextConsult: LawyerConsultation | null = null;
  if (nowMs !== null) {
    const ahead = items.filter((c) => c.status === "scheduled" && c.scheduledAt && new Date(c.scheduledAt).getTime() >= nowMs);
    if (ahead.length > 0) {
      nextConsult = ahead.slice().sort((a, b) => (a.scheduledAt as string).localeCompare(b.scheduledAt as string))[0];
    }
  }

  const rows = sortConsultations(items.filter((c) => matchesTab(c, tab)));

  // ── Action modal — one instance, targeting whichever row/action was picked ──
  const [actionTarget, setActionTarget] = useState<{ consultation: LawyerConsultation; action: ConsultationAction } | null>(null);
  function handleActionDone() {
    setActionTarget(null);
    loadConsultations();
  }

  const card = isDark
    ? "rounded-2xl border border-white/[0.06] bg-zinc-900/60"
    : "rounded-2xl border border-slate-100 bg-white shadow-[0_2px_12px_-4px_rgba(0,0,0,0.06)]";

  return (
    <div className="max-w-3xl mx-auto space-y-5" dir="rtl">

      {/* Booking modal */}
      <AnimatePresence>
        {showBooking && bookingControl === "open" && <BookingModal space="personal" isDark={isDark} onClose={() => setShowBooking(false)} lawyerUserId={user.userId} sessionLoading={user.loading} />}
      </AnimatePresence>

      {/* Header */}
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className={`flex h-10 w-10 items-center justify-center rounded-2xl flex-shrink-0 ${isDark ? "bg-[#C8A762]/10 text-[#C8A762]" : "bg-[#0B3D2E]/10 text-[#0B3D2E]"}`}>
            <ChatDots size={20} weight="duotone" />
          </div>
          <div>
            <h1 className={`text-2xl font-bold ${isDark ? "text-white" : "text-slate-800"}`} style={{ fontFamily: "var(--font-brand)" }}>
              الاستشارات
            </h1>
            <p className={`text-[12px] ${isDark ? "text-zinc-500" : "text-slate-500"}`}>حجوزاتك واستشارات العملاء المُسندة إليك</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* ب8: the clients' messages — the lawyer's side of the request chat rooms (not a sidebar row: the owner keeps the menu as it is). */}
          <Link href="/dashboard/lawyer/messages"
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold border transition-colors ${isDark ? "border-white/10 text-zinc-200 hover:bg-white/[0.05]" : "border-slate-200 text-slate-700 hover:bg-slate-50"}`}>
            <ChatDots size={15} weight="bold" /> رسائل العملاء
          </Link>
          {bookingControl === "locked" ? (
            <OfficeLockedAction label="استشارة جديدة" plan={lockAudience} />
          ) : bookingControl === "open" ? (
          <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}
            onClick={() => setShowBooking(true)}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-[#0B3D2E] text-[#C8A762] hover:bg-[#0a3328] transition-colors">
            <Plus size={15} weight="bold" /> استشارة جديدة
            <SpaceLockChip space="personal" />
          </motion.button>
          ) : null}
        </div>
      </motion.div>

      {bookingControl === "locked" && (
        <div role="note" className={`${card} p-4 space-y-1.5 text-[12px] leading-6 ${isDark ? "text-zinc-400" : "text-slate-600"}`}>
          <p>{WALK_IN_BOOKING_LOCKED_AR}</p>
          <p>
            {NEZAMY_SERVICE_PATH_AR}{" "}
            <Link href="/services" className={`font-bold hover:underline ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>صفحة الخدمات</Link>
          </p>
        </div>
      )}

      {/* KPIs — withheld while loading/unreadable; a claimed zero over a
          failed read is how a lawyer misses that a client is waiting.
          Three of the four repeat a status the tab strip below already
          counts, so those three double as tab shortcuts instead of
          showing the same number twice (note ٢٥٧). */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {([
          { label: CONSULTATION_STATUS_AR.requested, value: requestedCount, icon: ChatDots, cls: isDark ? "bg-amber-500/10 text-amber-400" : "bg-amber-50 text-amber-600", needsToday: false, tabKey: "requested" as TabKey | null },
          { label: CONSULTATION_STATUS_AR.scheduled, value: scheduledCount, icon: CalendarCheck, cls: isDark ? "bg-blue-500/10 text-blue-400" : "bg-blue-50 text-blue-600", needsToday: false, tabKey: "scheduled" as TabKey | null },
          { label: "اليوم", value: todayCount, icon: Clock, cls: isDark ? "bg-[#C8A762]/10 text-[#C8A762]" : "bg-[#0B3D2E]/10 text-[#0B3D2E]", needsToday: true, tabKey: null as TabKey | null },
          { label: CONSULTATION_STATUS_AR.completed, value: completedCount, icon: CheckCircle, cls: isDark ? "bg-emerald-500/10 text-emerald-400" : "bg-emerald-50 text-emerald-700", needsToday: false, tabKey: "completed" as TabKey | null },
        ] as const).map((k, i) => {
          const Icon = k.icon;
          const ready = countersReady && (!k.needsToday || todayYMD !== null);
          const clickable = k.tabKey !== null;
          return (
            <motion.button key={i} type="button" disabled={!clickable}
              onClick={() => { if (k.tabKey) setTab(k.tabKey); }}
              initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
              className={`${card} p-4 flex items-center gap-3 text-start w-full ${clickable ? `cursor-pointer transition-colors ${isDark ? "hover:bg-white/[0.04]" : "hover:bg-slate-50"} ${tab === k.tabKey ? "ring-1 ring-royal/40" : ""}` : ""}`}>
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${k.cls}`}>
                <Icon size={16} weight="duotone" />
              </div>
              <div>
                <p className={`text-[16px] font-bold font-mono ${isDark ? "text-zinc-100" : "text-slate-800"}`}>{ready ? toArabicDigits(k.value) : "—"}</p>
                <p className={`text-[10px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>{k.label}</p>
              </div>
            </motion.button>
          );
        })}
      </div>

      {/* Next scheduled */}
      {nextConsult && (
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}
          className={`${card} p-5 border-royal/20 bg-royal/[0.03]`}>
          <div className="flex items-center gap-2 mb-3">
            <CalendarCheck size={15} weight="duotone" className="text-royal" />
            <p className={`text-[11px] font-bold uppercase tracking-wider ${isDark ? "text-zinc-500" : "text-slate-400"}`}>الاستشارة القادمة</p>
          </div>
          <div className="flex items-center gap-4">
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0 ${isDark ? "bg-royal/10" : "bg-royal/5"}`}>
              <User size={22} weight="duotone" className="text-royal" />
            </div>
            <div className="flex-1 min-w-0">
              <p className={`text-[15px] font-bold truncate ${isDark ? "text-zinc-100" : "text-slate-800"}`}>{nextConsult.clientName}</p>
              <p className={`text-[12px] truncate ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
                {nextConsult.title} · {CONSULTATION_MODE_AR[nextConsult.mode]}
                {nextConsult.durationMinutes !== null ? ` · ${toArabicDigits(nextConsult.durationMinutes)}د` : ""}
              </p>
            </div>
            <div className="text-left flex-shrink-0">
              <p className="text-[13px] font-bold text-royal">{formatScheduledAr(nextConsult.scheduledAt)}</p>
            </div>
          </div>
        </motion.div>
      )}

      {/* Tabs */}
      <div className="flex gap-1.5 flex-wrap">
        {TABS.map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`px-3 py-2 rounded-xl border text-[11px] font-semibold flex-shrink-0 transition-all ${tab === t.key ? "bg-royal text-white border-royal" : isDark ? "border-white/[0.06] text-zinc-500 hover:text-zinc-300" : "border-slate-100 text-slate-500 hover:border-royal/20"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {/* List — loading / unreadable / empty / ready are four distinct
          answers; «لا استشارات مطابقة» over a failed read is how a lawyer
          misses an appointment. */}
      <div className="space-y-2">
        {listState === "loading" && (
          <div className={`${card} p-8 flex flex-col items-center gap-3`}>
            <div className="inline-block w-7 h-7 rounded-full border-2 border-[#0B3D2E]/30 border-t-[#0B3D2E] animate-spin" />
            <p className={`text-[12px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>جارٍ تحميل الاستشارات…</p>
          </div>
        )}
        {listState === "unreadable" && (
          <div className={`${card} p-8 text-center`}>
            <Warning size={28} weight="duotone" className="mx-auto mb-2 text-red-500" />
            <p className={`text-[13px] font-bold ${isDark ? "text-zinc-300" : "text-slate-700"}`}>تعذّر تحميل الاستشارات</p>
            <p className={`text-[12px] mt-1 ${isDark ? "text-zinc-500" : "text-slate-400"}`}>هذه ليست قائمة فارغة — قد توجد استشارات لم تُقرأ.</p>
            <button onClick={loadConsultations}
              className="mt-3 inline-flex items-center gap-1.5 text-[12px] font-bold text-royal hover:underline">
              <ArrowClockwise size={13} /> إعادة المحاولة
            </button>
          </div>
        )}
        {listState === "empty" && (
          <div className={`${card} p-8 text-center`}>
            <ChatDots size={28} weight="duotone" className={`mx-auto mb-2 ${isDark ? "text-zinc-700" : "text-slate-300"}`} />
            <p className={`text-[13px] ${isDark ? "text-zinc-600" : "text-slate-400"}`}>{bookingControl === "open" ? "لا استشارات بعد — احجز الأولى أو انتظر حجوزات العملاء" : "لا استشارات بعد. تظهر هنا حجوزات العملاء."}</p>
          </div>
        )}
        {listState === "ready" && rows.length === 0 && (
          <div className={`${card} p-8 text-center`}>
            <p className={`text-[13px] ${isDark ? "text-zinc-600" : "text-slate-400"}`}>لا استشارات مطابقة لهذا التصنيف</p>
          </div>
        )}
        {listState === "ready" && rows.map((c) => (
          <ConsultCard key={c.id} c={c} isDark={isDark} card={card}
            convertLock={convertLocked(officeGate.locked, c, user.userId, personalLock.state === "locked")
              ? <OfficeLockedAction label="تحويل لقضية" plan={lockAudience} className="flex items-center gap-1 rounded-lg border border-amber-400/30 px-2.5 py-1.5 text-[11px] font-bold text-amber-600 hover:bg-amber-400/10 dark:text-amber-400" />
              : null}
            onAction={(action) => setActionTarget({ consultation: c, action })} />
        ))}
      </div>

      {/* Preparation tools — unrelated to the data source above, unchanged. */}
      <div className={`p-4 rounded-2xl border space-y-3 ${isDark ? "border-white/[0.07] bg-zinc-900/60" : "border-slate-200 bg-white"}`}>
        <div className="flex items-center gap-2">
          <Sparkle size={15} weight="fill" className="text-[#C8A762] flex-shrink-0" />
          <p className={`text-[12px] font-bold ${isDark ? "text-zinc-200" : "text-slate-700"}`}>
            أدوات تحضير الاستشارة
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {([
            { href: "/laws", label: "المكتبة القانونية", sub: "الأنظمة واللوائح النافذة", icon: BookOpen },
            { href: "/laws?tab=precedents", label: "السوابق والمبادئ القضائية", sub: "قسم المبادئ داخل المكتبة", icon: Scales },
            { href: "/ai/collector", label: "المجمّع البحثي", sub: "اجمع نصوصك ومسوداتك في مكان واحد", icon: Tray },
            { href: "/ai/legal-opinion", label: "المستشار AI", sub: "أداة منفصلة لصياغة رأي قانوني", icon: Sparkle },
          ] as const).map(tool => {
            const Icon = tool.icon;
            return (
              <Link key={tool.href} href={tool.href}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 transition-colors ${
                  isDark
                    ? "border-white/[0.06] hover:border-[#C8A762]/30 hover:bg-white/[0.03]"
                    : "border-slate-200 hover:border-[#C8A762]/40 hover:bg-amber-50/40"
                }`}>
                <Icon size={16} weight="duotone" className="text-[#C8A762] flex-shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className={`block text-[12px] font-bold ${isDark ? "text-zinc-200" : "text-slate-700"}`}>{tool.label}</span>
                  <span className={`block text-[10px] truncate ${isDark ? "text-zinc-500" : "text-slate-400"}`}>{tool.sub}</span>
                </span>
                <ArrowLeft size={12} className={`flex-shrink-0 ${isDark ? "text-zinc-600" : "text-slate-300"}`} />
              </Link>
            );
          })}
        </div>

        <p className={`text-[11px] leading-relaxed ${isDark ? "text-zinc-500" : "text-slate-500"}`}>
          <span className={`font-bold ${isDark ? "text-zinc-400" : "text-slate-600"}`}>حدود الأداة:</span>{" "}
          تحضير الاستشارة وتوثيقها يدويان — لا تولّد المنصة ملخصاً للجلسة تلقائياً ولا ترسله للعميل.
        </p>
      </div>

      <AnimatePresence>
        {actionTarget && (
          <ConsultationActionModal
            consultation={actionTarget.consultation}
            action={actionTarget.action}
            isDark={isDark}
            onClose={() => setActionTarget(null)}
            onDone={handleActionDone}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
