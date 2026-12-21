"use client";

/** StudyResult — «الدراسة القانونية» (OP-3): the stored study as its sections, after a run and on /ai/runs/[id]. */
import { useMemo } from "react";
import type { Citation } from "@/components/ai/CitedAnswer";
import { asCitationVerdicts } from "@/components/ai/CitationCheckList";
import SectionDocumentResult from "@/components/legal-opinion/SectionDocumentResult";
import { studyDocument, type StudyOutput } from "@/lib/ai/legalStudy";

/** The steps that produced the result, already behind the user (owner's preview: التصنيف ← المعطيات ← الصياغة). */
const DONE_STEPS = ["التصنيف", "المعطيات", "الصياغة"] as const;

export default function StudyResult({ study, checks, cites, ...rest }: {
  study: StudyOutput;
  /** The library's verdicts on the articles it names (the run's `citation_check`). */
  checks: unknown;
  cites: Citation[];
  chargedPoints: number;
  runId: string | null;
  onRestart: () => void;
  restartLabel: string;
  isDark: boolean;
}) {
  const doc = useMemo(() => studyDocument(study, cites, asCitationVerdicts(checks)), [study, cites, checks]);
  return (
    <SectionDocumentResult {...rest} {...doc} cites={cites} doneSteps={DONE_STEPS} filename="legal-study"
      note="دراسة آلية من معطياتك ومن نصوص المكتبة، لم يراجعها محامٍ؛ راجع الوقائع على أوراقك والنص الرسمي لكل مصدر قبل الاعتماد عليها." />
  );
}
