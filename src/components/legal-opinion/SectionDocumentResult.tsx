"use client";

/**
 * SectionDocumentResult — a long result in a fixed order of sections (OP-3 «الدراسة القانونية»; made for
 * OP-4 too): each section is approved by the user, or left out of his copy with a reason (owner's preview:
 * «احذف القسم»), then verified and handed over. The copy and the Word file are drawn from the same
 * sections as the screen and carry the readiness. Drawn after a run and from /ai/runs/[id].
 */
import { useMemo, useState } from "react";
import { ArrowCounterClockwise, Scales, Trash, Warning } from "@phosphor-icons/react";
import AiResultActions from "@/components/AiResultActions";
import { CitedText, SourceList, type Citation } from "@/components/ai/CitedAnswer";
import ReviewStagesBar, { ApprovePartButton, VerifyStepButton } from "@/components/ai/ReviewStagesBar";
import { readinessOf, withReadinessBlocks, withReadinessText, type ReviewState } from "@/lib/ai/reviewStages";
import {
  blocksText, sectionBlocks, sectionHeading, unverifiedItems, type DocSection, type DroppedSection, type SectionItem,
} from "@/lib/ai/sectionDocument";

const REASON_MAX = 200;

export default function SectionDocumentResult({
  title, sections, dropped, toCheck, cites, doneSteps, note, filename, chargedPoints, runId, onRestart, restartLabel, isDark,
}: {
  title: string;
  sections: readonly DocSection[];
  /** What the tool itself left out, and why. */
  dropped: readonly DroppedSection[];
  /** References still to be checked: they keep the document «تحتاج استيفاء». */
  toCheck: readonly string[];
  cites: Citation[];
  doneSteps: readonly string[];
  note: string;
  filename: string;
  chargedPoints: number;
  runId: string | null;
  onRestart: () => void;
  restartLabel: string;
  isDark: boolean;
}) {
  const [approved, setApproved] = useState<ReadonlySet<string>>(new Set());
  const [removed, setRemoved] = useState<Readonly<Record<string, string>>>({});
  /** The section whose reason is being written. */
  const [removing, setRemoving] = useState<{ id: string; why: string } | null>(null);
  const [verified, setVerified] = useState(false);

  const shown = useMemo(() => sections.filter((s) => removed[s.id] === undefined), [sections, removed]);
  const review: ReviewState = {
    parts: shown.length,
    approved: shown.filter((s) => approved.has(s.id)).length,
    unverified: unverifiedItems(shown) + toCheck.length,
    verified,
  };
  const readiness = readinessOf(review);
  const leftOut: DroppedSection[] = [...dropped, ...sections.filter((s) => removed[s.id] !== undefined).map((s) => ({ title: s.title, why: `حذفه المحامي — ${removed[s.id]}` }))];
  const blocks = sectionBlocks(title, shown, leftOut);

  const toggle = (id: string) => {
    if (approved.has(id)) setVerified(false);
    setApproved((cur) => {
      const next = new Set(cur);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  };
  const remove = () => {
    const why = removing?.why.trim();
    if (!removing || !why) return;
    setRemoved({ ...removed, [removing.id]: why });
    setRemoving(null);
  };
  const restore = (id: string) => {
    const { [id]: _why, ...rest } = removed;
    void _why;
    setRemoved(rest);
    setApproved(new Set([...approved].filter((x) => x !== id)));
    setVerified(false);
  };

  const line = isDark ? "border-white/[0.06]" : "border-zinc-200/70";
  const box = `rounded-2xl border p-4 space-y-3 ${line} ${isDark ? "bg-zinc-800/30" : "bg-white"}`;
  const heading = `text-[14px] font-bold ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`;
  const strong = isDark ? "text-zinc-100" : "text-zinc-900";
  const text = `text-[13px] leading-loose ${isDark ? "text-zinc-300" : "text-zinc-700"}`;
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";
  const small = `flex items-center gap-1 rounded-xl border px-3 py-1.5 text-[11px] font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${isDark ? "border-white/[0.07] text-zinc-300" : "border-zinc-200 text-zinc-600"}`;
  const cited = (t: string, className = text) => <CitedText text={t} cites={cites} isDark={isDark} className={className} />;

  const item = (it: SectionItem, i: number) => {
    switch (it.kind) {
      case "heading": return <h4 key={i} className={`pt-2 text-[13px] font-bold ${strong}`}>{it.text}</h4>;
      case "text": return (
        <div key={i} className={text}>{it.label && <span className={`font-bold ${strong}`}>{it.label}: </span>}{cited(it.text, it.label ? "inline" : "")}</div>
      );
      case "quote": return (
        <blockquote key={i} className={`border-s-2 ps-3 ${isDark ? "border-[#C8A762]/50" : "border-[#0B3D2E]/30"}`}>
          {cited(it.text, `${text} font-semibold`)}
        </blockquote>
      );
      case "list": return (
        <div key={i} className={text}>
          {it.label && <p className={`font-bold ${strong}`}>{it.label}:</p>}
          <ul className="list-disc space-y-1 pr-5">{it.items.map((x, j) => <li key={j}>{cited(x, "")}</li>)}</ul>
        </div>
      );
      case "judicial": return (
        <div key={i} className={`flex items-start gap-1.5 text-[12px] leading-relaxed ${muted}`}>
          <Scales size={13} aria-hidden="true" className="mt-1 shrink-0" /><div className="min-w-0">{cited(it.text, "")}</div>
        </div>
      );
      case "unverified": return (
        <p key={i} className={`flex items-start gap-1.5 text-[11px] font-bold ${isDark ? "text-amber-300" : "text-amber-700"}`}>
          <Warning size={13} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0" />{it.text}
        </p>
      );
      case "table": return (
        <div key={i} className="@container">
          {/* The due diligence's six columns need a wider box; until then each row is a card. */}
          <table className={`hidden w-full border-collapse text-[12px] leading-relaxed ${it.head.length > 4 ? "@3xl:table" : "@lg:table"} ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>
            <thead><tr>{it.head.map((h) => <th key={h} scope="col" className={`border-b px-2 py-2 text-start text-[11px] font-bold ${line} ${muted}`}>{h}</th>)}</tr></thead>
            <tbody>
              {it.rows.map((r, j) => (
                <tr key={j} className={`border-b align-top last:border-0 ${line}`}>
                  {r.map((cell, k) => <td key={k} className={`px-2 py-2.5 ${k === 0 ? `font-semibold ${strong}` : ""}`}>{cited(cell, "")}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          <ul className={`space-y-2 ${it.head.length > 4 ? "@3xl:hidden" : "@lg:hidden"}`}>
            {it.rows.map((r, j) => (
              <li key={j} className={`rounded-xl border p-3 space-y-1 text-[12px] leading-relaxed ${line} ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>
                {cited(r[0], `font-semibold ${strong}`)}
                {r.slice(1).map((cell, k) => (cell === "—" ? null : <div key={k}><span className={muted}>{it.head[k + 1]}: </span>{cited(cell, "inline")}</div>))}
              </li>
            ))}
          </ul>
        </div>
      );
    }
  };

  return (
    <div className="space-y-4">
      <ReviewStagesBar done={doneSteps} state={review} isDark={isDark} />

      {sections.map((s) => {
        const why = removed[s.id];
        if (why !== undefined) return (
          <div key={s.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-dashed px-4 py-2.5 text-[12px] print:hidden ${line} ${muted}`}>
            <p>حذفت قسم «{s.title}» — {why}</p>
            <button type="button" onClick={() => restore(s.id)} className={small}><ArrowCounterClockwise size={11} aria-hidden="true" />استعادة القسم</button>
          </div>
        );
        return (
          <section key={s.id} aria-labelledby={`section-${s.id}`} className={box}>
            <h3 id={`section-${s.id}`} className={heading}>{sectionHeading(shown.indexOf(s), s.title)}</h3>
            {s.items.map(item)}
            {removing?.id === s.id ? (
              <form onSubmit={(e) => { e.preventDefault(); remove(); }} className="flex flex-wrap items-center gap-2 print:hidden">
                <input autoFocus value={removing.why} maxLength={REASON_MAX} onChange={(e) => setRemoving({ id: s.id, why: e.target.value })}
                  aria-label={`سبب حذف قسم ${s.title}`} placeholder="سبب الحذف (يُذكر في آخر النسخة)"
                  className={`min-w-0 flex-1 rounded-xl border px-3 py-1.5 text-[12px] outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${isDark ? "border-white/[0.07] bg-zinc-800/50 text-zinc-200 placeholder:text-zinc-500" : "border-zinc-200 bg-zinc-50 text-zinc-800 placeholder:text-zinc-500"}`} />
                <button type="submit" disabled={!removing.why.trim()} className={`${small} disabled:opacity-40`}>احذف</button>
                <button type="button" onClick={() => setRemoving(null)} className={small}>تراجع</button>
              </form>
            ) : (
              <div className="flex flex-wrap items-center justify-end gap-2">
                {s.removable && (
                  <button type="button" onClick={() => setRemoving({ id: s.id, why: "" })} className={`${small} print:hidden`}>
                    <Trash size={11} aria-hidden="true" />احذف القسم
                  </button>
                )}
                <ApprovePartButton approved={approved.has(s.id)} onToggle={() => toggle(s.id)} isDark={isDark} />
              </div>
            )}
          </section>
        );
      })}

      {dropped.length > 0 && (
        <div className={`text-[12px] leading-relaxed ${muted}`}>
          <p className="font-bold">أقسام لم تُكتب:</p>
          <ul className="list-disc pr-5">{dropped.map((d) => <li key={d.title}>{d.title}: {d.why}</li>)}</ul>
        </div>
      )}

      {cites.length > 0 && (
        <div className="space-y-2">
          <h3 className={`text-[12px] font-bold ${muted}`}>المصادر</h3>
          <SourceList cites={cites} isDark={isDark} />
        </div>
      )}

      <VerifyStepButton state={review} onVerify={() => setVerified(true)} isDark={isDark} />
      <p className={`text-[11px] leading-relaxed ${muted}`}>{note}{chargedPoints > 0 && ` · خُصمت ${chargedPoints.toLocaleString("ar-SA")} نقطة`}</p>
      <button type="button" onClick={onRestart} className={`${small} print:hidden`}><ArrowCounterClockwise size={11} aria-hidden="true" />{restartLabel}</button>
      <AiResultActions
        text={withReadinessText(blocksText(blocks), readiness)}
        filename={filename}
        title={title}
        showCollector
        collectorSource="legal-opinion"
        runId={runId}
        className="justify-start"
        letterhead={{ title, blocks: withReadinessBlocks(blocks, readiness) }}
      />
    </div>
  );
}
