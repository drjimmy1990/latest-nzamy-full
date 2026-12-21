/**
 * L12 الرأي الفصل (plan §5 wave 5): what the page sends to the two automatic
 * tools and how it reads their results back. The run validates both ends
 * again (tools.ts legalConsultInput / legalLetterInput and their outputs);
 * these only shape them. Pure, so node --test reads them.
 */
import type { CitationVerdict } from "@/components/ai/CitationCheckList";
import { citedSourceIds, stripCitationMarkers } from "../../../../lib/ai/citationMarkers.ts";
import { documentParagraphs } from "../../../../lib/docx/exportPolicy.ts";
import type { DocBlock } from "../../../../lib/docx/ooxml.ts";

export type AiOpinionKind = "consult" | "letter" | "research" | "study";

// l13: the literal ids (not just string), so a tool-typed prop accepts them.
export const AI_OPINION_TOOL: Record<AiOpinionKind, "legal-opinion-consult" | "legal-opinion-letter" | "legal-research" | "legal-study"> = {
  consult: "legal-opinion-consult",
  letter: "legal-opinion-letter",
  research: "legal-research",
  study: "legal-study",
};

export interface ConsultAnswer {
  summary: string;
  sections: Array<{ heading: string; body: string }>;
}

export interface LetterDraft {
  title: string;
  body: string;
  citation_check: CitationVerdict[];
}

/**
 * SIM-3 / OP-5: the consultation's legal sections that cite no library source ([S#]):
 * each shows «غير متحقق منه» (owner's preview) and keeps the result «تحتاج استيفاء».
 * The recommendation and «ما يحتاج إلى تحقق أو مستند» are advice, not law: never marked.
 */
const PRACTICAL_HEADING = /توصي|يحتاج|مستند/;
export function consultSectionsWithoutSource(a: ConsultAnswer): number[] {
  return a.sections.flatMap((s, i) => (citedSourceIds(s.body).length === 0 && !PRACTICAL_HEADING.test(s.heading) ? [i] : []));
}

/** The consultation's input: the question, and the area's Arabic label when one was picked. */
export function consultRunInput(areaLabel: string | undefined, description: string): Record<string, unknown> {
  return { area: areaLabel && areaLabel.trim() ? areaLabel.trim() : null, question: description.trim() };
}

export interface LetterFields {
  typeLabel: string;
  senderRole: "individual" | "company";
  senderName: string;
  recipientType: "individual" | "company" | "government";
  recipientName: string;
  govEntity: string;
  subject: string;
  legalRef: string;
  deadlineDays: string | null;
  annexes: string[];
}

/** The letter's input, from LetterWorkflow's fields: blanks sent as null, the deadline only when asked for. */
export function letterRunInput(f: LetterFields): Record<string, unknown> {
  const days = f.deadlineDays === null ? null : Number(f.deadlineDays);
  return {
    type: f.typeLabel.trim(),
    sender_role: f.senderRole,
    sender_name: f.senderName.trim(),
    recipient_type: f.recipientType,
    recipient_name: f.recipientName.trim(),
    gov_entity: f.recipientType === "government" && f.govEntity.trim() ? f.govEntity.trim() : null,
    subject: f.subject.trim(),
    legal_ref: f.legalRef.trim() || null,
    deadline_days: days !== null && Number.isFinite(days) ? days : null,
    annexes: f.annexes.map((a) => a.trim()).filter(Boolean),
  };
}

const isSection = (s: unknown): s is { heading: string; body: string } =>
  !!s && typeof (s as { heading?: unknown }).heading === "string" && typeof (s as { body?: unknown }).body === "string";

export function asConsultAnswer(output: Record<string, unknown> | null): ConsultAnswer | null {
  if (!output || typeof output.summary !== "string" || !Array.isArray(output.sections)) return null;
  const sections = output.sections.filter(isSection);
  return sections.length > 0 ? { summary: output.summary, sections } : null;
}

export function asLetterDraft(output: Record<string, unknown> | null): LetterDraft | null {
  if (!output || typeof output.title !== "string" || typeof output.body !== "string" || !output.body.trim()) return null;
  return {
    title: output.title,
    body: output.body,
    citation_check: Array.isArray(output.citation_check) ? (output.citation_check as CitationVerdict[]) : [],
  };
}

/** The consultation as one text, markers kept (the page strips them for copying). */
export function consultAnswerText(a: ConsultAnswer): string {
  return [a.summary, ...a.sections.map((s) => `${s.heading}\n${s.body}`)].join("\n\n");
}

/** The consultation for the letterhead export (q345): no source markers. */
export function consultAnswerBlocks(a: ConsultAnswer): DocBlock[] {
  const blocks: DocBlock[] = [{ kind: "title", text: "استشارة قانونية" }, ...documentParagraphs(a.summary)];
  for (const s of a.sections) {
    blocks.push({ kind: "heading", text: stripCitationMarkers(s.heading).trim() }, ...documentParagraphs(s.body));
  }
  return blocks;
}

/** The letter for the letterhead export (q345). Its blanks [....] stay: they are not markers. */
export function letterDraftBlocks(l: LetterDraft): DocBlock[] {
  return [{ kind: "title", text: stripCitationMarkers(l.title).trim() }, ...documentParagraphs(l.body)];
}

/**
 * The run's refusal in this page's words. The library gate's own message
 * names «المساعد الذكي للمكتبة», which is not this page; every line ends on
 * the team order, so a refusal is never a dead end.
 */
export function aiOpinionErrorText(code: string | null, error: string | null, kind: AiOpinionKind = "consult"): string {
  const research = kind === "research";
  const team = `يمكنك ${research ? "طلبه" : "طلبها"} من فريق نظامي أدناه.`;
  if (research && code === "library_tier") return `البحث الآلي يجيب من نصوص مكتبة الأنظمة، وهي متاحة لمشتركي الباقة الاحترافية أو أعلى. ${team}`;
  if (research && code === "library_closed") return `مكتبة الأنظمة مغلقة الآن، فلا يعمل البحث الآلي. ${team}`;
  if (code === "library_tier") return `الاستشارة الآلية تجيب من نصوص مكتبة الأنظمة، وهي متاحة لمشتركي الباقة الاحترافية أو أعلى. ${team}`;
  if (code === "library_closed") return `مكتبة الأنظمة مغلقة الآن، فلا تعمل الاستشارة الآلية. ${team}`;
  if (code === "tool_off") return `التوليد الآلي غير مفعّل بعد. ${team}`;
  return `${error || "تعذّر إكمال الطلب"} — ${team}`;
}
