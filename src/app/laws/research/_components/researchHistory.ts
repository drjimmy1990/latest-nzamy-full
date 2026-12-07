/**
 * researchHistory — l28 Track H (owner ٨): the research studio's earlier
 * conversations, as the server keeps them (GET /api/v1/ai/library-history with
 * no law → loadResearchHistory), turned back into the studio's turns. Nothing
 * is kept in the browser: the list is read from the account each time.
 *
 * A restored turn is an answered one: no live stage card (it is drawn only
 * while a turn has no answer) and no recorded steps (the fold says so). The
 * citations are mapped by the caller (CitedAnswer.asCitations), so this file
 * stays import-free for `node --test`.
 */
import type { LibraryHistoryConversation } from "../../[slug]/_library-assistant";
import { arabicDigits } from "./researchStages.ts";

export interface RestoredTurn<C> {
  id: string;
  question: string;
  scope: "all";
  answer: { text: string; cites: C[]; refused: false };
  events: [];
  startedAt: number;
}

/** A saved conversation's turns, oldest first, with ids `${idPrefix}-<n>` (unique on the page). */
export function restoredTurns<C>(
  c: LibraryHistoryConversation,
  toCites: (raw: unknown) => C[],
  idPrefix: string,
): RestoredTurn<C>[] {
  return c.turns.map((t, i) => {
    const at = Date.parse(t.createdAt);
    return {
      id: `${idPrefix}-${i}`,
      question: t.question,
      scope: "all",
      answer: { text: t.answer, cites: toCites(t.citations), refused: false },
      events: [],
      startedAt: Number.isNaN(at) ? 0 : at,
    };
  });
}

/** The list's line: the first question, and «٣ أسئلة · ١ ديسمبر» (no day for an unreadable time). */
export function conversationLabelAr(c: LibraryHistoryConversation): { title: string; meta: string } {
  const title = c.turns[0]?.question ?? "";
  const count = c.turns.length > 1 ? `${arabicDigits(c.turns.length)} أسئلة` : "";
  let day = "";
  const d = new Date(c.updatedAt);
  if (!Number.isNaN(d.getTime())) {
    try {
      day = d.toLocaleDateString("ar-SA", { day: "numeric", month: "short" });
    } catch {
      day = "";
    }
  }
  return { title, meta: [count, day].filter(Boolean).join(" · ") };
}
