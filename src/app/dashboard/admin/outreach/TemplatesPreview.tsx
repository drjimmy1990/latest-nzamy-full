"use client";

/**
 * «معاينة القوالب» in the Campaigns tab (owner 2026-12-07 §2.4.3): the
 * approved templates can be looked at before any list is imported or any
 * contact is picked. Read only: GET templates, then TemplateView with the
 * variables shown as {{n}}. Nothing here creates or sends anything.
 */
import { useState } from "react";
import { ArrowClockwise, Eye } from "@phosphor-icons/react";
import { call } from "./api";
import { fmtNum } from "./outreachUi";
import TemplateView from "./TemplateView";
import type { OutreachTemplate } from "./types";
import { Loading, btnGhost, card, inputCls, labelCls } from "./ui";

const keyOf = (t: Pick<OutreachTemplate, "name" | "language">) => `${t.name}|${t.language}`;

export default function TemplatesPreview() {
  const [open, setOpen] = useState(false);
  const [templates, setTemplates] = useState<OutreachTemplate[] | null>(null);
  const [unsupported, setUnsupported] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState("");

  const load = async () => {
    setBusy(true);
    setError(null);
    const r = await call<{ templates: OutreachTemplate[]; unsupported?: number }>("templates");
    setBusy(false);
    if (r.ok && Array.isArray(r.body?.templates)) {
      setTemplates(r.body.templates);
      setUnsupported(typeof r.body.unsupported === "number" ? r.body.unsupported : 0);
      setKey((cur) => (r.body.templates.some((t) => keyOf(t) === cur) ? cur : r.body.templates[0] ? keyOf(r.body.templates[0]) : ""));
    } else {
      setError(r.ok ? "وصلت القوالب بصيغة غير متوقعة." : r.error);
      setTemplates((cur) => cur ?? []);
    }
  };

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && templates === null) void load();
  };

  const template = (templates ?? []).find((t) => keyOf(t) === key) ?? null;

  return (
    <section className={`${card} p-5`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[14px] font-bold text-white">معاينة القوالب المعتمدة</h2>
          <p className="text-[11px] text-zinc-400">للاطلاع على نص القالب وأزراره قبل اختيار أي مستلم. المعاينة لا ترسل شيئاً.</p>
        </div>
        <div className="flex items-center gap-2">
          {open ? (
            <button type="button" className={btnGhost} onClick={() => void load()} disabled={busy}>
              <ArrowClockwise size={14} /> تحديث القوالب
            </button>
          ) : null}
          <button type="button" className={btnGhost} onClick={toggle} aria-expanded={open}>
            <Eye size={14} /> {open ? "إخفاء المعاينة" : "معاينة القوالب"}
          </button>
        </div>
      </div>

      {open ? (
        <div className="mt-4 space-y-3">
          {busy && templates === null ? <Loading /> : null}
          {error ? <p className="text-[12px] text-red-300">تعذّر تحميل القوالب: {error}</p> : null}
          {templates && templates.length === 0 && !error ? (
            <p className="text-[12px] text-zinc-400">لا توجد قوالب معتمدة صالحة للحملات بعد.</p>
          ) : null}
          {templates && templates.length > 0 ? (
            <div className="grid gap-4 sm:grid-cols-[minmax(0,260px)_1fr]">
              <div>
                <label className={labelCls} htmlFor="tp-template">
                  القالب
                </label>
                <select id="tp-template" className={inputCls} value={key} onChange={(e) => setKey(e.target.value)}>
                  {templates.map((t) => (
                    <option key={keyOf(t)} value={keyOf(t)}>
                      {t.name} ({t.language})
                    </option>
                  ))}
                </select>
                <p className="mt-2 text-[11px] leading-5 text-zinc-400">
                  ما بين القوسين المزدوجين مثل {"{{1}}"} يُملأ لكل محامٍ عند إنشاء الحملة (الاسم، المدينة…).
                </p>
              </div>
              {template ? <TemplateView template={template} /> : null}
            </div>
          ) : null}
          {unsupported > 0 ? (
            <p className="text-[11px] text-zinc-500">
              قوالب لا تدعمها هذه الصفحة فلم تُعرض: {fmtNum(unsupported)} (متغيرات بأسماء بدل الأرقام، أو رأس من نوع غير الصورة والفيديو والمستند والنص).
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
