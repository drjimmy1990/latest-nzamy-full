"use client";

/**
 * «خطاب رسمي» — owner v9 (16 Dec 2026), rule ح١٢: «مسار خطاب إداري/تجاري مبسط فقط دون
 * عرائض ترافع أو صلاحيات محامٍ». Three kinds, no legal notice. Owner v10 (19 Dec
 * 2026), OWN18-07: a court paper is no longer refused; the server writes a
 * simplified outline, stamped, and this page adds «حوّل طلبك لمحامٍ من نظامي»
 * to the existing request form (the run id only; the form asks before
 * attaching it) — businessLetter.ts.
 */
import Link from "next/link";
import { useState } from "react";
import { EnvelopeSimple, Info, Sparkle } from "@phosphor-icons/react";
import AiHistoryList from "@/components/ai/AiHistoryList";
import { AiThinkingStage } from "@/components/ai/AiThinkingStage";
import PracticalInvitation from "@/components/ai/PracticalInvitation";
import ToolUsableGate from "@/components/ai/ToolUsableGate";
import AiResultActions from "@/components/AiResultActions";
import ToolPointsAvailable from "@/components/payments/ToolPointsAvailable";
import { useTheme } from "@/components/ThemeProvider";
import { useAiRun } from "@/hooks/useAiRun";
import { useToolDraft } from "@/hooks/useToolDraft";
import { isPracticalOutput } from "@/lib/ai/answerPresentation";
import {
  asksForCourtPaper, BUSINESS_LETTER_LAWYER_BUTTON_AR, BUSINESS_LETTER_NOTICE_AR, BUSINESS_LETTER_OUTLINE_AHEAD_AR,
  BUSINESS_LETTER_OUTLINE_NOTE_AR, BUSINESS_LETTER_TYPES, type BusinessLetterType,
} from "@/lib/ai/businessLetter";
import { invitationHref } from "@/lib/ai/lawyerInvitation";
import { aiToolLabelAr } from "@/lib/ai/toolLabels";
import { aiToolPointRange, aiToolPriceText } from "@/lib/ai/toolPointsDisplay";
import { COMMUNICATE_BODY_MAX, COMMUNICATE_TONES } from "@/lib/ai/tools";
import { draftChoice, draftText } from "@/lib/payments/topUpDraft";

export default function BusinessLetterTool() {
  return (
    <ToolUsableGate
      tool="business-letter"
      title="خطاب رسمي — غير متاح لحسابك الآن"
      description="خطاب إداري أو تجاري مبسّط لحسابات الشركات والمنشآت الصغيرة. لم يُفتح بعد لحسابك."
    >
      <BusinessLetterForm />
    </ToolUsableGate>
  );
}

function BusinessLetterForm() {
  const { isDark } = useTheme();
  const [type, setType] = useState<BusinessLetterType>("letter");
  const [tone, setTone] = useState<string>(COMMUNICATE_TONES[1]);
  const [recipient, setRecipient] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  // Back from a top-up: the letter as it was typed.
  useToolDraft("business-letter", (d) => {
    const t = draftChoice(d, "type", BUSINESS_LETTER_TYPES.map((k) => k.id));
    const tn = draftChoice(d, "tone", COMMUNICATE_TONES as readonly string[]);
    const r = draftText(d, "recipient");
    const s = draftText(d, "subject");
    const b = draftText(d, "body");
    if (t) setType(t);
    if (tn) setTone(tn);
    if (r) setRecipient((cur) => cur || r);
    if (s) setSubject((cur) => cur || s);
    if (b) setBody((cur) => cur || b);
  });
  const run = useAiRun("business-letter");
  const output = run.phase === "done" && typeof run.output?.text === "string" ? run.output.text : null;
  const outline = output !== null && run.output?.outline === true;
  // The server's own check (businessLetterInput), said before the press: it costs the same.
  const outlineAhead = body.trim() !== "" && asksForCourtPaper({ recipient, subject, body });
  const kind = BUSINESS_LETTER_TYPES.find((k) => k.id === type) ?? BUSINESS_LETTER_TYPES[0];

  function write() {
    if (!body.trim() || run.busy) return;
    void run.start("business-letter", {
      type,
      tone,
      recipient: recipient.trim() || null,
      subject: subject.trim() || null,
      body: body.trim(),
    });
  }

  const card = `rounded-2xl border p-5 ${isDark ? "border-white/10 bg-zinc-900/60" : "border-zinc-200 bg-white"}`;
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";
  const label = `mb-1.5 block text-[12px] font-semibold ${isDark ? "text-zinc-300" : "text-zinc-700"}`;
  const field = `w-full rounded-xl border px-3 py-2.5 text-[14px] outline-none focus:ring-2 focus:ring-[#0B3D2E] ${
    isDark ? "border-white/10 bg-zinc-800 text-white placeholder:text-zinc-500" : "border-zinc-200 bg-zinc-50 text-zinc-900 placeholder:text-zinc-400"
  }`;

  return (
    <div dir="rtl" className="mx-auto max-w-5xl space-y-5 px-4 py-6">
      <header>
        <h1 className={`flex items-center gap-2 text-2xl font-bold ${isDark ? "text-white" : "text-[#0B3D2E]"}`}>
          <EnvelopeSimple size={24} weight="duotone" /> خطاب رسمي
        </h1>
        <p className={`mt-1 flex items-start gap-1.5 text-[13px] leading-relaxed ${muted}`}>
          <Info size={15} className="mt-1 shrink-0" /> {BUSINESS_LETTER_NOTICE_AR}
        </p>
      </header>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <div className={`${card} space-y-4 lg:col-span-2`}>
          <fieldset>
            <legend className={label}>نوع الخطاب</legend>
            <div className="space-y-2">
              {BUSINESS_LETTER_TYPES.map((k) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => setType(k.id)}
                  aria-pressed={type === k.id}
                  className={`block w-full rounded-xl border px-3 py-2.5 text-start transition-colors ${
                    type === k.id
                      ? isDark ? "border-[#C8A762]/50 bg-[#C8A762]/10" : "border-[#0B3D2E]/40 bg-[#0B3D2E]/5"
                      : isDark ? "border-white/10 hover:bg-zinc-800" : "border-zinc-200 hover:bg-zinc-50"
                  }`}
                >
                  <span className={`block text-[13px] font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>{k.label}</span>
                  <span className={`block text-[11px] ${muted}`}>{k.hint}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor="bl-to" className={label}>إلى (اختياري)</label>
            <input id="bl-to" value={recipient} onChange={(e) => setRecipient(e.target.value)} maxLength={150} placeholder="اسم الجهة أو الشخص" className={field} />
          </div>
          <div>
            <label htmlFor="bl-subject" className={label}>الموضوع (اختياري)</label>
            <input id="bl-subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} placeholder="موضوع الخطاب" className={field} />
          </div>
          <div>
            <label htmlFor="bl-tone" className={label}>الأسلوب</label>
            <select id="bl-tone" value={tone} onChange={(e) => setTone(e.target.value)} className={field}>
              {COMMUNICATE_TONES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="bl-body" className={label}>ما الذي تريد قوله؟</label>
            <textarea
              id="bl-body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={5}
              maxLength={COMMUNICATE_BODY_MAX}
              placeholder="مثال: نطلب من المورد تسليم الدفعة الثانية خلال أسبوع، ونذكّره بموعد التسليم المتفق عليه."
              className={`${field} resize-none leading-relaxed`}
            />
          </div>
          {outlineAhead && (
            <p role="status" className={`rounded-xl border px-3 py-2 text-[12px] leading-relaxed ${isDark ? "border-amber-500/30 bg-amber-500/10 text-amber-300" : "border-amber-300 bg-amber-50 text-amber-800"}`}>
              {BUSINESS_LETTER_OUTLINE_AHEAD_AR}
            </p>
          )}
          <button
            type="button"
            onClick={write}
            disabled={!body.trim() || run.busy}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0B3D2E] py-2.5 text-[13px] font-bold text-white shadow-md disabled:opacity-40"
          >
            <Sparkle size={14} weight="fill" className="text-[#C8A762]" />
            {run.busy ? "جارٍ الكتابة..." : outlineAhead ? "اكتب الصياغة الأولية" : "اكتب الخطاب"}
          </button>
          <p className={`text-[11px] ${muted}`}>
            {aiToolPriceText("business-letter", "ar")}
            <ToolPointsAvailable tool="business-letter" price={aiToolPointRange("business-letter")[0]} leading=" · " recheck={run.phase} />
          </p>
          {run.phase === "error" && run.error && (
            <div role="alert" className={`text-[12px] leading-relaxed ${isDark ? "text-red-400" : "text-red-600"}`}>
              <p>{run.error}</p>
            </div>
          )}
          <p className={`text-[11px] leading-relaxed ${muted}`}>
            يُرسَل ما تكتبه إلى مزوّد ذكاء اصطناعي خارج المملكة لمعالجته؛ لا تُدخل بيانات شخصية لا تلزم الخطاب.
          </p>
        </div>

        <div className={`${card} min-h-[320px] space-y-3 lg:col-span-3`}>
          <p className={`text-[13px] font-semibold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>{outline ? "صياغة أولية مبسّطة" : kind.label}</p>
          <AiThinkingStage run={run} isDark={isDark} toolLabel={aiToolLabelAr("business-letter")} />
          {!output && !run.busy && (
            <p className={`py-16 text-center text-[13px] ${muted}`}>اختر نوع الخطاب واكتب ما تريد قوله، فيظهر الخطاب هنا.</p>
          )}
          {output && (
            <>
              {outline && (
                <p role="note" className={`rounded-xl border px-3 py-2 text-[12px] font-semibold leading-relaxed ${isDark ? "border-amber-500/30 bg-amber-500/10 text-amber-300" : "border-amber-300 bg-amber-50 text-amber-800"}`}>
                  {BUSINESS_LETTER_OUTLINE_NOTE_AR}
                </p>
              )}
              <pre className={`whitespace-pre-wrap break-words rounded-2xl border p-5 font-sans text-[14px] leading-relaxed ${isDark ? "border-white/[0.05] bg-zinc-800/40 text-zinc-200" : "border-zinc-100 bg-zinc-50 text-zinc-800"}`}>{output}</pre>
              <AiResultActions
                text={output}
                filename="nzamy-business-letter"
                title={outline ? "صياغة أولية مبسّطة" : kind.label}
                showCollector={false}
                showSaveToCase={false}
                runId={run.runId}
                letterhead={{ title: outline ? "صياغة أولية مبسّطة" : kind.label }}
              />
              {outline && (
                <Link
                  href={invitationHref("general", run.runId)}
                  className="inline-flex items-center justify-center rounded-xl bg-[#0B3D2E] px-4 py-2.5 text-[13px] font-bold text-white shadow-md hover:bg-[#0B3D2E]/90"
                >
                  {BUSINESS_LETTER_LAWYER_BUTTON_AR}
                </Link>
              )}
              {/* One button on an outline: the owner's, above. */}
              {!outline && isPracticalOutput(run.output) && <PracticalInvitation tool="business-letter" runId={run.runId} isDark={isDark} />}
              {run.chargedPoints > 0 && <p className={`text-[11px] ${muted}`}>خُصمت {run.chargedPoints} نقاط</p>}
            </>
          )}
        </div>
      </div>

      <section aria-label="آخر خطاباتك">
        <AiHistoryList isDark={isDark} tool="business-letter" recent />
      </section>
    </div>
  );
}
