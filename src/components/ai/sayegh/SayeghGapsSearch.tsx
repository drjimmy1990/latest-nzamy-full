"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle, Copy, MagnifyingGlass, X } from "@phosphor-icons/react";
import { CitationStatusPill } from "@/components/ai/CitedAnswer";
import type { GapText } from "@/lib/ai/sayeghGaps";

/**
 * SayeghGapsSearch — «سدّ الفجوات» from the library (owner 20 Dec 2026): under
 * each point the drafter found no text for, a search for that point alone. Each
 * text comes with its link and status, and is the lawyer's to approve or ignore;
 * what he approves gathers in one box to copy. The memo itself is not changed,
 * and the box says so. Nothing is kept after the page is closed.
 */

interface Props {
  runId: string;
  gaps: readonly string[];
  isDark: boolean;
  /**
   * «الصائغ المرحلي»: a text he picks joins the sources of the stages still to come, and the page keeps the list.
   * Without it the texts gather in the box below, to copy.
   */
  sources?: { has: (t: GapText) => boolean; toggle: (t: GapText) => void; full: boolean; /** Already among them before this search. */ kept: (t: GapText) => boolean };
}

type Search =
  | { phase: "busy" }
  | { phase: "error"; message: string }
  | { phase: "done"; results: GapText[]; missing: string[] };

const FAILED = "تعذّر البحث في المكتبة الآن — حاول بعد قليل";
/** The search cuts a long text and ends it with «…» (retrieval.ts). */
const isExcerpt = (t: GapText) => t.text.endsWith("…");
const ar = (n: number) => n.toLocaleString("ar-SA");
const KIND_AR: Record<GapText["kind"], string> = { article: "", principle: "مبدأ قضائي", decree: "مرسوم أو قرار", feqh: "كتاب فقهي" };

export default function SayeghGapsSearch({ runId, gaps, isDark, sources }: Props) {
  const [searches, setSearches] = useState<Record<number, Search>>({});
  const [approved, setApproved] = useState<GapText[]>([]);
  const [ignored, setIgnored] = useState<readonly string[]>([]);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);

  async function search(index: number) {
    const set = (s: Search) => setSearches((all) => ({ ...all, [index]: s }));
    set({ phase: "busy" });
    try {
      const res = await fetch(`/api/v1/ai/runs/${encodeURIComponent(runId)}/gaps`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gap: index }),
      });
      const json = (await res.json().catch(() => ({}))) as { results?: GapText[]; missing?: string[]; error?: string };
      if (!res.ok || !Array.isArray(json.results)) return set({ phase: "error", message: json.error || FAILED });
      set({ phase: "done", results: json.results, missing: json.missing ?? [] });
    } catch {
      set({ phase: "error", message: FAILED });
    }
  }

  function toggle(t: GapText) {
    setCopied(null);
    setApproved((list) => (list.some((x) => x.url === t.url) ? list.filter((x) => x.url !== t.url) : [...list, t]));
  }

  async function copyAll() {
    try {
      await navigator.clipboard.writeText(approved.map((t) => `${t.title}${t.status === "repealed" ? " (ملغاة)" : ""}${t.status === "pending" ? " (لم يبدأ نفاذها)" : ""}${isExcerpt(t) ? " — مقتطف، والنص كاملاً في الرابط" : ""}\n«${t.text}»\n${window.location.origin}${t.url}`).join("\n\n"));
      setCopied("yes");
    } catch {
      setCopied("no");
    }
  }

  const inner = isDark ? "rounded-xl border border-white/[0.06] bg-zinc-900 p-3" : "rounded-xl border border-zinc-200 bg-white p-3";
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";
  const body = isDark ? "text-zinc-300" : "text-zinc-800";
  const heading = isDark ? "text-[#C8A762]" : "text-[#0B3D2E]";
  const shape = "inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[12px] font-bold disabled:opacity-60";
  const button = `${shape} ${isDark ? "bg-white/[0.06] text-zinc-300" : "bg-zinc-100 text-zinc-800"}`;
  const chosen = `${shape} ${isDark ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-50 text-emerald-700"}`;

  return (
    <div className="space-y-2">
      <div>
        <h4 className={`text-[12px] font-black ${muted}`}>سدّ الفجوات — ما لم يجد الصائغ له نصاً فيما قرأه من المكتبة</h4>
        <p className={`text-[12px] leading-relaxed ${muted}`}>ابحث في المكتبة عن كل نقطة وحدها، بلا خصم نقاط، ثم اعتمد ما يصلح.</p>
      </div>
      <ol className="space-y-2">
        {gaps.map((gap, i) => {
          const s = searches[i];
          const shown = s?.phase === "done" ? s.results.filter((t) => !ignored.includes(`${i}:${t.url}`)) : [];
          return (
            <li key={i} className={`${inner} space-y-2`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className={`min-w-0 flex-1 basis-52 text-[13px] leading-relaxed ${body}`}>{gap}</p>
                <button type="button" onClick={() => void search(i)} disabled={s?.phase === "busy"} className={button} aria-label={`ابحث في المكتبة: ${gap}`}>
                  <MagnifyingGlass size={14} /> {s?.phase === "busy" ? "جارٍ البحث…" : s ? "أعد البحث" : "ابحث في المكتبة"}
                </button>
              </div>
              <div aria-live="polite" className="space-y-2">
                {s?.phase === "error" && <p className={`text-[12px] ${isDark ? "text-red-400" : "text-red-600"}`}>{s.message}</p>}
                {s?.phase === "done" && s.missing.length > 0 && (
                  <p className={`text-[12px] ${isDark ? "text-amber-300" : "text-amber-800"}`}>لم يعثر البحث في المكتبة على: {s.missing.join("، ")}.</p>
                )}
                {s?.phase === "done" && s.results.length === 0 && <p className={`text-[12px] ${muted}`}>لم يجد البحث نصاً يغطي هذه النقطة. قد يرد حكمها في المكتبة بعبارة أخرى، فابحث عنه بنفسك في <Link href="/laws" target="_blank" className="font-bold underline underline-offset-4">المكتبة</Link>.</p>}
                {s?.phase === "done" && s.results.length > 0 && shown.length === 0 && <p className={`text-[12px] ${muted}`}>تجاهلت كل ما وُجد لهذه النقطة.</p>}
                {shown.map((t) => {
                  const on = sources ? sources.has(t) : approved.some((x) => x.url === t.url);
                  const kept = !on && !!sources?.kept(t);
                  return (
                    <article key={t.url} className={`space-y-1.5 border-t pt-2 ${isDark ? "border-white/[0.06]" : "border-zinc-200"}`}>
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={t.url} target="_blank" className={`text-[13px] font-black underline-offset-4 hover:underline ${heading}`}>{t.title}</Link>
                        <CitationStatusPill status={t.status} isDark={isDark} />
                        <span className={`text-[11px] ${muted}`}>
                          {[KIND_AR[t.kind], t.match === "named" ? "المادة المذكورة في النقطة" : "نص قريب من النقطة — راجع انطباقه", t.seen ? "كان أمام الصائغ" : ""].filter(Boolean).join(" · ")}
                        </span>
                      </div>
                      <blockquote className={`max-h-48 overflow-y-auto border-r-2 pr-3 text-[13px] leading-relaxed whitespace-pre-line ${isDark ? "border-[#C8A762]/40" : "border-[#0B3D2E]/30"} ${body}`}>{t.text}</blockquote>
                      {isExcerpt(t) && <p className={`text-[11px] ${muted}`}>مقتطف — النص كاملاً في رابط العنوان.</p>}
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          aria-pressed={on}
                          disabled={!!sources && !on && (kept || sources.full || !t.token)}
                          onClick={() => (sources ? sources.toggle(t) : toggle(t))}
                          className={on ? chosen : button}
                        >
                          <CheckCircle size={14} weight={on ? "fill" : "regular"} /> {sources ? (kept ? "من مصادر المسودة بالفعل" : on ? "أُضيف إلى المصادر — اضغط للتراجع" : "أضفه إلى المصادر") : on ? "معتمد — اضغط للتراجع" : "أعتمده"}
                        </button>
                        {!on && (
                          <button type="button" onClick={() => setIgnored((list) => [...list, `${i}:${t.url}`])} className={button}>
                            <X size={14} /> تجاهل
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ol>
      {approved.length > 0 && (
        <div className={`${inner} space-y-2`}>
          <p className={`text-[13px] font-black ${heading}`}>نصوص اعتمدتها ({ar(approved.length)})</p>
          <ul className={`list-disc space-y-1 pr-5 text-[13px] ${body}`}>{approved.map((t) => <li key={t.url}>{t.title}</li>)}</ul>
          <p className={`text-[12px] leading-relaxed ${muted}`}>لم تتغيّر المذكرة: انسخ النصوص وضعها في موضعها بعد مراجعتها. لا تُحفظ هذه القائمة بعد إغلاق الصفحة.</p>
          <button type="button" onClick={() => void copyAll()} className={button}><Copy size={14} /> {copied === "yes" ? "نُسخت" : "انسخ النصوص المعتمدة"}</button>
          {copied === "no" && <p role="alert" className={`text-[12px] ${isDark ? "text-red-400" : "text-red-600"}`}>تعذّر النسخ — انسخ النص يدوياً من بطاقته.</p>}
        </div>
      )}
    </div>
  );
}
