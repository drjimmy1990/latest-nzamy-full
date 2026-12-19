"use client";

import { useEffect, useState } from "react";
import { latinAmountInput } from "@/lib/forms/latinDigits";
import { motion } from "framer-motion";
import Link from "next/link";
import { Warning, X } from "@phosphor-icons/react";
import {
  updateLawyerConsultation,
  deliverConsultationOpinion,
  convertConsultationToCase,
  ConsultationOverlapError,
  type LawyerConsultation,
} from "@/lib/services/lawyerConsultationsService";
import { describeDateAr } from "@/lib/services/hijri";
import {
  RIYADH_ZONE_LABEL_AR, formatClockAr, pastSlotMessageAr, riyadhSlotIso, riyadhWallClock,
} from "@/lib/services/consultationSchedule";
import DualDatePicker from "@/components/ui/DualDatePicker";
import { toArabicDigits } from "@/lib/services/arabicCount";
import LimitRefusalLink from "@/components/limits/LimitRefusalLink";
import {
  CONSULTATION_MODES,
  CONSULTATION_MODE_AR,
  CONSULTATION_OUTCOMES,
  CONSULTATION_OUTCOME_AR,
  consultationTransitionIssue,
  type ConsultationMode,
  type ConsultationOutcome,
  type ConsultationStatus,
} from "@/lib/services/consultationVocabulary";

/**
 * ConsultationActionModal.tsx
 * ─────────────────────────────────────────────────────────
 * One modal, six actions, all through lawyerConsultationsService. Mirrors
 * AddDeadlineModal / RecordStageOutcomeModal in chrome, but carries no
 * internal "done" screen: on success it calls `onDone` once and lets the
 * PARENT (ConsultationDetail) close it — the parent needs the fresh row to
 * update its own state before the modal disappears.
 */

export type ConsultationAction = "schedule" | "complete" | "cancel" | "no_show" | "opinion" | "convert";

interface Props {
  consultation: LawyerConsultation;
  action: ConsultationAction;
  isDark: boolean;
  onClose: () => void;
  onDone: (updated: LawyerConsultation, extra?: { caseRequestId?: string }) => void;
  // Optional — defaults to the lawyer dashboard so the spec's Props shape
  // stays intact for existing callers. ConsultationDetail already knows the
  // right base (it renders the same "القضية" link itself); pass it through
  // once a /dashboard/firm/consultations/[id] route exists so the
  // already-converted state below matches instead of hardcoding /lawyer/.
  basePath?: "/dashboard/lawyer" | "/dashboard/firm";
}

const DURATIONS = [30, 45, 60, 90, 120] as const;

// A-50: a re-schedule offers what a booking offers — «ai» is the AI-workspace
// channel, never a mode a lawyer books (consultations/page.tsx BOOKING_MODES).
const RESCHEDULE_MODES: ConsultationMode[] = CONSULTATION_MODES.filter((m) => m !== "ai");

// deliverConsultationOpinion always completes the consultation as a side
// effect — "opinion_delivered" and "converted_to_case" are outcomes the
// PLATFORM sets from those two dedicated actions, never something a lawyer
// picks by hand on the plain "complete" form.
const COMPLETE_OUTCOMES = CONSULTATION_OUTCOMES.filter(
  (o): o is Exclude<ConsultationOutcome, "opinion_delivered" | "converted_to_case"> =>
    o !== "opinion_delivered" && o !== "converted_to_case",
);

const ACTION_TARGET_STATUS: Record<ConsultationAction, ConsultationStatus | null> = {
  schedule: "scheduled",
  complete: "completed",
  cancel: "cancelled",
  no_show: "no_show",
  // Handled separately below — /opinion completes the consultation too, but
  // (like the route) skips the transition check entirely once the row is
  // already "completed" instead of refusing a same-status "transition".
  opinion: null,
  convert: null,
};

const ACTION_TITLE: Record<ConsultationAction, string> = {
  schedule: "جدولة الاستشارة",
  complete: "إتمام الاستشارة",
  cancel: "إلغاء الاستشارة",
  no_show: "تسجيل عدم حضور",
  opinion: "تسليم الرأي القانوني",
  convert: "تحويل الاستشارة إلى قضية",
};

const SUBMIT_LABEL: Record<ConsultationAction, string> = {
  schedule: "حفظ الموعد",
  complete: "إتمام الاستشارة",
  cancel: "تأكيد الإلغاء",
  no_show: "تأكيد",
  opinion: "تسليم الرأي القانوني",
  convert: "تحويل إلى قضية",
};

// The slot is a RIYADH wall-clock date + time (LIVE-F37). It used to be read
// and written in the BROWSER's zone (`new Date("YYYY-MM-DDTHH:mm")`), so a
// lawyer whose machine was not on Riyadh time saved, and was shown, a
// different hour from the one the client was told. consultationSchedule.ts
// converts with the fixed UTC+3 offset and never reads the machine's zone.

export default function ConsultationActionModal({ consultation, action, isDark, onClose, onDone, basePath = "/dashboard/lawyer" }: Props) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ── schedule ──
  // The day comes from the shared Hijri/Gregorian picker and the hour from a
  // time input. Kept as two halves so a day chosen before the hour is not
  // lost; joined, they are the same "YYYY-MM-DDTHH:mm" the old datetime-local
  // field produced. Both halves are Riyadh wall clock.
  const [scheduledDate, setScheduledDate] = useState(() => riyadhWallClock(consultation.scheduledAt)?.date ?? "");
  const [scheduledTime, setScheduledTime] = useState(() => riyadhWallClock(consultation.scheduledAt)?.time ?? "");
  // "Now" for the past-slot check (LIVE-F34), read on the client after mount
  // and again whenever the slot changes — never at render, never at SSR.
  const [nowMs, setNowMs] = useState<number | null>(null);
  useEffect(() => { setNowMs(Date.now()); }, [scheduledDate, scheduledTime]);
  // Set when the server answered 409 consultation_overlap (LIVE-F35); cleared
  // by any change to the slot, so a confirmation never carries over.
  const [overlapWarning, setOverlapWarning] = useState<string | null>(null);
  // Falls back to 60 only when the stored value isn't one of the offered
  // options — PATCH accepts any integer 5..480, so a row saved with e.g. 75
  // would otherwise leave the <select> matching nothing, silently rewriting
  // it to whichever option the browser defaults to on the next save.
  const [duration, setDuration] = useState<number>(
    consultation.durationMinutes !== null && (DURATIONS as readonly number[]).includes(consultation.durationMinutes)
      ? consultation.durationMinutes
      : 60,
  );
  const [mode, setMode] = useState<ConsultationMode>(consultation.mode);

  // ── complete ──
  const [outcome, setOutcome] = useState<ConsultationOutcome>(
    consultation.outcome && (COMPLETE_OUTCOMES as readonly string[]).includes(consultation.outcome)
      ? consultation.outcome
      : "advice_given",
  );
  const [feeSarText, setFeeSarText] = useState(consultation.feeSar !== null ? String(consultation.feeSar) : "");
  const [feePaid, setFeePaid] = useState(consultation.feePaid);

  // ── cancel ──
  const [cancelReason, setCancelReason] = useState(consultation.cancelledReason ?? "");

  // ── opinion ──
  const [opinionText, setOpinionText] = useState("");

  // ── convert ──
  const [convertTitle, setConvertTitle] = useState(`قضية من استشارة: ${consultation.title}`);
  // The case was made without the client's card: said before the dialog closes.
  const [converted, setConverted] = useState<{ updated: LawyerConsultation; caseRequestId: string; note: string } | null>(null);
  const close = () => (converted ? onDone(converted.updated, { caseRequestId: converted.caseRequestId }) : onClose());

  useEffect(() => { setOverlapWarning(null); }, [scheduledDate, scheduledTime, duration]);

  const scheduledAtIso = action === "schedule" ? riyadhSlotIso(scheduledDate, scheduledTime) : null;
  const scheduledAtDescribed = action === "schedule" && scheduledDate
    ? describeDateAr(scheduledDate)
    : null;
  const scheduledAtTime = action === "schedule" && scheduledAtIso
    ? `${formatClockAr(scheduledTime)} ${RIYADH_ZONE_LABEL_AR}`
    : null;
  // Mirrors the PATCH route: a NEW slot (or one being scheduled for the first
  // time) must be ahead of now; a scheduled row keeping its slot is not re-judged.
  const slotIsNew = consultation.status !== "scheduled"
    || !consultation.scheduledAt
    || Date.parse(consultation.scheduledAt) !== (scheduledAtIso ? Date.parse(scheduledAtIso) : NaN);
  const pastSlotIssue = action === "schedule" && scheduledAtIso && nowMs !== null && slotIsNew
    && Date.parse(scheduledAtIso) <= nowMs
    ? pastSlotMessageAr(nowMs)
    : null;
  const partialSlotIssue = action === "schedule" && (!!scheduledDate !== !!scheduledTime)
    ? "أدخل التاريخ والوقت معاً."
    : null;

  const targetStatus = ACTION_TARGET_STATUS[action];
  const genericTransitionIssue = targetStatus
    ? consultationTransitionIssue(consultation.status, targetStatus, {
        scheduledAt: action === "schedule" ? scheduledAtIso : consultation.scheduledAt,
      })
    : null;
  // /opinion mirrors the route exactly: once the row is already "completed"
  // the transition check is skipped rather than run against itself — the
  // vocabulary has no reflexive "completed → completed" allowance, so running
  // it here would show a false refusal for the single most common case (a
  // consultation the lawyer already marked complete, now getting its opinion).
  const opinionIssue = action === "opinion"
    ? consultation.status === "completed"
      ? null
      : consultationTransitionIssue(consultation.status, "completed", { scheduledAt: consultation.scheduledAt })
    : null;
  const transitionIssue = action === "opinion" ? opinionIssue : genericTransitionIssue;

  const inputCls = `w-full rounded-xl border px-3 py-2.5 text-[13px] outline-none ${
    isDark
      ? "border-white/[0.08] bg-zinc-800 text-zinc-200 focus:border-[#C8A762]"
      : "border-zinc-200 bg-zinc-50 text-zinc-800 focus:border-[#0B3D2E]"
  }`;
  const labelCls = `block text-[12px] font-semibold mb-1.5 ${isDark ? "text-zinc-300" : "text-zinc-700"}`;

  function chip(active: boolean, label: string, onClick: () => void, key: string) {
    return (
      <button
        key={key}
        type="button"
        onClick={onClick}
        className={`rounded-xl border py-2 px-2.5 text-[12px] font-bold transition-all ${
          active
            ? isDark ? "border-[#C8A762]/40 bg-[#C8A762]/10 text-[#C8A762]" : "border-[#0B3D2E]/30 bg-[#0B3D2E]/5 text-[#0B3D2E]"
            : isDark ? "border-white/[0.08] bg-zinc-800 text-zinc-400" : "border-slate-200 bg-white text-slate-500"
        }`}
      >
        {label}
      </button>
    );
  }

  const feeTrim = feeSarText.trim();
  const feeNumber = feeTrim === "" ? null : Number(feeTrim);
  const feeValid = feeTrim === "" || (Number.isFinite(feeNumber) && (feeNumber as number) >= 0);

  const opinionAlreadyDelivered = !!consultation.opinionDeliveredAt;
  const alreadyConverted = !!consultation.convertedCaseRequestId;

  const canSave = (() => {
    if (transitionIssue) return false;
    if (action === "schedule") return !!scheduledAtIso && !pastSlotIssue && !!duration && !!mode && mode !== "ai";
    if (action === "complete") return !!outcome && feeValid;
    if (action === "cancel") return true;
    if (action === "no_show") return true;
    if (action === "opinion") return !opinionAlreadyDelivered && !!opinionText.trim();
    if (action === "convert") return !alreadyConverted && !!convertTitle.trim();
    return false;
  })();

  async function handleSave(confirmOverlap = false) {
    if (!canSave || saving) return;
    setSaving(true);
    setError(null);
    try {
      if (action === "schedule") {
        // Re-checked against a fresh clock at the moment of saving; the
        // server applies the same rule and is the one that counts.
        if (scheduledAtIso && slotIsNew && Date.parse(scheduledAtIso) <= Date.now()) {
          throw new Error(pastSlotMessageAr(Date.now()));
        }
        let updated: LawyerConsultation;
        try {
          updated = await updateLawyerConsultation(consultation.id, {
            status: "scheduled",
            scheduledAt: scheduledAtIso,
            durationMinutes: duration,
            mode,
            ...(confirmOverlap ? { confirmOverlap: true } : {}),
          });
        } catch (err) {
          if (err instanceof ConsultationOverlapError) {
            setOverlapWarning(err.message);
            return;
          }
          throw err;
        }
        onDone(updated);
      } else if (action === "complete") {
        const updated = await updateLawyerConsultation(consultation.id, {
          status: "completed",
          outcome,
          // Blank means "clear" here, not "leave as-is" — the field is
          // prefilled from the current value, so an intentionally emptied
          // field is a decision to remove the fee, not silence.
          feeSar: feeTrim === "" ? null : feeNumber,
          feePaid,
        });
        onDone(updated);
      } else if (action === "cancel") {
        const updated = await updateLawyerConsultation(consultation.id, {
          status: "cancelled",
          cancelledReason: cancelReason.trim() || null,
        });
        onDone(updated);
      } else if (action === "no_show") {
        const updated = await updateLawyerConsultation(consultation.id, { status: "no_show" });
        onDone(updated);
      } else if (action === "opinion") {
        const updated = await deliverConsultationOpinion(consultation.id, opinionText.trim());
        onDone(updated);
      } else if (action === "convert") {
        const { consultation: updated, caseRequestId, clientCardNote } = await convertConsultationToCase(consultation.id, {
          title: convertTitle.trim(),
        });
        if (clientCardNote) {
          setConverted({ updated, caseRequestId, note: clientCardNote });
          return;
        }
        onDone(updated, { caseRequestId });
      }
    } catch (err) {
      console.error("[ConsultationActionModal] save failed:", err);
      setError(
        err instanceof Error && err.message
          ? `تعذّر الحفظ: ${err.message}`
          : "تعذّر الحفظ. تحقّق من الاتصال ثم أعد المحاولة.",
      );
    } finally {
      setSaving(false);
    }
  }

  const title = action === "schedule"
    ? (consultation.status === "scheduled" ? "إعادة الجدولة" : ACTION_TITLE.schedule)
    : ACTION_TITLE[action];
  const isDestructive = action === "cancel";
  const showFooterButton =
    (action !== "opinion" || !opinionAlreadyDelivered) &&
    (action !== "convert" || (!alreadyConverted && !converted));

  return (
    <motion.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0, y: 10 }}
        animate={{ scale: 1, opacity: 1, y: 0 }}
        exit={{ scale: 0.95, opacity: 0, y: -10 }}
        className={`w-full max-w-md rounded-3xl p-6 shadow-2xl max-h-[90vh] overflow-y-auto ${isDark ? "bg-zinc-900 border border-white/[0.08]" : "bg-white border border-slate-200"}`}
        dir="rtl"
      >
        <div className="flex items-center justify-between mb-5">
          <h3 className={`text-[16px] font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>{title}</h3>
          <button onClick={close} className={`flex h-7 w-7 items-center justify-center rounded-full ${isDark ? "bg-white/[0.07] text-zinc-400 hover:text-white" : "bg-zinc-100 text-zinc-500 hover:text-black"}`}>
            <X size={16} />
          </button>
        </div>

        {error && (
          <div className={`mb-4 rounded-xl px-3 py-2 text-[12px] font-semibold ${isDark ? "bg-red-500/10 text-red-400 border border-red-500/20" : "bg-red-50 text-red-600 border border-red-200"}`}>
            {error}
          </div>
        )}

        {transitionIssue && (
          <div className={`mb-4 flex items-start gap-2 rounded-xl px-3 py-2 text-[12px] font-semibold ${isDark ? "bg-amber-500/10 text-amber-400 border border-amber-500/20" : "bg-amber-50 text-amber-700 border border-amber-200"}`}>
            <Warning size={14} className="mt-0.5 shrink-0" /> <span>{transitionIssue}</span>
          </div>
        )}

        <div className="space-y-4">
          {action === "schedule" && (
            <>
              <div>
                <label className={labelCls}>الموعد <span className="text-red-500">*</span></label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <DualDatePicker label="تاريخ الموعد" value={scheduledDate} onChange={setScheduledDate} className={inputCls} />
                  <input type="time" aria-label="وقت الموعد" value={scheduledTime} onChange={(e) => setScheduledTime(e.target.value)} className={inputCls} />
                </div>
                {scheduledAtDescribed && (
                  <p className={`mt-1.5 text-[11px] font-semibold ${isDark ? "text-emerald-300" : "text-emerald-700"}`}>
                    {scheduledAtDescribed}{scheduledAtTime ? ` · ${scheduledAtTime}` : ""}
                  </p>
                )}
                <p className={`mt-1 text-[11px] ${isDark ? "text-zinc-500" : "text-slate-500"}`}>الوقت {RIYADH_ZONE_LABEL_AR}.</p>
                {(partialSlotIssue || pastSlotIssue) && (
                  <p className="mt-1.5 text-[11px] font-semibold text-red-500">{partialSlotIssue ?? pastSlotIssue}</p>
                )}
                {overlapWarning && (
                  <div className={`mt-2 rounded-xl px-3 py-2 text-[12px] font-semibold ${isDark ? "bg-amber-500/10 text-amber-400 border border-amber-500/20" : "bg-amber-50 text-amber-700 border border-amber-200"}`}>
                    <p>{overlapWarning}</p>
                    <button type="button" onClick={() => handleSave(true)} disabled={saving}
                      className="mt-2 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700 disabled:opacity-60">
                      حفظ رغم التعارض
                    </button>
                  </div>
                )}
              </div>
              <div>
                <label className={labelCls}>المدة</label>
                <select value={duration} onChange={(e) => setDuration(Number(e.target.value))} className={inputCls}>
                  {DURATIONS.map((d) => <option key={d} value={d}>{toArabicDigits(d)} دقيقة</option>)}
                </select>
              </div>
              <div>
                <label className={labelCls}>طريقة الاستشارة</label>
                {mode === "ai" && <p role="status" className="mb-2 text-xs text-amber-700 dark:text-amber-300">لا يمكن حجز موعد مع الذكاء الاصطناعي. اختر وسيلة تواصل مع المحامي لإكمال الجدولة.</p>}
                <div className="grid grid-cols-3 gap-2">
                  {RESCHEDULE_MODES.map((m) => chip(mode === m, CONSULTATION_MODE_AR[m], () => setMode(m), m))}
                </div>
              </div>
            </>
          )}

          {action === "complete" && (
            <>
              <div>
                <label className={labelCls}>نتيجة الاستشارة</label>
                <div className="grid grid-cols-1 gap-2">
                  {COMPLETE_OUTCOMES.map((o) => chip(outcome === o, CONSULTATION_OUTCOME_AR[o], () => setOutcome(o), o))}
                </div>
              </div>
              <div>
                <label className={labelCls}>الأتعاب (ر.س)</label>
                <input value={feeSarText} onChange={(e) => setFeeSarText(latinAmountInput(e.target.value))} inputMode="decimal" dir="ltr" placeholder="اختياري" className={inputCls} />
                {!feeValid && <p className="mt-1.5 text-[11px] font-semibold text-red-500">قيمة الأتعاب يجب أن تكون رقماً غير سالب.</p>}
              </div>
              <label className={`flex items-center gap-2 text-[12px] font-semibold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>
                <input type="checkbox" checked={feePaid} onChange={(e) => setFeePaid(e.target.checked)} className="accent-[#0B3D2E]" />
                مسدَّدة
              </label>
            </>
          )}

          {action === "cancel" && (
            <div>
              <label className={labelCls}>سبب الإلغاء (اختياري)</label>
              <textarea rows={3} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} className={`${inputCls} resize-none`} />
            </div>
          )}

          {action === "no_show" && (
            <p className={`text-[13px] ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>سيُسجَّل عدم حضور العميل لهذه الاستشارة.</p>
          )}

          {action === "opinion" && (
            opinionAlreadyDelivered ? (
              <div>
                <p className={`text-[12px] mb-2 ${isDark ? "text-zinc-500" : "text-slate-500"}`}>سُلِّم الرأي القانوني مسبقاً — لا يمكن التراجع.</p>
                <div className={`rounded-xl border p-3 text-[13px] whitespace-pre-wrap leading-relaxed ${isDark ? "border-white/[0.08] bg-white/[0.03] text-zinc-300" : "border-slate-200 bg-slate-50 text-slate-700"}`}>
                  {consultation.opinionText}
                </div>
              </div>
            ) : (
              <div>
                <label className={labelCls}>نص الرأي القانوني <span className="text-red-500">*</span></label>
                <textarea rows={8} value={opinionText} onChange={(e) => setOpinionText(e.target.value)} className={`${inputCls} resize-none`} />
                <p className={`mt-1.5 text-[11px] font-semibold ${isDark ? "text-amber-400" : "text-amber-700"}`}>
                  يُسلَّم للعميل فوراً ويُختم وقت التسليم — لا يمكن التراجع
                </p>
              </div>
            )
          )}

          {action === "convert" && (
            converted ? (
              <div role="status" className="space-y-3">
                <p className={`text-[13px] leading-6 ${isDark ? "text-zinc-200" : "text-slate-700"}`}>{converted.note}</p>
                <LimitRefusalLink message={converted.note} className="text-[12px] text-royal" />
                <button type="button" onClick={close} className="w-full rounded-xl bg-[#0B3D2E] py-2.5 text-[13px] font-bold text-[#C8A762] hover:bg-[#092e22]">
                  حسناً
                </button>
              </div>
            ) : alreadyConverted ? (
              <div className="space-y-2">
                <p className={`text-[12px] ${isDark ? "text-zinc-400" : "text-slate-600"}`}>حُوِّلت هذه الاستشارة إلى قضية بالفعل.</p>
                <Link href={`${basePath}/cases/${consultation.convertedCaseRequestId}`} className="inline-block text-[12px] font-bold text-royal hover:underline">
                  افتح القضية
                </Link>
              </div>
            ) : (
              <div>
                <label className={labelCls}>عنوان القضية</label>
                <input value={convertTitle} onChange={(e) => setConvertTitle(e.target.value)} className={inputCls} />
                <p className={`mt-1.5 text-[11px] ${isDark ? "text-zinc-500" : "text-slate-500"}`}>
                  تُنشأ قضية جديدة مربوطة بهذه الاستشارة والموكّل، مرّة واحدة فقط
                </p>
              </div>
            )
          )}

          {showFooterButton && (
            <button
              onClick={() => handleSave()}
              disabled={saving || !canSave}
              className={`w-full rounded-xl py-2.5 text-[13px] font-bold transition mt-2 ${
                saving || !canSave
                  ? isDark ? "bg-zinc-800 text-zinc-500 cursor-not-allowed" : "bg-slate-100 text-slate-400 cursor-not-allowed"
                  : isDestructive
                    ? "bg-red-600 text-white hover:bg-red-700"
                    : "bg-[#0B3D2E] text-[#C8A762] hover:bg-[#092e22]"
              }`}
            >
              {saving ? "جارٍ الحفظ..." : SUBMIT_LABEL[action]}
            </button>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
