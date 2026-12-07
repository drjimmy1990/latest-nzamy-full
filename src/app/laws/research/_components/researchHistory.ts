/**
 * researchHistory — l28 Track H (owner ٨): the research studio's earlier
 * conversations, as the server keeps them (GET /api/v1/ai/library-history with
 * no law → loadResearchHistory), turned back into the studio's turns. Nothing
 * is kept in the browser: the list is read from the account each time.
 *
 * A restored turn is an answered one: no live stage card (it is drawn only
 * while a turn has no answer) and no recorded steps (the fold says so). The
 * citations are mapped by the caller (CitedAnswer.asCitations), so this file
 * imports no component and `node --test` loads it.
 *
 * Fix round 1 (review minor 7): a turn comes back with what its run stored
 * besides the answer — the suggested questions (cleaned again: the page draws
 * them as chips), the consulted principles (mapped like the citations) and the
 * scope chip it was asked with (one of the input's kinds, else «الكل»).
 */
import type { LibraryHistoryConversation } from "../../[slug]/_library-assistant";
import { arabicDigits } from "./researchStages.ts";
import { cleanFollowups } from "../../../../lib/ai/followups.ts";
import { LIBRARY_SCOPES, type LibraryScope } from "../../../../lib/ai/tools.ts";

export interface RestoredTurn<C> {
  id: string;
  question: string;
  scope: LibraryScope | "all";
  answer: { text: string; cites: C[]; consulted?: C[]; followups?: string[]; refused: false };
  events: [];
  startedAt: number;
}

function restoredScope(raw: unknown): LibraryScope | "all" {
  return typeof raw === "string" && (LIBRARY_SCOPES as readonly string[]).includes(raw) ? (raw as LibraryScope) : "all";
}

/** A saved conversation's turns, oldest first, with ids `${idPrefix}-<n>` (unique on the page). */
export function restoredTurns<C>(
  c: LibraryHistoryConversation,
  toCites: (raw: unknown) => C[],
  idPrefix: string,
): RestoredTurn<C>[] {
  return c.turns.map((t, i) => {
    const at = Date.parse(t.createdAt);
    const consulted = toCites(t.consulted);
    const followups = cleanFollowups(t.followups);
    return {
      id: `${idPrefix}-${i}`,
      question: t.question,
      scope: restoredScope(t.scope),
      answer: {
        text: t.answer,
        cites: toCites(t.citations),
        ...(consulted.length > 0 ? { consulted } : {}),
        ...(followups.length > 0 ? { followups } : {}),
        refused: false,
      },
      events: [],
      startedAt: Number.isNaN(at) ? 0 : at,
    };
  });
}

/**
 * The list's line: the first question, and «٣ أسئلة · ١ ديسمبر» (no day for an
 * unreadable time). The calendar is pinned to Gregorian, as «سجلّي» does
 * (AiHistoryList): "ar-SA" alone gives Hijri months on some browsers.
 */
export function conversationLabelAr(c: LibraryHistoryConversation): { title: string; meta: string } {
  const title = c.turns[0]?.question ?? "";
  const count = c.turns.length > 1 ? `${arabicDigits(c.turns.length)} أسئلة` : "";
  let day = "";
  const d = new Date(c.updatedAt);
  if (!Number.isNaN(d.getTime())) {
    try {
      day = d.toLocaleDateString("ar-SA-u-ca-gregory", { day: "numeric", month: "short" });
    } catch {
      day = "";
    }
  }
  return { title, meta: [count, day].filter(Boolean).join(" · ") };
}
