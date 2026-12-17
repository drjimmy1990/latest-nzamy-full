"use client";

import { useEffect, useState } from "react";
import type { AnswerLevelReply } from "@/lib/ai/entityAnswerLevel";

/**
 * The signed-in person's own AI level (GET /api/v1/me/answer-level), for the words on
 * the screens. null until it is read, when it is not asked for, and when the read fails.
 */
export function useAnswerLevel(ask: boolean): AnswerLevelReply | null {
  const [reply, setReply] = useState<AnswerLevelReply | null>(null);
  useEffect(() => {
    if (!ask) return;
    const stop = new AbortController();
    void (async () => {
      try {
        const res = await fetch("/api/v1/me/answer-level", { cache: "no-store", signal: stop.signal });
        if (res.ok) setReply((await res.json()) as AnswerLevelReply);
      } catch {
        // nothing is shown; the AI routes read the level themselves
      }
    })();
    return () => stop.abort();
  }, [ask]);
  return ask ? reply : null;
}
