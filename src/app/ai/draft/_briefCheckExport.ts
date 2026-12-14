/**
 * W-11 (owner package 12-10): the brief-check gaps report («فحص المذكرة») as one
 * text — what the result bar copies, downloads as .txt and writes to Word and
 * print, on the lawyer's letterhead or plain (AiResultActions → the shared
 * LetterheadToggleExport). In the words the screen already shows
 * (_BriefCheckReport.tsx, CitationCheckList.tsx); _briefCheckExport.test.ts
 * holds the two together. The points charged stay on the screen, off the paper.
 *
 * Pure: its one runtime import is _briefReviewView.ts (pure and import-free,
 * the screen's heading), so `node --test` runs it.
 */
import type { BriefCheckReport } from "./_BriefCheckReport";
import type { CitationVerdict } from "../../../components/ai/CitationCheckList";
import { briefFindingsHeadingAr } from "./_briefReviewView.ts";

/** The screen's own name for the gaps report (BRIEF_REVIEW_SCOPES gaps_report `short`). */
export const BRIEF_CHECK_EXPORT_TITLE = "تقرير بثغرات المذكرة";

/** The severity badges of the report (SEVERITY / UNRATED in _BriefCheckReport.tsx). */
export const BRIEF_SEVERITY_AR = {
  high: "خطيرة",
  medium: "متوسطة",
  low: "بسيطة",
  unrated: "بلا تصنيف",
} as const;

/** The line under the report on the screen, without the points charged. */
export const BRIEF_CHECK_DISCLAIMER_AR =
  "تقرير آلي مبدئي؛ القرار للمحامي. حالة كل مادة من مكتبة نظامي لا من الذكاء الاصطناعي.";

/** The library's verdict on a cited article, as CitationCheckList prints it. */
export function citationVerdictAr(c: Pick<CitationVerdict, "status"> & { missing?: CitationVerdict["missing"] }): string {
  switch (c.status) {
    case "ok": return "سارية";
    case "amended": return "معدّلة — راجع نصها الحالي";
    case "repealed": return "ملغاة";
    case "not_found": return c.missing === "law" ? "لم يُعثر على النظام في المكتبة" : "لا توجد مادة بهذا الرقم في النظام";
    default: return "لم يُتحقق منها";
  }
}

const ORDER = { high: 0, medium: 1, low: 2 } as const;

export function briefCheckReportText(report: BriefCheckReport): string {
  const findings = [...report.findings].sort(
    (a, b) => (a.severity ? ORDER[a.severity] : 3) - (b.severity ? ORDER[b.severity] : 3),
  );
  const parts = [`الخلاصة\n${report.summary}`];
  // The screen's heading (owner package v3, memo review; fix pass H4): «أهم ما يحتاج معالجتك (n)».
  const head = briefFindingsHeadingAr(findings.length);
  if (findings.length === 0) parts.push(`${head}\nلم تُرصد ثغرات.`);
  else {
    parts.push(head);
    for (const f of findings) {
      const lines = [`${f.severity ? BRIEF_SEVERITY_AR[f.severity] : BRIEF_SEVERITY_AR.unrated} — ${f.location}`, f.issue];
      if (f.fix) lines.push(`التصحيح: ${f.fix}`);
      parts.push(lines.join("\n"));
    }
  }
  const citations = "المواد المستشهد بها — تحقّقت منها المنصة في مكتبة الأنظمة";
  parts.push(
    report.citation_check.length === 0
      ? `${citations}\nلم يستخرج التحقق قائمة بمواد نظامية مستشهد بها من هذه المذكرة؛ إن كانت تذكر مواد فراجعها في مكتبة الأنظمة.`
      : [citations, ...report.citation_check.map((c) => `- ${c.cited}: ${citationVerdictAr(c)}`)].join("\n"),
  );
  parts.push(BRIEF_CHECK_DISCLAIMER_AR);
  return parts.join("\n\n");
}
