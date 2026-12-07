/**
 * libraryHistory — the library assistant's conversations, kept in the cloud
 * (owner L3: readable from a second device). No new table: every question is
 * already a row of public.ai_runs (input.message / input.law_slug, output.reply,
 * citations, conversation_id, created_at). ai_runs.input is column-locked from
 * the session roles on purpose (20261027_10), so the list is read by the
 * server with the service role, ALWAYS filtered on the caller's own user_id
 * (GET /api/v1/ai/library-history). ai_runs_retention clears input / output
 * after platform_settings.ai_runs_retention months (default 12, 20261202_40;
 * was 90 days), so a conversation older than that is no longer listed, and a
 * run the user deleted from «سجلّي» has neither and is skipped.
 */

import { citedStatus } from "./citationStatus.ts";
import { cleanFollowups } from "./followups.ts";

export const LIBRARY_HISTORY_TOOL = "library-assistant";
/**
 * l28 Track H: the mark of a question asked on the research studio
 * (/laws/research, input.origin). A law page's question carries its law_slug
 * instead; the /laws tab, a law page whose slug is not a law, the admin's test
 * runs and the staff proof script carry neither, so a null law_slug alone does
 * not say «the studio». GET /api/v1/ai/library-history with no ?law= lists these.
 */
export const LIBRARY_RESEARCH_ORIGIN = "research";
/** Conversations listed per law. */
export const LIBRARY_HISTORY_CONVERSATIONS = 10;
/** Rows read per request (newest first): enough for ten conversations of a few turns. */
export const LIBRARY_HISTORY_ROWS = 150;
/** The same shape the assistant's input accepts (tools.ts LAW_SLUG). */
export const LIBRARY_HISTORY_SLUG = /^[\p{L}\p{N}_.\-]{1,200}$/u;

export interface LibraryHistoryTurn {
  question: string;
  answer: string;
  citations: unknown[];
  createdAt: string;
  /** l28 fix round 1 (review minor 7): each only when the run stored one. The model's suggested questions (output.followups). */
  followups?: string[];
  /** The court principles the search found and the answer did not cite (output.consulted_sources), as links. */
  consulted?: unknown[];
  /** The scope chip the question was asked with (input.scope); the page checks it against its chips. */
  scope?: string;
}

export interface LibraryConversation {
  /** null for a question asked before conversations existed (one turn each). */
  conversationId: string | null;
  turns: LibraryHistoryTurn[];
  /** The newest turn's time. */
  updatedAt: string;
}

/** The columns the list reads; never source_ids / usage / model. */
export const LIBRARY_HISTORY_COLUMNS = "id, conversation_id, input, output, citations, created_at";

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** One link of a citation: only sid / kind / id / title / url, and a pill status, leave (CitedAnswer.asCitations reads them). */
function cleanCitations(raw: unknown): unknown[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((c) => isObj(c) && typeof c.sid === "string" && typeof c.url === "string" && typeof c.title === "string")
    .slice(0, 50)
    .map((c) => {
      const o = c as Record<string, unknown>;
      const status = citedStatus(o.status);
      return { sid: o.sid, kind: str(o.kind), id: str(o.id), title: o.title, url: o.url, ...(status ? { status } : {}) };
    });
}

/** A scope as the input stores it (tools.ts LIBRARY_SCOPES: a short lowercase word); anything else is dropped. */
const SCOPE_TOKEN = /^[a-z_]{1,32}$/;

/** What a turn keeps besides its question and answer, each only when the run stored it. */
function turnExtras(input: Record<string, unknown>, output: Record<string, unknown>): Partial<LibraryHistoryTurn> {
  const followups = cleanFollowups(output.followups);
  const consulted = cleanCitations(output.consulted_sources);
  const scope = str(input.scope);
  return {
    ...(followups.length > 0 ? { followups } : {}),
    ...(consulted.length > 0 ? { consulted } : {}),
    ...(SCOPE_TOKEN.test(scope) ? { scope } : {}),
  };
}

/**
 * Rows (newest first, as read) → conversations, newest first, each with its
 * turns oldest first. A row with no question or no answer is skipped.
 */
export function groupLibraryConversations(
  rows: ReadonlyArray<Record<string, unknown>>,
  limit: number = LIBRARY_HISTORY_CONVERSATIONS,
): LibraryConversation[] {
  const out: LibraryConversation[] = [];
  const byId = new Map<string, LibraryConversation>();
  for (const row of rows) {
    const input = isObj(row.input) ? row.input : {};
    const output = isObj(row.output) ? row.output : {};
    const question = str(input.message);
    const answer = str(output.reply);
    if (!question.trim() || !answer.trim()) continue;
    const createdAt = str(row.created_at);
    const turn: LibraryHistoryTurn = { question, answer, citations: cleanCitations(row.citations), createdAt, ...turnExtras(input, output) };
    const cid = str(row.conversation_id) || null;
    const existing = cid ? byId.get(cid) : undefined;
    if (existing) {
      existing.turns.unshift(turn);
      continue;
    }
    if (out.length >= limit) continue;
    const conv: LibraryConversation = { conversationId: cid, turns: [turn], updatedAt: createdAt };
    out.push(conv);
    if (cid) byId.set(cid, conv);
  }
  return out;
}
