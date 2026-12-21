/**
 * opinionClassification.ts — «الرأي الفصل» classifies a study before anything
 * else (owner 20 Dec 2026; his preview legal-opinion.html and the study prompt
 * «تصنيف القضية»): the case type, the procedural stage and the client's
 * position. The position decides what the study focuses on.
 *
 * Pure: no I/O. The lists are the owner's, spelled as his preview spells them.
 * The values are stored as these Arabic labels (settings.classification), so
 * the team reads them as written; the server rebuilds the focus line from the
 * position and never takes it from the caller.
 */

export const OPINION_CASE_TYPES = ["مدني", "تجاري", "عمالي", "جزائي", "إداري", "أحوال شخصية", "لجان شبه قضائية", "استشاري بحت"] as const;
export const OPINION_CASE_STAGES = ["ما قبل الدعوى", "ابتدائي", "استئناف", "نقض/تدقيق", "تنفيذ", "استشاري بحت"] as const;
export const OPINION_CLIENT_POSITIONS = ["مدعٍ محتمل", "مدعى عليه", "طاعن", "محكوم له", "مستشير"] as const;

export type OpinionCaseType = (typeof OPINION_CASE_TYPES)[number];
export type OpinionCaseStage = (typeof OPINION_CASE_STAGES)[number];
export type OpinionClientPosition = (typeof OPINION_CLIENT_POSITIONS)[number];

export const OPINION_POSITION_FOCUS: Record<OpinionClientPosition, string> = {
  "مدعٍ محتمل": "فرص النجاح، الأدلة المطلوبة، التكلفة والوقت، البدائل غير القضائية",
  "مدعى عليه": "نقاط ضعف دعوى الخصم، الدفوع الشكلية والموضوعية، احتمال الادعاء المقابل",
  "طاعن": "عيوب الحكم وأسباب الطعن وفرص نجاحه",
  "محكوم له": "مخاطر طعن الخصم",
  "مستشير": "التحليل الموضوعي والخيارات ومقارنة المخاطر والعوائد",
};

export interface OpinionClassification {
  caseType: OpinionCaseType;
  stage: OpinionCaseStage;
  position: OpinionClientPosition;
  focus: string;
}

/** What the form holds while it is being filled: each answer, or "" until chosen. */
export interface OpinionClassificationDraft {
  caseType: string;
  stage: string;
  position: string;
}

export const EMPTY_OPINION_CLASSIFICATION: OpinionClassificationDraft = { caseType: "", stage: "", position: "" };

const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === "string" && (list as readonly string[]).includes(v);

/** All three answers from the lists, with the position's focus line; null otherwise. */
export function asOpinionClassification(v: unknown): OpinionClassification | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const { caseType, stage, position } = v as Record<string, unknown>;
  if (!oneOf(OPINION_CASE_TYPES, caseType) || !oneOf(OPINION_CASE_STAGES, stage) || !oneOf(OPINION_CLIENT_POSITIONS, position)) return null;
  return { caseType, stage, position, focus: OPINION_POSITION_FOCUS[position] };
}

/** The recap rows, in the card's order. */
export function classificationRows(c: OpinionClassification): { label: string; value: string }[] {
  return [
    { label: "نوع القضية", value: c.caseType },
    { label: "المرحلة الإجرائية", value: c.stage },
    { label: "موقف العميل", value: c.position },
    { label: "محور التركيز", value: c.focus },
  ];
}
