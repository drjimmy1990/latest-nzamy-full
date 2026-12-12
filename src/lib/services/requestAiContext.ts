/**
 * requestAiContext.ts — owner v3 (09 item 3): the invitation to a Nezamy lawyer
 * carries the individual's context ONLY with his consent («أرفق ملخص سؤالي
 * وإجابته بطلبي ليطّلع عليه المحامي», unticked by default), and the owner's
 * rule «لا يرسل محتواه لطرف آخر تلقائيا» holds.
 *
 * WHERE IT LIVES: `service_requests.metadata.ai_context`, never the
 * description. A request is listed to every verified lawyer before it is
 * assigned (marketplace_open_requests: type, city and `public_summary`, which
 * an AI model writes FROM THE DESCRIPTION), so text in the description would
 * reach them. No pre-assignment surface reads metadata (the listing function
 * returns none, the card mapper drops it, the n8n push of an ai_workspace
 * request keeps three fixed keys); the market-requests route shows it only on
 * the rows assigned to the reader. No SQL.
 *
 * WHAT IT HOLDS: his question and the practical answer the form showed him
 * (his own run, read back through «سجلّي», already stripped for him) — four
 * plain strings, markers removed again, clipped. Never the stored citations.
 *
 * Pure: relative imports only, so `node --test` runs it.
 */
import { practicalText } from "../ai/answerPresentation.ts";

export const AI_CONTEXT_KEY = "ai_context";
/** The checkbox, verbatim from the brief. */
export const AI_CONTEXT_CONSENT_AR = "أرفق ملخص سؤالي وإجابته بطلبي ليطّلع عليه المحامي";
/** The assignee's heading over it. */
export const AI_CONTEXT_HEADING_AR = "ملخص سؤال العميل وإجابته (أرفقه بموافقته)";
export const AI_CONTEXT_QUESTION_MAX = 1000;
export const AI_CONTEXT_ANSWER_MAX = 3000;

export interface RequestAiContext {
  question: string;
  answer: string;
  tool: string | null;
  run_id: string | null;
}

const RUN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOOL_ID = /^[a-z0-9-]{1,40}$/;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function clip(text: string, max: number): string {
  const t = practicalText(text).trim();
  return t.length > max ? `${t.slice(0, max).trimEnd()}…` : t;
}

/** What may be stored: the four plain fields, or null when there is no question and answer. */
export function sanitizeAiContext(raw: unknown): RequestAiContext | null {
  if (!isRecord(raw) || typeof raw.question !== "string" || typeof raw.answer !== "string") return null;
  const question = clip(raw.question, AI_CONTEXT_QUESTION_MAX);
  const answer = clip(raw.answer, AI_CONTEXT_ANSWER_MAX);
  if (!question || !answer) return null;
  return {
    question,
    answer,
    tool: typeof raw.tool === "string" && TOOL_ID.test(raw.tool) ? raw.tool : null,
    run_id: typeof raw.run_id === "string" && RUN_ID.test(raw.run_id) ? raw.run_id : null,
  };
}

/** The form's summary: null unless he ticked the box and there is a question and an answer. */
export function aiContextForRequest(
  consent: boolean,
  run: { id?: unknown; tool?: unknown; question?: unknown; answer?: unknown } | null | undefined,
): RequestAiContext | null {
  if (consent !== true || !run) return null;
  return sanitizeAiContext({ question: run.question, answer: run.answer, tool: run.tool, run_id: run.id });
}

/** The assigned lawyer's view of a stored request's metadata: the question and the answer, or null. */
export function aiContextForAssignee(metadata: unknown): { question: string; answer: string } | null {
  if (!isRecord(metadata)) return null;
  const ctx = sanitizeAiContext(metadata[AI_CONTEXT_KEY]);
  return ctx ? { question: ctx.question, answer: ctx.answer } : null;
}
