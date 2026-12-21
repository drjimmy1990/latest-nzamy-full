"use client";

/**
 * ResearchResult — «البحث القانوني» (OP-2; owner Q10-RS and his v10 preview): the answer, the table of
 * references with the three layers, the gaps, then readiness and hand-over; each part is approved by
 * the user, and the copy and the Word file carry the state. Drawn after a run and from /ai/runs/[id].
 *
 * What each reference IS (its layer, its status, whether its words are the library's) comes from
 * researchView, never from the model. The table is the list of sources: a number in the text is its row.
 */
import { useMemo, useState, type ReactNode } from "react";
import { ArrowCounterClockwise, ArrowSquareOut, BookOpen, CheckCircle, Warning } from "@phosphor-icons/react";
import AiResultActions from "@/components/AiResultActions";
import { CitationStatusPill, CitedText, type Citation } from "@/components/ai/CitedAnswer";
import ReviewStagesBar, { ApprovePartButton, VerifyStepButton } from "@/components/ai/ReviewStagesBar";
import { readinessOf, withReadinessBlocks, withReadinessText, type ReviewState } from "@/lib/ai/reviewStages";
import {
  NOT_VERIFIED_AR, RESEARCH_DISCLAIMER_AR, RESEARCH_TABLE_HEAD, researchBlocks, researchHandoff, researchText, researchView,
  type ResearchOutput, type ResearchRow,
} from "@/lib/ai/legalResearch";

const PARTS = 4;
/** The steps that produced the result, already behind the user. */
const DONE_STEPS = ["المعطيات", "البحث في المكتبة"] as const;

/** «مُتحقَّق», or why the reference still needs a check: an icon and words, never the colour alone. */
function RowState({ row, isDark }: { row: ResearchRow; isDark: boolean }) {
  return row.confirmed ? (
    <span className={`inline-flex items-start gap-1 text-[11px] font-bold ${isDark ? "text-emerald-300" : "text-emerald-700"}`}>
      <CheckCircle size={13} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0" />مُتحقَّق
    </span>
  ) : (
    <span className={`inline-flex items-start gap-1 text-[11px] font-bold ${isDark ? "text-amber-300" : "text-amber-700"}`}>
      <Warning size={13} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0" />{row.check}
    </span>
  );
}

export default function ResearchResult({ research, cites, chargedPoints, runId, onRestart, restartLabel, onStudy, isDark }: {
  research: ResearchOutput;
  cites: Citation[];
  chargedPoints: number;
  runId: string | null;
  onRestart: () => void;
  restartLabel: string;
  /** OP-3: a study of the same subject, where the account may run one. */
  onStudy?: () => void;
  isDark: boolean;
}) {
  const view = useMemo(() => researchView(research, cites), [research, cites]);
  // The chips number the citations in the order they are given: the table's.
  const ordered = useMemo(() => view.rows.flatMap((r) => cites.find((c) => c.sid === r.sid) ?? []), [view, cites]);
  const [approved, setApproved] = useState<ReadonlySet<number>>(new Set());
  const [verified, setVerified] = useState(false);
  const review: ReviewState = { parts: PARTS, approved: approved.size, unverified: view.unverified, verified };
  const readiness = readinessOf(review);

  const toggle = (i: number) => {
    const next = new Set(approved);
    if (next.has(i)) {
      next.delete(i);
      setVerified(false);
    } else next.add(i);
    setApproved(next);
  };

  const box = `rounded-2xl border p-4 space-y-3 ${isDark ? "border-white/[0.06] bg-zinc-800/30" : "border-zinc-200/70 bg-white"}`;
  const heading = `text-[14px] font-bold ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`;
  const sub = `text-[12px] font-bold ${isDark ? "text-zinc-200" : "text-zinc-800"}`;
  const text = `text-[13px] leading-loose ${isDark ? "text-zinc-300" : "text-zinc-700"}`;
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";
  const warn = `text-[11px] font-bold ${isDark ? "text-amber-300" : "text-amber-700"}`;
  const badge = `rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${isDark ? "border-white/10 text-zinc-300" : "border-zinc-200 text-zinc-700"}`;
  const cited = (t: string, className = text) => <CitedText text={t} cites={ordered} isDark={isDark} className={className} />;

  const part = (i: number, title: string, children: ReactNode) => (
    <section aria-labelledby={`research-part-${i}`} className={box}>
      <h3 id={`research-part-${i}`} className={heading}>{title}</h3>
      {children}
      <div className="flex justify-end">
        <ApprovePartButton approved={approved.has(i)} onToggle={() => toggle(i)} isDark={isDark} />
      </div>
    </section>
  );
  const layer = (title: string, body: string, unsupported = false) =>
    body ? (
      <div className="space-y-1">
        <h4 className={sub}>{title}</h4>
        {cited(body)}
        {unsupported && <p className={warn}>{NOT_VERIFIED_AR} — لا مصدر من المكتبة لهذه الفقرة.</p>}
      </div>
    ) : null;
  const bullets = (items: string[]) => (
    <ul className={`list-disc space-y-1 pr-5 ${text}`}>{items.map((x, i) => <li key={i}>{cited(x, "")}</li>)}</ul>
  );
  const quoteOf = (r: ResearchRow) => (
    <>
      <span className={`font-bold ${muted}`}>{r.textKind === "نص" ? "نصّه: " : "مضمونه: "}</span>
      {r.textKind === "نص" ? <q className="before:content-['«'] after:content-['»']">{r.text}</q> : r.text}
    </>
  );
  const title = (r: ResearchRow) => (
    <a href={r.url} target="_blank" rel="noopener noreferrer" className={`font-bold underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${isDark ? "text-zinc-100" : "text-zinc-900"}`}>
      {r.title}<ArrowSquareOut size={11} aria-hidden="true" className="mr-1 inline" /><span className="sr-only"> (يفتح في المكتبة)</span>
    </a>
  );
  const status = (r: ResearchRow) => {
    const known = ordered.find((c) => c.sid === r.sid)?.status;
    return r.status === "—" || !known || known === "unknown" ? r.status : <CitationStatusPill status={known} isDark={isDark} />;
  };
  const line = isDark ? "border-white/[0.06]" : "border-zinc-200/70";
  const again = `flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-[11px] font-bold ${isDark ? "border-white/[0.07] bg-zinc-800 text-zinc-300" : "border-zinc-200 bg-zinc-50 text-zinc-600"}`;

  return (
    <div className="space-y-4">
      <ReviewStagesBar done={DONE_STEPS} state={review} isDark={isDark} />
      <dl className={`text-[12px] leading-relaxed space-y-1 ${muted}`}>
        <div><dt className="inline font-bold">موضوع البحث: </dt><dd className="inline">{view.question}</dd></div>
        {view.position && <div><dt className="inline font-bold">الموقف: </dt><dd className="inline">{view.position}</dd></div>}
      </dl>

      {part(0, "الجواب", (
        <>
          <div className="flex flex-wrap gap-1.5">
            <span className={badge}>درجة الجزم: {view.certainty}</span>
            {view.support && <span className={badge}>{view.support}</span>}
          </div>
          {cited(view.answer, `text-[14px] font-semibold leading-loose ${isDark ? "text-zinc-100" : "text-zinc-900"}`)}
          {view.answerUnsupported && <p className={warn}>{NOT_VERIFIED_AR} — الجواب لا يذكر مصدره؛ ارجع إلى الجدول قبل اعتماده.</p>}
        </>
      ))}

      {part(1, "جدول المراجع", (
        <div className="@container space-y-4">
          <div className="hidden @2xl:block">
            <table className={`w-full border-collapse text-[12px] leading-relaxed ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>
              <thead>
                <tr>{RESEARCH_TABLE_HEAD.map((h) => <th key={h} scope="col" className={`border-b px-2 py-2 text-start text-[11px] font-bold ${line} ${muted}`}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {view.rows.map((r) => (
                  <tr key={r.sid} className={`border-b align-top last:border-0 ${line}`}>
                    <td className="px-2 py-2.5">{cited(`[${r.sid}]`, "")}</td>
                    <td className="px-2 py-2.5 min-w-28">{title(r)}</td>
                    <td className="px-2 py-2.5">{r.kindLabel}</td>
                    <td className="px-2 py-2.5">{r.layer}</td>
                    <td className="px-2 py-2.5">{status(r)}</td>
                    <td className="px-2 py-2.5 w-[34%]">{quoteOf(r)}</td>
                    <td className="px-2 py-2.5">{r.match}</td>
                    <td className="px-2 py-2.5"><RowState row={r} isDark={isDark} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ol className="space-y-2 @2xl:hidden">
            {view.rows.map((r) => (
              <li key={r.sid} className={`rounded-xl border p-3 space-y-1.5 text-[12px] leading-relaxed ${line} ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>
                <div className="flex items-start gap-1.5">{cited(`[${r.sid}]`, "shrink-0")}<div className="min-w-0 flex-1">{title(r)}</div>{status(r) !== "—" && status(r)}</div>
                <p className={`text-[11px] ${muted}`}>{r.kindLabel} · {r.layer} · مطابقته للمسألة: {r.match}</p>
                <p>{quoteOf(r)}</p>
                <RowState row={r} isDark={isDark} />
              </li>
            ))}
          </ol>
          {layer("ما يقوله النص", view.textLayer, view.textUnsupported)}
          {layer("كيف طبّقه القضاء", view.applied)}
          {layer("الجهة والمواعيد والشروط", view.procedure)}
          {layer("التحليل (رأي بحثي)", view.analysis)}
        </div>
      ))}

      {part(2, "الفجوات", (
        <>
          {bullets(view.gaps)}
          {view.against.length > 0 && <><h4 className={sub}>ما يعارض</h4>{bullets(view.against)}</>}
          <p className={`text-[12px] leading-relaxed ${muted}`}>{view.searchedLine}</p>
        </>
      ))}

      {part(3, "حالة الجاهزية والتسليم", (
        <>
          {bullets(researchHandoff(view))}
          <p className={`text-[12px] font-bold ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>{RESEARCH_DISCLAIMER_AR}</p>
        </>
      ))}

      <VerifyStepButton state={review} onVerify={() => setVerified(true)} isDark={isDark} />
      <p className={`text-[11px] leading-relaxed ${muted}`}>
        بحث آلي من نصوص المكتبة وحدها، لم يراجعه محامٍ.{chargedPoints > 0 && ` · خُصمت ${chargedPoints.toLocaleString("ar-SA")} نقطة`}
      </p>
      <div className="flex flex-wrap gap-2 print:hidden">
        <button type="button" onClick={onRestart} className={again}>
          <ArrowCounterClockwise size={11} aria-hidden="true" />{restartLabel}
        </button>
        {onStudy && <button type="button" onClick={onStudy} className={again}><BookOpen size={11} aria-hidden="true" />ابدأ دراسة قانونية في هذا الموضوع</button>}
      </div>
      <AiResultActions
        text={withReadinessText(researchText(view), readiness)}
        filename="legal-research"
        title="بحث قانوني"
        showCollector
        collectorSource="legal-opinion"
        runId={runId}
        className="justify-start"
        letterhead={{ title: "بحث قانوني", blocks: withReadinessBlocks(researchBlocks(view), readiness) }}
      />
    </div>
  );
}
