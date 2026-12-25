"use client";

import { useRef, useState } from "react";
import { ArrowLeft, FilePdf, UploadSimple, X } from "@phosphor-icons/react";
import { AI_READABLE_ACCEPT, isAiReadable } from "@/components/ai/aiReadable";
import { Field, stagedUi } from "@/components/ai/sayegh/staged/StagedParts";
import { blockedCase, textProblem, unreadIn, type CaseForm } from "@/components/ai/memoReview/memoReviewView";
import type { useOrderAttachments } from "@/hooks/useOrderAttachments";
import { MEMO_TEXT_MAX } from "@/lib/ai/memoReview";
import { BRIEF_CHECK_FILES } from "@/lib/ai/tools";
import { BRIEF_CLIENT_ROLES } from "@/lib/services/briefReviewOrder";

/** The memo and whom it is for; and, for a memo read from its file, the text he confirms before it is reviewed. */

function MemoText({ label, text, onText, isDark }: { label: string; text: string; onText: (t: string) => void; isDark: boolean }) {
  const ui = stagedUi(isDark);
  return (
    <div>
      <label htmlFor="memo-review-text" className={ui.label}>{label}</label>
      <textarea id="memo-review-text" dir="auto" rows={16} value={text} onChange={(e) => onText(e.target.value)} className={`${ui.field} resize-y`} />
      <p className={ui.muted}>{text.trim().length.toLocaleString("ar-SA")} / {MEMO_TEXT_MAX.toLocaleString("ar-SA")} حرف</p>
    </div>
  );
}

export function MemoIntake({ form, onForm, text, onText, files, onRead, onReview, isDark }: {
  form: CaseForm;
  onForm: (part: Partial<CaseForm>) => void;
  text: string;
  onText: (t: string) => void;
  files: ReturnType<typeof useOrderAttachments>;
  onRead: () => void;
  onReview: () => void;
  isDark: boolean;
}) {
  const ui = stagedUi(isDark);
  const picker = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<"file" | "paste">(text ? "paste" : "file");
  const [pickError, setPickError] = useState("");
  const { attachments, uploading, attachError, attachFile, removeAttachment, clearAttachError } = files;
  const file = attachments[0];
  const why = blockedCase(form) ?? (mode === "paste" ? textProblem(text) : uploading ? "انتظر اكتمال رفع المذكرة" : file ? null : "ارفع المذكرة أولاً");

  async function pick(chosen: File | undefined) {
    setPickError("");
    clearAttachError();
    if (!chosen) return;
    if (!isAiReadable(chosen.name)) return setPickError("تُقرأ ملفات PDF والصور. لملف Word: انسخ نصه وألصقه، أو احفظه بصيغة PDF.");
    try { await attachFile(chosen); } catch { /* attachFile set attachError */ }
  }

  return (
    <div className={`${ui.card} space-y-5`}>
      <fieldset>
        <legend className={`mb-2 ${ui.title}`}>صفة موكّلك</legend>
        <div className="flex flex-wrap gap-2">
          {BRIEF_CLIENT_ROLES.map((r) => (
            <label key={r.id} className={ui.choice(form.role === r.id)}>
              <input type="radio" name="memo-review-role" className={ui.radio} checked={form.role === r.id} onChange={() => onForm({ role: r.id })} />
              {r.label}
            </label>
          ))}
        </div>
        {form.role === "other" && <div className="mt-2"><Field label="اكتب الصفة" value={form.roleOther} max={100} onChange={(v) => onForm({ roleOther: v })} isDark={isDark} /></div>}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="المحكمة (اختياري)" value={form.court} max={150} onChange={(v) => onForm({ court: v })} isDark={isDark} />
        <Field label="نوع القضية (اختياري)" value={form.caseType} max={150} onChange={(v) => onForm({ caseType: v })} isDark={isDark} />
      </div>
      <Field label="ما الذي تريد التركيز عليه؟ (اختياري)" value={form.notes} max={2000} rows={2} onChange={(v) => onForm({ notes: v })} isDark={isDark} />

      <fieldset className="space-y-3">
        <legend className={`mb-2 ${ui.title}`}>المذكرة</legend>
        <div className="flex flex-wrap gap-2">
          {([["file", "ارفعها ملفاً"], ["paste", "الصق نصها"]] as const).map(([id, label]) => (
            <label key={id} className={ui.choice(mode === id)}>
              <input type="radio" name="memo-review-mode" className={ui.radio} checked={mode === id} onChange={() => setMode(id)} />
              {label}
            </label>
          ))}
        </div>
        {mode === "paste" ? <MemoText label="نص المذكرة كاملاً، كل فقرة في سطر" text={text} onText={onText} isDark={isDark} /> : file ? (
          <p className={`${ui.inner} flex items-center gap-2 ${ui.body}`}>
            <FilePdf size={16} aria-hidden="true" /> <span dir="auto" className="min-w-0 flex-1 truncate">{file.name}</span>
            <button type="button" aria-label={`أزل ${file.name}`} onClick={() => removeAttachment(file.documentId)}><X size={14} aria-hidden="true" /></button>
          </p>
        ) : (
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); if (!uploading) void pick(e.dataTransfer.files[0]); }}
            className={`rounded-2xl border-2 border-dashed p-6 text-center ${isDark ? "border-white/10" : "border-zinc-300"}`}
          >
            <input ref={picker} type="file" accept={AI_READABLE_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
            <button type="button" className={ui.button} disabled={uploading} onClick={() => picker.current?.click()}><UploadSimple size={14} aria-hidden="true" /> {uploading ? "جارٍ الرفع…" : "اختر الملف"}</button>
            <p className={`mt-2 ${ui.muted}`}>ملف واحد، PDF أو صورة، حتى {BRIEF_CHECK_FILES.maxPages.toLocaleString("ar-SA")} صفحة. أو أفلته هنا.</p>
          </div>
        )}
        {(pickError || attachError) && <p role="alert" className={ui.error}>{pickError || attachError}</p>}
      </fieldset>

      <div className="space-y-2">
        <button type="button" className={ui.primary} disabled={!!why} onClick={mode === "paste" ? onReview : onRead}>{mode === "paste" ? "راجع المذكرة" : "اقرأ المذكرة"} <ArrowLeft size={14} aria-hidden="true" /></button>
        <p role="status" className={why ? ui.warn : ui.muted}>{why ?? (mode === "paste" ? "تُراجع فقرة فقرة على مكتبة الأنظمة والمبادئ." : "يُعرض عليك ما قُرئ من الملف لتصحّحه، ثم تُراجع المذكرة.")}</p>
      </div>
    </div>
  );
}

export function ConfirmText({ unreadable, text, onText, onReview, isDark }: {
  /** The lines the reading was not sure of, as it left them. */
  unreadable: readonly string[];
  text: string;
  onText: (t: string) => void;
  onReview: () => void;
  isDark: boolean;
}) {
  const ui = stagedUi(isDark);
  const why = textProblem(text);
  const left = unreadIn(text);
  return (
    <div className={`${ui.card} space-y-4`}>
      <div>
        <h2 className={ui.title}>ما قُرئ من الملف</h2>
        <p className={ui.muted}>قارنه بمذكرتك وصحّح ما قُرئ خطأً قبل المراجعة: كل كلمة خاطئة هنا تصير ملاحظة خاطئة. كل فقرة في سطر.</p>
      </div>
      {unreadable.length > 0 && (
        <div className={ui.inner}>
          <p className={ui.warn}>مواضع لم تُقرأ كاملة، ومكان النقص فيها بين قوسين:</p>
          <ul className={`list-disc space-y-1 pr-5 ${ui.body}`}>{unreadable.map((u, n) => <li key={n} dir="auto">{u}</li>)}</ul>
        </div>
      )}
      <MemoText label="نص المذكرة" text={text} onText={onText} isDark={isDark} />
      <div className="space-y-2">
        <button type="button" className={ui.primary} disabled={!!why} onClick={onReview}>هذا نص مذكرتي، راجعها <ArrowLeft size={14} aria-hidden="true" /></button>
        {why ? <p role="status" className={ui.warn}>{why}</p>
          : left > 0 ? <p role="status" className={ui.warn}>بقي {left === 1 ? "موضع لم يُقرأ" : `${left.toLocaleString("ar-SA")} مواضع لم تُقرأ`}. أكمله من مذكرتك، أو راجعها كما هي.</p>
            : <p className={ui.muted}>تصحيحك هنا يُحفظ حين تبدأ المراجعة، وهي ضمن هذه المذكرة بلا نقاط إضافية.</p>}
      </div>
    </div>
  );
}
