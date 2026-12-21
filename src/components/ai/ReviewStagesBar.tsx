"use client";

/**
 * ReviewStagesBar — the stage bar over a finished AI result (SIM-3 / OP-5):
 * the steps already behind the user, then المراجعة (n/m parts approved) →
 * التحقق → التسليم, and the readiness the export will carry. One shell for the
 * simulator, the consultation and the letter. The steps are the user's own
 * review in the browser; REVIEW_HONESTY_AR says so under the bar.
 */
import { CheckCircle } from "@phosphor-icons/react";
import {
  READINESS_AR,
  REVIEW_HONESTY_AR,
  REVIEW_STEP_AR,
  currentReviewStep,
  readinessOf,
  type ReviewState,
  type ReviewStep,
} from "@/lib/ai/reviewStages";

const STEPS: ReviewStep[] = ["review", "verify", "deliver"];

export default function ReviewStagesBar({ done, state, isDark }: {
  /** The steps that produced the result, already behind the user (e.g. «بيانات القضية»). */
  done: readonly string[];
  state: ReviewState;
  isDark: boolean;
}) {
  const current = currentReviewStep(state);
  const at = STEPS.indexOf(current);
  const readiness = readinessOf(state);
  const chip = (state: "done" | "current" | "next") =>
    `inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ${
      state === "current"
        ? isDark ? "bg-[#C8A762]/15 text-[#C8A762]" : "bg-[#0B3D2E]/10 text-[#0B3D2E]"
        : state === "done"
          ? isDark ? "text-emerald-300" : "text-emerald-700"
          : isDark ? "text-zinc-500" : "text-zinc-400"
    }`;

  return (
    <nav aria-label="مراحل النتيجة" className={`rounded-2xl border p-3 print:hidden ${isDark ? "border-white/[0.06] bg-zinc-900" : "border-zinc-200/70 bg-white"}`}>
      <ol className="flex flex-wrap items-center gap-1">
        {done.map((label) => (
          <li key={label} className={chip("done")}><CheckCircle size={12} weight="fill" aria-hidden="true" />{label}</li>
        ))}
        {STEPS.map((step, i) => (
          <li key={step} aria-current={step === current ? "step" : undefined} className={chip(i < at ? "done" : i === at ? "current" : "next")}>
            {i < at && <CheckCircle size={12} weight="fill" aria-hidden="true" />}
            {REVIEW_STEP_AR[step]}
            {step === "review" && ` (${state.approved.toLocaleString("ar-SA")}/${state.parts.toLocaleString("ar-SA")})`}
          </li>
        ))}
      </ol>
      <p role="status" className={`mt-2 text-[11px] font-bold ${readiness === "ready" ? (isDark ? "text-emerald-300" : "text-emerald-700") : isDark ? "text-amber-300" : "text-amber-700"}`}>
        حالة الجاهزية: {READINESS_AR[readiness]}
      </p>
      <p className={`mt-0.5 text-[11px] leading-relaxed ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>{REVIEW_HONESTY_AR}</p>
    </nav>
  );
}

/** «اعتمد وتابع» on one part; pressed again, it takes the approval back. */
export function ApprovePartButton({ approved, onToggle, isDark }: { approved: boolean; onToggle: () => void; isDark: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={approved}
      onClick={onToggle}
      className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-[11px] font-bold print:hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${
        approved
          ? isDark ? "border-emerald-500/30 text-emerald-300" : "border-emerald-600/30 text-emerald-700"
          : isDark ? "border-[#C8A762]/40 text-[#C8A762] hover:bg-[#C8A762]/10" : "border-[#0B3D2E]/30 text-[#0B3D2E] hover:bg-[#0B3D2E]/5"
      }`}
    >
      {approved ? <><CheckCircle size={12} weight="fill" aria-hidden="true" />اعتمدتَه — اضغط للتراجع</> : "اعتمد وتابع"}
    </button>
  );
}

/** The verify step: open once every part is approved; the user confirms he read the library's verdicts. */
export function VerifyStepButton({ state, onVerify, isDark }: { state: ReviewState; onVerify: () => void; isDark: boolean }) {
  const step = currentReviewStep(state);
  if (step === "review") return null;
  return step === "verify" ? (
    <button type="button" onClick={onVerify}
      className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-[11px] font-bold text-white bg-gradient-to-r from-[#0B3D2E] to-[#1a6b50] print:hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762]`}>
      {state.unverified > 0 ? "قرأت ما لم تتحقق منه المكتبة — إلى التسليم" : "تحقّقت — إلى التسليم"}
    </button>
  ) : (
    <p className={`text-[11px] font-bold ${isDark ? "text-emerald-300" : "text-emerald-700"}`}>اكتمل التحقق — النسخ والتصدير يحملان حالة الجاهزية.</p>
  );
}
