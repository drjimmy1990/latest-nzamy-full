"use client";

import { useRef, useState } from "react";
import { ArrowLeft, FilePdf, UploadSimple, X } from "@phosphor-icons/react";
import { AI_READABLE_ACCEPT, isAiReadable } from "@/components/ai/aiReadable";
import { LEGAL_BRANCHES_COMMITTEES, LEGAL_BRANCHES_REGULAR } from "@/components/draft/draftConstants";
import type { useOrderAttachments } from "@/hooks/useOrderAttachments";
import { DRAFT_KIND_IDS, DRAFT_KINDS, isDraftKind } from "@/lib/ai/draftKinds";
import { DRAFT_FACTS_MAX, WAVE4_FILES } from "@/lib/ai/tools";
import { Field, InternalReport, StageActions, stagedUi } from "@/components/ai/sayegh/staged/StagedParts";
import { blocked, noteOf, type CaseForm, type StagedMemoView } from "@/components/ai/sayegh/staged/stagedView";

/** «نوع الصياغة»، «المصدر والاستخلاص»، «الوقائع»: the case, before any analysis of it. */

interface CaseProps {
  form: CaseForm;
  onForm: (part: Partial<CaseForm>) => void;
  isDark: boolean;
}

export function KindScreen({ form, onForm, started, onMode, isDark }: CaseProps & {
  /** The memo has begun: its kind is what was paid for. */
  started: boolean;
  onMode: (mode: "files" | "typed") => void;
}) {
  const ui = stagedUi(isDark);
  const why = blocked.kind(form);
  return (
    <div className={`${ui.card} space-y-5`}>
      <fieldset disabled={started}>
        <legend className={`mb-2 ${ui.title}`}>ماذا تكتب؟</legend>
        <div className="flex flex-wrap gap-2">
          {DRAFT_KIND_IDS.map((k) => (
            <label key={k} className={ui.choice(form.kind === k)}>
              <input type="radio" name="staged-kind" className={ui.radio} checked={form.kind === k} onChange={() => onForm({ kind: k })} />
              {DRAFT_KINDS[k].label}
            </label>
          ))}
        </div>
        {started && <p className={`mt-2 ${ui.muted}`}>نوع الصياغة محدد لهذه المذكرة. لنوع آخر ابدأ مذكرة جديدة.</p>}
      </fieldset>
      <fieldset>
        <legend className={`mb-2 ${ui.title}`}>صفة موكّلك</legend>
        <div className="flex flex-wrap gap-2">
          {([["plaintiff", "المدعي"], ["defendant", "المدعى عليه"]] as const).map(([id, label]) => (
            <label key={id} className={ui.choice(form.client_role === id)}>
              <input type="radio" name="staged-role" className={ui.radio} checked={form.client_role === id} onChange={() => onForm({ client_role: id })} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label htmlFor="staged-branch" className={ui.label}>الفرع القانوني (اختياري)</label>
        <select id="staged-branch" value={form.branch} onChange={(e) => onForm({ branch: e.target.value })} className={ui.field}>
          <option value="">يُستنتج من الوقائع</option>
          {[...LEGAL_BRANCHES_REGULAR, ...LEGAL_BRANCHES_COMMITTEES].map((b) => <option key={b} value={b}>{b}</option>)}
        </select>
      </div>
      <div className="space-y-2">
        <div className="flex flex-wrap gap-2">
          {started ? (
            <button type="button" className={ui.primary} disabled={!!why} onClick={() => onMode("files")}>تابع <ArrowLeft size={14} aria-hidden="true" /></button>
          ) : (
            <>
              <button type="button" className={ui.primary} disabled={!!why} onClick={() => onMode("files")}><UploadSimple size={15} aria-hidden="true" /> أرفع القضية ومرفقاتها</button>
              <button type="button" className={ui.button} disabled={!!why} onClick={() => onMode("typed")}>أدخل بياناتي بنفسي</button>
            </>
          )}
        </div>
        {why && <p role="status" className={ui.warn}>{why}</p>}
      </div>
    </div>
  );
}

export function SourceScreen({ form, onForm, memo, mode, files, onRead, onNext, redo, isDark }: CaseProps & {
  memo: StagedMemoView | null;
  mode: "files" | "typed";
  files: ReturnType<typeof useOrderAttachments>;
  onRead: () => void;
  onNext: () => void;
  redo?: { left: number; run: (feedback: string) => void };
}) {
  const ui = stagedUi(isDark);
  const picker = useRef<HTMLInputElement>(null);
  const [pickError, setPickError] = useState("");
  const { attachments, uploading, attachError, attachFile, removeAttachment, clearAttachError } = files;
  const read = memo?.stages.intake;

  async function pick(chosen: File[]) {
    setPickError("");
    clearAttachError();
    let count = attachments.length;
    for (const f of chosen) {
      if (!isAiReadable(f.name)) { setPickError("تُقرأ ملفات PDF والصور. احفظ ملف Word بصيغة PDF ثم أرفقه."); continue; }
      if (count >= WAVE4_FILES.max) { setPickError(`الحد ${WAVE4_FILES.max.toLocaleString("ar-SA")} ملفات`); break; }
      try { await attachFile(f); count++; } catch { /* attachFile set attachError */ }
    }
  }

  if (mode === "files" && !read) {
    return (
      <div className={`${ui.card} space-y-4`}>
        <div>
          <h2 className={ui.title}>ارفع ملف القضية</h2>
          <p className={ui.muted}>الحكم والمذكرات والمستندات، PDF أو صور. تُستخلص منها الأطراف وبيانات الحكم والوقائع، ثم تصحّحها قبل أي تحليل.</p>
        </div>
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); void pick([...e.dataTransfer.files]); }}
          className={`rounded-2xl border-2 border-dashed p-6 text-center ${isDark ? "border-white/10" : "border-zinc-300"}`}
        >
          <input ref={picker} type="file" multiple accept={AI_READABLE_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { void pick([...(e.target.files ?? [])]); e.target.value = ""; }} />
          <button type="button" className={ui.button} disabled={uploading} onClick={() => picker.current?.click()}><UploadSimple size={14} aria-hidden="true" /> {uploading ? "جارٍ الرفع…" : "اختر الملفات"}</button>
          <p className={`mt-2 ${ui.muted}`}>أو أفلتها هنا</p>
        </div>
        {attachments.length > 0 && (
          <ul className="space-y-1">
            {attachments.map((a) => (
              <li key={a.documentId} className={`${ui.inner} flex items-center gap-2 ${ui.body}`}>
                <FilePdf size={16} aria-hidden="true" /> <span dir="auto" className="min-w-0 flex-1 truncate">{a.name}</span>
                <button type="button" aria-label={`أزل ${a.name}`} onClick={() => removeAttachment(a.documentId)}><X size={14} aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        )}
        {(pickError || attachError) && <p role="alert" className={ui.error}>{pickError || attachError}</p>}
        <button type="button" className={ui.primary} disabled={uploading || attachments.length === 0} onClick={onRead}>استخلص بيانات القضية <ArrowLeft size={14} aria-hidden="true" /></button>
      </div>
    );
  }

  const note = noteOf(memo, "intake");
  const pages = (note.pages ?? {}) as Record<string, unknown>;
  const judged = form.judgment;
  const judge = (part: Partial<CaseForm["judgment"]>) => onForm({ judgment: { ...judged, ...part } });
  const challenge = (isDraftKind(form.kind) && DRAFT_KINDS[form.kind].challenge) || Object.values(judged).some(Boolean);
  return (
    <div className="space-y-4">
      <div className={`${ui.card} space-y-4`}>
        <div>
          <h2 className={ui.title}>{read ? "ما استُخلص من الملف" : "بيانات القضية"}</h2>
          <p className={ui.muted}>{read ? "راجع كل بيان وصحّحه. ما لم يرد في الملف بقي فارغاً." : "كلها اختيارية: ما تتركه فارغاً يظهر في المذكرة بياناً ناقصاً تعبّئه في آخر خطوة."}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="المدعي" value={form.plaintiff_name} page={pages.plaintiff_name} max={200} onChange={(v) => onForm({ plaintiff_name: v })} isDark={isDark} />
          <Field label="المدعى عليه" value={form.defendant_name} page={pages.defendant_name} max={200} onChange={(v) => onForm({ defendant_name: v })} isDark={isDark} />
          <Field label="رقم القضية" value={form.case_number} page={pages.case_number} max={100} onChange={(v) => onForm({ case_number: v })} isDark={isDark} />
          <Field label="المحكمة" value={judged.court} page={pages.court} max={200} onChange={(v) => judge({ court: v })} isDark={isDark} />
        </div>
        {challenge && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="رقم الحكم" value={judged.number} page={pages.judgment_number} max={100} onChange={(v) => judge({ number: v })} isDark={isDark} />
              <Field label="تاريخ الحكم" value={judged.date} page={pages.judgment_date} max={40} onChange={(v) => judge({ date: v })} isDark={isDark} />
            </div>
            <Field label="منطوق الحكم" value={judged.text} page={pages.ruling} max={8000} rows={3} onChange={(v) => judge({ text: v })} isDark={isDark} />
            <Field label="أسباب الحكم" value={judged.reasons} page={pages.reasons} max={8000} rows={6} onChange={(v) => judge({ reasons: v })} isDark={isDark} />
          </>
        )}
      </div>
      {/* Kept with the facts, on the next screen: this step alone saves nothing. */}
      <StageActions label="تابع إلى الوقائع" approve={onNext} redo={redo} isDark={isDark} />
    </div>
  );
}

export function FactsScreen({ form, onForm, memo, approve, rewrites, left, isDark }: CaseProps & {
  memo: StagedMemoView | null;
  approve: () => void;
  rewrites: boolean;
  left?: number;
}) {
  const ui = stagedUi(isDark);
  const brief = String(noteOf(memo, "intake").brief ?? "");
  const inserted = form.facts.includes(brief.trim());
  const room = DRAFT_FACTS_MAX - form.facts.length;
  return (
    <div className="space-y-4">
      <div className={`${ui.card} space-y-4`}>
        <div>
          <h2 className={ui.title}>الوقائع</h2>
          <p className={ui.muted}>ما تعتمده هنا هو ما تُبنى عليه المسائل والدفوع والبحث في المكتبة.</p>
        </div>
        <Field label="وقائع الدعوى" value={form.facts} max={DRAFT_FACTS_MAX} rows={12} onChange={(v) => onForm({ facts: v })} isDark={isDark} />
        <Field label="توجيهاتك للصائغ (اختياري)" value={form.notes} max={3000} rows={3} onChange={(v) => onForm({ notes: v })} isDark={isDark} />
      </div>
      {brief && (
        <InternalReport title="عصارة المرفقات" isDark={isDark}>
          <p className={`max-h-72 overflow-y-auto whitespace-pre-line ${ui.body}`}>{brief}</p>
          <button type="button" className={ui.button} disabled={inserted || room < brief.length + 2} onClick={() => onForm({ facts: `${form.facts.trim()}\n\n${brief}`.trim() })}>{inserted ? "أُدرجت في الوقائع" : "أدرجها في الوقائع"}</button>
          {!inserted && room < brief.length + 2 && <p className={ui.muted}>لا يتسع لها حقل الوقائع: انسخ منها ما تحتاجه.</p>}
        </InternalReport>
      )}
      <StageActions approve={approve} blockedBy={blocked.facts(form)} rewrites={rewrites} left={left} isDark={isDark} />
    </div>
  );
}
