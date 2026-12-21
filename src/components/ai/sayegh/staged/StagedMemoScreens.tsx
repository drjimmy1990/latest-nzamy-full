"use client";

import { useState } from "react";
import { Copy, FileText } from "@phosphor-icons/react";
import AiResultActions from "@/components/AiResultActions";
import { asCitations, CitedText, stripCitationMarkers, type Citation } from "@/components/ai/CitedAnswer";
import SayeghV2RunView from "@/components/ai/sayegh/SayeghV2RunView";
import { sayeghV2Memo } from "@/components/ai/sayegh/sayeghV2View";
import { InternalReport, stagedUi } from "@/components/ai/sayegh/staged/StagedParts";
import { noteOf, reportBlocks, type StagedMemoView } from "@/components/ai/sayegh/staged/stagedView";

/** The memo itself: the first draft, the refined one, and what is handed over at the end. */

function MemoText({ output, cites, isDark }: { output: Record<string, unknown>; cites: Citation[]; isDark: boolean }) {
  const ui = stagedUi(isDark);
  const memo = sayeghV2Memo(output);
  const lines = (t: string) => t.split(/\n+/).filter((p) => p.trim()).map((p, i) => <CitedText key={i} text={p} cites={cites} isDark={isDark} className={`block ${ui.body}`} />);
  return (
    <article className={`${ui.card} space-y-4`}>
      {memo.title && <h2 className={`text-center text-[16px] font-black ${isDark ? "text-white" : "text-[#0B3D2E]"}`}>{memo.title}</h2>}
      {lines(memo.preamble)}
      {memo.sections.map((s, i) => (
        <section key={i} className="space-y-1.5">
          {s.heading && <h3 className={ui.heading}>{s.heading}</h3>}
          {lines(s.body)}
        </section>
      ))}
      {memo.requests.length > 0 && (
        <section className="space-y-1.5">
          <h3 className={ui.heading}>الطلبات</h3>
          <ol className={`list-decimal space-y-1 pr-5 ${ui.body}`}>{memo.requests.map((r, i) => <li key={i}><CitedText text={r} cites={cites} isDark={isDark} /></li>)}</ol>
        </section>
      )}
    </article>
  );
}

export function MemoScreen({ memo, stage, isDark }: { memo: StagedMemoView; stage: "write" | "refine"; isDark: boolean }) {
  const ui = stagedUi(isDark);
  const run = memo.stages[stage]!;
  const changes = (noteOf(memo, "refine").changes ?? []) as Array<{ where?: string; what?: string }>;
  return (
    <div className="space-y-4">
      {stage === "refine" && (
        <InternalReport title="ما تغيّر في التنقيح" isDark={isDark}>
          {changes.length === 0 ? <p className={ui.body}>لم يسجّل التنقيح تعديلات.</p> : (
            <ol className={`list-decimal space-y-1 pr-5 ${ui.body}`}>{changes.map((c, i) => <li key={i}>{c.where && <span className="font-bold">{c.where}: </span>}{c.what}</li>)}</ol>
          )}
        </InternalReport>
      )}
      <MemoText output={run.output} cites={asCitations(run.citations)} isDark={isDark} />
      <p className={ui.muted}>ما بين القوسين [....] بيان ناقص تعبّئه في خطوة التسليم.</p>
    </div>
  );
}

export function DeliveryScreen({ memo, onNajiz, isDark }: { memo: StagedMemoView; onNajiz: () => void; isDark: boolean }) {
  const ui = stagedUi(isDark);
  const run = memo.stages.refine!;
  const cites = asCitations(run.citations);
  const { najiz } = sayeghV2Memo(memo.stages.najiz?.output);
  const report = reportBlocks(memo);
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);
  const copy = (text: string) => void navigator.clipboard.writeText(stripCitationMarkers(text)).then(() => setCopied("yes"), () => setCopied("no"));
  return (
    <div className="space-y-4">
      <SayeghV2RunView runId={run.runId} output={{ ...run.output, lawyer_notes: undefined }} cites={cites} isDark={isDark} />

      <section className={`${ui.card} space-y-3`} aria-labelledby="staged-najiz">
        <h2 id="staged-najiz" className={ui.title}>نسخة ناجز</h2>
        <p className={ui.muted}>نص مختصر يتسع له حقل ناجز. يُكتب من المذكرة كما حفظت فراغاتها، فعبّئها واحفظها أولاً.</p>
        {najiz && (
          <>
            <CitedText text={najiz.text} cites={cites} isDark={isDark} className={`block whitespace-pre-wrap ${ui.inner} ${ui.body}`} />
            {najiz.overLimit && <p className={ui.warn}>هذه النسخة أطول من حدّ ناجز — اختصرها قبل لصقها.</p>}
          </>
        )}
        <div className="flex flex-wrap gap-2">
          {najiz && <button type="button" className={ui.button} onClick={() => copy(najiz.text)}><Copy size={14} aria-hidden="true" /> {copied === "yes" ? "نُسخت" : "انسخها"}</button>}
          <button type="button" className={ui.button} disabled={memo.left.najiz <= 0} onClick={onNajiz}><FileText size={14} aria-hidden="true" /> {najiz ? "اكتبها من جديد" : "جهّز نسخة ناجز"}</button>
        </div>
        {copied === "no" && <p role="alert" className={ui.error}>تعذّر النسخ — انسخ النص يدوياً.</p>}
        {memo.left.najiz <= 0 && <p className={ui.muted}>كُتبت هذه النسخة أربع مرات، وهو الحد لكل مذكرة.</p>}
      </section>

      {report.length > 0 && (
        <InternalReport title="تقرير المحامي" isDark={isDark}>
          {report.map((b) => (
            <section key={b.heading} className="space-y-1">
              <h3 className={ui.heading}>{b.heading}</h3>
              <ul className={`list-disc space-y-1 pr-5 ${ui.body}`}>{b.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
            </section>
          ))}
          <AiResultActions
            text={["تقرير داخلي للمحامي — ليس جزءًا من المذكرة", ...report.map((b) => [b.heading, ...b.lines.map((l) => `- ${l}`)].join("\n"))].join("\n\n")}
            filename="nzamy-memo-report"
            title="تقرير المحامي"
            showCollector={false}
            showSaveToCase={false}
          />
        </InternalReport>
      )}
    </div>
  );
}
