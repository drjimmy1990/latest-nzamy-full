"use client";

/** DueDiligenceResult — «العناية الواجبة» (OP-4): the stored gate memo as its sections, after a run and on /ai/runs/[id]. */
import { useMemo } from "react";
import type { Citation } from "@/components/ai/CitedAnswer";
import { asCitationVerdicts } from "@/components/ai/CitationCheckList";
import SectionDocumentResult from "@/components/legal-opinion/SectionDocumentResult";
import { dueDiligenceDocument, type DueDiligenceOutput } from "@/lib/ai/dueDiligence";

const DONE_STEPS = ["النطاق", "المستندات", "المذكرة"] as const;

export default function DueDiligenceResult({ memo, checks, cites, ...rest }: {
  memo: DueDiligenceOutput;
  /** The library's verdicts on the articles it names (the run's `citation_check`). */
  checks: unknown;
  cites: Citation[];
  chargedPoints: number;
  runId: string | null;
  onRestart: () => void;
  restartLabel: string;
  isDark: boolean;
}) {
  const doc = useMemo(() => dueDiligenceDocument(memo, cites, asCitationVerdicts(checks)), [memo, cites, checks]);
  return (
    <SectionDocumentResult {...rest} {...doc} cites={cites} doneSteps={DONE_STEPS} filename="due-diligence"
      note="مذكرة فحص آلية من مستنداتك، لم يراجعها محامٍ؛ راجع كل اكتشاف على مستنده، والنص الرسمي لكل مصدر قبل الاعتماد عليها." />
  );
}
