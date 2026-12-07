"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle, FloppyDisk, Warning } from "@phosphor-icons/react";
import AiResultActions from "@/components/AiResultActions";
import { CitedText, stripCitationMarkers, type Citation } from "@/components/ai/CitedAnswer";
import { memoExportRefusal } from "@/lib/ai/memoBlanks";
import { FILL_VALUE_MAX, memoPlainText, outputWithFill, type BlankSlot } from "@/lib/ai/memoBlankFill";
import { blankPlaceAr, blanksLeftAr, groupsOf, lawyerNotesBlocks, sayeghV2Memo, sayeghV2MemoBlocks } from "@/components/ai/sayegh/sayeghV2View";

/**
 * SayeghV2RunView — /ai/runs/<id> for a «الصائغ القانوني» memo of the integrated
 * drafter (tool sayegh-v2; owner س١٣ / س١٤, batch l23):
 *
 *   - the memo (the filled copy once the lawyer saved values, else as written);
 *   - «تعبئة الفراغات»: each [....] / [يحتاج تحقق] with its sentence and a box,
 *     saved through PUT /api/v1/ai/runs/<id>/blanks (his own run only);
 *   - the export bar (copy, Word, print, save to a case) ONLY when no blank is
 *     left; until then the notice says why (س١٣: no export with blanks). l28
 *     Track L: a lawyer or a firm exports it on the letterhead (toggle, ON by
 *     default), from the same filled memo;
 *   - the drafter's notes to the lawyer, the skipped stages, the Najiz copy.
 *
 * Customer-facing: no internal name (no «v2», no stage ids, no workflow).
 */

interface Props {
  runId: string;
  output: Record<string, unknown>;
  cites: Citation[];
  isDark: boolean;
}

interface BlankView {
  blanks: BlankSlot[];
  total: number;
  tooMany: boolean;
  values: Array<string | null>;
  left: number;
  courtReady: boolean;
  filled: Record<string, unknown> | null;
  migrationMissing?: boolean;
}

export default function SayeghV2RunView({ runId, output, cites, isDark }: Props) {
  const [view, setView] = useState<BlankView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<number, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await fetch(`/api/v1/ai/runs/${encodeURIComponent(runId)}/blanks`, { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as Partial<BlankView> & { error?: string };
      if (!res.ok || !Array.isArray(json.blanks)) {
        setLoadError(json.error || "تعذّر تحميل الفراغات — حاول بعد قليل");
        return;
      }
      setView(json as BlankView);
      const next: Record<number, string> = {};
      (json.values ?? []).forEach((v, i) => {
        if (typeof v === "string") next[i] = v;
      });
      setDraft(next);
    } catch {
      setLoadError("تعذّر تحميل الفراغات — حاول بعد قليل");
    }
  }, [runId]);

  useEffect(() => {
    void load();
  }, [load]);

  // What the page shows and exports: the stored output with the saved copy over it.
  const shown = useMemo(() => (view?.filled ? outputWithFill(output, { filled: view.filled }) : output) as Record<string, unknown>, [output, view]);
  const memo = sayeghV2Memo(shown);
  const refusal = memoExportRefusal(shown);
  const groups = useMemo(() => (view ? groupsOf(view.blanks) : []), [view]);

  async function save() {
    if (!view || saving) return;
    setSaving(true);
    setSaveError(null);
    setSavedNote(false);
    // one value per blank: every slot of a group takes its group's value
    const values = view.blanks.map((b) => {
      const v = (draft[b.group] ?? "").trim();
      return v === "" ? null : v;
    });
    try {
      const res = await fetch(`/api/v1/ai/runs/${encodeURIComponent(runId)}/blanks`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ values }),
      });
      const json = (await res.json().catch(() => ({}))) as Partial<BlankView> & { error?: string; index?: number | null };
      if (!res.ok || !Array.isArray(json.blanks)) {
        setSaveError(json.error || "تعذّر حفظ القيم الآن — حاول بعد قليل");
        return;
      }
      setView(json as BlankView);
      setSavedNote(true);
    } catch {
      setSaveError("تعذّر حفظ القيم الآن — حاول بعد قليل");
    } finally {
      setSaving(false);
    }
  }

  const card = isDark ? "bg-zinc-900 border border-white/[0.06] rounded-2xl p-5" : "bg-white border border-zinc-200/70 rounded-2xl shadow-sm p-5";
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";
  const body = isDark ? "text-zinc-300" : "text-zinc-800";
  const heading = isDark ? "text-[#C8A762]" : "text-[#0B3D2E]";
  const input = `w-full rounded-xl border px-3 py-2 text-[13px] ${isDark ? "border-white/10 bg-zinc-950 text-zinc-200" : "border-zinc-300 bg-white text-zinc-900"}`;
  const mark = isDark ? "rounded bg-amber-500/20 px-1 font-bold text-amber-300" : "rounded bg-amber-100 px-1 font-bold text-amber-800";
  const notes = lawyerNotesBlocks(shown.lawyer_notes);
  const najiz = memo.najiz;

  return (
    <div className="space-y-4">
      {/* the readiness line: س١٣ — no export while a blank is left */}
      {refusal ? (
        <p role="alert" className={`${card} flex gap-2 text-[13px] font-bold leading-relaxed ${isDark ? "text-amber-300" : "text-amber-800"}`}>
          <Warning size={18} className="mt-0.5 shrink-0" />
          <span>{refusal}</span>
        </p>
      ) : (
        <p className={`${card} flex items-center gap-2 text-[13px] font-bold ${isDark ? "text-emerald-300" : "text-emerald-700"}`}>
          <CheckCircle size={18} />
          المذكرة مكتملة ولا فراغ فيها — يمكنك تصديرها.
        </p>
      )}

      {/* the memo */}
      <article className={`${card} space-y-4`}>
        {memo.title && <h2 className={`text-[16px] font-black ${isDark ? "text-white" : "text-[#0B3D2E]"}`}>{memo.title}</h2>}
        {memo.preamble && <CitedText text={memo.preamble} cites={cites} isDark={isDark} className={`block text-[13px] leading-relaxed ${body}`} />}
        {memo.sections.map((s, i) => (
          <section key={i} className="space-y-1.5">
            {s.heading && <h3 className={`text-[13px] font-black ${heading}`}>{s.heading}</h3>}
            {s.body.split(/\n+/).filter((p) => p.trim()).map((p, j) => (
              <CitedText key={j} text={p} cites={cites} isDark={isDark} className={`block text-[13px] leading-relaxed ${body}`} />
            ))}
          </section>
        ))}
        {memo.requests.length > 0 && (
          <section className="space-y-1.5">
            <h3 className={`text-[13px] font-black ${heading}`}>الطلبات</h3>
            <ol className={`list-decimal space-y-1 pr-5 text-[13px] leading-relaxed ${body}`}>
              {memo.requests.map((r, i) => (
                <li key={i}><CitedText text={r} cites={cites} isDark={isDark} /></li>
              ))}
            </ol>
          </section>
        )}
      </article>

      {/* «تعبئة الفراغات» (س١٤) */}
      {loadError && (
        <div className={`${card} space-y-2`}>
          <p role="alert" className={`text-[13px] ${isDark ? "text-red-400" : "text-red-600"}`}>{loadError}</p>
          <button type="button" onClick={() => void load()} className={`rounded-xl px-4 py-2 text-[13px] font-bold ${isDark ? "bg-white/[0.06] text-zinc-300" : "bg-zinc-100 text-zinc-800"}`}>إعادة المحاولة</button>
        </div>
      )}
      {view?.migrationMissing && <p className={`${card} text-[13px] ${muted}`}>تعبئة الفراغات غير متاحة بعد على هذه المنصة.</p>}
      {view?.tooMany && <p className={`${card} text-[13px] ${body}`}>فراغات هذه المذكرة أكثر مما تتسع له شاشة التعبئة — أعد تشغيل الصائغ بوقائع أكمل.</p>}
      {view && !view.migrationMissing && !view.tooMany && view.total > 0 && (
        <section className={`${card} space-y-4`} aria-labelledby="blank-fill-title">
          <div className="space-y-1">
            <h2 id="blank-fill-title" className={`text-[14px] font-black ${heading}`}>تعبئة الفراغات</h2>
            <p className={`text-[12px] leading-relaxed ${muted}`}>
              اكتب المعلومة الناقصة في كل موضع، ثم احفظ. تبقى المذكرة الأصلية محفوظة كما كُتبت، ويُتاح التصدير حين لا يبقى فراغ. {blanksLeftAr(view.left)}
            </p>
          </div>
          <ol className="space-y-4">
            {groups.map((g) => {
              const first = g.slots[0];
              const id = `blank-${first.index}`;
              return (
                <li key={first.index} className="space-y-1.5">
                  <label htmlFor={id} className={`block text-[12px] font-bold ${muted}`}>
                    {blankPlaceAr(g.slots)} · {first.marker === "needs_check" ? "معلومة تحتاج تحققاً" : "معلومة ناقصة"}
                  </label>
                  <p className={`text-[13px] leading-relaxed ${body}`}>
                    {first.before}
                    <span className={mark}>{first.marker === "needs_check" ? "[يحتاج تحقق]" : "[....]"}</span>
                    {first.after}
                  </p>
                  <input
                    id={id}
                    type="text"
                    dir="auto"
                    maxLength={FILL_VALUE_MAX}
                    value={draft[first.index] ?? ""}
                    onChange={(e) => setDraft((d) => ({ ...d, [first.index]: e.target.value.replace(/[[\]［］]/g, "") }))}
                    className={input}
                    placeholder="القيمة الصحيحة"
                  />
                </li>
              );
            })}
          </ol>
          {saveError && <p role="alert" className={`text-[13px] ${isDark ? "text-red-400" : "text-red-600"}`}>{saveError}</p>}
          {savedNote && !saveError && <p className={`text-[12px] ${isDark ? "text-emerald-300" : "text-emerald-700"}`}>حُفظت القيم. {blanksLeftAr(view.left)}</p>}
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0B3D2E] px-4 py-2 text-[13px] font-bold text-[#C8A762] disabled:opacity-60"
          >
            <FloppyDisk size={16} />
            {saving ? "جارٍ الحفظ…" : "حفظ القيم"}
          </button>
        </section>
      )}

      {/* export only when no blank is left (س١٣) */}
      {!refusal && (
        <AiResultActions
          text={stripCitationMarkers(memoPlainText(memo.raw))}
          filename="nzamy-memo"
          title={memo.title || "مذكرة"}
          runId={runId}
          collectorSource="other"
          letterhead={{ title: memo.title || "مذكرة", blocks: sayeghV2MemoBlocks(memo) }}
        />
      )}

      {notes.length > 0 && (
        <details className={card}>
          <summary className={`cursor-pointer text-[13px] font-black ${heading}`}>ملاحظات الصائغ للمحامي</summary>
          <div className="mt-3 space-y-3">
            {notes.map((n, i) => (
              <section key={i} className="space-y-1">
                <h3 className={`text-[12px] font-black ${muted}`}>{n.heading}</h3>
                {n.lines.map((l, j) => (
                  <p key={j} className={`text-[13px] leading-relaxed ${body}`}>{l}</p>
                ))}
              </section>
            ))}
          </div>
        </details>
      )}

      {najiz && (
        <details className={card}>
          <summary className={`cursor-pointer text-[13px] font-black ${heading}`}>نسخة ناجز</summary>
          <CitedText text={najiz.text} cites={cites} isDark={isDark} className={`mt-3 block whitespace-pre-wrap text-[13px] leading-relaxed ${body}`} />
          {najiz.overLimit && <p className={`mt-2 text-[12px] ${isDark ? "text-amber-300" : "text-amber-800"}`}>هذه النسخة أطول من حدّ ناجز — اختصرها قبل لصقها.</p>}
        </details>
      )}
    </div>
  );
}
