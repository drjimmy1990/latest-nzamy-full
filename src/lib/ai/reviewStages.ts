/**
 * reviewStages.ts — the review a finished AI result goes through before it is
 * handed over (SIM-3 / OP-5; owner v10 previews: «اعتمد وتابع» on each part, a
 * verify step, and a readiness state written into the export — «حالة الجاهزية:
 * مسودة تحتاج استيفاء»).
 *
 * These are the user's own review of ONE finished result, in the browser: the
 * server does not pause between them and no lawyer from Nezamy sees the result.
 * Real per-stage runs with a server pause come with R2 / SIM-5 (SQL + n8n).
 * Pure: node --test reads it.
 */
import type { DocBlock } from "../docx/ooxml.ts";

export type ReviewStep = "review" | "verify" | "deliver";
export type Readiness = "unreviewed" | "needs_check" | "ready";

export const REVIEW_STEP_AR: Record<ReviewStep, string> = {
  review: "المراجعة",
  verify: "التحقق",
  deliver: "التسليم",
};

export const READINESS_AR: Record<Readiness, string> = {
  unreviewed: "مسودة لم تكتمل مراجعتها",
  needs_check: "مسودة تحتاج استيفاء",
  ready: "اعتمدتَ أجزاءها كلها — جاهزة للتسليم",
};

/** Said wherever the review shows: what it is, and what it is not. */
export const REVIEW_HONESTY_AR =
  "هذه مراجعتك أنت لنتيجة واحدة اكتملت: لا يتوقف الخادم بين المراحل، ولا يراجعها محامٍ من فريق نظامي.";

/** A library verdict that leaves the cited article unconfirmed (CitationCheckList's statuses). */
const UNCONFIRMED = new Set(["not_found", "repealed", "pending", "unchecked"]);

export function unverifiedCount(verdicts: readonly unknown[]): number {
  return verdicts.filter((v) => !!v && typeof v === "object" && UNCONFIRMED.has(String((v as { status?: unknown }).status))).length;
}

export interface ReviewState {
  /** How many parts the result has (the simulator's axes and plea script, the consultation's sections, the letter). */
  parts: number;
  /** How many of them the user approved. */
  approved: number;
  /** Parts or cited articles the library could not confirm. */
  unverified: number;
  /** The user went through the verify step. */
  verified: boolean;
}

export function currentReviewStep(s: ReviewState): ReviewStep {
  if (s.approved < s.parts) return "review";
  if (!s.verified) return "verify";
  return "deliver";
}

export function readinessOf(s: ReviewState): Readiness {
  if (s.approved < s.parts || !s.verified) return "unreviewed";
  return s.unverified > 0 ? "needs_check" : "ready";
}

/** The line the export carries, above the disclaimer. */
export function readinessLine(r: Readiness): string {
  return `حالة الجاهزية: ${READINESS_AR[r]}`;
}

/** The export's blocks with the readiness line last (after the tool's own disclaimer). */
export function withReadinessBlocks(blocks: readonly DocBlock[], r: Readiness): DocBlock[] {
  return [...blocks, { kind: "para", text: readinessLine(r) }];
}

/** The copied text with the readiness line last; an empty text stays empty. */
export function withReadinessText(text: string, r: Readiness): string {
  return text ? `${text}\n\n${readinessLine(r)}` : text;
}
