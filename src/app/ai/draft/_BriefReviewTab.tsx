"use client";

import AiHistoryList from "@/components/ai/AiHistoryList";
/**
 * l28 Track M item F (owner ٩): «مراجعة وفحص ثغرات مذكرة PDF», the second tab of
 * «الصائغ القانوني» (/ai/draft?tab=review). This is the body of the old
 * /ai/brief-check page (now a 308 to the tab). The page /ai/draft is open to
 * every account, so the gates that page had at the edge are this tab's own
 * (BriefReviewTab below): the Art. 18 lock (ConsultantGate), the
 * lawyer-and-firm rule (owner ٤١٧ / ٤٤٣ — LawyerOnlyToolNotice) and the
 * verified licence (useLicenceGate).
 *
 * Owner package v3 (memo review): «مراجع المذكرات AI وفق قرار المالك». The
 * review is the AI review only — the `brief-check` job (BRIEF_CHECK_PRICE
 * points): the memo's gaps, each with the suggested fix it carries, and the library's
 * verdict on every article it cites (_BriefCheckReport.tsx). The team order
 * this tab used to place (registry Q77, «إرسال الطلب» with a two-option scope
 * and a consent to send the memo to the team) is gone, and POST
 * /api/v1/service-requests refuses a new one; the old orders still render on
 * /ai/orders/<id>, the admin queue, the request lists and the case pages.
 *
 * Before that, this page was «مراجع الدوائر الحكومية»: drop any file, wait a
 * `setTimeout(2800)`, and read the same five hard-coded findings. Nothing read
 * the file. The findings now come from the run, and the articles from the
 * library (citationCheck.ts on the server).
 *
 * The form shows only once tool-status says the account may run brief-check
 * (useToolAccess); until then «جارٍ التحقق…», and when it may not, one line
 * for the server's reason (briefReviewAccessView): the tool off, the account,
 * the licence, or «تعذّر التحقق» with «أعد المحاولة» when the answer could not
 * be read — no team to send the memo to instead.
 *
 * Each run is saved in ai_runs: the tool's last runs are listed under the form
 * (AiHistoryList) and reopen here. A failed run is refunded (ai_fail_run) and
 * shows its error with «أعد المحاولة», which runs the same form again — never
 * for a reopened run, whose memo may not be in the form (briefReviewRetryOffered).
 *
 * The upload goes through useOrderAttachments (uploadDocumentFile with no
 * requestId) when the file is picked; its documentId is the run's fileIds.
 *
 * NO BetaReviewGate: a run held for review reads RUN_HELD_MESSAGE_AR (useAiRun's
 * `review` phase), like the other tools that run through useAiRun.
 */

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  FileMagnifyingGlass, CloudArrowUp, X, SignIn, Paperclip, Sparkle, ArrowClockwise,
} from "@phosphor-icons/react";
import { useAiRun } from "@/hooks/useAiRun";
import { useToolDraft } from "@/hooks/useToolDraft";
import { draftChoice, draftText, draftTextMap } from "@/lib/payments/topUpDraft";
import { AiThinkingStage } from "@/components/ai/AiThinkingStage";
import { aiToolLabelAr } from "@/lib/ai/toolLabels";
import { RUN_HELD_MESSAGE_AR } from "@/lib/ai/runPageView";
import { BRIEF_CHECK_PASTE_MAX, BRIEF_CHECK_PASTE_MIN, BRIEF_CHECK_PRICE } from "@/lib/ai/tools";
import { isAiReadable, pasteState } from "@/components/ai/aiReadable";
import { AttachmentPreviewButton } from "@/components/attachments/AttachmentPreviewModal";
import { AI_TEXT_FILES_ON } from "@/lib/ai/aiTextFilesFlag";
import BriefCheckReportView, { asBriefCheckReport } from "./_BriefCheckReport";
import { useTheme } from "@/components/ThemeProvider";
import { useUser } from "@/hooks/useUser";
import ConsultantGate from "@/components/dashboard/ConsultantGate";
import LawyerOnlyToolNotice from "@/components/ai/LawyerOnlyToolNotice";
import { LicenceRequiredNotice, OfficePlanAiNotice, useLicenceGate } from "@/components/ai/LicenceRequiredNotice";
import { canSeeLawyerTools } from "@/lib/ai/lawyerOnlyTools";
import AILoading from "../loading";
import { BRIEF_REVIEW_HREF } from "./_tab";
import {
  BRIEF_REVIEW_CHECK_FAILED_AR, BRIEF_REVIEW_RETRY_AR, BRIEF_REVIEW_TOOL_OFF_AR, BRIEF_REVIEW_UNAVAILABLE_AR,
  briefReviewAccessView, briefReviewRetryOffered,
} from "./_briefReviewView";
import { useToolAccess } from "@/hooks/useToolAccess";
import { useOrderAttachments } from "@/hooks/useOrderAttachments";
import type { OrderAttachment } from "@/lib/services/orderIntake";
import {
  BRIEF_CLIENT_ROLES, MEMO_FILE_ACCEPT,
  MAX_ROLE_OTHER_LENGTH, MAX_COURT_LENGTH, MAX_CASE_TYPE_LENGTH, MAX_NOTES_LENGTH,
  memoFileRejection,
  type BriefClientRoleId,
} from "@/lib/services/briefReviewOrder";
import ToolPointsAvailable from "@/components/payments/ToolPointsAvailable";
import AiPointsBar from "@/components/ai/AiPointsBar";
import HowToUseGuide from "@/components/ai/HowToUseGuide";
import MemoReviewLink from "@/components/ai/memoReview/MemoReviewLink";

// ─── Tab ──────────────────────────────────────────────────────────────────────

/** Art. 18 (owner ١٧٣ / ٢١٩): a consultant gets the lock panel instead of this tool. */
export default function BriefReviewTab() {
  return (
    <ConsultantGate>
      <LawyerReviewGate>
        <AIBriefCheckPage />
      </LawyerReviewGate>
    </ConsultantGate>
  );
}

/**
 * What the /ai layout did for /ai/brief-check, a lawyer tool's page, now done for
 * this tab (the layout reads /ai/draft, a page every account keeps): a signed-in
 * account other than lawyer, firm or admin reads the lawyer-only notice; a lawyer
 * or a firm whose licence is not verified reads «وثّق رخصتك» (tool-status of
 * brief-check, LAWYER_ONLY_AI_TABS). A visitor keeps the page's own sign-in prompt.
 */
function LawyerReviewGate({ children }: { children: ReactNode }) {
  const user = useUser();
  const signedIn = !user.loading && user.isLoggedIn;
  const lawyerOnlyRefused = signedIn && !canSeeLawyerTools(user.userType);
  const licence = useLicenceGate(BRIEF_REVIEW_HREF, user.userType, signedIn && !lawyerOnlyRefused);
  if (user.loading) return <AILoading />;
  if (lawyerOnlyRefused) return <LawyerOnlyToolNotice userType={user.userType} />;
  if (licence.state === "required") return <LicenceRequiredNotice verifyHref={licence.verifyHref} userType={user.userType} />;
  if (licence.state === "office_plan") return <OfficePlanAiNotice linkHref={licence.linkHref} />;
  if (licence.state === "unknown") return <AILoading />;
  return <>{children}</>;
}

function AIBriefCheckPage() {
  const { isDark } = useTheme();
  const user = useUser();
  const { uploading, attachError, attachFile, removeAttachment, clearAttachError } = useOrderAttachments();
  const inputRef = useRef<HTMLInputElement>(null);

  const [memo, setMemo] = useState<OrderAttachment | null>(null);
  // Only with AI_TEXT_FILES_ON: the memo pasted instead of uploaded. The mode
  // decides what a run sends, so a file and a paste never go together (the
  // tool takes one), and switching back loses neither.
  const [memoMode, setMemoMode] = useState<"file" | "paste">("file");
  const [memoPaste, setMemoPaste] = useState("");
  const [fileError, setFileError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [clientRole, setClientRole] = useState<BriefClientRoleId | "">("");
  const [clientRoleOther, setClientRoleOther] = useState("");
  const [courtType, setCourtType] = useState("");
  const [caseType, setCaseType] = useState("");
  const [notes, setNotes] = useState("");
  // l11 (T8-Q511a): back from a top-up, the form as it was — the pasted memo,
  // or the uploaded one (still stored), the client's capacity and the notes
  useToolDraft("brief-check", (d) => {
    const role = draftChoice(d, "clientRole", [...BRIEF_CLIENT_ROLES.map((r) => r.id), "other"] as const);
    const mode = draftChoice(d, "memoMode", ["file", "paste"] as const);
    if (!role) return;
    setClientRole((cur) => cur || (role as BriefClientRoleId | "other"));
    const other = draftText(d, "clientRoleOther");
    if (other) setClientRoleOther((cur) => cur || other);
    const court = draftText(d, "courtType");
    if (court) setCourtType((cur) => cur || court);
    const kind = draftText(d, "caseType");
    if (kind) setCaseType((cur) => cur || kind);
    const n = draftText(d, "notes");
    if (n) setNotes((cur) => cur || n);
    if (mode) setMemoMode(mode);
    const pasted = draftText(d, "memoPaste");
    if (pasted) setMemoPaste((cur) => cur || pasted);
    const m = draftTextMap(d, "memo");
    const size = typeof (d.memo as { size?: unknown } | undefined)?.size === "number" ? ((d.memo as { size: number }).size) : 0;
    if (m?.documentId && m.name) setMemo((cur) => cur ?? { documentId: m.documentId, name: m.name, size });
  });
  const ai = useAiRun("brief-check");
  const report = ai.phase === "done" ? asBriefCheckReport(ai.output) : null;
  // tool-status before the price and the run (owner ٤١٧, 8 Nov: lawyers and firms; the mode still decides),
  // with its reason (fix pass H1): a reply the page could not read is «تعذّر التحقق» + «أعد المحاولة».
  const { access, retry: retryAccess } = useToolAccess("brief-check");
  const accessView = briefReviewAccessView(access);

  // Uploading and running both need a session. `loading` is its own state:
  // treating "not yet known" as signed out would flash the sign-in prompt at
  // a signed-in lawyer (same rule as ServiceRequestWizard.tsx).
  const signedIn = !user.loading && user.isLoggedIn;

  async function pickFile(file: File | undefined) {
    if (!file || uploading) return;
    setFileError("");
    clearAttachError();
    const rejection = memoFileRejection(file.name);
    if (rejection) { setFileError(rejection); return; }
    try {
      setMemo(await attachFile(file));
    } catch {
      // attachFile has already put the Arabic reason in `attachError`.
    }
  }

  function removeMemo() {
    if (memo) removeAttachment(memo.documentId);
    setMemo(null);
    setFileError("");
    clearAttachError();
  }

  // The review needs a file it can read (with the flag off a PDF: Gemini does
  // not open Word), or the pasted memo, and the client's capacity.
  const capacity = clientRole === "other" ? clientRoleOther.trim() : (BRIEF_CLIENT_ROLES.find(r => r.id === clientRole)?.label ?? "");
  const pasting = AI_TEXT_FILES_ON && memoMode === "paste";
  const paste = pasteState(memoPaste, { min: BRIEF_CHECK_PASTE_MIN, max: BRIEF_CHECK_PASTE_MAX });
  const memoIsReadable = !!memo && isAiReadable(memo.name, AI_TEXT_FILES_ON);
  const inputsReady = (pasting ? paste.ok : memoIsReadable) && !!capacity && !uploading;
  const canRunAi = inputsReady && !ai.busy;
  // A failed run: «أعد المحاولة» runs the same form again (it is never emptied), unless a
  // second run would be charged twice or refused the same way (_briefReviewView.ts).
  const retryOffered = briefReviewRetryOffered({ phase: ai.phase, code: ai.code, reopened: ai.reopened, inputsReady });
  // A greyed button with no reason read as broken (owner's live test 29 Oct): say what is missing.
  const memoMissing = pasting
    ? paste.tooLong ? "النص الملصق أطول من ٦٠٬٠٠٠ حرف — ارفعه ملفاً." : !paste.ok ? "الصق المذكرة كاملة (٢٠٠ حرف على الأقل)." : null
    : !memo ? (AI_TEXT_FILES_ON ? "ارفع المذكرة أولاً." : "ارفع المذكرة أولاً (PDF).") : null;
  const aiBlocked = memoMissing ?? (!capacity ? "اختر صفة الموكل أولاً." : uploading ? "انتظر اكتمال رفع المذكرة." : null);

  function runAiReport() {
    if (!canRunAi) return;
    const fields = { client_capacity: capacity, court: courtType.trim() || null, case_type: caseType.trim() || null, notes: notes.trim() || null };
    // l11: the form itself is kept for a top-up round trip (useToolDraft above)
    const draft = { clientRole, clientRoleOther, courtType, caseType, notes, memoMode, memoPaste, ...(memo ? { memo } : {}) };
    // One file or the paste, never both (the mode decides; the tool takes one).
    const input = pasting ? { ...fields, memo_text: memoPaste.trim() } : fields;
    const fileIds = !pasting && memo ? [memo.documentId] : [];
    void ai.start("brief-check", input, { fileIds }, draft);
  }

  const card = isDark ? "bg-zinc-900 border border-white/[0.06] rounded-2xl" : "bg-white border border-zinc-200/70 rounded-2xl";
  const label = `block text-[12px] font-semibold mb-2 ${isDark ? "text-zinc-300" : "text-zinc-700"}`;
  const hint = `text-[11px] ${isDark ? "text-zinc-400" : "text-zinc-500"}`;
  const input = `w-full rounded-xl border px-3.5 py-2.5 text-[13px] outline-none ${
    isDark ? "border-white/[0.07] bg-zinc-950 text-zinc-200 focus:border-[#C8A762]/40" : "border-zinc-200 bg-white text-zinc-800 focus:border-[#0B3D2E]/40"}`;
  const pill = (active: boolean) => `rounded-xl border px-3.5 py-2 text-[12px] font-semibold transition-colors ${
    active
      ? isDark ? "border-[#C8A762]/50 bg-[#C8A762]/10 text-[#C8A762]" : "border-[#0B3D2E]/40 bg-[#0B3D2E]/5 text-[#0B3D2E]"
      : isDark ? "border-white/[0.07] text-zinc-400 hover:border-white/20" : "border-zinc-200 text-zinc-600 hover:border-zinc-300"}`;
  const shownFileError = fileError || attachError;

  return (
    <div className={`p-5 md:p-7 max-w-4xl mx-auto space-y-5 ${isDark ? "text-zinc-100" : "text-zinc-900"}`} dir="rtl">

      {/* Header */}
      <div>
        <h1 className={`text-xl font-bold mb-1 ${isDark ? "text-white" : "text-zinc-900"}`}>مراجعة وتدقيق مذكرة</h1>
        <p className={`text-[13px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
          ارفع مذكرتك ليراجعها الذكاء الاصطناعي: يعرض ثغراتها في الأسانيد والتسلسل والدفوع والطلبات والوقائع مع تصحيح مقترح،
          وتتحقق المنصة من كل مادة تستشهد بها في مكتبة الأنظمة. تُحفظ كل مراجعة في سجلّك أسفل الصفحة.
        </p>
      </div>

      <MemoReviewLink />

      <HowToUseGuide guide="memo-review" value={notes} onFill={access?.usable === true ? setNotes : undefined} />

      {/* OWN18-04 (owner v10, 19 Dec 2026): quota, points and this review's cost, read again when a run starts or ends. */}
      {signedIn && access?.usable === true && <AiPointsBar tool="brief-check" recheck={ai.phase} />}

      {/* Guests: the page stays readable, the form needs a session. */}
      {user.loading && (
        <p className={hint}>جارٍ التحقق من الجلسة…</p>
      )}
      {!user.loading && !user.isLoggedIn && (
        <div className={`${card} p-6 shadow-sm space-y-3`}>
          <p className={`text-[14px] font-bold ${isDark ? "text-zinc-100" : "text-zinc-800"}`}>سجّل الدخول لمراجعة مذكرتك</p>
          <p className={hint}>
            ستحتاج إلى: المذكرة ({AI_TEXT_FILES_ON ? "ملف PDF أو Word، أو نصها" : "ملف PDF"})، وصفة الموكل — ويمكنك إضافة المحكمة ونوع القضية وملاحظاتك.
          </p>
          <Link
            href={`/login?from=${encodeURIComponent(BRIEF_REVIEW_HREF)}`}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0B3D2E] px-5 py-2.5 text-[12px] font-bold text-white"
          >
            <SignIn size={14} /> تسجيل الدخول
          </Link>
        </div>
      )}

      {/* tool-status first: no form and no price while unknown, one line when not usable. */}
      {signedIn && accessView === "checking" && (
        <p className={hint}>جارٍ التحقق من إتاحة المراجعة لحسابك…</p>
      )}
      {signedIn && accessView === "tool_off" && (
        <p role="status" className={`${card} p-5 text-[13px] font-semibold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>{BRIEF_REVIEW_TOOL_OFF_AR}</p>
      )}
      {signedIn && accessView === "account" && (
        <p role="status" className={`${card} p-5 text-[13px] font-semibold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>{BRIEF_REVIEW_UNAVAILABLE_AR}</p>
      )}
      {signedIn && accessView === "check_failed" && (
        <div role="status" className={`${card} p-5 space-y-3`}>
          <p className={`text-[13px] font-semibold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>{BRIEF_REVIEW_CHECK_FAILED_AR}</p>
          <button
            type="button"
            onClick={retryAccess}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-[12px] font-bold ${isDark ? "border-[#C8A762]/40 text-[#C8A762]" : "border-[#0B3D2E]/30 text-[#0B3D2E]"}`}
          >
            <ArrowClockwise size={13} /> {BRIEF_REVIEW_RETRY_AR}
          </button>
        </div>
      )}
      {signedIn && accessView === "licence" && <LicenceRequiredNotice verifyHref={access?.verifyHref ?? null} userType={user.userType} />}
      {signedIn && accessView === "open" && (
        <div className={`${card} p-5 md:p-6 shadow-sm space-y-6`}>

          {/* ١ — the memo */}
          <div>
            <p className={label}>١. المذكرة المراد مراجعتها</p>
            {AI_TEXT_FILES_ON && (
              <div className="mb-3 flex flex-wrap gap-2">
                <button type="button" onClick={() => setMemoMode("file")} aria-pressed={!pasting} className={pill(!pasting)}>ارفع المذكرة</button>
                <button type="button" onClick={() => setMemoMode("paste")} aria-pressed={pasting} className={pill(pasting)}>الصق نص المذكرة</button>
              </div>
            )}
            {pasting ? (
              <div className="space-y-1.5">
                <textarea
                  value={memoPaste}
                  onChange={e => setMemoPaste(e.target.value)}
                  rows={8}
                  dir="auto"
                  aria-label="نص المذكرة"
                  placeholder="الصق نص المذكرة كاملاً هنا"
                  className={`${input} leading-relaxed`}
                />
                <p className={`text-[11px] ${paste.tooLong ? "text-red-500" : isDark ? "text-zinc-400" : "text-zinc-500"}`}>
                  {paste.chars.toLocaleString("ar-SA")} / {BRIEF_CHECK_PASTE_MAX.toLocaleString("ar-SA")}
                </p>
              </div>
            ) : !memo ? (
              <div
                role="button"
                tabIndex={0}
                aria-disabled={uploading}
                onKeyDown={e => { if ((e.key === "Enter" || e.key === " ") && !uploading) { e.preventDefault(); inputRef.current?.click(); } }}
                onDragOver={e => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={e => { e.preventDefault(); setDragging(false); void pickFile(e.dataTransfer.files[0]); }}
                onClick={() => { if (!uploading) inputRef.current?.click(); }}
                className={`rounded-2xl border-2 border-dashed p-8 text-center transition-all ${uploading ? "cursor-wait" : "cursor-pointer"} ${dragging
                  ? isDark ? "border-[#C8A762]/60 bg-[#C8A762]/5" : "border-[#0B3D2E]/40 bg-[#0B3D2E]/5"
                  : isDark ? "border-white/[0.08] hover:border-[#C8A762]/30" : "border-zinc-200 hover:border-[#0B3D2E]/30"
                }`}
              >
                <input
                  ref={inputRef}
                  type="file"
                  className="hidden"
                  accept={MEMO_FILE_ACCEPT}
                  onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; void pickFile(f); }}
                />
                <div className={`mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl ${isDark ? "bg-white/[0.05]" : "bg-zinc-100"}`}>
                  {uploading
                    ? <CloudArrowUp size={22} className="text-[#C8A762]" />
                    : <FileMagnifyingGlass size={22} className={isDark ? "text-zinc-400" : "text-zinc-500"} />}
                </div>
                <p className={`text-[13px] font-semibold mb-1 ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>
                  {uploading ? "جارٍ رفع المذكرة…" : "اسحب المذكرة هنا أو اضغط لاختيارها"}
                </p>
                <p className={hint}>{AI_TEXT_FILES_ON ? "PDF أو Word (.docx)" : "PDF"} — حد أقصى ٢٠ ميجابايت</p>
              </div>
            ) : (
              <div className={`flex items-center gap-3 rounded-2xl border px-4 py-3 ${isDark ? "border-white/[0.07] bg-zinc-950" : "border-zinc-200 bg-zinc-50"}`}>
                <Paperclip size={16} className="flex-shrink-0 text-[#C8A762]" />
                <p className={`flex-1 min-w-0 truncate text-[13px] font-semibold ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>{memo.name}</p>
                <AttachmentPreviewButton documentId={String(memo.documentId)} name={memo.name} size={15} className={`flex h-8 w-8 items-center justify-center rounded-xl ${isDark ? "hover:bg-white/[0.07] text-zinc-400" : "hover:bg-zinc-100 text-zinc-500"}`} />
                <button
                  onClick={removeMemo}
                  disabled={ai.busy}
                  aria-label="إزالة المذكرة"
                  className={`flex h-8 w-8 items-center justify-center rounded-xl disabled:opacity-40 ${isDark ? "hover:bg-white/[0.07] text-zinc-400" : "hover:bg-zinc-100 text-zinc-500"}`}
                >
                  <X size={14} />
                </button>
              </div>
            )}
            {shownFileError && <p className="mt-2 text-[11px] text-red-500">{shownFileError}</p>}
            {!pasting && memo && !memoIsReadable && (
              <p className="mt-2 text-[11px] text-amber-500">
                {AI_TEXT_FILES_ON
                  ? "المراجعة لا تقرأ ملف Word القديم (.doc) — احفظ المذكرة .docx أو PDF، أو الصق نصها."
                  : "المراجعة تقرأ PDF فقط — احفظ المذكرة PDF."}
              </p>
            )}
          </div>

          {/* ٢ — the client's capacity */}
          <div>
            <p className={label}>٢. صفة الموكل</p>
            <div className="flex flex-wrap gap-2">
              {BRIEF_CLIENT_ROLES.map(r => (
                <button key={r.id} type="button" onClick={() => setClientRole(r.id)} className={pill(clientRole === r.id)} aria-pressed={clientRole === r.id}>
                  {r.label}
                </button>
              ))}
            </div>
            {clientRole === "other" && (
              <input
                type="text"
                value={clientRoleOther}
                onChange={e => setClientRoleOther(e.target.value)}
                maxLength={MAX_ROLE_OTHER_LENGTH}
                placeholder="اكتب صفة الموكل"
                className={`${input} mt-2`}
              />
            )}
          </div>

          {/* ٣ — optional context */}
          <div className="space-y-3">
            <p className={label}>٣. بيانات إضافية (اختياري)</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input type="text" value={courtType} onChange={e => setCourtType(e.target.value)} maxLength={MAX_COURT_LENGTH}
                placeholder="المحكمة أو الجهة" className={input} />
              <input type="text" value={caseType} onChange={e => setCaseType(e.target.value)} maxLength={MAX_CASE_TYPE_LENGTH}
                placeholder="نوع القضية" className={input} />
            </div>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} maxLength={MAX_NOTES_LENGTH} rows={4}
              placeholder="ملاحظات للمراجعة — مثلاً: ما الذي يقلقك في المذكرة، أو موعد الجلسة" className={`${input} leading-relaxed`} />
          </div>

          <div className={`rounded-2xl border p-4 space-y-2 ${isDark ? "border-[#C8A762]/20 bg-[#C8A762]/[0.04]" : "border-[#0B3D2E]/15 bg-[#0B3D2E]/[0.03]"}`}>
            <p className={hint}>
              يقرأ المذكرة الآن ويعرض ثغراتها هنا، وتتحقق المنصة من كل مادة تستشهد بها في مكتبة الأنظمة · {BRIEF_CHECK_PRICE.toLocaleString("ar-SA")} نقطة<ToolPointsAvailable tool="brief-check" price={BRIEF_CHECK_PRICE} leading=" · " recheck={ai.phase} /> · {AI_TEXT_FILES_ON ? "PDF أو Word (.docx) أو نص ملصق" : "PDF فقط"} ·
              تُرسل نسخة من المذكرة إلى مزوّد ذكاء اصطناعي خارج المملكة لقراءتها.
            </p>
            <button
              onClick={runAiReport}
              disabled={!canRunAi}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0B3D2E] px-6 py-3 text-[13px] font-bold text-white shadow-md disabled:opacity-40"
            >
              <Sparkle size={14} weight="fill" />
              {ai.busy ? "جارٍ قراءة المذكرة… (دقيقة أو أكثر)" : "راجع المذكرة الآن"}
            </button>
            {!ai.busy && aiBlocked && <p className="text-[11px] text-amber-500">{aiBlocked}</p>}
            {!ai.reopened && ai.phase === "error" && ai.error && <p role="alert" className="text-[11px] text-red-500">{ai.error}</p>}
            {retryOffered && (
              <button
                type="button"
                onClick={runAiReport}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-[12px] font-bold ${isDark ? "border-[#C8A762]/40 text-[#C8A762]" : "border-[#0B3D2E]/30 text-[#0B3D2E]"}`}
              >
                <ArrowClockwise size={13} /> {BRIEF_REVIEW_RETRY_AR}
              </button>
            )}
            {!ai.reopened && ai.phase === "review" && <p role="status" className={hint}>{RUN_HELD_MESSAGE_AR}</p>}
            <AiThinkingStage run={ai} isDark={isDark} toolLabel={aiToolLabelAr("brief-check")} />
          </div>
        </div>
      )}

      {/* l28 Track H: a reopened run (history «افتح النتيجة») says why it cannot be drawn. */}
      {ai.reopened && ai.phase === "error" && ai.error && <p role="alert" className="text-[11px] text-red-500">{ai.error}</p>}
      {ai.reopened && ai.phase === "review" && <p role="status" className={hint}>{RUN_HELD_MESSAGE_AR}</p>}
      {report && <BriefCheckReportView report={report} isDark={isDark} chargedPoints={ai.chargedPoints} />}
      {/* L11-log (batch l12): this tool's last five runs, own rows only. */}
      <section className="mt-6" aria-label="آخر معاملاتك في هذه الأداة">
        <AiHistoryList isDark={isDark} tool="brief-check" recent />
      </section>
    </div>
  );
}
