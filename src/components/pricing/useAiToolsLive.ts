"use client";

/**
 * useAiToolsLive — W-08 follow-up: which priced AI tools customers can run now,
 * from GET /api/v1/public/ai-tools-live (the run path's own mode, see
 * src/lib/ai/aiToolsLive.ts). null until it answers, and when it fails: the
 * price list then labels its gated rows «قريباً» (never sells a tool it cannot
 * show is live). Asked once per mount, like the footer's licence line.
 */
import { useEffect, useState } from "react";
import { aiToolsLiveFromBody } from "@/lib/ai/aiToolsLive";

export function useAiToolsLive(): Record<string, boolean> | null {
  const [live, setLive] = useState<Record<string, boolean> | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/public/ai-tools-live")
      .then((res) => (res.ok ? res.json() : null))
      .then((body: unknown) => { if (!cancelled) setLive(aiToolsLiveFromBody(body)); })
      .catch(() => { if (!cancelled) setLive(null); });
    return () => { cancelled = true; };
  }, []);
  return live;
}
