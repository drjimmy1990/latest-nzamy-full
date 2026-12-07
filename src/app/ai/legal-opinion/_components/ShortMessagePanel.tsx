"use client";

/**
 * «رسالة قصيرة (بريد إلكتروني / واتساب)» — l28 Track M item B (owner ٩).
 *
 * The fourth option of «الخطابات والمراسلات» in «الرأي الفصل». It is what
 * /ai/communicate («المتحدث الذكي») did for a short message: the `communicate`
 * tool (5 points, lawyer and firm, the account's name as signature), unchanged
 * on the server. The long forms the old page also offered (formal letter,
 * notice, reply) are the three letter styles now, written by the
 * library-grounded letter wizard. Its own tool-status gate decides who runs it,
 * so it does not sit under the opinion's reservation lock (communicate is not
 * reserved: consultantBlocked false).
 */
import AiHistoryList from "@/components/ai/AiHistoryList";
import { motion } from "framer-motion";
import { useState } from "react";
import { Envelope, Sparkle, Copy, CheckCircle, CaretDown, WhatsappLogo } from "@phosphor-icons/react";
import AiResultActions from "@/components/AiResultActions";
import { useAiRun } from "@/hooks/useAiRun";
import { useToolDraft } from "@/hooks/useToolDraft";
import { draftChoice, draftText } from "@/lib/payments/topUpDraft";
import { AiThinkingStage } from "@/components/ai/AiThinkingStage";
import { aiToolLabelAr } from "@/lib/ai/toolLabels";
import { COMMUNICATE_BODY_MAX, COMMUNICATE_TONES, type CommunicateType } from "@/lib/ai/tools";
import ToolUsableGate from "@/components/ai/ToolUsableGate";
import ToolPointsAvailable from "@/components/payments/ToolPointsAvailable";
import { aiToolPointRange, aiToolPriceText } from "@/lib/ai/toolPointsDisplay";
import { SHORT_MESSAGE_TYPES } from "../_letters";

export default function ShortMessagePanel({ isDark }: { isDark: boolean }) {
  return (
    <ToolUsableGate
      tool="communicate"
      title="الرسالة القصيرة — قريباً"
      description="رسالة بريد إلكتروني أو واتساب بالنبرة التي تختارها. لم تُتح بعد لحسابك."
    >
      <ShortMessageForm isDark={isDark} />
    </ToolUsableGate>
  );
}

function ShortMessageForm({ isDark }: { isDark: boolean }) {
  const [commType, setCommType] = useState<CommunicateType>("email");
  const [tone, setTone] = useState<string>(COMMUNICATE_TONES[1]);
  const [recipient, setRecipient] = useState("");
  const [subject, setSubject] = useState("");
  const [context, setContext] = useState("");
  const [copied, setCopied] = useState(false);
  // l11 (T8-Q511a): back from a top-up, the message as it was typed
  useToolDraft("communicate", (d) => {
    const t = draftChoice(d, "type", SHORT_MESSAGE_TYPES.map((c) => c.id));
    const tn = draftChoice(d, "tone", COMMUNICATE_TONES as readonly string[]);
    const r = draftText(d, "recipient");
    const s = draftText(d, "subject");
    const b = draftText(d, "body");
    if (t) setCommType(t);
    if (tn) setTone(tn);
    if (r) setRecipient((cur) => cur || r);
    if (s) setSubject((cur) => cur || s);
    if (b) setContext((cur) => cur || b);
  });
  // The real tool (plan §5 L1): the server checks the role, the input and the
  // points, then n8n writes the message. No canned text, no timer.
  const run = useAiRun("communicate");
  const generating = run.busy;
  const output = run.phase === "done" && typeof run.output?.text === "string" ? run.output.text : null;

  function generate() {
    if (!context.trim() || generating) return;
    void run.start("communicate", {
      type: commType,
      tone,
      recipient: recipient.trim() || null,
      subject: subject.trim() || null,
      body: context.trim(),
    });
  }

  const selectedType = SHORT_MESSAGE_TYPES.find((t) => t.id === commType) ?? SHORT_MESSAGE_TYPES[0];
  const card = isDark ? "bg-zinc-900 border border-white/[0.06] rounded-2xl" : "bg-white border border-zinc-200/70 rounded-2xl";
  const input = `w-full rounded-xl border px-3 py-2.5 text-[13px] outline-none ${isDark
    ? "border-white/[0.08] bg-zinc-800 text-zinc-200 placeholder:text-zinc-500 focus:border-[#C8A762]/40"
    : "border-zinc-200 bg-zinc-50 text-zinc-800 placeholder:text-zinc-400 focus:border-[#0B3D2E]/40"}`;
  const labelCls = `block text-[11px] font-semibold mb-1.5 ${isDark ? "text-zinc-400" : "text-zinc-600"}`;

  return (
    <div dir="rtl">
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-5">
        {/* Form */}
        <div className="xl:col-span-2 space-y-4">
          <div className={`${card} p-4 shadow-sm`}>
            <p className={`text-[11px] font-bold mb-3 ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>القناة</p>
            <div className="space-y-1.5">
              {SHORT_MESSAGE_TYPES.map((t) => (
                <motion.button key={t.id} type="button" whileTap={{ scale: 0.98 }}
                  onClick={() => setCommType(t.id)}
                  aria-pressed={commType === t.id}
                  className={`w-full flex items-center justify-between rounded-xl px-3 py-2.5 text-[12px] border transition-colors ${commType === t.id
                    ? isDark ? "bg-[#0B3D2E]/40 border-[#0B3D2E]/50 text-emerald-300" : "bg-[#0B3D2E]/5 border-[#0B3D2E]/30 text-[#0B3D2E]"
                    : isDark ? "border-white/[0.06] hover:bg-zinc-800 text-zinc-400" : "border-zinc-200 hover:bg-zinc-50 text-zinc-600"
                  }`}>
                  <span>{t.label}</span>
                  <span className={`text-[10px] font-mono ${commType === t.id ? "text-[#C8A762]" : isDark ? "text-zinc-500" : "text-zinc-400"}`}>{t.channel}</span>
                </motion.button>
              ))}
            </div>
          </div>

          <div className={`${card} p-4 shadow-sm space-y-3`}>
            <div>
              <label className={labelCls}>إلى (اختياري)</label>
              <input value={recipient} onChange={(e) => setRecipient(e.target.value)} placeholder="اسم الجهة / الشخص" className={input} />
            </div>
            <div>
              <label className={labelCls}>الموضوع (اختياري)</label>
              <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="موضوع الرسالة" className={input} />
            </div>
            <div>
              <label className={labelCls}>الأسلوب</label>
              <div className="relative">
                <select value={tone} onChange={(e) => setTone(e.target.value)} className={`${input} appearance-none`}>
                  {COMMUNICATE_TONES.map((t) => <option key={t}>{t}</option>)}
                </select>
                <CaretDown size={12} className={`absolute end-3 top-1/2 -translate-y-1/2 pointer-events-none ${isDark ? "text-zinc-500" : "text-zinc-400"}`} />
              </div>
            </div>
            <div>
              <label className={labelCls}>ما الذي تريد قوله؟</label>
              <textarea value={context} onChange={(e) => setContext(e.target.value)}
                placeholder="مثال: تذكير العميل بموعد الجلسة يوم الأحد القادم وطلب إحضار أصل العقد والوكالة..."
                rows={4}
                maxLength={COMMUNICATE_BODY_MAX}
                className={`${input} resize-none p-3 leading-relaxed`}
              />
            </div>
            <motion.button type="button" whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}
              onClick={generate} disabled={!context.trim() || generating}
              className="w-full flex items-center justify-center gap-2 rounded-xl bg-[#0B3D2E] py-2.5 text-[13px] font-bold text-white shadow-md disabled:opacity-40">
              <Sparkle size={14} weight="fill" className="text-[#C8A762]" />
              {generating ? "جارٍ الكتابة..." : "اكتب الرسالة"}
            </motion.button>
            <p className={`text-[11px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
              {aiToolPriceText("communicate", "ar")}
              <ToolPointsAvailable tool="communicate" price={aiToolPointRange("communicate")[0]} leading=" · " recheck={run.phase} />
            </p>
            {run.phase === "error" && run.error && (
              <p role="alert" className={`text-[12px] leading-relaxed ${isDark ? "text-red-400" : "text-red-600"}`}>{run.error}</p>
            )}
            <p className={`text-[11px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
              يُرسَل ما تكتبه إلى مزوّد ذكاء اصطناعي خارج المملكة لمعالجته؛ لا تُدخل بيانات شخصية لا تلزم الرسالة.
            </p>
          </div>
        </div>

        {/* Output */}
        <div className="xl:col-span-3">
          <div className={`${card} min-h-[420px] overflow-hidden shadow-sm`}>
            <div className={`flex items-center justify-between px-5 py-3.5 border-b ${isDark ? "border-white/[0.06]" : "border-zinc-100"}`}>
              <div className="flex items-center gap-2">
                <Envelope size={14} className={isDark ? "text-zinc-400" : "text-zinc-500"} />
                <span className={`text-[13px] font-semibold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>{selectedType.label}</span>
              </div>
              {output && (
                <div className="flex items-center gap-1.5">
                  <motion.button type="button" whileHover={{ scale: 1.05 }} whileTap={{ scale: 0.97 }}
                    onClick={() => { navigator.clipboard.writeText(output); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
                    className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] border ${isDark ? "border-white/[0.07] bg-zinc-800 text-zinc-400" : "border-zinc-200 bg-zinc-50 text-zinc-500"}`}>
                    {copied ? <CheckCircle size={11} className="text-emerald-500" /> : <Copy size={11} />}
                    {copied ? "تم" : "نسخ"}
                  </motion.button>
                  {commType === "wa" && (
                    <a href={`https://wa.me/?text=${encodeURIComponent(output)}`} target="_blank" rel="noopener noreferrer"
                      className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] bg-[#25D366] text-white font-semibold">
                      <WhatsappLogo size={11} /> أرسل عبر واتساب
                    </a>
                  )}
                </div>
              )}
            </div>
            <div className="p-5">
              {/* P1-27: mounted whatever the phase — it renders while the run works,
                  and the links to follow a run still going after polling stops. */}
              <AiThinkingStage run={run} isDark={isDark} toolLabel={aiToolLabelAr("communicate")} />
              {!output && !generating ? (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <Envelope size={28} className={isDark ? "text-zinc-600 mb-3" : "text-zinc-300 mb-3"} />
                  <p className={`text-[13px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>اختر القناة واشرح ما تريد قوله</p>
                </div>
              ) : generating ? (
                null
              ) : (
                <>
                  <div className={`rounded-2xl p-5 ${isDark ? "bg-zinc-800/40 border border-white/[0.05]" : "bg-zinc-50 border border-zinc-100"}`}>
                    <pre className={`whitespace-pre-wrap font-sans text-[13px] leading-relaxed ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>{output}</pre>
                  </div>
                  <AiResultActions
                    text={output ?? ""}
                    filename={`communicate-${commType}`}
                    showVault
                    showHumanReview
                    className="justify-start mt-2"
                    letterhead={{ title: selectedType.label }}
                  />
                  {run.chargedPoints > 0 && (
                    <p className={`mt-2 text-[11px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>خُصمت {run.chargedPoints} نقاط</p>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
      {/* L11-log (batch l12): this tool's last five runs, own rows only. */}
      <section className="mt-6" aria-label="آخر معاملاتك في هذه الأداة">
        <AiHistoryList isDark={isDark} tool="communicate" recent />
      </section>
    </div>
  );
}
