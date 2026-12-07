"use client";

import AiHistoryList from "@/components/ai/AiHistoryList";
/**
 * l28 Track M item F (owner ٩): «مراجعة وفحص ثغرات مذكرة PDF», the second tab of
 * «الصائغ القانوني» (/ai/draft?tab=review). This is the whole body of the old
 * /ai/brief-check page (now a 308 to the tab), the team order included. The
 * page /ai/draft is open to every account, so the gates that page had at the
 * edge are this tab's own (BriefReviewTab below): the Art. 18 lock
 * (ConsultantGate), the lawyer-and-firm rule (owner ٤١٧ / ٤٤٣ —
 * LawyerOnlyToolNotice) and the verified licence (useLicenceGate). The order
 * route holds the same account rule on the server (briefReviewOrderAllowed).
 *
 * «مراجعة وتدقيق مذكرة» — a real order the TEAM fulfils (owner decision,
 * registry Q77, 28 Sep).
 *
 * This page used to be «مراجع الدوائر الحكومية»: drop any file, wait a
 * `setTimeout(2800)`, and read the same five hard-coded findings (a repealed
 * article, a precedent that "does not exist", …) as if they had been found in
 * YOUR memo. Nothing read the file. It is now an intake form: the memo is
 * uploaded, the client's capacity and the wanted outcome are picked, and the
 * order lands in the admin queue (receiver `ai_workspace`) beside the four
 * wizard services. What the team sends back is delivered on /ai/orders/<id>.
 *
 * NO BetaReviewGate. That gate hides an AI RESULT behind a review card while
 * BETA_REVIEW_MODE is on; with no `orderPayload` it replaces its children with
 * «غير متاح». There is no AI result here any more — the page only creates a
 * team order — so wrapping the form would hide the one real thing on it.
 *
 * The upload goes through useOrderAttachments (uploadDocumentFile with no
 * requestId) when the file is picked, and its documentId travels in
 * `metadata.attachments`; POST /api/v1/service-requests binds it to the new
 * order server-side. Uploading AFTER the order exists
 * (uploadDocumentFile(file, { requestId })) would bind the file but leave it
 * out of `metadata.attachments`, which is the list the admin queue, the order
 * page and the fulfilment brief read — the team would never see the memo.
 *
 * Price: none is shown, the same as the four wizard services — their orders
 * are placed with payment `{0, not_required}` and their pages name no price.
 *
 * AI GAPS REPORT (plan §5 L8, wave 3): beside the team order, a PDF memo with
 * «تقرير بالثغرات» can be checked at once by the `brief-check` job (200 points,
 * consultants blocked like the page). The report and the library's verdict on
 * each cited article render under the form (_BriefCheckReport.tsx). The team
 * order and its full revision are unchanged.
 */

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  FileMagnifyingGlass, CloudArrowUp, X, Warning, PaperPlaneTilt, SignIn, Paperclip, Sparkle,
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
import { LicenceRequiredNotice, useLicenceGate } from "@/components/ai/LicenceRequiredNotice";
import { canSeeLawyerTools } from "@/lib/ai/lawyerOnlyTools";
import AILoading from "../loading";
import { BRIEF_REVIEW_HREF } from "./_tab";
import { useToolUsable } from "@/hooks/useToolUsable";
import { useOrderAttachments } from "@/hooks/useOrderAttachments";
import { createClient as createBrowserClient } from "@/lib/supabase/client";
import { apiMutate } from "@/lib/services/api";
import type { OrderAttachment } from "@/lib/services/orderIntake";
import {
  BRIEF_CLIENT_ROLES, BRIEF_REVIEW_SCOPES, BRIEF_REVIEW_SOURCE_PATH, MEMO_FILE_ACCEPT,
  MAX_ROLE_OTHER_LENGTH, MAX_COURT_LENGTH, MAX_CASE_TYPE_LENGTH, MAX_NOTES_LENGTH,
  memoFileRejection, validateBriefReviewForm, buildBriefReviewOrderBody, briefReviewSubmitErrorAr,
  type BriefClientRoleId, type BriefReviewScopeId,
} from "@/lib/services/briefReviewOrder";
import ToolPointsAvailable from "@/components/payments/ToolPointsAvailable";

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
  if (licence.state === "unknown") return <AILoading />;
  return <>{children}</>;
}

function AIBriefCheckPage() {
  const { isDark } = useTheme();
  const user = useUser();
  const { uploading, attachError, attachFile, removeAttachment, clearAttachError } = useOrderAttachments();
  const inputRef = useRef<HTMLInputElement>(null);

  const [memo, setMemo] = useState<OrderAttachment | null>(null);
  // Only with AI_TEXT_FILES_ON: the memo pasted instead of uploaded, for the AI
  // report. The mode decides what a run sends, so a file and a paste never go
  // together (the tool takes one), and switching back loses neither.
  const [memoMode, setMemoMode] = useState<"file" | "paste">("file");
  const [memoPaste, setMemoPaste] = useState("");
  const [fileError, setFileError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [clientRole, setClientRole] = useState<BriefClientRoleId | "">("");
  const [clientRoleOther, setClientRoleOther] = useState("");
  const [reviewScope, setReviewScope] = useState<BriefReviewScopeId | "">("");
  const [courtType, setCourtType] = useState("");
  const [caseType, setCaseType] = useState("");
  const [notes, setNotes] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  // l11 (T8-Q511a): back from a top-up, the form as it was — the pasted memo,
  // or the uploaded one (still stored), the client's capacity and the notes
  useToolDraft("brief-check", (d) => {
    const role = draftChoice(d, "clientRole", [...BRIEF_CLIENT_ROLES.map((r) => r.id), "other"] as const);
    const scope = draftChoice(d, "reviewScope", BRIEF_REVIEW_SCOPES.map((s) => s.id));
    const mode = draftChoice(d, "memoMode", ["file", "paste"] as const);
    if (!role && !scope) return;
    if (role) setClientRole((cur) => cur || (role as BriefClientRoleId | "other"));
    const other = draftText(d, "clientRoleOther");
    if (other) setClientRoleOther((cur) => cur || other);
    if (scope) setReviewScope((cur) => cur || scope);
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
  // tool-status before the AI report's box and price (owner ٤١٧, 8 Nov: lawyers and firms;
  // the mode still decides). The team order above it does not depend on it.
  const aiUsable = useToolUsable("brief-check");

  // Uploading and ordering both need a session. `loading` is its own state:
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

  async function submit() {
    if (uploading || submitting) return;
    setErrors([]);
    const check = validateBriefReviewForm({
      memo, clientRole, clientRoleOther, reviewScope, courtType, caseType, notes,
    });
    if (!check.ok) { setErrors(check.errors); return; }

    setSubmitting(true);
    try {
      // Same profile read as the four wizards (useDraftState.submitOrder): the
      // n8n WhatsApp notice addresses `requester.phone`.
      const supabase = createBrowserClient();
      const { data: { user: authUser } } = await supabase.auth.getUser();
      const { data: profile } = authUser
        ? await supabase.from("profiles").select("display_name, phone, email").eq("id", authUser.id).single()
        : { data: null };

      const body = buildBriefReviewOrderBody(check.value, {
        name: profile?.display_name ?? undefined,
        phone: profile?.phone ?? undefined,
        email: profile?.email ?? undefined,
      });
      const res = await apiMutate<{ data: { id: string } }>("/api/v1/service-requests", "POST", body);
      // `submitting` stays true on success: the page is leaving, and a second
      // click must not place a second order.
      window.location.href = `/ai/orders/${res.data.id}`;
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      console.error("[AIBriefCheckPage] submit failed:", raw);
      setErrors([briefReviewSubmitErrorAr(raw)]);
      setSubmitting(false);
    }
  }

  // The AI report needs a file it can read (with the flag off a PDF: Gemini does
  // not open Word), or the pasted memo, and the client's capacity.
  const capacity = clientRole === "other" ? clientRoleOther.trim() : (BRIEF_CLIENT_ROLES.find(r => r.id === clientRole)?.label ?? "");
  const pasting = AI_TEXT_FILES_ON && memoMode === "paste";
  const paste = pasteState(memoPaste, { min: BRIEF_CHECK_PASTE_MIN, max: BRIEF_CHECK_PASTE_MAX });
  const memoIsReadable = !!memo && isAiReadable(memo.name, AI_TEXT_FILES_ON);
  const canRunAi = reviewScope === "gaps_report" && (pasting ? paste.ok : memoIsReadable) && !!capacity && !uploading && !ai.busy;
  // A greyed button with no reason read as broken (owner's live test 29 Oct): say what is missing.
  const memoMissing = pasting
    ? paste.tooLong ? "النص الملصق أطول من ٦٠٬٠٠٠ حرف — ارفعه ملفاً." : !paste.ok ? "الصق المذكرة كاملة (٢٠٠ حرف على الأقل)." : null
    : !memo ? (AI_TEXT_FILES_ON ? "ارفع المذكرة أولاً." : "ارفع المذكرة أولاً (PDF).") : null;
  const aiBlocked = memoMissing ?? (!capacity ? "اختر صفة الموكل أولاً." : uploading ? "انتظر اكتمال رفع المذكرة." : null);

  function runAiReport() {
    if (!canRunAi) return;
    const fields = { client_capacity: capacity, court: courtType.trim() || null, case_type: caseType.trim() || null, notes: notes.trim() || null };
    // l11: the form itself is kept for a top-up round trip (useToolDraft above)
    const draft = { clientRole, clientRoleOther, reviewScope, courtType, caseType, notes, memoMode, memoPaste, ...(memo ? { memo } : {}) };
    if (pasting) {
      void ai.start("brief-check", { ...fields, memo_text: memoPaste.trim() }, { fileIds: [] }, draft);
    } else if (memo) {
      void ai.start("brief-check", fields, { fileIds: [memo.documentId] }, draft);
    }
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
          ارفع مذكرتك واختر المطلوب: تقرير بالثغرات في الأسانيد والتسلسل والدفوع والطلبات والوقائع، أو مراجعة المذكرة وتنقيحها كاملة.
          يراجع فريق نظامي مذكرتك ويعيد إليك النتيجة في صفحة طلباتك.
        </p>
      </div>

      {/* Guests: the page stays readable, the form needs a session. */}
      {user.loading && (
        <p className={hint}>جارٍ التحقق من الجلسة…</p>
      )}
      {!user.loading && !user.isLoggedIn && (
        <div className={`${card} p-6 shadow-sm space-y-3`}>
          <p className={`text-[14px] font-bold ${isDark ? "text-zinc-100" : "text-zinc-800"}`}>سجّل الدخول لإرسال مذكرتك للمراجعة</p>
          <p className={hint}>
            ستحتاج إلى: ملف المذكرة (PDF أو Word)، وصفة الموكل، واختيار المطلوب — ويمكنك إضافة المحكمة ونوع القضية وملاحظاتك.
          </p>
          <Link
            href={`/login?from=${encodeURIComponent(BRIEF_REVIEW_SOURCE_PATH)}`}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0B3D2E] px-5 py-2.5 text-[12px] font-bold text-white"
          >
            <SignIn size={14} /> تسجيل الدخول
          </Link>
        </div>
      )}

      {signedIn && (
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
                <p className={hint}>النص الملصق للتقرير الفوري فقط. طلب المراجعة من الفريق يحتاج ملف المذكرة.</p>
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
                <p className={hint}>PDF أو Word — حد أقصى ٢٠ ميجابايت</p>
              </div>
            ) : (
              <div className={`flex items-center gap-3 rounded-2xl border px-4 py-3 ${isDark ? "border-white/[0.07] bg-zinc-950" : "border-zinc-200 bg-zinc-50"}`}>
                <Paperclip size={16} className="flex-shrink-0 text-[#C8A762]" />
                <p className={`flex-1 min-w-0 truncate text-[13px] font-semibold ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>{memo.name}</p>
                <AttachmentPreviewButton documentId={String(memo.documentId)} name={memo.name} size={15} className={`flex h-8 w-8 items-center justify-center rounded-xl ${isDark ? "hover:bg-white/[0.07] text-zinc-400" : "hover:bg-zinc-100 text-zinc-500"}`} />
                <button
                  onClick={removeMemo}
                  disabled={submitting}
                  aria-label="إزالة المذكرة"
                  className={`flex h-8 w-8 items-center justify-center rounded-xl disabled:opacity-40 ${isDark ? "hover:bg-white/[0.07] text-zinc-400" : "hover:bg-zinc-100 text-zinc-500"}`}
                >
                  <X size={14} />
                </button>
              </div>
            )}
            {shownFileError && <p className="mt-2 text-[11px] text-red-500">{shownFileError}</p>}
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

          {/* ٣ — what the client wants back */}
          <div>
            <p className={label}>٣. المطلوب</p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {BRIEF_REVIEW_SCOPES.map(s => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setReviewScope(s.id)}
                  aria-pressed={reviewScope === s.id}
                  className={`${pill(reviewScope === s.id)} text-start leading-relaxed py-3`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          {/* ٤ — optional context */}
          <div className="space-y-3">
            <p className={label}>٤. بيانات إضافية (اختياري)</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input type="text" value={courtType} onChange={e => setCourtType(e.target.value)} maxLength={MAX_COURT_LENGTH}
                placeholder="المحكمة أو الجهة" className={input} />
              <input type="text" value={caseType} onChange={e => setCaseType(e.target.value)} maxLength={MAX_CASE_TYPE_LENGTH}
                placeholder="نوع القضية" className={input} />
            </div>
            <textarea value={notes} onChange={e => setNotes(e.target.value)} maxLength={MAX_NOTES_LENGTH} rows={4}
              placeholder="ملاحظات للفريق — مثلاً: ما الذي يقلقك في المذكرة، أو موعد الجلسة" className={`${input} leading-relaxed`} />
          </div>

          {errors.length > 0 && (
            <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-3 space-y-1">
              {errors.map(e => (
                <p key={e} className="flex items-center gap-1.5 text-[11px] text-red-500">
                  <Warning size={12} /> {e}
                </p>
              ))}
            </div>
          )}

          <label className="flex items-start gap-2 cursor-pointer">
            <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} className="mt-0.5" />
            <span className={hint}>
              أقر بأن البيانات المدخلة صحيحة، وأوافق على إرسال المذكرة المرفوعة لفريق نظامي لمراجعتها.
            </span>
          </label>

          <button
            onClick={submit}
            disabled={!confirmed || submitting || uploading || pasting}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0B3D2E] px-6 py-3 text-[13px] font-bold text-white shadow-md disabled:opacity-40"
          >
            <PaperPlaneTilt size={15} />
            {submitting ? "جارٍ الإرسال…" : uploading ? "انتظر اكتمال رفع المذكرة…" : "إرسال الطلب"}
          </button>

          {reviewScope === "gaps_report" && aiUsable === false && (
            <p role="status" className={hint}>التقرير الفوري بالذكاء الاصطناعي غير متاح لحسابك بعد — أرسل المذكرة للفريق أعلاه.</p>
          )}
          {reviewScope === "gaps_report" && aiUsable === true && (
            <div className={`rounded-2xl border p-4 space-y-2 ${isDark ? "border-[#C8A762]/20 bg-[#C8A762]/[0.04]" : "border-[#0B3D2E]/15 bg-[#0B3D2E]/[0.03]"}`}>
              <p className={`text-[12px] font-bold ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>أو: تقرير فوري بالذكاء الاصطناعي</p>
              <p className={hint}>
                يقرأ المذكرة الآن ويعرض ثغراتها هنا، وتتحقق المنصة من كل مادة تستشهد بها في مكتبة الأنظمة · {BRIEF_CHECK_PRICE.toLocaleString("ar-SA")} نقطة<ToolPointsAvailable tool="brief-check" price={BRIEF_CHECK_PRICE} leading=" · " /> · {AI_TEXT_FILES_ON ? "PDF أو Word (.docx) أو نص ملصق" : "PDF فقط"} ·
                تُرسل نسخة من المذكرة إلى مزوّد ذكاء اصطناعي خارج المملكة لقراءتها.
              </p>
              {!pasting && memo && !memoIsReadable && (
                <p className="text-[11px] text-amber-500">
                  {AI_TEXT_FILES_ON
                    ? "التقرير الفوري لا يقرأ ملف Word القديم (.doc) — احفظ المذكرة .docx أو PDF، أو الصق نصها، أو أرسلها للفريق."
                    : "التقرير الفوري يقرأ PDF فقط — احفظ المذكرة PDF، أو أرسلها للفريق."}
                </p>
              )}
              <button
                onClick={runAiReport}
                disabled={!canRunAi}
                className={`flex w-full items-center justify-center gap-2 rounded-xl border px-6 py-2.5 text-[13px] font-bold disabled:opacity-40 ${isDark ? "border-[#C8A762]/40 text-[#C8A762]" : "border-[#0B3D2E]/30 text-[#0B3D2E]"}`}
              >
                <Sparkle size={14} weight="fill" />
                {ai.busy ? "جارٍ قراءة المذكرة… (دقيقة أو أكثر)" : "اعرض تقرير الثغرات الآن"}
              </button>
              {!ai.busy && aiBlocked && <p className="text-[11px] text-amber-500">{aiBlocked}</p>}
              {ai.phase === "error" && ai.error && <p role="alert" className="text-[11px] text-red-500">{ai.error}</p>}
              {ai.phase === "review" && <p role="status" className={hint}>{RUN_HELD_MESSAGE_AR}</p>}
              <AiThinkingStage run={ai} isDark={isDark} toolLabel={aiToolLabelAr("brief-check")} />
            </div>
          )}
        </div>
      )}

      {/* l28 Track H: a reopened run (history «افتح النتيجة») says why it cannot be drawn, outside the scope gate. */}
      {ai.reopened && reviewScope !== "gaps_report" && ai.phase === "error" && ai.error && <p role="alert" className="text-[11px] text-red-500">{ai.error}</p>}
      {ai.reopened && reviewScope !== "gaps_report" && ai.phase === "review" && <p role="status" className={hint}>{RUN_HELD_MESSAGE_AR}</p>}
      {report && <BriefCheckReportView report={report} isDark={isDark} chargedPoints={ai.chargedPoints} />}
      {/* L11-log (batch l12): this tool's last five runs, own rows only. */}
      <section className="mt-6" aria-label="آخر معاملاتك في هذه الأداة">
        <AiHistoryList isDark={isDark} tool="brief-check" recent />
      </section>
    </div>
  );
}
