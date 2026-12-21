"use client";

import { useState, useMemo, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  CheckCircle, DownloadSimple, PencilSimple, Plus, X,
  User, Buildings, Scroll, PaperPlaneTilt, ArrowRight, ArrowLeft, Paperclip,
  Warning, CloudArrowUp, FileText, Spinner,
} from "@phosphor-icons/react";
import { VoiceInput } from "@/components/ui/VoiceInput";
import { LETTER_TYPES, LETTER_FAMILIES, GOV_ENTITIES } from "../_constants";
import AiResultActions from "@/components/AiResultActions";
import BetaReviewGate from "@/components/BetaReviewGate";
import { useUser } from "@/hooks/useUser";
import { useOrderAttachments } from "@/hooks/useOrderAttachments";
import { validateLegalOpinionIntake } from "@/lib/services/orderIntake.legalOpinion";
import { createServiceOrder } from "@/lib/services/serviceOrders";
import { createClient as createBrowserClient } from "@/lib/supabase/client";
import { useAiRun } from "@/hooks/useAiRun";
import { useToolUsable } from "@/hooks/useToolUsable";
import { useToolDraft } from "@/hooks/useToolDraft";
import { draftChoice, draftText, draftTextList } from "@/lib/payments/topUpDraft";
import { LEGAL_LETTER_PRICE, LETTER_SUBJECT_MAX } from "@/lib/ai/tools";
import { AiOpinionPanel, TeamOrderDivider } from "./AiOpinionPanel";
import AiPointsBar from "@/components/ai/AiPointsBar";
import HowToUseGuide from "@/components/ai/HowToUseGuide";
import { letterRunInput } from "./aiOpinion";
import { serviceRequestLimitNotice } from "@/lib/services/serviceRequestRateLimit";

interface LetterWorkflowProps {
  isDark: boolean;
  card: string;
  onBack: () => void;
  /**
   * l28 Track M item B (owner ٩): a style of «الخطابات والمراسلات» that names
   * its type («إخطار رسمي» → notice, «رد مهني» → reply) opens the wizard on
   * that type at step 2; step 1 stays one click back to change it. A draft
   * restored after a top-up still wins (its own type, step 4).
   */
  initialType?: string;
}

/**
 * Map a thrown submit error to Arabic user-facing copy. The underlying
 * message (which may be English — "Unauthorized", a raw Postgres error,
 * etc.) is logged for developers via console.error but never shown to the
 * user. Mirrors useDraftState.ts's submitErrorMessageAr.
 */
function submitErrorMessageAr(err: unknown): string {
  // q٦٦ (l27): the per-account limit's own polite sentence, as the server wrote it.
  const limited = serviceRequestLimitNotice(err);
  if (limited) return limited;
  const raw = err instanceof Error ? err.message : String(err);
  console.error("[LetterWorkflow] submitOrder failed:", raw);
  if (raw === "Unauthorized") {
    return "انتهت جلستك — يرجى تسجيل الدخول مجدداً ثم إعادة المحاولة.";
  }
  return "تعذّر إرسال الطلب — حاول مجدداً";
}

// ── Spring physics preset (MOTION_INTENSITY: 6) ──────────────────────────────
const spring = { type: "spring" as const, stiffness: 320, damping: 26 };

export function LetterWorkflow({ isDark, card, onBack, initialType }: LetterWorkflowProps) {
  const user = useUser();
  // Real file uploads (Task 11) — this workflow is self-contained (see the
  // submit-path comment below), so it owns its own useOrderAttachments()
  // instance rather than being fed one from page.tsx. `attachments` here is
  // genuine OrderAttachment[] the admin can open/download; kept distinct
  // from the typed-only `letterAttachments` labels declared further down.
  const { attachments, uploading, attachError, attachFiles, removeAttachment, clearAttachError } = useOrderAttachments();
  const fileRef = useRef<HTMLInputElement>(null);
  const [letterStep, setLetterStep] = useState(initialType ? 2 : 1);
  const [letterType, setLetterType] = useState(initialType ?? "");
  const [letterTypeCustom, setLetterTypeCustom] = useState("");
  const [letterPurpose, setLetterPurpose] = useState("");
  const [senderName, setSenderName] = useState("");
  const [senderRole, setSenderRole] = useState<"individual" | "company">("individual");
  const [recipientName, setRecipientName] = useState("");
  const [recipientType, setRecipientType] = useState<"individual" | "company" | "government">("individual");
  const [govEntity, setGovEntity] = useState("");
  const [responseDeadline, setResponseDeadline] = useState(false);
  const [deadlineDays, setDeadlineDays] = useState("10");
  const [letterSubject, setLetterSubject] = useState("");
  const [letterAttachments, setLetterAttachments] = useState<string[]>([]);
  const [attachmentInput, setAttachmentInput] = useState("");
  const [letterLegalRef, setLetterLegalRef] = useState("");
  // Kept defined but never set to true any more (Task C4) — letterDone used
  // to gate the fake "AI is drafting" spinner (generateLetter()) before
  // revealing a canned-feeling "ready" view with non-functional PDF/Word/
  // WhatsApp buttons. That view is hidden (not deleted) below; the real
  // replacement is letterStep 4, a genuine review-and-submit screen.
  const [letterDone, setLetterDone] = useState(false);
  const [letterProcessing, setLetterProcessing] = useState(false);
  // Submit-step state (Task C4) — this workflow is self-contained and never
  // touches page.tsx's state machine or its shared submitOrder(), per the
  // controller notes: it needs its own submit path.
  const [submitting, setSubmitting] = useState(false);
  const [submitErrors, setSubmitErrors] = useState<string[]>([]);
  // L12 (owner LIVE-F21 / NOTE-22): the letter's automatic path, on step 4
  // above the team order. The letter is signed by the sender typed in step 2.
  const letterRun = useAiRun();
  // OP-1: «staff» on prod (21 Dec 2026) — the automatic letter and its price only where the account may run it.
  const letterUsable = useToolUsable("legal-opinion-letter");
  // l11 (T8-Q511a): back from a top-up, the letter's fields on its last step
  useToolDraft("legal-opinion-letter", (d) => {
    const type = draftText(d, "letterType");
    if (!type) return;
    setLetterType(type);
    const put = (field: string, set: (v: string) => void) => {
      const v = draftText(d, field);
      if (v) set(v);
    };
    put("letterTypeCustom", setLetterTypeCustom);
    put("letterPurpose", setLetterPurpose);
    put("senderName", setSenderName);
    put("recipientName", setRecipientName);
    put("govEntity", setGovEntity);
    put("deadlineDays", setDeadlineDays);
    put("letterSubject", setLetterSubject);
    put("letterLegalRef", setLetterLegalRef);
    const sr = draftChoice(d, "senderRole", ["individual", "company"] as const);
    if (sr) setSenderRole(sr);
    const rt = draftChoice(d, "recipientType", ["individual", "company", "government"] as const);
    if (rt) setRecipientType(rt);
    if (d.responseDeadline === true) setResponseDeadline(true);
    const annexes = draftTextList(d, "letterAttachments", 50);
    if (annexes) setLetterAttachments(annexes);
    setLetterStep(4);
  });

  // Resolves letterType to a display label, "other" included. Previously
  // `LETTER_TYPES.find(l => l.id === letterType)?.label` resolved to
  // `undefined` for "other" (not in LETTER_TYPES) — silently dropping the
  // one piece of information ("خطاب مخصص: <ما وصفه المستخدم>") that made a
  // custom letter type meaningful. Task C4.
  const letterTypeLabel = letterType === "other"
    ? (letterTypeCustom.trim() || "خطاب مخصص")
    : (LETTER_TYPES.find(l => l.id === letterType)?.label ?? "");

  // ── Full letter text for AiResultActions ──────────────────────────────────
  // Previously guarded by `if (!letterDone) return ""`, so this was only
  // ever computed after the fake "AI drafting" step. Computed eagerly now —
  // letterStep 4 needs a live preview before any "done" flag exists, and the
  // submit-order payload needs the same text as the admin's starting draft
  // (controller notes §7/§9: "carry it into the order").
  const fullLetterText = useMemo(() => {
    if (!senderName.trim() || !recipientName.trim() || !letterSubject.trim()) return "";
    const recipientLine = recipientType === "government"
      ? `معالي / سعادة رئيس ${govEntity || recipientName}`
      : `السيد / ${recipientName}`;
    // "settlement" opens conciliatory, not adversarial — «يُحيطكم علماً» would
    // have been the wrong register for a letter whose whole point is to offer
    // a way out before litigation.
    const intro = letterType === "warning"    ? "يُنذركم موكلنا / " :
                  letterType === "complaint"  ? "يتقدم بهذه الشكوى / " :
                  letterType === "objection"  ? "يتظلم ويعترض / " :
                  letterType === "settlement" ? "يعرض تسوية ودية / " :
                  // l28 (owner ٩): «رد مهني» answers a letter received; it opens as a reply, not a warning.
                  letterType === "reply"      ? "ردّاً على خطابكم، يُفيدكم / " :
                  "يُحيطكم علماً / ";
    const lines = [
      "بسم الله الرحمن الرحيم",
      "",
      `${recipientLine}`,
      "المحترم،",
      "تحية طيبة وبعد،",
      "",
      `${intro}${senderName} بشأن: ${letterSubject}`,
      letterLegalRef ? `\nاستناداً إلى: ${letterLegalRef}` : "",
      responseDeadline
        ? `\nلذا نطلب منكم اتخاذ الإجراء اللازم خلال (${deadlineDays}) أيام من تاريخ استلام هذا الخطاب، وإلا احتفظنا بحق اتخاذ كافة الإجراءات القانونية الكفيلة بصون الحقوق.`
        : "",
      letterAttachments.length > 0
        ? `\nالمرفقات:\n${letterAttachments.map((a, i) => `${i + 1}. ${a}`).join("\n")}`
        : "",
      "",
      `مقدمه،\n${senderName}`,
    ];
    return lines.filter(Boolean).join("\n");
  }, [recipientType, govEntity, recipientName, letterType, senderName,
      letterSubject, letterLegalRef, responseDeadline, deadlineDays, letterAttachments]);

  const letterBlocked =
    letterSubject.trim().length > LETTER_SUBJECT_MAX ? `موضوع الخطاب أطول من ${LETTER_SUBJECT_MAX.toLocaleString("ar-SA")} حرف — اختصره.`
    : letterAttachments.length > 10 ? "مرفقات ذيل الخطاب أكثر من عشرة." : null;

  // Kept defined but never called any more (Task C4) — see the letterDone
  // comment above. The step-3 "التالي" button now moves straight to
  // letterStep 4 with no artificial delay.
  async function generateLetter() {
    setLetterProcessing(true);
    await new Promise(r => setTimeout(r, 1800));
    setLetterProcessing(false);
    setLetterDone(true);
  }

  // Real submit path (Task C4; real uploads added Task 11) — modelled on
  // useDraftState.submitOrder(): build the letter intake →
  // validateLegalOpinionIntake → read profiles(display_name, phone, email)
  // → createServiceOrder → redirect.
  // "attachments" here is the real OrderAttachment[] from useOrderAttachments()
  // above — genuine uploaded files the admin can open and download. The
  // client's free-text attachment labels (an enclosure they'll bring in
  // person, or one that only exists on paper) travel separately inside
  // `letter.attachmentLabels`, named distinctly and never merged with
  // `attachments` so an admin can always tell which enclosures are real
  // files and which are only named.
  async function submitLetterOrder() {
    setSubmitErrors([]);
    const intake = {
      schemaVersion: 1,
      service: "legal_opinion",
      outputType: "letter",
      letter: {
        letterType,
        letterTypeCustom: letterType === "other" ? letterTypeCustom.trim() : undefined,
        letterTypeLabel,
        senderName, senderRole,
        recipientName, recipientType,
        ...(recipientType === "government" ? { govEntity } : {}),
        ...(responseDeadline ? { responseDeadline, deadlineDays } : {}),
        letterSubject, letterLegalRef,
        // Free-text labels the client typed, NOT uploaded files. Named
        // distinctly from `attachments` (the real OrderAttachment[] below)
        // so an admin reading the order can't mistake one for the other.
        attachmentLabels: letterAttachments,
        fullLetterText,
      },
      attachments,
    };
    const check = validateLegalOpinionIntake(intake);
    if (!check.ok) { setSubmitErrors(check.errors); return; }

    setSubmitting(true);
    try {
      const supabase = createBrowserClient();
      const { data: { user: authUser } } = await supabase.auth.getUser();
      const { data: profile } = authUser
        ? await supabase.from("profiles").select("display_name, phone, email").eq("id", authUser.id).single()
        : { data: null };

      const order = await createServiceOrder({
        service: "legal_opinion",
        title: `خطاب رسمي — ${letterTypeLabel || "خطاب"}`,
        description: letterSubject.slice(0, 200),
        intake: check.value as unknown as Record<string, unknown>,
        attachments,
        requester: {
          name: profile?.display_name ?? undefined,
          phone: profile?.phone ?? undefined,
          email: profile?.email ?? undefined,
        },
      });
      window.location.href = `/ai/orders/${order.id}`;
    } catch (err) {
      setSubmitErrors([submitErrorMessageAr(err)]);
    } finally {
      setSubmitting(false);
    }
  }

  // One batch call rather than a loop of single attachFile() calls — see
  // useOrderAttachments.ts's attachFiles.
  // Array.from() before the reset: e.target.files is a live FileList, and the
  // `e.target.value = ""` that lets the same filename be re-picked empties it
  // in place — reading length after the reset always saw zero, so nothing was
  // ever uploaded.
  async function handleLetterFile(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length) await attachFiles(files);
  }

  /** The guide's example: into «الموضوع والمطلوب» (step 3), never sent. */
  function fillSubject(text: string) {
    setLetterSubject(text);
    if (letterStep === 4 && !letterRun.busy) setLetterStep(3);
  }

  return (
    <AnimatePresence mode="wait">
      {/* Step indicator — always shown now (Task C4): the old `!letterDone`
          guard hid it once the fake "ready" view appeared; that view is
          unreachable now, and the real step 4 (review & submit) still wants
          the indicator visible like every other step.

          Each COMPLETED step is a real <button> that returns to it (owner
          request, 25 August): every field lives in this component's state and
          nothing here resets it, so going back and forward again keeps
          everything the client typed. Only earlier steps are clickable — the
          current step and the ones ahead of it are `disabled`, which is what
          keeps a client from skipping a validation gate by clicking step 4.
          The circle + label form the button (the step's identity); the
          connector line stays outside it, matching how محترف العقود
          (contracts/page.tsx) and الصائغ (draft/page.tsx) build the same
          indicator. */}
      <div className={`${card} p-3 mb-4`}>
        <div className="flex items-center gap-1">
          {["نوع الخطاب", "الأطراف", "الموضوع", "التوليد أو الطلب"].map((l, i) => {
            const n = i + 1;
            const isActive = letterStep === n;
            const isDone = letterStep > n;
            return (
              <div key={n} className="flex items-center gap-1 flex-1">
                <button
                  type="button"
                  // setSubmitErrors([]) mirrors the step-4 «رجوع» button: a
                  // stale validation error from a submit attempt must not
                  // follow the client back onto an earlier step.
                  onClick={() => { if (isDone) { setSubmitErrors([]); setLetterStep(n); } }}
                  disabled={!isDone}
                  aria-current={isActive ? "step" : undefined}
                  aria-label={isDone ? `الرجوع إلى خطوة ${l}` : l}
                  title={isDone ? `الرجوع إلى خطوة ${l}` : undefined}
                  className={`flex min-w-0 items-center gap-1 text-start transition-all ${
                    isDone ? "cursor-pointer hover:opacity-80 active:scale-95" : "cursor-default"
                  }`}
                >
                  <div className={`flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold flex-shrink-0 transition-all ${
                    isDone ? "bg-emerald-500 text-white" : isActive ? "bg-blue-600 text-white" : isDark ? "bg-zinc-800 text-zinc-500" : "bg-zinc-100 text-zinc-400"
                  }`}>
                    {isDone ? <CheckCircle size={12} weight="fill" /> : n}
                  </div>
                  <span className={`text-[10px] hidden sm:block truncate font-medium ${isActive ? (isDark ? "text-white" : "text-zinc-800") : isDone ? "text-emerald-500" : isDark ? "text-zinc-600" : "text-zinc-400"}`}>{l}</span>
                </button>
                {i < 3 && <div className={`flex-1 h-px mx-1 ${isDone ? "bg-emerald-500/40" : isDark ? "bg-zinc-800" : "bg-zinc-200"}`} />}
              </div>
            );
          })}
        </div>
        <HowToUseGuide guide="legal-letter" value={letterSubject} onFill={fillSubject} className="mt-3" />
        {/* OWN18-04: step 4 has its own bar with the exact cost (AiOpinionPanel). */}
        {letterUsable === true && letterStep < 4 && <AiPointsBar tool="legal-opinion-letter" showCost="later" className="mt-3" />}
      </div>

      {/* Step 1 — نوع الخطاب */}
      {letterStep === 1 && (
        <motion.div key="ls1" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}
          transition={spring} className={`${card} p-5 space-y-4`}>
          <p className={`text-[11px] font-bold uppercase tracking-wider ${isDark ? "text-zinc-500" : "text-slate-400"}`}>نوع الخطاب</p>
          {/* Owner item ١٧ — «قائمة طويلة متداخلة → تجميعها في عائلات». The
              eleven tiles used to sit in one undifferentiated grid, so a client
              who knew what they wanted («أريد إنهاء عقد») but not what the
              document is called had to read every one to find «إخطار بفسخ
              عقد». The families group by INTENT.

              Every tile still renders and every `id` is untouched — the
              grouping is purely how they are laid out. LETTER_FAMILIES is
              covered by a test that fails if a type ever falls outside every
              family, which is the one way grouping could lose a tile.

              «أخرى» is appended as its own trailing group rather than folded
              into one of the families: it is not a kind of letter, it is the
              escape hatch, and it opens a free-text field the others do not. */}
          {[
            ...LETTER_FAMILIES.map((f) => ({
              id: f.id,
              label: f.label,
              tiles: f.members
                .map((m) => LETTER_TYPES.find((lt) => lt.id === m))
                .filter((lt): lt is (typeof LETTER_TYPES)[number] => Boolean(lt)),
            })),
            {
              id: "other",
              label: "غير ذلك",
              tiles: [{ id: "other", label: "أخرى", Icon: PencilSimple }],
            },
          ].map((family, familyIndex) => (
          <div key={family.id} className="space-y-2">
          <p className={`text-[10px] font-bold ${isDark ? "text-zinc-500" : "text-slate-400"}`}>{family.label}</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {family.tiles.map((lt, tileIndex) => {
              // Stagger delay only. Deliberately NOT a running index across the
              // whole picker — that would need the count of every preceding
              // family threaded through here for a 40 ms animation offset.
              // Families are small and ordered, so this is close enough to
              // read as one list appearing rather than five blocks.
              const i = familyIndex + tileIndex;
              const isSelected = letterType === lt.id;
              const IconComp = lt.Icon as React.ElementType;
              return (
                <motion.button
                  key={lt.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ ...spring, delay: i * 0.04 }}
                  whileHover={{ scale: 1.025, transition: spring }}
                  whileTap={{ scale: 0.975, transition: spring }}
                  onClick={() => { setLetterType(lt.id); if (lt.id !== "other") setLetterTypeCustom(""); }}
                  className={`rounded-xl border p-3 text-center transition-colors ${
                    isSelected
                      ? isDark
                        ? "border-blue-500/40 bg-blue-900/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
                        : "border-blue-400/40 bg-blue-50"
                      : isDark
                        ? "border-white/[0.07] hover:border-white/[0.14]"
                        : "border-slate-200 hover:border-slate-300"
                  }`}
                >
                  <div className={`mx-auto mb-2 flex h-9 w-9 items-center justify-center rounded-xl ${
                    isSelected
                      ? isDark ? "bg-blue-500/20" : "bg-blue-100"
                      : isDark ? "bg-zinc-800" : "bg-slate-100"
                  }`}>
                    <IconComp
                      size={18}
                      weight="duotone"
                      className={isSelected
                        ? isDark ? "text-blue-300" : "text-blue-700"
                        : isDark ? "text-zinc-400" : "text-slate-500"
                      }
                    />
                  </div>
                  <p className={`text-[11px] font-semibold leading-tight ${
                    isSelected
                      ? isDark ? "text-blue-300" : "text-blue-800"
                      : isDark ? "text-zinc-400" : "text-slate-600"
                  }`}>{lt.label}</p>
                </motion.button>
              );
            })}
          </div>
          </div>
          ))}
          {letterType === "other" && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              transition={spring}
              className="overflow-hidden"
            >
              <input
                value={letterTypeCustom}
                onChange={e => setLetterTypeCustom(e.target.value)}
                placeholder="صف نوع الخطاب... مثال: خطاب تأييد • خطاب إحاطة بسجل • خطاب تزكية"
                className={`w-full rounded-xl border px-4 py-2.5 text-[13px] outline-none mt-1 ${
                  isDark
                    ? "border-white/[0.08] bg-zinc-800/60 text-zinc-100 placeholder:text-zinc-600"
                    : "border-slate-200 bg-slate-50 text-zinc-800 placeholder:text-zinc-400"
                }`}
              />
            </motion.div>
          )}
          <div className="flex justify-between items-center">
            <button
              onClick={onBack}
              className={`flex items-center gap-1.5 rounded-xl border px-4 py-2 text-[12px] font-semibold transition-colors active:scale-[0.98] ${
                isDark ? "border-white/[0.08] text-zinc-400 hover:bg-white/[0.04]" : "border-slate-200 text-zinc-500 hover:bg-slate-50"
              }`}
            >
              <ArrowRight size={13} /> رجوع
            </button>
            <motion.button
              whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}
              transition={spring}
              onClick={() => setLetterStep(2)}
              disabled={!letterType || (letterType === "other" && !letterTypeCustom.trim())}
              className="flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-2.5 text-[13px] font-bold text-white disabled:opacity-40"
            >
              التالي <ArrowLeft size={13} />
            </motion.button>
          </div>
        </motion.div>
      )}

      {/* Step 2 — الأطراف */}
      {letterStep === 2 && (
        <motion.div key="ls2" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}
          className={`${card} p-5 space-y-4`}>

          {/* Sender */}
          <div>
            <p className={`text-[10px] font-black uppercase tracking-wider mb-2 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>المرسِل</p>
            <div className="flex gap-2 mb-2">
              {(["individual", "company"] as const).map(r => (
                <button key={r} onClick={() => setSenderRole(r)}
                  className={`flex-1 flex items-center justify-center gap-1.5 rounded-xl border py-2 text-[12px] font-semibold transition-all ${
                    senderRole === r
                      ? isDark ? "border-blue-500/40 bg-blue-900/15 text-blue-300" : "border-blue-400 bg-blue-50 text-blue-800"
                      : isDark ? "border-white/[0.07] text-zinc-400" : "border-slate-200 text-slate-500"
                  }`}>
                  {r === "individual" ? <User size={13} /> : <Buildings size={13} />}
                  {r === "individual" ? "فرد" : "شركة / مؤسسة"}
                </button>
              ))}
            </div>
            <input value={senderName} onChange={e => setSenderName(e.target.value)}
              placeholder={senderRole === "individual" ? "اسم المرسل الكامل" : "اسم الشركة / المؤسسة"}
              className={`w-full rounded-xl border px-4 py-2.5 text-[13px] outline-none ${isDark ? "border-white/[0.08] bg-zinc-800/60 text-zinc-100 placeholder:text-zinc-600" : "border-slate-200 bg-slate-50 text-zinc-800 placeholder:text-zinc-400"}`} />
          </div>

          {/* Recipient */}
          <div>
            <p className={`text-[10px] font-black uppercase tracking-wider mb-2 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>المستَلِم</p>
            <div className="flex gap-2 mb-2">
              {([
                { id: "individual" as const, label: "فرد",           Icon: User },
                { id: "company" as const,    label: "شركة / مؤسسة", Icon: Buildings },
                { id: "government" as const, label: "جهة حكومية",   Icon: Scroll },
              ]).map(({ id, label, Icon }) => (
                <button key={id} onClick={() => setRecipientType(id)}
                  className={`flex-1 flex items-center justify-center gap-1.5 rounded-xl border py-2 text-[12px] font-semibold transition-all ${
                    recipientType === id
                      ? isDark ? "border-[#C8A762]/40 bg-[#C8A762]/10 text-[#C8A762]" : "border-[#C8A762]/50 bg-amber-50 text-amber-800"
                      : isDark ? "border-white/[0.07] text-zinc-400 hover:border-white/[0.12]" : "border-slate-200 text-slate-500 hover:border-slate-300"
                  }`}>
                  <Icon size={13} />{label}
                </button>
              ))}
            </div>
            <AnimatePresence>
              {recipientType === "government" && (
                <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden mb-2">
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {GOV_ENTITIES.map(e => (
                      <button key={e} onClick={() => setGovEntity(e)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-all ${
                          govEntity === e
                            ? isDark ? "border-[#C8A762]/40 bg-[#C8A762]/10 text-[#C8A762]" : "border-amber-300 bg-amber-50 text-amber-800"
                            : isDark ? "border-white/[0.07] text-zinc-500 hover:border-white/[0.12]" : "border-slate-200 text-slate-500 hover:border-slate-300"
                        }`}>{e}</button>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
            <input value={recipientName} onChange={e => setRecipientName(e.target.value)}
              placeholder={recipientType === "government" ? "اسم الجهة / المسؤول المعني" : "اسم المستلِم"}
              className={`w-full rounded-xl border px-4 py-2.5 text-[13px] outline-none ${isDark ? "border-white/[0.08] bg-zinc-800/60 text-zinc-100 placeholder:text-zinc-600" : "border-slate-200 bg-slate-50 text-zinc-800 placeholder:text-zinc-400"}`} />
          </div>

          {/* Response deadline — optional, context-aware label */}
          <AnimatePresence>
            <div className={`rounded-xl border p-3.5 space-y-2 ${
              isDark ? "border-white/[0.07] bg-zinc-800/30" : "border-slate-200 bg-slate-50/60"
            }`}>
              <div className="flex items-center justify-between">
                <div>
                  <p className={`text-[12px] font-semibold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>
                    {recipientType === "government" ? "تحديد مهلة للتعامل مع الطلب" : "تحديد موعد للرد"}
                    <span className={`ms-1.5 text-[9px] font-normal ${isDark ? "text-zinc-600" : "text-slate-400"}`}>(اختياري)</span>
                  </p>
                  <p className={`text-[10px] mt-0.5 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
                    {recipientType === "government"
                      ? "مناسب للطلبات التي تستلزم ردّاً رسمياً خلال مدة نظامية"
                      : "سيُدرَج تلقائياً في نص الخطاب"}
                  </p>
                </div>
                <button onClick={() => setResponseDeadline(p => !p)}
                  className={`w-10 h-6 rounded-full transition-colors relative flex-shrink-0 ${
                    responseDeadline ? "bg-blue-600" : isDark ? "bg-zinc-700" : "bg-slate-300"
                  }`}>
                  <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${
                    responseDeadline ? "start-[calc(100%-22px)]" : "start-0.5"
                  }`} />
                </button>
              </div>
              {responseDeadline && (
                <motion.div initial={{opacity:0,height:0}} animate={{opacity:1,height:"auto"}} exit={{opacity:0,height:0}} className="overflow-hidden">
                  <div className="flex gap-1 pt-1">
                    {(["5", "10", "15", "30"]).map(d => (
                      <button key={d} onClick={() => setDeadlineDays(d)}
                        className={`flex-1 py-1.5 rounded-lg border text-[11px] font-bold transition-all ${
                          deadlineDays === d
                            ? "bg-blue-600 border-blue-600 text-white"
                            : isDark ? "border-white/[0.07] text-zinc-400" : "border-slate-200 text-slate-500"
                        }`}>{d} يوم</button>
                    ))}
                  </div>
                </motion.div>
              )}
            </div>
          </AnimatePresence>

          <div className="flex items-center justify-between">
            <button
              onClick={() => setLetterStep(1)}
              className={`flex items-center gap-1.5 rounded-xl border px-4 py-2 text-[12px] font-semibold transition-colors active:scale-[0.98] ${
                isDark ? "border-white/[0.08] text-zinc-400 hover:bg-white/[0.04]" : "border-slate-200 text-zinc-500 hover:bg-slate-50"
              }`}
            >
              <ArrowRight size={13} /> رجوع
            </button>
            <motion.button
              whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}
              transition={spring}
              onClick={() => setLetterStep(3)}
              disabled={!senderName.trim() || !recipientName.trim() || (recipientType === "government" && !govEntity && !recipientName.trim())}
              className="flex items-center gap-2 rounded-xl bg-blue-600 px-6 py-2.5 text-[13px] font-bold text-white disabled:opacity-40"
            >
              التالي <ArrowLeft size={13} />
            </motion.button>
          </div>
        </motion.div>
      )}

      {/* Step 3 — الموضوع */}
      {letterStep === 3 && (
        <motion.div key="ls3" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}
          className={`${card} p-5 space-y-4`}>
          <p className={`text-[11px] font-bold uppercase tracking-wider ${isDark ? "text-zinc-600" : "text-zinc-400"}`}>الموضوع والمطلوب</p>

          {/* Main subject */}
          <div className="relative">
            <textarea value={letterSubject} onChange={e => setLetterSubject(e.target.value)}
              placeholder="اشرح موضوع الخطاب والمطلوب منه: الوقائع · المطالبة · الموقف القانوني..."
              rows={5} className={`w-full resize-none rounded-xl border px-4 py-3 text-[13px] outline-none leading-relaxed pe-14 ${isDark ? "border-white/[0.08] bg-zinc-800/60 text-zinc-100 placeholder:text-zinc-600" : "border-slate-200 bg-slate-50/80 text-zinc-800 placeholder:text-zinc-400"}`} />
            <div className="absolute bottom-3 start-3">
              <VoiceInput onTranscript={t => setLetterSubject(prev => prev ? prev + " " + t : t)} compact />
            </div>
          </div>

          {/* Legal reference */}
          <div>
            <p className={`text-[10px] font-bold mb-1.5 ${isDark ? "text-zinc-500" : "text-slate-500"}`}>
              نص نظامي مرجعي <span className="opacity-60 font-normal">(اختياري)</span>
            </p>
            <input value={letterLegalRef} onChange={e => setLetterLegalRef(e.target.value)}
              placeholder="مثال: المادة ٧٧ من نظام العمل — المبدأ ٢٤٣٥ من مجلس القضاء الأعلى"
              className={`w-full rounded-xl border px-4 py-2.5 text-[12px] outline-none ${
                isDark ? "border-white/[0.08] bg-zinc-800/60 text-zinc-200 placeholder:text-zinc-600" : "border-slate-200 bg-slate-50 text-zinc-800 placeholder:text-zinc-400"
              }`} />
          </div>

          {/* Real file uploads (Task 11) — genuine OrderAttachment[] via
              useOrderAttachments(), admin can open/download each one. Kept
              under its own heading, deliberately separate from the typed
              labels block below: two distinct headings, two distinct
              payload keys (`attachments` vs `letter.attachmentLabels`) so
              an admin can always tell which enclosures are real files and
              which are only named. */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <p className={`text-[10px] font-bold ${isDark ? "text-zinc-500" : "text-slate-500"}`}>
                ١ · ملفات تُرفَع إلى الفريق <span className="opacity-60 font-normal">(اختياري)</span>
              </p>
              {attachments.length > 0 && !uploading && (
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className={`flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-lg border transition-colors flex-shrink-0 ${
                    isDark ? "border-white/[0.08] text-zinc-400 hover:text-zinc-200" : "border-slate-200 text-slate-500 hover:text-slate-700"
                  }`}
                >
                  إضافة ملف
                </button>
              )}
            </div>

            {/* Helper line (owner request, 25 August): clients were mixing
                this box up with the typed-names list below it. Each block now
                says in one sentence what it does and what it does NOT do. */}
            <p className={`text-[10px] leading-relaxed mb-2 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
              مستندات فعلية تُرسَل مع الطلب ويفتحها فريق نظامي ويُنزّلها. لا تظهر أسماؤها في نص الخطاب.
            </p>

            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
              multiple
              className="hidden"
              disabled={uploading}
              onChange={handleLetterFile}
            />

            {attachError && (
              <p className="flex items-center gap-1.5 text-[11px] text-red-500 mb-2">
                <Warning size={12} />{attachError}
              </p>
            )}

            {attachments.length > 0 ? (
              <div className="space-y-1.5">
                {attachments.map(att => (
                  <div
                    key={att.documentId}
                    className={`flex items-center gap-2 px-3 py-2 rounded-xl border ${
                      isDark ? "border-white/[0.07] bg-zinc-800/40" : "border-slate-200 bg-slate-50"
                    }`}
                  >
                    <FileText size={13} weight="duotone" className="text-blue-500 flex-shrink-0" />
                    <span className={`flex-1 text-[12px] truncate ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>{att.name}</span>
                    <button onClick={() => removeAttachment(att.documentId)} className="text-red-400 hover:text-red-500 p-0.5 flex-shrink-0">
                      <X size={11} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <button
                onClick={() => { if (!uploading) fileRef.current?.click(); }}
                disabled={uploading}
                className={`w-full flex items-center justify-center gap-2 py-3 rounded-xl border-2 border-dashed text-[12px] transition-colors disabled:opacity-60 ${
                  isDark ? "border-white/[0.07] text-zinc-500 hover:border-blue-500/30 hover:text-zinc-300" : "border-slate-200 text-slate-400 hover:border-blue-400/40 hover:text-slate-600"
                }`}
              >
                {uploading ? (
                  <motion.div animate={{ rotate: 360 }} transition={{ duration: 1, repeat: Infinity, ease: "linear" }}>
                    <Spinner size={15} />
                  </motion.div>
                ) : (
                  <CloudArrowUp size={15} />
                )}
                {uploading ? "جارٍ رفع الملف..." : "أرفق ملفاً — PDF · Word · صورة"}
              </button>
            )}
          </div>

          {/* Typed attachment LABELS — free-text names, NOT uploaded files.
              Kept deliberately separate from the real file-upload block
              above (Task 11): a client may want to name an enclosure
              they'll bring in person, or one that exists only on paper.
              Copy says so explicitly so this can't be mistaken for the
              real upload control above (Task C4 / Task 11).

              Wording sharpened on the owner's 25 August note: these names are
              ANNEXES — fullLetterText above prints them verbatim as a numbered
              «المرفقات:» list immediately before the «مقدمه،» signature block,
              which the client can verify in the step-4 preview. Nothing is
              uploaded here. */}
          <div>
            <p className={`text-[10px] font-bold mb-1.5 ${isDark ? "text-zinc-500" : "text-slate-500"}`}>
              ٢ · مرفقات تُذكر في ذيل الخطاب <span className="opacity-60 font-normal">(اختياري — أسماء فقط)</span>
            </p>
            <p className={`text-[10px] leading-relaxed mb-2 ${isDark ? "text-zinc-600" : "text-slate-400"}`}>
              أسماء تُطبع كقائمة «المرفقات» أسفل نص الخطاب قبل التوقيع — كما في المعاينة بالخطوة التالية. لا يُرفع أي ملف من هنا؛ للرفع استخدم الحقل رقم ١ أعلاه.
            </p>
            <div className="flex gap-2">
              <input value={attachmentInput} onChange={e => setAttachmentInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter" && attachmentInput.trim()) {
                    e.preventDefault();
                    setLetterAttachments(prev => [...prev, attachmentInput.trim()]);
                    setAttachmentInput("");
                  }
                }}
                placeholder="اكتب اسم المرفق ثم Enter — مثال: صورة الهوية الوطنية"
                className={`flex-1 rounded-xl border px-3.5 py-2 text-[12px] outline-none ${
                  isDark ? "border-white/[0.08] bg-zinc-800/60 text-zinc-200 placeholder:text-zinc-600" : "border-slate-200 bg-slate-50 text-zinc-800 placeholder:text-zinc-400"
                }`} />
              <button onClick={() => { if (attachmentInput.trim()) { setLetterAttachments(prev => [...prev, attachmentInput.trim()]); setAttachmentInput(""); } }}
                className={`px-3 rounded-xl border text-[12px] font-bold transition-colors ${
                  isDark ? "border-white/[0.08] text-zinc-400 hover:text-zinc-200" : "border-slate-200 text-slate-500 hover:text-slate-700"
                }`}>
                <Plus size={14} />
              </button>
            </div>
            {letterAttachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {letterAttachments.map((att, i) => (
                  <motion.span
                    key={i}
                    initial={{ opacity: 0, scale: 0.85 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={spring}
                    className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] ${
                      isDark
                        ? "bg-zinc-800 text-zinc-300 border border-white/[0.07]"
                        : "bg-slate-100 text-slate-600 border border-slate-200"
                    }`}
                  >
                    <Paperclip size={10} className={isDark ? "text-zinc-500" : "text-slate-400"} />
                    {att}
                    <button
                      onClick={() => setLetterAttachments(prev => prev.filter((_, fi) => fi !== i))}
                      className="opacity-50 hover:opacity-100 hover:text-red-400 transition-opacity"
                    >
                      <X size={9} />
                    </button>
                  </motion.span>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between">
            <button
              onClick={() => setLetterStep(2)}
              className={`flex items-center gap-1.5 rounded-xl border px-4 py-2 text-[12px] font-semibold transition-colors active:scale-[0.98] ${
                isDark ? "border-white/[0.08] text-zinc-400 hover:bg-white/[0.04]" : "border-slate-200 text-zinc-500 hover:bg-slate-50"
              }`}
            >
              <ArrowRight size={13} /> رجوع
            </button>
            <motion.button
              whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}
              transition={spring}
              onClick={() => setLetterStep(4)}
              // uploading gated here too (not just the submit button on step
              // 4): without this, a client can leave step 3 while a file is
              // still mid-upload, reach step 4 with no visible upload
              // indicator, and submit before the upload -- success or
              // failure -- has resolved. Review finding, Task 11 follow-up.
              disabled={letterSubject.trim().length < 10 || uploading}
              className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-700 to-blue-500 px-6 py-2.5 text-[13px] font-bold text-white disabled:opacity-40 shadow-[0_4px_12px_-4px_rgba(37,99,235,0.5)]"
            >
              <PaperPlaneTilt size={14} />{uploading ? "جارٍ رفع الملف..." : "التالي: التوليد الآلي أو طلب الفريق"}
            </motion.button>
          </div>
        </motion.div>
      )}

      {/* Step 4 — مراجعة الطلب وإرساله (Task C4). Real replacement for the
          old letterDone-gated view below, which showed a fake "AI drafting"
          spinner then non-functional PDF/Word/تعديل/واتساب buttons. This
          screen previews the same fullLetterText (genuinely composed from
          steps 1-3, not fabricated) and submits it as a real order — the
          admin's starting draft, per the controller notes. */}
      {/* L12: the automatic letter first, then the team order — separate and
          optional (owner NOTE-22). */}
      {letterStep === 4 && (
        <motion.div key="ls4" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
          {letterUsable === false && (
            <p role="note" className={`text-[12px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
              الخطاب الآلي غير متاح لحسابك بعد — يمكنك طلبه من فريق نظامي أدناه.
            </p>
          )}
          {letterUsable === true && (
          <>
          <AiOpinionPanel
            kind="letter"
            run={letterRun}
            input={letterRunInput({
              typeLabel: letterTypeLabel,
              senderRole, senderName,
              recipientType, recipientName, govEntity,
              subject: letterSubject,
              legalRef: letterLegalRef,
              deadlineDays: responseDeadline ? deadlineDays : null,
              annexes: letterAttachments,
            })}
            draftState={{
              letterType, letterTypeCustom, letterPurpose, senderName, senderRole, recipientName, recipientType,
              govEntity, responseDeadline, deadlineDays, letterSubject, letterAttachments, letterLegalRef,
            }}
            blocked={letterBlocked}
            price={LEGAL_LETTER_PRICE}
            isDark={isDark} card={card}
          />
          <TeamOrderDivider isDark={isDark} />
          </>
          )}
        <div className={`${card} p-5 space-y-4`}>
          <div>
            <h2 className={`text-[15px] font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>طلب الخطاب من فريق نظامي (اختياري)</h2>
            <p className={`text-[12px] ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>
              إن أردت أن يتولاه محامٍ، يراجع فريق نظامي بيانات الخطاب أدناه ويُعدّ لك نسخته، وسيصلك إشعار عند جهوزيتها.
              {letterUsable === true ? " هذا طلب منفصل عن الخطاب الآلي أعلاه، ولا يُرسَل إلى الفريق إلا إذا أرسلته أنت." : " لا يُرسَل الطلب إلى الفريق إلا إذا أرسلته أنت."}
            </p>
          </div>

          <dl className="space-y-2">
            <div className="flex gap-3 text-[12px]">
              <dt className={isDark ? "text-zinc-500 w-28 shrink-0" : "text-zinc-400 w-28 shrink-0"}>نوع الخطاب</dt>
              <dd className={isDark ? "text-zinc-200" : "text-zinc-800"}>{letterTypeLabel || "—"}</dd>
            </div>
            <div className="flex gap-3 text-[12px]">
              <dt className={isDark ? "text-zinc-500 w-28 shrink-0" : "text-zinc-400 w-28 shrink-0"}>المرسِل</dt>
              <dd className={isDark ? "text-zinc-200" : "text-zinc-800"}>{senderName} ({senderRole === "individual" ? "فرد" : "شركة / مؤسسة"})</dd>
            </div>
            <div className="flex gap-3 text-[12px]">
              <dt className={isDark ? "text-zinc-500 w-28 shrink-0" : "text-zinc-400 w-28 shrink-0"}>المستلِم</dt>
              <dd className={isDark ? "text-zinc-200" : "text-zinc-800"}>
                {recipientType === "government" ? `${govEntity || recipientName} (جهة حكومية)` : `${recipientName} (${recipientType === "individual" ? "فرد" : "شركة / مؤسسة"})`}
              </dd>
            </div>
            {letterLegalRef && (
              <div className="flex gap-3 text-[12px]">
                <dt className={isDark ? "text-zinc-500 w-28 shrink-0" : "text-zinc-400 w-28 shrink-0"}>مرجع نظامي</dt>
                <dd className={isDark ? "text-zinc-200" : "text-zinc-800"}>{letterLegalRef}</dd>
              </div>
            )}
            {responseDeadline && (
              <div className="flex gap-3 text-[12px]">
                <dt className={isDark ? "text-zinc-500 w-28 shrink-0" : "text-zinc-400 w-28 shrink-0"}>مهلة الرد</dt>
                <dd className={isDark ? "text-zinc-200" : "text-zinc-800"}>{deadlineDays} أيام</dd>
              </div>
            )}
            {/* Always rendered, unlike the other conditional rows above:
                a client who believes they attached a file needs to be able
                to tell "genuinely none attached" apart from "this row just
                isn't shown" -- a hidden row and an empty one look identical
                otherwise. Review finding, Task 11 follow-up. */}
            <div className="flex gap-3 text-[12px]">
              <dt className={isDark ? "text-zinc-500 w-28 shrink-0" : "text-zinc-400 w-28 shrink-0"}>ملفات مرفوعة للفريق</dt>
              <dd className={attachments.length > 0 ? (isDark ? "text-zinc-200" : "text-zinc-800") : (isDark ? "text-zinc-600" : "text-zinc-400")}>
                {attachments.length > 0 ? attachments.map(a => a.name).join("، ") : "لا يوجد"}
              </dd>
            </div>
            {/* Always rendered for the same reason as the row above, and next
                to it on purpose: the two rows side by side are the clearest
                statement of the annex-vs-upload distinction the client just
                filled in (owner note, 25 August). */}
            <div className="flex gap-3 text-[12px]">
              <dt className={isDark ? "text-zinc-500 w-28 shrink-0" : "text-zinc-400 w-28 shrink-0"}>مرفقات ذيل الخطاب</dt>
              <dd className={letterAttachments.length > 0 ? (isDark ? "text-zinc-200" : "text-zinc-800") : (isDark ? "text-zinc-600" : "text-zinc-400")}>
                {letterAttachments.length > 0 ? letterAttachments.join("، ") : "لا يوجد"}
              </dd>
            </div>
          </dl>

          {/* attachError was previously rendered only inside letterStep 3 --
              a failure that resolves (or first appears) after the client
              has already advanced to step 4 was invisible: uploading flips
              back to false, the submit button silently re-enables, and the
              client submits believing their file attached. Surfaced here
              too, and the submit button below is gated on it. Review
              finding, Task 11 follow-up. */}
          {attachError && (
            <p className="flex items-center gap-1.5 text-[11px] text-red-500">
              <Warning size={12} />{attachError}
              {/* Dismiss path so a client who decides not to retry a
                  rejected file isn't permanently blocked from submitting
                  (the button below is disabled while attachError is set). */}
              <button type="button" onClick={clearAttachError} className="underline opacity-80 hover:opacity-100">تجاهل</button>
            </p>
          )}

          <div className={`rounded-xl p-4 font-sans text-[12px] leading-[2] whitespace-pre-line ${isDark ? "bg-zinc-800/50 text-zinc-300" : "bg-zinc-50 text-zinc-700"}`} dir="rtl">
            {fullLetterText || "أكمل بيانات الخطوات السابقة لمعاينة نص الخطاب"}
          </div>

          {submitErrors.length > 0 && (
            <div className="rounded-xl border border-red-500/25 bg-red-500/10 p-3 space-y-1">
              {submitErrors.map(e => (
                <p key={e} className="flex items-center gap-1.5 text-[11px] text-red-500">
                  <Warning size={12} />{e}
                </p>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between">
            <button
              onClick={() => { setSubmitErrors([]); setLetterStep(3); }}
              className={`flex items-center gap-1.5 rounded-xl border px-4 py-2 text-[12px] font-semibold transition-colors active:scale-[0.98] ${
                isDark ? "border-white/[0.08] text-zinc-400 hover:bg-white/[0.04]" : "border-slate-200 text-zinc-500 hover:bg-slate-50"
              }`}
            >
              <ArrowRight size={13} /> رجوع
            </button>
            <motion.button
              whileHover={{ scale: 1.03 }} whileTap={{ scale: 0.97 }}
              transition={spring}
              onClick={submitLetterOrder}
              // !!attachError: an unresolved upload error must not let this
              // button read as ready -- the client can dismiss it above
              // (تجاهل) once they decide not to retry, or fix the upload.
              disabled={submitting || uploading || !!attachError}
              className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#0B3D2E] to-[#1a6b50] px-6 py-2.5 text-[13px] font-bold text-white disabled:opacity-40 shadow-lg"
            >
              <PaperPlaneTilt size={14} />{submitting ? "جارٍ الإرسال..." : uploading ? "جارٍ رفع الملف..." : "إرسال الطلب"}
            </motion.button>
          </div>
        </div>
        </motion.div>
      )}

      {/* Step 4 (legacy) — الخطاب الجاهز. HIDDEN, not deleted (Task C4):
          generateLetter() is never called any more, so letterDone stays
          false forever and this block never renders. Kept for when real
          AI letter generation lands — see task-C4-report.md. */}
      {letterDone && (
        <motion.div key="ls4" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
          <BetaReviewGate toolId="legal-opinion.letter" toolName="الخطاب القانوني" reviewScope="legal-data">
          <div className={`rounded-2xl p-4 border flex items-center gap-3 ${isDark ? "border-emerald-700/30 bg-emerald-900/10" : "border-emerald-200 bg-emerald-50"}`}>
            <CheckCircle size={18} weight="fill" className="text-emerald-500 flex-shrink-0" />
            <div>
              <p className={`font-bold text-[13px] ${isDark ? "text-emerald-300" : "text-emerald-800"}`}>الخطاب جاهز للمراجعة والتنزيل</p>
              <p className={`text-[11px] mt-0.5 ${isDark ? "text-emerald-500/70" : "text-emerald-600"}`}>
                {LETTER_TYPES.find(l => l.id === letterType)?.label} — صادر من {senderName}
              </p>
            </div>
          </div>
          <div className={`${card} p-5`}>
            <div className={`rounded-xl p-5 font-sans text-[13px] leading-[2.1] space-y-3 ${isDark ? "bg-zinc-800/50 text-zinc-200" : "bg-zinc-50 text-zinc-800"}`} dir="rtl">
              <p className="text-center font-bold text-[15px]">بسم الله الرحمن الرحيم</p>
              <p className="font-bold">
                {recipientType === "government"
                  ? `معالي / سعادة رئيس ${govEntity || recipientName}`
                  : `السيد / ${recipientName}`}
                <br />المحترم،<br />تحية طيبة وبعد،
              </p>
              <p>
                {letterType === "warning" ? "يُنذركم موكلنا / " :
                 letterType === "complaint" ? "يتقدم بهذه الشكوى / " :
                 letterType === "objection" ? "يتظلم ويعترض / " :
                 "يُحيطكم علماً / "}
                <strong>{senderName}</strong> بشأن: {letterSubject.slice(0, 150)}{letterSubject.length > 150 ? "..." : ""}
              </p>
              {letterLegalRef && (
                <p className={`text-[12px] px-3 py-2 rounded-lg border-r-2 border-[#C8A762] ${
                  isDark ? "bg-[#C8A762]/5 text-zinc-400" : "bg-amber-50 text-zinc-600"
                }`}>
                  استناداً إلى: {letterLegalRef}
                </p>
              )}
              {responseDeadline && (
                <p>لذا نطلب منكم اتخاذ الإجراء اللازم خلال ({deadlineDays}) أيام من تاريخ استلام هذا الخطاب، وإلا احتفظنا بحق اتخاذ كافة الإجراءات القانونية الكفيلة بصون الحقوق.</p>
              )}
              {letterAttachments.length > 0 && (
                <div>
                  <p className="font-bold text-[12px] mb-1">المرفقات:</p>
                  <ul className="list-disc list-inside space-y-0.5">
                    {letterAttachments.map((att, i) => (
                      <li key={i} className="text-[12px]">{att}</li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="font-bold">مقدمه،<br />{senderName}</p>
            </div>
            <div className="flex gap-2 mt-4 flex-wrap">
              <button className="flex items-center gap-1.5 rounded-xl bg-[#0B3D2E] px-4 py-2 text-[12px] font-bold text-white">
                <DownloadSimple size={13} /> PDF
              </button>
              <button className="flex items-center gap-1.5 rounded-xl bg-[#0B3D2E]/80 px-4 py-2 text-[12px] font-bold text-white">
                <DownloadSimple size={13} /> Word
              </button>
              <button className={`flex items-center gap-1.5 rounded-xl border px-4 py-2 text-[12px] font-semibold ${isDark ? "border-white/[0.08] text-zinc-400" : "border-slate-200 text-zinc-600"}`}>
                <PencilSimple size={13} /> تعديل
              </button>
              {["lawyer", "firm", "provider"].includes(user?.userType as string) && (
                <button className="flex items-center gap-1.5 rounded-xl bg-green-600 px-4 py-2 text-[12px] font-bold text-white">
                  واتساب الموكل
                </button>
              )}
              <button onClick={() => { setLetterStep(1); setLetterType(""); setLetterPurpose(""); setSenderName(""); setRecipientName(""); setRecipientType("individual"); setGovEntity(""); setLetterSubject(""); setLetterLegalRef(""); setLetterAttachments([]); setLetterDone(false); onBack(); }}
                className={`ms-auto flex items-center gap-1.5 rounded-xl border px-4 py-2 text-[12px] font-semibold ${isDark ? "border-white/[0.08] text-zinc-400" : "border-slate-200 text-zinc-600"}`}>
                خطاب جديد
              </button>
            </div>
            <div className={`mt-3 pt-3 border-t ${isDark ? "border-white/[0.05]" : "border-zinc-100"}`}>
              <AiResultActions
                text={fullLetterText}
                filename={`letter-${letterType || "draft"}-${senderName.replace(/\s+/g, "-").toLowerCase() || "unnamed"}`}
                showCollector
                collectorSource="legal-opinion"
                showHumanReview={false}
                showShare
                className="justify-start"
              />
            </div>
          </div>
          </BetaReviewGate>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
