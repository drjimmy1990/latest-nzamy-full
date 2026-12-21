"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowClockwise, CheckCircle, Info, Warning } from "@phosphor-icons/react";
import { CitedText, type Citation } from "@/components/ai/CitedAnswer";
import SayeghGapsSearch from "@/components/ai/sayegh/SayeghGapsSearch";
import type { StageBody, StagesView } from "@/lib/ai/sayeghV2Stages";

/**
 * SayeghV2StagesPanel — «مراحل الصياغة» on /ai/runs/<id> for an integrated-drafter
 * run (owner 20 Dec 2026, release T1): what each stage produced — the facts read,
 * the first draft, the library extracts with whether each matched the library's
 * text, the adversary's findings, the refine changes, the Najiz copy — so the
 * owner judges every stage and not only the final memo. A running run shows the
 * stages so far, a failed one the stages it reached.
 *
 * Customer-facing words only: no stage id, engine or model name.
 */

interface Props {
  runId: string;
  cites: Citation[];
  isDark: boolean;
}

type Loaded = StagesView & { running: boolean; textsNote?: string };

const SEVERITY_AR = { high: "عالية", medium: "متوسطة", low: "منخفضة" } as const;
const ar = (n: number) => n.toLocaleString("ar-SA");

export default function SayeghV2StagesPanel({ runId, cites, isDark }: Props) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/ai/runs/${encodeURIComponent(runId)}/stages`, { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as Partial<Loaded> & { error?: string };
      if (!res.ok || !Array.isArray(json.stages)) {
        setError(json.error || "تعذّر تحميل مراحل الصياغة — حاول بعد قليل");
        return;
      }
      setData(json as Loaded);
    } catch {
      setError("تعذّر تحميل مراحل الصياغة — حاول بعد قليل");
    } finally {
      setBusy(false);
    }
  }, [runId]);

  useEffect(() => {
    void load();
  }, [load]);

  const card = isDark ? "bg-zinc-900 border border-white/[0.06] rounded-2xl p-5" : "bg-white border border-zinc-200/70 rounded-2xl shadow-sm p-5";
  const inner = isDark ? "rounded-xl border border-white/[0.06] bg-zinc-950/60 p-3" : "rounded-xl border border-zinc-200 bg-zinc-50/60 p-3";
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";
  const body = isDark ? "text-zinc-300" : "text-zinc-800";
  const heading = isDark ? "text-[#C8A762]" : "text-[#0B3D2E]";
  const okChip = isDark ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-50 text-emerald-700";
  const warnChip = isDark ? "bg-amber-500/15 text-amber-300" : "bg-amber-50 text-amber-800";
  const greyChip = isDark ? "bg-white/[0.06] text-zinc-400" : "bg-zinc-100 text-zinc-500";
  const chip = "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold";
  const button = `inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-bold disabled:opacity-60 ${isDark ? "bg-white/[0.06] text-zinc-300" : "bg-zinc-100 text-zinc-800"}`;

  const para = (t: string, key?: number) => <CitedText key={key} text={t} cites={cites} isDark={isDark} className={`block text-[13px] leading-relaxed ${body}`} />;

  // Called, not mounted: as a component it would be a new one on every render, and lose the searches under it.
  function stageContent(b: StageBody) {
    switch (b.kind) {
      case "intake":
        return (
          <div className="space-y-2">
            {b.brief && para(b.brief)}
            {b.facts.length > 0 && (
              <>
                <h4 className={`text-[12px] font-black ${muted}`}>الوقائع كما قرأها الصائغ</h4>
                <ul className={`list-disc space-y-1 pr-5 text-[13px] leading-relaxed ${body}`}>
                  {b.facts.map((f, i) => <li key={i}>{f}</li>)}
                </ul>
              </>
            )}
          </div>
        );
      case "draft":
        if (b.hidden) return <p className={`text-[13px] ${muted}`}>لا تُعرض هذه المسودة لأنها تضمّنت نصاً غير صالح للعرض؛ المذكرة النهائية أعلاه اجتازت الفحص.</p>;
        return (
          <div className="space-y-3">
            <p className={`text-[12px] ${muted}`}>المسودة الأولى كما كتبتها مرحلة الصياغة، قبل الفحص والتنقيح.</p>
            {b.title && <h4 className={`text-[14px] font-black ${isDark ? "text-white" : "text-[#0B3D2E]"}`}>{b.title}</h4>}
            {b.sections.map((s, i) => (
              <section key={i} className="space-y-1">
                {s.heading && <h5 className={`text-[13px] font-black ${heading}`}>{s.heading}</h5>}
                {s.body.split(/\n+/).filter((p) => p.trim()).map((p, j) => para(p, j))}
              </section>
            ))}
            {b.requests.length > 0 && (
              <section className="space-y-1">
                <h5 className={`text-[13px] font-black ${heading}`}>الطلبات</h5>
                <ol className={`list-decimal space-y-1 pr-5 text-[13px] leading-relaxed ${body}`}>
                  {b.requests.map((r, i) => <li key={i}><CitedText text={r} cites={cites} isDark={isDark} /></li>)}
                </ol>
              </section>
            )}
          </div>
        );
      case "extraction":
        return (
          <div className="space-y-3">
            {b.items.length === 0 && <p className={`text-[13px] ${muted}`}>لم تستخرج هذه المرحلة نصوصاً.</p>}
            {b.items.length > 0 && (
              <ol className="space-y-2">
                {b.items.map((x, i) => (
                  <li key={i} className={`${inner} space-y-1.5`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`text-[13px] font-black ${heading}`}>
                        {x.law || "نص من المكتبة"}{x.article !== null ? ` — المادة ${ar(x.article)}` : ""}
                      </span>
                      <span className={`${chip} ${x.verified ? okChip : warnChip}`}>{x.verified ? "مطابق لنص المكتبة" : "لم يُطابَق حرفياً — راجعه"}</span>
                    </div>
                    {x.verbatim && <blockquote className={`border-r-2 pr-3 text-[13px] leading-relaxed ${isDark ? "border-[#C8A762]/40" : "border-[#0B3D2E]/30"} ${body}`}>«{x.verbatim}»</blockquote>}
                    {x.supports && <p className={`text-[12px] ${muted}`}>يدعم: {x.supports}</p>}
                  </li>
                ))}
              </ol>
            )}
            {b.gaps.length > 0 && <SayeghGapsSearch runId={runId} gaps={b.gaps} isDark={isDark} />}
            {b.conflicts.length > 0 && (
              <div className="space-y-1">
                <h4 className={`text-[12px] font-black ${muted}`}>تعارضات بين النصوص</h4>
                <ul className={`list-disc space-y-1 pr-5 text-[13px] ${body}`}>{b.conflicts.map((g, i) => <li key={i}>{g}</li>)}</ul>
              </div>
            )}
          </div>
        );
      case "adversary":
        return (
          <div className="space-y-3">
            {b.verdict && <p className={`text-[13px] font-bold leading-relaxed ${body}`}>{b.verdict}</p>}
            {b.findings.length === 0 && <p className={`text-[13px] ${muted}`}>لم يجد الفاحص ملاحظات.</p>}
            <ol className="space-y-2">
              {b.findings.map((f, i) => (
                <li key={i} className={`${inner} space-y-1`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`${chip} ${f.severity === "high" ? warnChip : greyChip}`}>خطورة {SEVERITY_AR[f.severity]}</span>
                    {f.where && <span className={`text-[12px] font-bold ${muted}`}>{f.where}</span>}
                  </div>
                  <p className={`text-[13px] leading-relaxed ${body}`}>{f.issue}</p>
                  {f.suggestion && <p className={`text-[12px] leading-relaxed ${muted}`}>الاقتراح: {f.suggestion}</p>}
                </li>
              ))}
            </ol>
          </div>
        );
      case "refine":
        return (
          <div className="space-y-2">
            {b.changes.length === 0 && <p className={`text-[13px] ${muted}`}>لم تسجّل هذه المرحلة تعديلات.</p>}
            {b.changes.length > 0 && (
              <ol className={`list-decimal space-y-1 pr-5 text-[13px] leading-relaxed ${body}`}>
                {b.changes.map((c, i) => (
                  <li key={i}>{c.where ? <span className="font-bold">{c.where}: </span> : null}{c.what}</li>
                ))}
              </ol>
            )}
            <p className={`text-[12px] ${muted}`}>{b.requestsChanged ? "عدّلت هذه المرحلة الطلبات." : "لم تتغيّر الطلبات."} والنص بعد التنقيح هو المذكرة النهائية أعلاه.</p>
          </div>
        );
      case "najiz":
        return (
          <div className="space-y-1">
            <p className={`text-[13px] ${body}`}>طول النسخة: {ar(b.chars)} حرفاً. نصّها في «نسخة ناجز» أعلاه.</p>
            {b.overLimit && <p className={`text-[12px] ${isDark ? "text-amber-300" : "text-amber-800"}`}>النسخة أطول من حدّ ناجز.</p>}
          </div>
        );
    }
  }

  return (
    <section className={`${card} space-y-4`} aria-labelledby="v2-stages-title">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h2 id="v2-stages-title" className={`text-[15px] font-black ${heading}`}>مراحل الصياغة</h2>
          <p className={`text-[12px] leading-relaxed ${muted}`}>ما أنتجته كل مرحلة في طريقها إلى المذكرة، لمراجعة كل مرحلة على حدة.</p>
        </div>
        {(data?.running || error) && (
          <button type="button" onClick={() => void load()} disabled={busy} className={button}>
            <ArrowClockwise size={14} /> {busy ? "جارٍ التحديث…" : "تحديث"}
          </button>
        )}
      </div>

      {error && <p role="alert" className={`text-[13px] ${isDark ? "text-red-400" : "text-red-600"}`}>{error}</p>}
      {!data && !error && <p className={`text-[13px] ${muted}`}>جارٍ التحميل…</p>}

      {data?.textsNote && (
        <p className={`flex gap-2 text-[12px] leading-relaxed ${inner} ${muted}`}>
          <Info size={16} className="mt-0.5 shrink-0" />
          <span><span className="font-bold">للمشرف فقط:</span> {data.textsNote}</span>
        </p>
      )}

      {data && data.skipped.length > 0 && (
        <div role="alert" className={`flex gap-2 rounded-xl p-3 text-[13px] leading-relaxed ${warnChip}`}>
          <Warning size={18} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-bold">لم تكتمل كل المراحل:</p>
            <ul className="list-disc pr-5">
              {data.skipped.map((s, i) => <li key={i}>{s.label}: {s.reasonAr}</li>)}
            </ul>
          </div>
        </div>
      )}

      {data && (
        <ol className="space-y-2">
          {data.stages.map((s, i) => (
            <li key={s.stage}>
              <details className={inner} open={s.state === "done" && !!s.body && i === 0}>
                <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                  <span className={`text-[12px] font-black ${muted}`}>{ar(i + 1)}</span>
                  <span className={`text-[13px] font-black ${heading}`}>{s.label}</span>
                  {s.state === "done" && <span className={`${chip} ${okChip}`}><CheckCircle size={12} className="ml-1" />اكتملت</span>}
                  {s.state === "skipped" && <span className={`${chip} ${warnChip}`}>تُجووزت</span>}
                  {s.state === "missing" && <span className={`${chip} ${greyChip}`}>{data.running ? "لم تبدأ بعد" : "لم يصل إليها التشغيل"}</span>}
                  {s.body?.kind === "extraction" && s.body.gaps.length > 0 && <span className={`${chip} ${warnChip}`}>فجوات: {ar(s.body.gaps.length)}</span>}
                </summary>
                <div className="mt-3">
                  {s.body ? stageContent(s.body) : (
                    <p className={`text-[13px] ${muted}`}>
                      {s.state === "skipped" ? "تُجووزت هذه المرحلة؛ لا ناتج لها." : s.state === "missing" ? "لا ناتج لهذه المرحلة." : "اكتملت هذه المرحلة دون ناتج محفوظ يُعرض."}
                    </p>
                  )}
                </div>
              </details>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
