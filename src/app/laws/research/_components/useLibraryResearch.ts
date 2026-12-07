"use client";

/**
 * useLibraryResearch — one research session of «باحث المكتبة الذكي», shared by
 * the /laws AI tab (AiTabContent) and the studio page /laws/research (owner
 * file 11, V3 phase A2/A6). No new backend: every question is the existing
 * library assistant call (askLibrary → POST /api/v1/ai/runs, tool
 * `library-assistant`, 5 points), with the session's conversation id (Q458)
 * and the scope chips (T14-Q485). While it runs, the run's real progress
 * events are read by the key askLibrary reports (researchProgress.ts), and the
 * stage card moves only on them (researchStages.ts).
 *
 * The session lives in this page view only: nothing is written to the browser
 * (the questions are the reader's). l28 Track H (owner ٨): on the studio
 * (`history: true`) the account's earlier research conversations are read
 * from the server (loadResearchHistory: the runs asked on /laws/research, kept
 * as long as ai_runs keeps a question, 12 months) and one can be brought back;
 * a question after it continues that conversation (Q458).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { askLibrary } from "../../[slug]/_library-assistant";
import { loadResearchHistory, type LibraryHistoryConversation } from "../../[slug]/_library-assistant";
import type { LibraryAiAction } from "../../[slug]/_ai-reply";
import { asCitations, type Citation } from "@/components/ai/CitedAnswer";
import { scopeField, type LibraryScopeChoice } from "@/components/ai/LibraryScopeChips";
import { mergeEvents, type StageEvent } from "./researchStages";
import { watchResearchProgress, type ProgressWatch } from "./researchProgress";
import { restoredTurns } from "./researchHistory";

export const QUESTION_MAX = 2000;

export interface ResearchAnswer {
  text: string;
  cites: Citation[];
  /** l27 P1: the court principles the search found and the answer did not cite. */
  consulted?: Citation[];
  /** l28 Track F: the model's suggested next questions (the studio draws them as chips). */
  followups?: string[];
  action?: LibraryAiAction;
  refused: boolean;
}

export interface ResearchTurn {
  id: string;
  question: string;
  scope: LibraryScopeChoice;
  /** null while the run is in flight. */
  answer: ResearchAnswer | null;
  /** What the server reported for this run, in order. */
  events: StageEvent[];
  startedAt: number;
}

export function useLibraryResearch(options: { history?: boolean } = {}) {
  const [turns, setTurns] = useState<ResearchTurn[]>([]);
  const conversationRef = useRef<string | null>(null);
  const watchRef = useRef<ProgressWatch | null>(null);
  const running = turns.some((t) => t.answer === null);
  // l28 Track H: the account's earlier research conversations (null = not read / none / signed out).
  const historyOn = options.history === true;
  const [saved, setSaved] = useState<LibraryHistoryConversation[] | null>(null);
  const historyAsked = useRef(false);

  useEffect(() => () => watchRef.current?.stop(), []);

  const refreshSaved = useCallback(async () => {
    const list = await loadResearchHistory();
    setSaved(list && list.length > 0 ? list : null);
  }, []);

  useEffect(() => {
    if (!historyOn || historyAsked.current) return;
    historyAsked.current = true;
    void refreshSaved();
  }, [historyOn, refreshSaved]);

  const send = useCallback(async (question: string, scope: LibraryScopeChoice): Promise<boolean> => {
    const q = question.trim().slice(0, QUESTION_MAX);
    if (!q || watchRef.current) return false;
    const id = `t-${Date.now()}`;
    setTurns((prev) => [...prev, { id, question: q, scope, answer: null, events: [], startedAt: Date.now() }]);
    const watch = watchResearchProgress(
      (events) => setTurns((prev) => prev.map((t) => (t.id === id ? { ...t, events: mergeEvents(t.events, events) } : t))),
      {
        fetchImpl: (...args) => fetch(...args),
        setTimer: (fn, ms) => window.setTimeout(fn, ms),
        clearTimer: (h) => window.clearTimeout(h as number),
        now: () => Date.now(),
      },
    );
    watchRef.current = watch;
    try {
      // The server's reply and citations, or the refusal it gave (askLibrary).
      // Owner Q458: a follow-up carries this session's conversation (the server
      // adds its last six turns).
      const res = await askLibrary(
        { message: q, conversationId: conversationRef.current, ...scopeField(scope) },
        window.location.pathname + window.location.search,
        fetch,
        (key) => watch.follow(key),
      );
      if (res.conversationId) conversationRef.current = res.conversationId;
      setTurns((prev) => prev.map((t) => (t.id === id
        ? { ...t, answer: { text: res.text, cites: asCitations(res.citations), consulted: asCitations(res.consulted), followups: res.followups, action: res.action, refused: res.refused === true } }
        : t)));
      // Review minor 7: an answered question is now a saved conversation (or a newer one), so the list is read again.
      if (historyOn && res.refused !== true) void refreshSaved();
      // The citation check is written after the answer: one last read for the folded steps.
      await watch.finish();
    } finally {
      watch.stop();
      if (watchRef.current === watch) watchRef.current = null;
    }
    return true;
  }, [historyOn, refreshSaved]);

  /** «بحث جديد»: a new conversation; the old questions leave the screen. */
  const reset = useCallback(() => {
    if (watchRef.current) return;
    conversationRef.current = null;
    setTurns([]);
    // The conversation just left the screen is now in the list.
    if (historyOn) void refreshSaved();
  }, [historyOn, refreshSaved]);

  /** l28: an earlier conversation back on the screen, answered (never while a question runs). */
  const restore = useCallback((c: LibraryHistoryConversation): boolean => {
    if (watchRef.current) return false;
    conversationRef.current = c.conversationId;
    setTurns(restoredTurns(c, asCitations, `h${Date.now()}`));
    // Review minor 7: the list as the account has it now (another tab or device may have asked since).
    if (historyOn) void refreshSaved();
    return true;
  }, [historyOn, refreshSaved]);

  return { turns, running, send, reset, saved, restore };
}
