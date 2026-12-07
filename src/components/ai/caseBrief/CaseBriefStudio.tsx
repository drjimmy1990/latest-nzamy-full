"use client";

import { useState, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useRouter } from "next/navigation";
import {
  CloudArrowUp, X, Robot, FileMagnifyingGlass, Warning,
  CheckCircle, ArrowSquareOut, Gavel, BookOpen, Clock,
  SealWarning, Lightbulb, ChatCircleDots,
  FileText, PencilSimple, MagnifyingGlass, Brain, ListChecks, Copy, UserCircle, CurrencyCircleDollar, UsersThree,
  DownloadSimple,
} from "@phosphor-icons/react";
import { useTheme } from "@/components/ThemeProvider";
import AiResultActions from "@/components/AiResultActions";
import AssistIndicatorNote from "@/components/ai/AssistIndicatorNote";
import SendWithContextMenu from "@/components/ai/SendWithContextMenu";
import Link from "next/link";
import { useAiRun } from "@/hooks/useAiRun";
import { useToolDraft } from "@/hooks/useToolDraft";
import { draftRows, draftText } from "@/lib/payments/topUpDraft";
import { useToolUsable } from "@/hooks/useToolUsable";
import DashboardComingSoon from "@/components/ui/DashboardComingSoon";
import { AiThinkingStage } from "@/components/ai/AiThinkingStage";
import { aiToolLabelAr } from "@/lib/ai/toolLabels";
import { RUN_HELD_MESSAGE_AR } from "@/lib/ai/runPageView";
import { RUN_STILL_RUNNING_CODE } from "@/lib/ai/aiRunClient";
import { uploadDocumentFile } from "@/lib/services/documentService";
import { CASE_BRIEF_FILES, CASE_BRIEF_PRICES, CASE_BRIEF_SMALL_PAGES } from "@/lib/ai/tools";
import ToolPointsAvailable from "@/components/payments/ToolPointsAvailable";
import { DRAFTER_TRANSCRIPT_URL, sessionStorageOrNull, writeTranscriptHandoff } from "@/lib/ai/transcriptHandoff";
import { ASSISTANT_HANDOFF_MAX_CHARS } from "@/lib/ai/assistantHandoff";
import {
  CASE_BRIEF_MD_EXPORT_AR,
  CASE_BRIEF_MD_FILENAME,
  CASE_BRIEF_SEND_TO_DRAFTER_AR,
  CASE_BRIEF_TITLE_AR,
  asCaseBrief,
  caseBriefAssistantText,
  caseBriefMarkdown,
  caseBriefText,
  type CaseBriefResult,
} from "./caseBriefExport";

// ─── Types ─────────────────────────────────────────────────────────────────────

type BriefStep = "intake" | "processing" | "result";

// The brief's shape (CaseBriefResult) and asCaseBrief live in caseBriefExport.ts
// (l28 item E), beside the case file they export.

/** One file the lawyer added: uploaded to their vault first, then sent by id. */
interface BriefFile {
  key: string;
  name: string;
  status: "uploading" | "ready" | "error";
  id?: string;
  error?: string;
}

const ACCEPTED = ".pdf,.png,.jpg,.jpeg,.webp";
const ACCEPTED_MIME = /^(application\/pdf|image\/(png|jpe?g|webp))$/;

/**
 * l28 item E (owner ٩): «تصدير ملف القضية المنقّح (.md)» — the case file as
 * Markdown (caseBriefExport.ts), never raw JSON. Not 0 ms before revoking:
 * Safari and older Firefox read the blob after click() returns (downloadIcs.ts).
 */
function downloadCaseBriefMarkdown(brief: CaseBriefResult): void {
  const url = URL.createObjectURL(new Blob([caseBriefMarkdown(brief)], { type: "text/markdown;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = CASE_BRIEF_MD_FILENAME;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

const RELATED_TOOLS = [
  { id: "draft", href: "/ai/draft", label: "الصائغ القانوني", desc: "صياغة مذكرات ولوائح", icon: PencilSimple },
  { id: "wargaming", href: "/ai/wargaming", label: "محاكي القضايا", desc: "تقييم قوة الموقف", icon: Gavel },
  { id: "legal-opinion", href: "/ai/legal-opinion", label: "الرأي الفصل", desc: "دراسة قانونية معمّقة", icon: Brain },
  // l28 item A (owner ٩): the quick question is a mode of «المستشار القانوني الذكي».
  { id: "quick-answer", href: "/ai/assistant?mode=quick", label: "المستشار القانوني الذكي", desc: "سؤال قانوني سريع", icon: ChatCircleDots },
  // l28 item F (owner ٩): the review tab of «الصائغ القانوني».
  { id: "brief-check", href: "/ai/draft?tab=review", label: "فاحص المذكرات", desc: "فحص المذكرة الجاهزة", icon: FileMagnifyingGlass },
  { id: "templates", href: "/ai/templates", label: "مكتبة القوالب", desc: "نماذج مذكرات جاهزة", icon: FileText },
];

// ─── Assessment config ─────────────────────────────────────────────────────────

const ASSESS_CFG = {
  strong: { label: "قوي", color: "text-emerald-500", bg: "bg-emerald-500/10", border: "border-emerald-500/20" },
  medium: { label: "متوسط", color: "text-amber-500", bg: "bg-amber-500/10", border: "border-amber-500/20" },
  weak:   { label: "ضعيف", color: "text-red-500",  bg: "bg-red-500/10",  border: "border-red-500/20"  },
};
const UNRATED_ASSESS = { label: "لم يُحدَّد في التحليل", color: "text-zinc-500", bg: "bg-zinc-500/10", border: "border-zinc-500/20" };

// ─── Page ──────────────────────────────────────────────────────────────────────

/**
 * The tool's mode is "off" by default and a run would answer 423, so the studio reads
 * tool-status first (src/hooks/useToolUsable.ts): no price and no form until the
 * server says this caller may run it.
 */
export default function CaseBriefStudio() {
  const { isDark } = useTheme();
  const usable = useToolUsable("case-brief");
  if (usable === null) {
    return <p role="status" dir="rtl" className={`py-16 text-center text-[12px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>جارٍ التحقق…</p>;
  }
  if (!usable) {
    return (
      <DashboardComingSoon
        title={`${CASE_BRIEF_TITLE_AR} — قريباً`}
        description="تقرأ مرفقات قضيتك وتخرج منها موجزاً منظماً. لم تُتح بعد لحسابك."
        backHref="/ai"
      />
    );
  }
  return <CaseBriefTool />;
}

function CaseBriefTool() {
  const { isDark } = useTheme();
  const [chatInput,  setChatInput]  = useState("");
  const [files,      setFiles]      = useState<BriefFile[]>([]);
  const [dragging,   setDragging]   = useState(false);
  // L7 (plan §5 wave 3): a background job. The server checks the files,
  // counts their pages, charges the tier, and n8n reads them; the hook polls
  // until the brief is back.
  const run = useAiRun("case-brief");
  // The page follows the job: its brief, its wait, or the form (with the
  // server's reason after a refusal) — never a canned report.
  const result = run.phase === "done" ? asCaseBrief(run.output) : null;
  const step: BriefStep = result ? "result" : run.busy ? "processing" : "intake";
  const [copied,     setCopied]     = useState(false);
  const [generateClientRequests, setGenerateClientRequests] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);
  // l11 (T8-Q511a): back from a top-up, the note and the files already
  // uploaded (they stay stored; they are not uploaded again)
  useToolDraft("case-brief", (d) => {
    const note = draftText(d, "role_note");
    if (note) setChatInput((cur) => cur || note);
    if (d.want_requests === false) setGenerateClientRequests(false);
    const kept = (draftRows(d, "files", CASE_BRIEF_FILES.max) ?? []).filter((f) => f.id && f.name);
    if (kept.length > 0) {
      setFiles((cur) => (cur.length > 0 ? cur : kept.map((f) => ({ key: `draft-${f.id}`, name: f.name, status: "ready" as const, id: f.id }))));
    }
  });


  const card = isDark
    ? "bg-zinc-900 border border-white/[0.06] rounded-2xl"
    : "bg-white border border-zinc-200/70 rounded-2xl shadow-sm";

  // Each file goes to the lawyer's vault (its own row, owner-checked by the
  // server) as soon as it is chosen; the run sends the vault ids.
  function handleFiles(newFiles: FileList | null) {
    if (!newFiles) return;
    for (const f of Array.from(newFiles)) {
      const key = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      if (!ACCEPTED_MIME.test(f.type)) {
        setFiles(prev => [...prev, { key, name: f.name, status: "error", error: "PDF أو صورة فقط (ملف Word: احفظه PDF)" }]);
        continue;
      }
      setFiles(prev => [...prev, { key, name: f.name, status: "uploading" }]);
      uploadDocumentFile(f)
        .then(doc => setFiles(prev => prev.map(x => (x.key === key ? { ...x, status: "ready", id: doc.id } : x))))
        .catch((err: Error) => setFiles(prev => prev.map(x => (x.key === key ? { ...x, status: "error", error: err.message || "تعذّر الرفع" } : x))));
    }
  }

  const readyIds = files.filter(f => f.status === "ready" && f.id).map(f => f.id as string);
  const uploading = files.some(f => f.status === "uploading");
  const canRun = readyIds.length > 0 && readyIds.length <= CASE_BRIEF_FILES.max && !uploading && chatInput.trim().length >= 3;

  function runBrief() {
    if (!canRun) return;
    void run.start("case-brief", { role_note: chatInput.trim(), want_requests: generateClientRequests }, { fileIds: readyIds }, {
      role_note: chatInput.trim(),
      want_requests: generateClientRequests,
      files: files.filter((f) => f.status === "ready" && f.id).map((f) => ({ id: f.id as string, name: f.name })),
    });
  }

  const assess = result ? (result.assessment && ASSESS_CFG[result.assessment]) || UNRATED_ASSESS : null;

  return (
    <div className={`max-w-4xl mx-auto p-5 md:p-8 space-y-6 ${isDark ? "text-zinc-100" : "text-zinc-900"}`} dir="rtl">

      {/* Header */}
      <div>
        <div className="flex items-center gap-2 mb-1">
          <div className="w-8 h-8 rounded-xl bg-[#0B3D2E]/10 flex items-center justify-center">
            <Robot size={18} weight="duotone" className="text-[#0B3D2E] dark:text-[#C8A762]" />
          </div>
          {/* l28 item E (owner ٩): «إحاطة القضية وطلبات الموكل» is the tool's name (toolLabels.ts); it replaces the owner-٤٤١ name. */}
          <h1 className={`text-xl font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>
            {aiToolLabelAr("case-brief")}
          </h1>
        </div>
        <p className={`text-[13px] ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>
          المساعد القانوني الذكي. ارفع أوراق القضية (أحكام، مذكرات، عقود) وسيقوم بقراءتها، تلخيص الوقائع، واستخراج نقاط القوة والضعف لتقديم إحاطة شاملة في ثوانٍ.
        </p>
      </div>

      {/* Intake (Chat + Upload) + Processing + Result */}
      <AnimatePresence mode="wait">

        {/* ── Intake ── */}
        {step === "intake" && (
          <motion.div key="intake" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="space-y-4">
            
            {/* Options Toggle */}
            <div className="flex justify-end">
              <label className={`flex items-center gap-3 cursor-pointer group px-4 py-2.5 rounded-2xl border transition-all ${
                generateClientRequests 
                  ? isDark ? "bg-[#C8A762]/10 border-[#C8A762]/30" : "bg-[#0B3D2E]/5 border-[#0B3D2E]/20" 
                  : isDark ? "bg-zinc-900 border-white/[0.08]" : "bg-white border-zinc-200 shadow-sm"
              }`}>
                <div className="flex items-center gap-2">
                  <ListChecks size={16} weight="duotone" className={generateClientRequests ? (isDark ? "text-[#C8A762]" : "text-[#0B3D2E]") : (isDark ? "text-zinc-500" : "text-zinc-400")} />
                  <span className={`text-[12px] font-bold select-none transition-colors ${generateClientRequests ? (isDark ? "text-zinc-200" : "text-zinc-800") : (isDark ? "text-zinc-500" : "text-zinc-500")}`}>
                    تحليل النواقص وتوليد طلبات للعميل
                  </span>
                </div>
                <div className={`relative w-9 h-5 rounded-full transition-colors ${generateClientRequests ? (isDark ? "bg-[#C8A762]" : "bg-[#0B3D2E]") : (isDark ? "bg-white/[0.1]" : "bg-zinc-200")}`}>
                  <motion.div
                    layout
                    className="absolute top-0.5 bottom-0.5 w-4 rounded-full bg-white shadow-sm"
                    initial={false}
                    animate={{
                      left: generateClientRequests ? "2px" : "calc(100% - 18px)"
                    }}
                    transition={{ type: "spring", stiffness: 500, damping: 30 }}
                  />
                </div>
                <input
                  type="checkbox"
                  className="hidden"
                  checked={generateClientRequests}
                  onChange={(e) => setGenerateClientRequests(e.target.checked)}
                />
              </label>
            </div>

            {run.phase === "error" && run.error && (
              <p role="alert" className={`rounded-2xl border px-4 py-3 text-[12px] leading-relaxed ${isDark ? "border-red-900/40 bg-red-900/10 text-red-400" : "border-red-200 bg-red-50 text-red-600"}`}>
                {run.error}
              </p>
            )}
            {run.phase === "error" && <AiThinkingStage run={run} isDark={isDark} toolLabel={aiToolLabelAr("case-brief")} />}
            {run.phase === "review" && (
              <p role="status" className={`rounded-2xl border px-4 py-3 text-[12px] ${isDark ? "border-amber-900/40 bg-amber-900/10 text-amber-400" : "border-amber-200 bg-amber-50 text-amber-700"}`}>
                {RUN_HELD_MESSAGE_AR}
              </p>
            )}

            {/* Chat Input */}
            <div className={`rounded-3xl border p-4 transition-all ${isDark ? "border-white/[0.08] bg-zinc-900 focus-within:border-[#C8A762]/50 focus-within:bg-[#C8A762]/[0.02]" : "border-zinc-200 bg-white focus-within:border-[#0B3D2E]/50 focus-within:bg-[#0B3D2E]/[0.02] shadow-sm"}`}>
              <textarea
                value={chatInput}
                onChange={e => setChatInput(e.target.value)}
                placeholder="اشرح هنا: ما هو دورك في هذه القضية (مثلاً مدعي، مدعى عليه، طرف أول)؟ وما الذي تبحث عنه تحديداً في هذه الأوراق؟"
                rows={4}
                className={`w-full resize-none text-[14px] bg-transparent outline-none placeholder:text-zinc-500 ${isDark ? "text-zinc-100" : "text-zinc-800"}`}
              />
            </div>

            {/* Drop zone */}
            <div
              onDragOver={e => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={e => { e.preventDefault(); setDragging(false); handleFiles(e.dataTransfer.files); }}
              onClick={() => inputRef.current?.click()}
              className={`cursor-pointer rounded-3xl border-2 border-dashed p-8 text-center transition-all ${
                dragging
                  ? isDark ? "border-[#C8A762]/60 bg-[#C8A762]/5" : "border-[#0B3D2E]/50 bg-[#0B3D2E]/5"
                  : isDark ? "border-white/[0.08] hover:border-[#C8A762]/30" : "border-zinc-200 hover:border-[#0B3D2E]/30"
              }`}
            >
              <input ref={inputRef} type="file" multiple className="hidden" accept={ACCEPTED} onChange={e => { handleFiles(e.target.files); e.target.value = ""; }} />
              <div className={`mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl ${isDark ? "bg-white/[0.05]" : "bg-zinc-100"}`}>
                <CloudArrowUp size={28} className={isDark ? "text-zinc-500" : "text-zinc-400"} />
              </div>
              <p className={`font-bold text-[14px] mb-1 ${isDark ? "text-zinc-200" : "text-zinc-700"}`}>ارفع أوراق القضية هنا</p>
              <p className={`text-[12px] ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>
                PDF أو صور (والصفحات الممسوحة تُقرأ) — حتى {CASE_BRIEF_FILES.max.toLocaleString("ar-SA")} ملفات و{CASE_BRIEF_FILES.maxPages.toLocaleString("ar-SA")} صفحة
              </p>
            </div>

            {/* Files list */}
            {files.length > 0 && (
              <div className={`${card} p-4 space-y-2`}>
                <p className={`text-[11px] font-black uppercase tracking-wider mb-3 ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>{files.length} ملف مرفق</p>
                {files.map((f) => (
                  <div key={f.key} className={`flex items-center gap-3 px-3 py-2.5 rounded-xl ${isDark ? "bg-white/[0.03]" : "bg-zinc-50"}`}>
                    <FileText size={14} className={isDark ? "text-zinc-500" : "text-zinc-400"} />
                    <p className={`flex-1 text-[12px] truncate ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>{f.name}</p>
                    <span className={`text-[10px] ${f.status === "error" ? "text-red-500" : f.status === "ready" ? "text-emerald-500" : isDark ? "text-zinc-500" : "text-zinc-400"}`}>
                      {f.status === "uploading" ? "جارٍ الرفع..." : f.status === "ready" ? "جاهز" : f.error}
                    </span>
                    <button onClick={() => setFiles(prev => prev.filter(x => x.key !== f.key))} className={`w-5 h-5 flex items-center justify-center rounded ${isDark ? "hover:bg-white/[0.07] text-zinc-600" : "hover:bg-zinc-200 text-zinc-400"}`}>
                      <X size={10} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* CTA. Not while a run may still be going: running it again would be a second charge. */}
            {run.code !== RUN_STILL_RUNNING_CODE && (<>
            <motion.button
              whileHover={{ scale: 1.01 }} whileTap={{ scale: 0.98 }}
              onClick={runBrief}
              disabled={!canRun || run.busy}
              className="w-full flex items-center justify-center gap-2 py-4 rounded-2xl bg-[#0B3D2E] text-[#C8A762] font-bold text-[15px] disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
            >
              <Robot size={18} weight="duotone" />
              ابدأ الإحاطة
            </motion.button>
            <p className={`text-[11px] leading-relaxed text-center ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>
              {CASE_BRIEF_PRICES.small.toLocaleString("ar-SA")} نقطة حتى {CASE_BRIEF_SMALL_PAGES.toLocaleString("ar-SA")} صفحات، و{CASE_BRIEF_PRICES.large.toLocaleString("ar-SA")} نقطة حتى {CASE_BRIEF_FILES.maxPages.toLocaleString("ar-SA")} صفحة<ToolPointsAvailable tool="case-brief" price={CASE_BRIEF_PRICES.small} leading=" · " /> · تُحفظ الملفات في مستنداتك، وتُرسل نسخة منها إلى مزوّد ذكاء اصطناعي خارج المملكة لقراءتها.
            </p>
            </>)}
          </motion.div>
        )}

        {/* Step: Processing */}
        {step === "processing" && (
          <motion.div key="processing" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <AiThinkingStage run={run} isDark={isDark} toolLabel={aiToolLabelAr("case-brief")} />
          </motion.div>
        )}

        {/* Step: Result */}
        {step === "result" && result && assess && (
          <motion.div key="result" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-5">
            {/* Case card */}
            <div className={`${card} p-5`}>
              <p className={`text-[11px] font-black uppercase tracking-wider mb-3 ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>بطاقة القضية</p>
              <div className="grid grid-cols-2 gap-x-6 gap-y-3">
                {[
                  ["نوع القضية", result.caseCard.type],
                  ["المرحلة", result.caseCard.stage],
                  ["موقفنا", result.caseCard.position],
                  ["المبلغ / المطالبة", result.caseCard.claim],
                  ["المحكمة", result.caseCard.court],
                  ["رقم القضية", result.caseCard.caseNo],
                ].map(([k, v]) => (
                  <div key={k}>
                    <p className={`text-[10px] ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>{k}</p>
                    <p className={`text-[13px] font-semibold ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>{v}</p>
                  </div>
                ))}
                <div className="col-span-2">
                  <p className={`text-[10px] ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>الأطراف</p>
                  <p className={`text-[13px] font-semibold ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>{result.caseCard.parties}</p>
                </div>
              </div>
            </div>

            {/* Story */}
            <div className={`${card} p-5`}>
              <p className={`text-[11px] font-black uppercase tracking-wider mb-2 ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>القصة باختصار</p>
              <p className={`text-[13px] leading-relaxed ${isDark ? "text-zinc-300" : "text-zinc-600"}`}>{result.story}</p>
            </div>

            {/* Highlights */}
            <div className={`${card} p-5 space-y-3`}>
              <p className={`text-[11px] font-black uppercase tracking-wider ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>ما لفت الانتباه</p>
              {result.highlights.map((h, i) => {
                const cfg = h.kind === "error"
                  ? { icon: <Warning size={14} weight="fill" className="text-red-500 flex-shrink-0" />, border: isDark ? "border-red-900/30 bg-red-900/10" : "border-red-100 bg-red-50" }
                  : h.kind === "warning"
                  ? { icon: <SealWarning size={14} weight="fill" className="text-amber-500 flex-shrink-0" />, border: isDark ? "border-amber-900/30 bg-amber-900/10" : "border-amber-100 bg-amber-50" }
                  : { icon: <Lightbulb size={14} className="text-blue-500 flex-shrink-0" />, border: isDark ? "border-blue-900/30 bg-blue-900/10" : "border-blue-100 bg-blue-50" };
                return (
                  <div key={i} className={`flex gap-2.5 p-3 rounded-xl border ${cfg.border}`}>
                    {cfg.icon}
                    <p className={`text-[12px] leading-relaxed ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>{h.text}</p>
                  </div>
                );
              })}
            </div>

            {/* Assessment */}
            <div className={`${card} p-5`}>
              <p className={`text-[11px] font-black uppercase tracking-wider mb-3 ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>التقييم الأولي</p>
              <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-[13px] font-bold ${assess.color} ${assess.bg} ${assess.border}`}>
                {assess.label}
              </div>
              <p className={`mt-2 text-[12px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>{result.assessmentReason}</p>
              <p className={`mt-1 text-[10px] italic ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>تقييم مبدئي قائم على المعطيات المتاحة — وليس حكماً نهائياً.</p>
              {/* Owner ١٢٤a: the fixed line on the five analysis tools. */}
              <AssistIndicatorNote isDark={isDark} className="mt-1.5" />
              {run.chargedPoints > 0 && (
                <p className={`mt-1 text-[10px] ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>خُصمت {run.chargedPoints.toLocaleString("ar-SA")} نقطة</p>
              )}

              {/* Result Actions — l28 item E (owner ٩): the whole case file, the client requests included. */}
              <CaseFileActions result={result} isDark={isDark} />
            </div>

            {/* Options */}
            <div className={`${card} p-5 space-y-3`}>
              <p className={`text-[11px] font-black uppercase tracking-wider ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>الخيارات المتاحة</p>
              {result.options.map((opt, i) => (
                <div key={i} className={`rounded-xl border p-4 ${isDark ? "border-white/[0.06] bg-white/[0.02]" : "border-zinc-100 bg-zinc-50"}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1">
                      <p className={`text-[13px] font-bold ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>{i + 1}. {opt.label}</p>
                      <p className={`text-[11px] mt-0.5 ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>يتطلب: {opt.requires}</p>
                    </div>
                  </div>
                </div>
              ))}
              <p className={`text-[10px] italic text-center pt-1 ${isDark ? "text-zinc-700" : "text-zinc-400"}`}>
                القرار النهائي للمحامي — الأداة تعرض الخيارات فقط.
              </p>
            </div>

            {/* Questions */}
            <div className={`${card} p-5`}>
              <p className={`text-[11px] font-black uppercase tracking-wider mb-3 ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>أسئلة للمحامي</p>
              <ul className="space-y-2">
                {result.questions.map((q, i) => (
                  <li key={i} className="flex gap-2.5">
                    <span className={`flex-shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold mt-0.5 ${isDark ? "bg-white/[0.07] text-zinc-400" : "bg-zinc-100 text-zinc-500"}`}>{i + 1}</span>
                    <p className={`text-[13px] ${isDark ? "text-zinc-300" : "text-zinc-600"}`}>{q}</p>
                  </li>
                ))}
              </ul>
            </div>

            {/* Smart Client Requests — ما يجب طلبه من العميل */}
            {result.clientRequests && result.clientRequests.length > 0 && (() => {
              const priorityCfg = {
                critical: { label: "عاجل جداً", bg: isDark ? "bg-red-900/20" : "bg-red-50", border: isDark ? "border-red-800/40" : "border-red-200", dot: "bg-red-500", text: isDark ? "text-red-400" : "text-red-600" },
                high:     { label: "مهم",       bg: isDark ? "bg-amber-900/15" : "bg-amber-50", border: isDark ? "border-amber-800/30" : "border-amber-200", dot: "bg-amber-500", text: isDark ? "text-amber-400" : "text-amber-600" },
                normal:   { label: "اعتيادي",  bg: isDark ? "bg-white/[0.02]" : "bg-zinc-50", border: isDark ? "border-white/[0.06]" : "border-zinc-200", dot: "bg-zinc-400", text: isDark ? "text-zinc-500" : "text-zinc-400" },
              };
              const typeCfg = {
                document:  { icon: <FileText size={12} weight="fill" />,             label: "مستند" },
                financial: { icon: <CurrencyCircleDollar size={12} weight="fill" />, label: "مالي" },
                witness:   { icon: <UsersThree size={12} weight="fill" />,           label: "شاهد" },
                info:      { icon: <Brain size={12} weight="fill" />,                label: "معلومة" },
              };
              const allText = result.clientRequests.map((r, i) => `${i + 1}. ${r.request}`).join("\n");
              const handleCopyAll = () => {
                navigator.clipboard.writeText(allText).then(() => {
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2200);
                });
              };
              return (
                <div className={`${card} p-5 space-y-3`}>
                  {/* Header */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <ListChecks size={14} className={isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"} weight="duotone" />
                      <p className={`text-[11px] font-black uppercase tracking-wider ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>طلبات ذكية من العميل</p>
                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-md ${isDark ? "bg-[#C8A762]/10 text-[#C8A762]" : "bg-[#0B3D2E]/10 text-[#0B3D2E]"}`}>مولَّدة من الثغرات</span>
                    </div>
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      onClick={handleCopyAll}
                      className={`flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-xl transition-all ${
                        copied
                          ? isDark ? "bg-emerald-900/30 text-emerald-400" : "bg-emerald-50 text-emerald-600"
                          : isDark ? "bg-white/[0.05] text-zinc-400 hover:bg-white/[0.09]" : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
                      }`}
                    >
                      {copied ? <CheckCircle size={12} weight="fill" /> : <Copy size={12} />}
                      {copied ? "تم النسخ" : "نسخ الكل"}
                    </motion.button>
                  </div>

                  <p className={`text-[11px] ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>
                    حلّلت الأداة الأوراق وحدّدت ما تحتاجه من العميل — كل طلب مرتبط بثغرة وجدتها.
                  </p>

                  {/* Request list */}
                  <div className="space-y-2.5">
                    {result.clientRequests.map((req) => {
                      const pc = priorityCfg[req.priority];
                      const tc = typeCfg[req.type];
                      return (
                        <motion.div
                          key={req.id}
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ delay: req.id * 0.05 }}
                          className={`rounded-xl border p-3.5 ${pc.bg} ${pc.border}`}
                        >
                          {/* Top row */}
                          <div className="flex items-start gap-2.5">
                            <span className={`flex-shrink-0 w-5 h-5 rounded-full ${pc.dot} flex items-center justify-center text-[9px] font-black text-white mt-0.5`}>
                              {req.id}
                            </span>
                            <p className={`flex-1 text-[13px] font-medium leading-snug ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>
                              {req.request}
                            </p>
                          </div>
                          {/* Bottom meta */}
                          <div className="flex items-center gap-3 mt-2.5 mr-7">
                            <span className={`flex items-center gap-1 text-[10px] font-bold ${pc.text}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${pc.dot} inline-block`} />
                              {pc.label}
                            </span>
                            <span className={`flex items-center gap-1 text-[10px] ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>
                              {tc.icon} {tc.label}
                            </span>
                            <span className={`flex-1 text-[10px] italic ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>
                              {req.reason}
                            </span>
                          </div>
                        </motion.div>
                      );
                    })}
                  </div>

                  <p className={`text-[10px] italic text-center pt-1 ${isDark ? "text-zinc-700" : "text-zinc-400"}`}>
                    راجع القائمة، احذف ما لا ينطبق، ثم أرسلها للعميل مباشرة.
                  </p>
                </div>
              );
            })()}

            {/* Related tools */}
            <div className={`${card} p-5`}>
              <p className={`text-[11px] font-black uppercase tracking-wider mb-3 ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>الخطوة التالية — الأدوات ذات الصلة</p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {RELATED_TOOLS.map(tool => {
                  const Icon = tool.icon;
                  return (
                    <Link key={tool.id} href={tool.href}
                      className={`flex items-center gap-2.5 p-3 rounded-xl border transition-all hover:border-[#0B3D2E]/30 dark:hover:border-[#C8A762]/30 ${isDark ? "border-white/[0.06] bg-white/[0.02]" : "border-zinc-100 bg-zinc-50"}`}>
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${isDark ? "bg-white/[0.06]" : "bg-white border border-zinc-100"}`}>
                        <Icon size={15} weight="duotone" className={isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"} />
                      </div>
                      <div className="min-w-0">
                        <p className={`text-[11px] font-bold truncate ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>{tool.label}</p>
                        <p className={`text-[10px] truncate ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>{tool.desc}</p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>

            {/* Reset */}
            <button onClick={() => { setFiles([]); setChatInput(""); run.reset(); }}
              className={`w-full py-3 rounded-2xl border text-[13px] font-medium transition-colors ${isDark ? "border-white/[0.07] text-zinc-400 hover:bg-white/[0.04]" : "border-zinc-200 text-zinc-500 hover:bg-zinc-50"}`}>
              إحاطة قضية جديدة
            </button>

          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * l28 item E (owner ٩): the brief leaves the page as one clean case file
 * (caseBriefExport.ts) — the case card, the story, what stood out, the
 * assessment, the options, the questions and the client requests; never raw JSON:
 *   - copy, .txt, Word and print (AiResultActions), and «أضف للمجمّع»;
 *   - «أرسِل إلى الصائغ القانوني»: the drafter's ?from=transcript path fills its
 *     facts field for review; nothing is sent or charged by the move;
 *   - «تصدير ملف القضية المنقّح (.md)»;
 *   - «إرسال مع السياق إلى ▾» (T17a: the assistant or the drafter), the same file;
 *     the assistant's box is smaller, so it gets the client requests first and
 *     what fits after them (l28 fix round 1, M5).
 */
function CaseFileActions({ result, isDark }: { result: CaseBriefResult; isDark: boolean }) {
  const router = useRouter();
  const [sendError, setSendError] = useState<string | null>(null);
  const caseFile = caseBriefText(result);
  const forAssistant = caseBriefAssistantText(result, ASSISTANT_HANDOFF_MAX_CHARS);

  function sendToDrafter() {
    if (!writeTranscriptHandoff(sessionStorageOrNull(), caseFile, CASE_BRIEF_TITLE_AR).ok) {
      // Navigating now would land on an empty drafter; say so instead.
      setSendError("تعذّر نقل الملف في هذا المتصفح — انسخه والصقه يدوياً في خانة الوقائع لدى الصائغ القانوني.");
      return;
    }
    setSendError(null);
    router.push(DRAFTER_TRANSCRIPT_URL);
  }

  const secondary = `inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[12px] font-semibold transition-all ${isDark ? "border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.07]" : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 shadow-sm"}`;

  return (
    <div className={`mt-4 pt-3 border-t ${isDark ? "border-white/[0.05]" : "border-zinc-100"}`}>
      <AiResultActions
        text={caseFile}
        filename="case-brief"
        showVault
        showHumanReview
        className="justify-start"
      />
      <div className="mt-2 flex flex-wrap items-start gap-2">
        <button
          type="button"
          onClick={sendToDrafter}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B3D2E] px-3 py-2 text-[12px] font-bold text-[#C8A762] transition-opacity hover:opacity-90"
        >
          <PencilSimple size={14} weight="duotone" /> {CASE_BRIEF_SEND_TO_DRAFTER_AR}
        </button>
        <button type="button" onClick={() => downloadCaseBriefMarkdown(result)} className={secondary}>
          <DownloadSimple size={14} /> {CASE_BRIEF_MD_EXPORT_AR}
        </button>
        <SendWithContextMenu text={caseFile} sourceLabel={CASE_BRIEF_TITLE_AR} assistantText={forAssistant.text} assistantShortened={forAssistant.cut} />
      </div>
      {sendError && <p role="alert" className={`mt-1 text-[11px] ${isDark ? "text-red-400" : "text-red-600"}`}>{sendError}</p>}
    </div>
  );
}
