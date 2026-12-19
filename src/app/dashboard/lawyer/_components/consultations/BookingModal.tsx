"use client";

/**
 * BookingModal.tsx — «جدولة استشارة جديدة», moved unchanged out of the lawyer's
 * consultations page (owner v10, 19 Dec 2026, R30 Q17) so the firm's
 * consultations page can open the same form: a consultation booked there is the
 * office's, one booked from the lawyer's page is the member's own.
 */
import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  ChatDots, CalendarCheck, CheckCircle, ArrowRight, Video,
  Phone, ChatCircle, Sparkle, Buildings, X, NotePencil,
  HouseSimple, Scales, Warning, ArrowLeft,
} from "@phosphor-icons/react";
import { isSupabaseMode } from "@/lib/services/api";
import { createWorkflowId } from "@/lib/workflowStore";
import { getLawyerClients, type LawyerClient } from "@/lib/services/lawyerClientsService";
import { mutateConsultationSlot, ConsultationOverlapError } from "@/lib/services/lawyerConsultationsService";
import { RIYADH_ZONE_LABEL_AR, checkDayTimeSlot, formatClockAr } from "@/lib/services/consultationSchedule";
import { describeDateAr } from "@/lib/services/hijri";
import { CONSULTATION_STATUS_AR, CONSULTATION_MODE_AR, type ConsultationMode } from "@/lib/services/consultationVocabulary";
import { toArabicDigits } from "@/lib/services/arabicCount";
import { saudiCalendarDate } from "@/lib/services/enactmentCountdown";
import DualDatePicker from "@/components/ui/DualDatePicker";
import { useWorkSpace } from "@/hooks/useWorkSpace";
import { cardInSpace, type WorkSpace } from "@/lib/nav/workSpace";
import SpaceNoteLine from "../SpaceNoteLine";
import { bookingDateError } from "../../consultations/_bookingDate";
import SpaceLockGate from "@/components/limits/SpaceLockGate";

// ─── Booking modal config ──────────────────────────────────────────────────

type BookingStep = "type" | "mode" | "datetime" | "confirm";

const CONSULT_TYPES = [
  { id: "legal-opinion", label: "رأي قانوني", icon: Scales },
  { id: "contract", label: "مراجعة عقد", icon: NotePencil },
  { id: "case-followup", label: "متابعة قضية", icon: Scales },
  { id: "company", label: "استشارة تأسيس شركة", icon: Buildings },
  { id: "general", label: "استشارة عامة", icon: ChatDots },
];

const DURATIONS = [30, 45, 60, 90, 120];

// "ai" is the AI-workspace consultation channel (receiver="ai_workspace"),
// never something a lawyer books on a client's behalf here.
const BOOKING_MODES: ConsultationMode[] = ["video", "voice", "text", "in-person"];

export const MODE_ICON = {
  ai: Sparkle,
  video: Video,
  voice: Phone,
  text: ChatCircle,
  "in-person": HouseSimple,
};

export const MODE_CHIP_CLS: Record<ConsultationMode, string> = {
  ai: "text-fuchsia-500 bg-fuchsia-500/10",
  video: "text-blue-500 bg-blue-500/10",
  voice: "text-emerald-500 bg-emerald-500/10",
  text: "text-violet-500 bg-violet-500/10",
  "in-person": "text-amber-500 bg-amber-500/10",
};

// ─── Booking Modal ──────────────────────────────────────────────────────────

/** The form opens only in a space his plan reaches. */
export default function BookingModal(props: Parameters<typeof BookingForm>[0]) {
  return (
    <SpaceLockGate space={props.space} what="consultation" isDark={props.isDark} onClose={props.onClose}>
      <BookingForm {...props} />
    </SpaceLockGate>
  );
}

function BookingForm({ space, isDark, onClose, lawyerUserId, sessionLoading = false }: {
  /**
   * Whose consultation this is (owner v10, 19 Dec 2026, R30 Q17): "firm" from
   * the firm's consultations page, "personal" from the member's own. Required:
   * a screen that forgot it would show the office a private consultation.
   */
  space: WorkSpace;
  isDark: boolean;
  onClose: () => void;
  lawyerUserId?: string;
  /** useUser().loading — while true, a missing lawyerUserId means "not read yet", not "no session". */
  sessionLoading?: boolean;
}) {
  const { twoSpaces, spaceScope } = useWorkSpace(space);
  // Saudi civil date, read in the browser after mount — never a module-level
  // `new Date()` or an SSR-rendered value (the modal can be server-rendered
  // open via ?book=1, and a cached HTML `min` would be a stale day; see the
  // SSR cached-date trap). Until it is set, `min` is simply absent and
  // handleConfirm re-checks against a fresh date anyway.
  const [todayYMD, setTodayYMD] = useState("");
  useEffect(() => { setTodayYMD(saudiCalendarDate()); }, []);
  const [step, setStep] = useState<BookingStep>("type");
  const [consultType, setConsultType] = useState("");
  const [mode, setMode] = useState<ConsultationMode | "">("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [duration, setDuration] = useState(60);
  const [clientName, setClientName] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // "Now" for the same-day past-time check (LIVE-F34) — read in the browser
  // after mount and again whenever the date or time changes; never at render.
  const [nowMs, setNowMs] = useState<number | null>(null);
  useEffect(() => { setNowMs(Date.now()); }, [date, time]);
  // The server's 409 overlap warning (LIVE-F35), cleared by any slot change.
  const [overlapWarning, setOverlapWarning] = useState<string | null>(null);
  useEffect(() => { setOverlapWarning(null); }, [date, time, duration]);

  // Optional client picker (Phase 2 — public.lawyer_clients). Only cards
  // ("source: 'card'") are offered: a "profile" row has no id in
  // lawyer_clients yet, so it cannot be linked via lawyerClientId. The
  // free-text name field below stays the fallback path when nothing is
  // picked, or while the list is loading/unreadable — same pattern as
  // AddCaseModal.tsx.
  const [allCards, setClientCards] = useState<LawyerClient[]>([]);
  const clientCards = allCards.filter((c) => cardInSpace(c, space, twoSpaces));
  const [clientsLoading, setClientsLoading] = useState(true);
  const [clientsUnreadable, setClientsUnreadable] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const read = await getLawyerClients();
      if (cancelled) return;
      if (!read.ok) {
        setClientsUnreadable(true);
        setClientsLoading(false);
        return;
      }
      setClientCards(read.items.filter((c) => c.source === "card"));
      setClientsLoading(false);
    })();
    return () => { cancelled = true; };
  }, []);

  function handleClientPick(id: string) {
    setSelectedClientId(id);
    const picked = clientCards.find((c) => c.id === id);
    if (picked) setClientName(picked.name);
  }

  const steps: BookingStep[] = ["type", "mode", "datetime", "confirm"];
  const stepIdx = steps.indexOf(step);

  /**
   * Why the footer button is gated.
   *
   * Nothing in this form was required: «التالي» only ever advanced, and the
   * payload then filled in whatever the lawyer had skipped —
   * `title: consultLabel || "استشارة قانونية"`, `name: clientName || "عميل"`
   * and, worst of the three, `mode: mode ? … : "video"`. A booking made
   * without touching step 2 was persisted as a video call and read back as one:
   * «فيديو» on the card and in the mode breakdown. That is an invented fact
   * about an appointment with a real client, not a blank.
   *
   * Only the three fields that were being substituted are required. The date
   * and the time deliberately are NOT: they go through as "" and the trigger
   * leaves the consultation "requested" (بانتظار الجدولة) instead of
   * "scheduled" until a real one is set. `duration` likewise — 60 is
   * preselected in front of the lawyer and repeated on the confirm summary,
   * so it is a disclosed default, not a substitution.
   *
   * This gate is client-side; the guard in `handleConfirm` is what actually
   * keeps a substituted value out of the row.
   */
  const missingLabel = !consultType
    ? "اختر نوع الاستشارة للمتابعة."
    : !clientName.trim()
      ? "اكتب اسم العميل للمتابعة."
      : null;
  // CODE-F31 / LIVE-F34: the date and the time are judged TOGETHER, against
  // Riyadh now. Both blank is allowed and means an unscheduled request
  // («بانتظار الجدولة»); one without the other, or a slot that has already
  // passed — earlier today included — is refused. The server applies the
  // same rule (consultationSchedule.ts).
  const slot = nowMs === null ? null : checkDayTimeSlot(date, time, nowMs);
  const dateError = bookingDateError(date, todayYMD) ?? (slot?.kind === "invalid" ? slot.error : null);
  const hasSlot = !!date && !!time;
  // T28-13: the confirm step used to be clickable before useUser() had
  // resolved, so an early click hit the «تعذّر التحقق من الجلسة» refusal in
  // handleConfirm although the session was fine — it just had not loaded yet.
  // While it is loading the button waits instead; only a session that has
  // finished loading with no user id still reaches that refusal.
  const blockedReason =
    step === "type" ? missingLabel
      : step === "mode" ? (!mode ? "اختر طريقة الاستشارة للمتابعة." : null)
        : step === "datetime" ? dateError
          : step === "confirm" ? (!consultType || !clientName.trim() || !mode
            ? "ارجع وأكمل نوع الاستشارة واسم العميل وطريقة الاستشارة."
            : dateError
              ? dateError
              : sessionLoading && !lawyerUserId
                ? "جارٍ التحقق من جلستك…"
                : null)
            : null;

  const handleConfirm = async (confirmOverlap = false) => {
    setError(null);
    setSubmitting(true);
    try {
      const consultLabel = CONSULT_TYPES.find((t) => t.id === consultType)?.label;
      if (!consultLabel || !clientName.trim() || !mode) {
        throw new Error("أكمل نوع الاستشارة واسم العميل وطريقة الاستشارة قبل التأكيد.");
      }
      const pastDate = bookingDateError(date, saudiCalendarDate());
      if (pastDate) throw new Error(pastDate);
      // Re-checked with a fresh clock at the moment of saving.
      const freshSlot = checkDayTimeSlot(date, time, Date.now());
      if (freshSlot.kind === "invalid") throw new Error(freshSlot.error);

      const pickedClient = selectedClientId ? clientCards.find((c) => c.id === selectedClientId) ?? null : null;
      // When a card is picked, carry its contact details into `requester` —
      // the same jsonb the lawyer/consultations route hydrates clientName/
      // clientEmail/clientPhone from when there is no platform account to
      // read a profile off of (see _shared.ts:hydrateConsultations). Blank
      // fields are simply omitted rather than sent as null.
      const requester = pickedClient
        ? {
            name: pickedClient.name,
            ...(pickedClient.phone ? { phone: pickedClient.phone } : {}),
            ...(pickedClient.email ? { email: pickedClient.email } : {}),
            role: pickedClient.clientType === "company" ? "company" : "individual",
            tier: "free",
          }
        : { name: clientName.trim(), role: "individual", tier: "free" };

      const payload = {
        id: createWorkflowId(),
        type: "consultation",
        title: consultLabel,
        description: notes || "",
        receiver: "lawyer",
        status: "pending_assignment",
        requester,
        payment: { amount: 0, status: "not_required" },
        sourcePath: "",
        ...spaceScope,
        assignedTo: lawyerUserId ?? null,
        metadata: { day: date, time, mode, duration },
        ...(pickedClient ? { lawyerClientId: pickedClient.id } : {}),
      };

      if (!isSupabaseMode) {
        // Demo build has no API routes. Module-level constant, so this branch is
        // eliminated from the production bundle the six lawyer accounts use.
        throw new Error("جدولة الاستشارات غير متاحة في هذا الوضع.");
      }
      if (!lawyerUserId) {
        // Refuse rather than write an unassigned row: an unowned booking is
        // readable by every other verified lawyer (see the marketplace
        // browse policy on service_requests). An unresolved session here is
        // rare, but guessing means another lawyer reading this booking.
        throw new Error("تعذّر التحقق من الجلسة. أعد تحميل الصفحة ثم حاول مرة أخرى.");
      }

      try {
        await mutateConsultationSlot<{ data: unknown }>(
          "/api/v1/service-requests",
          "POST",
          confirmOverlap ? { ...payload, confirmOverlap: true } : payload,
        );
      } catch (e) {
        if (e instanceof ConsultationOverlapError) {
          setOverlapWarning(e.message);
          setSubmitting(false);
          return;
        }
        throw e;
      }
      window.dispatchEvent(new CustomEvent("nzamy-workflow-updated"));
      setSubmitting(false);
      onClose();
    } catch (e: any) {
      console.error("[consultations] booking confirm failed:", e);
      setError(e?.message || "تعذّر تأكيد الاستشارة. حاول مرة أخرى.");
      setSubmitting(false);
    }
  };

  const inputCls = `w-full rounded-xl border px-3 py-2.5 text-[13px] outline-none ${isDark ? "border-white/[0.07] bg-zinc-800 text-zinc-200 placeholder:text-zinc-600" : "border-zinc-200 bg-zinc-50 text-zinc-800 placeholder:text-zinc-400"}`;
  const labelCls = `block text-[11px] font-semibold mb-1 ${isDark ? "text-zinc-500" : "text-slate-500"}`;

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.5)", backdropFilter: "blur(4px)" }}>
      <motion.div initial={{ scale: 0.96, y: 16 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.96 }}
        className={`w-full max-w-md ${isDark ? "bg-zinc-900 border border-white/[0.08]" : "bg-white border border-slate-100 shadow-2xl"} rounded-3xl overflow-hidden`}>
        {/* Modal header */}
        <div className={`flex items-center gap-3 px-5 py-4 border-b ${isDark ? "border-white/[0.06]" : "border-slate-100"}`}>
          <div className="w-8 h-8 rounded-xl bg-[#0B3D2E] flex items-center justify-center flex-shrink-0">
            <CalendarCheck size={15} weight="duotone" className="text-[#C8A762]" />
          </div>
          <div className="flex-1">
            <p className={`text-[14px] font-bold ${isDark ? "text-zinc-100" : "text-slate-800"}`}>جدولة استشارة جديدة</p>
            <p className={`text-[10px] ${isDark ? "text-zinc-500" : "text-slate-400"}`}>
              الخطوة {stepIdx + 1} من {steps.length}
            </p>
          </div>
          <button onClick={onClose} className={`w-7 h-7 rounded-lg flex items-center justify-center ${isDark ? "hover:bg-zinc-800" : "hover:bg-slate-100"}`}>
            <X size={14} className={isDark ? "text-zinc-500" : "text-slate-400"} />
          </button>
        </div>

        {/* Progress bar */}
        <div className={`h-1 ${isDark ? "bg-zinc-800" : "bg-slate-100"}`}>
          <motion.div animate={{ width: `${((stepIdx + 1) / steps.length) * 100}%` }}
            className="h-full bg-[#0B3D2E]" transition={{ duration: 0.4 }} />
        </div>

        {/* Content */}
        <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
          <SpaceNoteLine what="consultation" space={space} isDark={isDark} onNavigate={onClose} />
          <AnimatePresence mode="wait">

            {/* Step 1: Type */}
            {step === "type" && (
              <motion.div key="type" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} className="space-y-3">
                <p className={`text-[12px] font-bold ${isDark ? "text-zinc-400" : "text-slate-500"}`}>نوع الاستشارة</p>
                <div className="space-y-2">
                  {CONSULT_TYPES.map(ct => {
                    const Icon = ct.icon;
                    return (
                      <button key={ct.id} onClick={() => setConsultType(ct.id)}
                        className={`w-full flex items-center gap-3 p-3 rounded-xl border text-start transition-all ${
                          consultType === ct.id
                            ? isDark ? "border-[#0B3D2E]/60 bg-[#0B3D2E]/15" : "border-[#0B3D2E]/30 bg-[#0B3D2E]/5"
                            : isDark ? "border-white/[0.06] hover:border-white/[0.12]" : "border-slate-200 hover:border-slate-300"
                        }`}>
                        <Icon size={18} weight="duotone" className={consultType === ct.id ? "text-[#0B3D2E] dark:text-emerald-400" : isDark ? "text-zinc-500" : "text-slate-400"} />
                        <span className={`text-[13px] font-semibold ${consultType === ct.id ? isDark ? "text-zinc-100" : "text-slate-800" : isDark ? "text-zinc-400" : "text-slate-600"}`}>{ct.label}</span>
                        {consultType === ct.id && <CheckCircle size={14} weight="fill" className="text-[#0B3D2E] dark:text-emerald-400 ms-auto" />}
                      </button>
                    );
                  })}
                </div>

                {!clientsUnreadable && (clientsLoading || clientCards.length > 0) && (
                  <div>
                    <label className={labelCls}>اختيار من قائمة الموكّلين (اختياري)</label>
                    <select
                      value={selectedClientId}
                      onChange={(e) => handleClientPick(e.target.value)}
                      disabled={clientsLoading}
                      className={inputCls}
                    >
                      <option value="">
                        {clientsLoading ? "جارٍ تحميل الموكّلين..." : "— بدون اختيار (اكتب الاسم يدوياً) —"}
                      </option>
                      {clientCards.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className={labelCls}>اسم العميل</label>
                  <input value={clientName}
                    onChange={e => { setClientName(e.target.value); if (selectedClientId) setSelectedClientId(""); }}
                    placeholder="اسم العميل أو الجهة..."
                    className={inputCls} />
                </div>
              </motion.div>
            )}

            {/* Step 2: Mode */}
            {step === "mode" && (
              <motion.div key="mode" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} className="space-y-3">
                <p className={`text-[12px] font-bold ${isDark ? "text-zinc-400" : "text-slate-500"}`}>طريقة الاستشارة</p>
                <div className="grid grid-cols-2 gap-2">
                  {BOOKING_MODES.map(m => {
                    const Icon = MODE_ICON[m];
                    const active = mode === m;
                    const chipCls = MODE_CHIP_CLS[m].split(" ");
                    return (
                      <button key={m} onClick={() => setMode(m)}
                        className={`flex flex-col items-center gap-2 p-4 rounded-2xl border transition-all ${
                          active
                            ? isDark ? "border-[#0B3D2E]/60 bg-[#0B3D2E]/15" : "border-[#0B3D2E]/30 bg-[#0B3D2E]/5"
                            : isDark ? "border-white/[0.06]" : "border-slate-200"
                        }`}>
                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center ${active ? "bg-[#0B3D2E]" : chipCls[1]}`}>
                          <Icon size={18} weight="duotone" className={active ? "text-white" : chipCls[0]} />
                        </div>
                        <span className={`text-[12px] font-bold ${active ? isDark ? "text-zinc-100" : "text-slate-800" : isDark ? "text-zinc-400" : "text-slate-500"}`}>
                          {CONSULTATION_MODE_AR[m]}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div>
                  <p className={`text-[11px] font-bold mb-2 ${isDark ? "text-zinc-500" : "text-slate-500"}`}>مدة الاستشارة</p>
                  <div className="flex gap-2">
                    {DURATIONS.map(d => (
                      <button key={d} onClick={() => setDuration(d)}
                        className={`flex-1 py-2 rounded-xl border text-[11px] font-bold transition-all ${
                          duration === d
                            ? "bg-[#0B3D2E] text-white border-[#0B3D2E]"
                            : isDark ? "border-white/[0.07] text-zinc-500" : "border-slate-200 text-slate-500"
                        }`}>
                        {toArabicDigits(d)}د
                      </button>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}

            {/* Step 3: Date & Time */}
            {step === "datetime" && (
              <motion.div key="datetime" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} className="space-y-4">
                <p className={`text-[12px] font-bold ${isDark ? "text-zinc-400" : "text-slate-500"}`}>الموعد</p>
                <div className="space-y-3">
                  <div>
                    <label className={labelCls}>التاريخ</label>
                    <DualDatePicker label="تاريخ الاستشارة" value={date} min={todayYMD || undefined} onChange={setDate} className={inputCls} />
                  </div>
                  <div>
                    <label className={labelCls}>الوقت ({RIYADH_ZONE_LABEL_AR})</label>
                    <input type="time" value={time} onChange={e => setTime(e.target.value)} className={inputCls} />
                    <p className={`mt-1 text-[10.5px] ${isDark ? "text-zinc-500" : "text-slate-500"}`}>
                      اترك التاريخ والوقت فارغين لحفظ طلب غير مجدول «{CONSULTATION_STATUS_AR.requested}»، أو أدخلهما معاً لموعد مؤكد.
                    </p>
                  </div>
                  <div>
                    <label className={labelCls}>ملاحظات (اختياري)</label>
                    <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3}
                      placeholder="تفاصيل إضافية عن موضوع الاستشارة..."
                      className={`${inputCls} resize-none`} />
                  </div>
                </div>
              </motion.div>
            )}

            {/* Step 4: Confirm */}
            {step === "confirm" && (
              <motion.div key="confirm" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} className="space-y-4">
                <p className={`text-[12px] font-bold ${isDark ? "text-zinc-400" : "text-slate-500"}`}>تأكيد الاستشارة</p>
                <div className={`${isDark ? "bg-zinc-800 border border-white/[0.06]" : "bg-slate-50 border border-slate-100"} rounded-2xl p-4 space-y-3`}>
                  {[
                    { label: "العميل", value: clientName || "غير محدد" },
                    { label: "النوع", value: CONSULT_TYPES.find(t => t.id === consultType)?.label ?? "—" },
                    { label: "الوسيلة", value: mode ? CONSULTATION_MODE_AR[mode] : "—" },
                    { label: "المدة", value: `${toArabicDigits(duration)} دقيقة` },
                    // CODE-F31: the summary says which of the two this is —
                    // an unscheduled request, or a confirmed slot in Riyadh time.
                    { label: "الحالة بعد الحفظ", value: hasSlot ? `${CONSULTATION_STATUS_AR.scheduled} — موعد مؤكد` : `${CONSULTATION_STATUS_AR.requested} — طلب غير مجدول` },
                    { label: "التاريخ", value: date ? (describeDateAr(date) ?? date) : "—" },
                    { label: "الوقت", value: time ? `${formatClockAr(time) ?? time} ${RIYADH_ZONE_LABEL_AR}` : "—" },
                  ].map(row => (
                    <div key={row.label} className={`flex justify-between text-[12px] pb-2 border-b last:border-0 last:pb-0 ${isDark ? "border-white/[0.04]" : "border-slate-100"}`}>
                      <span className={isDark ? "text-zinc-500" : "text-slate-400"}>{row.label}</span>
                      <span className={`font-semibold ${isDark ? "text-zinc-200" : "text-slate-700"}`}>{row.value}</span>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Footer */}
        <div className={`px-5 py-4 border-t ${isDark ? "border-white/[0.06]" : "border-slate-100"}`}>
          {blockedReason && (
            <p className={`text-[11px] font-semibold mb-2.5 ${isDark ? "text-amber-400" : "text-amber-700"}`}>
              {blockedReason}
            </p>
          )}
          <div className="flex items-center gap-3">
            {stepIdx > 0 && (
              <button onClick={() => setStep(steps[stepIdx - 1])}
                className={`flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-[12px] font-semibold ${isDark ? "border-white/[0.06] text-zinc-400" : "border-slate-200 text-slate-500"}`}>
                <ArrowRight size={13} /> السابق
              </button>
            )}
            <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }}
              disabled={submitting || blockedReason !== null}
              onClick={() => {
                if (stepIdx < steps.length - 1) setStep(steps[stepIdx + 1]);
                else handleConfirm();
              }}
              className="flex-1 flex items-center justify-center gap-2 rounded-xl bg-[#0B3D2E] px-5 py-2.5 text-[13px] font-bold text-[#C8A762] disabled:opacity-60 disabled:cursor-not-allowed">
              {/* «تأكيد الجدولة» only when there IS a slot to confirm (CODE-F31). */}
              {step === "confirm" ? <><CheckCircle size={15} weight="fill" /> {submitting ? "جارٍ الحفظ..." : hasSlot ? "تأكيد الجدولة" : "حفظ كطلب غير مجدول"}</> : <>التالي <ArrowLeft size={13} /></>}
            </motion.button>
          </div>
          {overlapWarning && (
            <div className={`mt-3 rounded-xl px-3 py-2 text-[11px] font-semibold ${isDark ? "bg-amber-500/10 text-amber-400 border border-amber-500/20" : "bg-amber-50 text-amber-700 border border-amber-200"}`}>
              <p>{overlapWarning}</p>
              <button type="button" onClick={() => handleConfirm(true)} disabled={submitting}
                className="mt-2 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700 disabled:opacity-60">
                حفظ رغم التعارض
              </button>
            </div>
          )}
        </div>

        {/* Error banner */}
        {error && (
          <div className={`mx-5 mb-4 p-3 rounded-xl flex items-center gap-2 text-[11px] font-semibold ${isDark ? "bg-red-500/10 border border-red-500/20 text-red-400" : "bg-red-50 border border-red-200 text-red-700"}`}>
            <Warning size={14} weight="fill" className="flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </motion.div>
    </motion.div>
  );
}
