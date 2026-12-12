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
export const AI_CONTEXT_HEADING_AR = "ملخص سؤال العميل وإجابته (أُرفق بموافقة العميل)";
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

// ── G1 (fix pass): the summary is his and the assigned lawyer's, not his company's ──
//
// A company can invite an individual as a member. A request he files in the
// company's name carries `business_id`, and «business members read business
// service requests» then hands the whole row — metadata included — to the
// company's owner and legal staff. So: (1) the summary is stored only on a
// request filed as himself (no firm_id, no business_id); (2) both
// service-requests GETs drop it for anyone but the requester, the assignee and
// platform staff, whatever RLS let through.

/** The form's note where the box would be, when he files in the company's name. */
export const AI_CONTEXT_PERSONAL_ONLY_AR = "يُرفق ملخص سؤالك وإجابته بالطلبات الشخصية فقط، وهذا الطلب يُقدَّم باسم الشركة.";

/** True only for a request filed as himself: no office and no company on it. */
export function aiContextAllowedForScope(scope: { firmId?: string | null; businessId?: string | null }): boolean {
  return !scope.firmId && !scope.businessId;
}

/** True when a stored metadata carries a summary at all. */
export function carriesAiContext(metadata: unknown): boolean {
  return isRecord(metadata) && AI_CONTEXT_KEY in metadata;
}

export interface AiContextViewer {
  viewerId: string;
  requesterId: unknown;
  assignedTo: unknown;
  /** Platform staff, as the route already resolves it (admin + two-step + platform staff). */
  isStaff: boolean;
}

/** The metadata a GET may return to this viewer: the summary only for the requester, the assignee or staff. */
export function stripAiContextFor<T>(metadata: T, viewer: AiContextViewer): T {
  if (!carriesAiContext(metadata) || viewer.isStaff) return metadata;
  const own =
    typeof viewer.viewerId === "string" &&
    viewer.viewerId !== "" &&
    (viewer.requesterId === viewer.viewerId || viewer.assignedTo === viewer.viewerId);
  if (own) return metadata;
  const copy = { ...(metadata as Record<string, unknown>) };
  delete copy[AI_CONTEXT_KEY];
  return copy as T;
}

/** A whole row (the status PATCH's reply): the same rule from its own columns, staff not assumed. */
export function withoutForeignAiContext(row: Record<string, unknown>, viewerId: string): Record<string, unknown> {
  if (!carriesAiContext(row.metadata)) return row;
  return {
    ...row,
    metadata: stripAiContextFor(row.metadata, {
      viewerId,
      requesterId: row.requester_user_id,
      assignedTo: row.assigned_to,
      isStaff: false,
    }),
  };
}

/** The assigned lawyer's view of a stored request's metadata: the question and the answer, or null. */
export function aiContextForAssignee(metadata: unknown): { question: string; answer: string } | null {
  if (!isRecord(metadata)) return null;
  const ctx = sanitizeAiContext(metadata[AI_CONTEXT_KEY]);
  return ctx ? { question: ctx.question, answer: ctx.answer } : null;
}
