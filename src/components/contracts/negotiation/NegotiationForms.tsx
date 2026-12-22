"use client";

import { useId, useState, type ReactNode } from "react";
import { stagedUi } from "@/components/ai/sayegh/staged/StagedParts";
import { BARRED_AR } from "@/components/contracts/negotiation/negotiationView";
import { NEGOTIATION_LENGTHS, PRIORITY_AR, type Issue, type Priority, type Sheet } from "@/lib/contracts/negotiation";

/** What he writes in a negotiation: its head, an issue, what was agreed, a concession. Each is saved by its own button; `onSave` answers why not. */

type Save<T> = (value: T) => string | null | Promise<string | null>;
type FieldName = keyof typeof NEGOTIATION_LENGTHS;

function Field({ label, name, value, onChange, rows, hint, isDark }: { label: string; name: FieldName; value: string; onChange: (v: string) => void; rows?: number; hint?: string; isDark: boolean }) {
  const ui = stagedUi(isDark);
  const id = useId();
  const shared = { id, value, maxLength: NEGOTIATION_LENGTHS[name], dir: "auto", className: ui.field, "aria-describedby": hint ? `${id}-hint` : undefined } as const;
  return (
    <div>
      <label htmlFor={id} className={ui.label}>{label}</label>
      {rows ? <textarea {...shared} rows={rows} onChange={(e) => onChange(e.target.value)} /> : <input {...shared} type="text" onChange={(e) => onChange(e.target.value)} />}
      {hint && <p id={`${id}-hint`} className={ui.muted}>{hint}</p>}
    </div>
  );
}

function Form({ save, submit, onCancel, children, isDark }: { save: () => string | null | Promise<string | null>; submit: string; onCancel?: () => void; children: ReactNode; isDark: boolean }) {
  const ui = stagedUi(isDark);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className={`space-y-3 ${ui.inner} print:hidden`}
      onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        void Promise.resolve(save()).then((why) => { setProblem(why); setBusy(false); });
      }}
    >
      {children}
      {problem && <p role="alert" className={ui.error}>{problem}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className={ui.primary}>{submit}</button>
        {onCancel && <button type="button" className={ui.button} onClick={onCancel}>إلغاء</button>}
      </div>
    </form>
  );
}

export type Deal = Pick<Sheet, "party" | "other" | "contract_type" | "mandate">;
export function DealForm({ start, submit, onSave, onCancel, isDark }: { start: Deal; submit: string; onSave: Save<Deal>; onCancel?: () => void; isDark: boolean }) {
  const [deal, setDeal] = useState<Deal>({ party: start.party, other: start.other, contract_type: start.contract_type, mandate: start.mandate });
  const field = (name: keyof Deal) => ({ name, value: deal[name], onChange: (v: string) => setDeal((d) => ({ ...d, [name]: v })), isDark });
  return (
    <Form save={() => onSave(deal)} submit={submit} onCancel={onCancel} isDark={isDark}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="الطرف الذي تمثّله" {...field("party")} />
        <Field label="الطرف الآخر (اختياري)" {...field("other")} />
      </div>
      <Field label="نوع العقد (اختياري)" {...field("contract_type")} />
      <Field label="تفويض الموكّل (اختياري)" {...field("mandate")} rows={3} hint="ما يجوز لك قبوله وما لا يجوز. إن تركته فارغًا عُلّمت كل حزمة مقايضة بأنها تحتاج موافقة العميل." />
    </Form>
  );
}

export function IssueForm({ start, onSave, onCancel, isDark }: { start: Issue; onSave: Save<Issue>; onCancel: () => void; isDark: boolean }) {
  const ui = stagedUi(isDark);
  const id = useId();
  const [issue, setIssue] = useState(start);
  const set = (part: Partial<Issue>) => setIssue((i) => ({ ...i, ...part }));
  const field = (name: "title" | "text" | "ours" | "theirs" | "owner") => ({ name, value: issue[name], onChange: (v: string) => set({ [name]: v }), isDark });
  return (
    <Form save={() => onSave(issue)} submit="احفظ المسألة" onCancel={onCancel} isDark={isDark}>
      <Field label="عنوان المسألة" {...field("title")} />
      <Field label="نص البند الحالي" {...field("text")} rows={4} hint="اتركه فارغًا إن كان العقد لا ينظّم المسألة." />
      <Field label="موقفنا" {...field("ours")} rows={3} />
      <Field label="موقفهم الآن" {...field("theirs")} rows={3} hint="حدّثه قبل كل جولة: تقارنه المنصة بما سجّلته في الجولة السابقة." />
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${id}-priority`} className={ui.label}>الأولوية</label>
          <select id={`${id}-priority`} className={ui.field} value={issue.priority} onChange={(e) => set({ priority: e.target.value as Priority })}>
            {Object.entries(PRIORITY_AR).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
        <Field label="صاحب القرار (اختياري)" {...field("owner")} />
      </div>
      <label className={`flex items-start gap-2 ${ui.body}`}>
        <input type="checkbox" className="mt-1 accent-[#0B3D2E]" checked={issue.barred} onChange={(e) => set({ barred: e.target.checked })} />
        <span>قاعدة آمرة أو امتثال أو حماية بيانات<span className={`block ${ui.muted}`}>{BARRED_AR}</span></span>
      </label>
    </Form>
  );
}

/** «متفق» is his press alone, with the wording both sides settled on. */
export function AgreeForm({ title, start, offers, onSave, onCancel, isDark }: { title: string; start: string; offers: Array<{ label: string; wording: string }>; onSave: Save<string>; onCancel: () => void; isDark: boolean }) {
  const ui = stagedUi(isDark);
  const [text, setText] = useState(start);
  return (
    <Form save={() => onSave(text)} submit="سجّلها متفقًا عليها" onCancel={onCancel} isDark={isDark}>
      <Field label={`الصياغة التي اتفقتما عليها في «${title}» (اختياري)`} name="agreed_text" value={text} onChange={setText} rows={4} isDark={isDark} />
      {offers.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className={ui.muted}>انسخ من:</span>
          {offers.map((o) => <button key={o.label} type="button" className={ui.button} onClick={() => setText(o.wording)}>{o.label}</button>)}
        </div>
      )}
    </Form>
  );
}

export function ConcedeForm({ title, onSave, onCancel, isDark }: { title: string; onSave: Save<{ gave: string; got: string }>; onCancel: () => void; isDark: boolean }) {
  const [gave, setGave] = useState("");
  const [got, setGot] = useState("");
  return (
    <Form save={() => onSave({ gave, got })} submit="سجّل التنازل" onCancel={onCancel} isDark={isDark}>
      <Field label={`ما تنازلنا عنه في «${title}»`} name="gave" value={gave} onChange={setGave} rows={2} isDark={isDark} />
      <Field label="ما أخذناه مقابله (اختياري)" name="got" value={got} onChange={setGot} rows={2} isDark={isDark} />
    </Form>
  );
}
