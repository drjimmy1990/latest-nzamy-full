"use client";

import { useCallback, useEffect, useState } from "react";
import { readToolAccess, type ToolAccess } from "@/lib/ai/toolStatusClient";
import { useAdminToolsView } from "@/hooks/useAdminToolsView";
import { isSupabaseMode } from "@/lib/services/api";
import { hasSupabaseSessionCookie } from "@/app/laws/components/sessionCookie";

/**
 * useToolAccess — useToolUsable with the reason of a refusal (owner reply of
 * 8 Dec 2026, note 1): the /laws library assistant says why it is closed
 * («وثّق رخصتك», «غير متاح لنوع حسابك», «تعذّر التحقق») instead of «قيد
 * التفعيل» for every refusal. Same rules as useToolUsable: null until the
 * server answers; no session cookie → signed out, without a request; a
 * platform admin's view → usable. `retry` asks again (after «تعذّر التحقق»).
 * useToolUsable stays as it is for every other screen.
 */
const USABLE: ToolAccess = { usable: true, reason: null, verifyHref: null };

export function useToolAccess(tool: string): { access: ToolAccess | null; retry: () => void } {
  const [answer, setAnswer] = useState<{ tool: string; attempt: number; access: ToolAccess } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const admin = useAdminToolsView().showAll;

  useEffect(() => {
    if (admin) return;
    let live = true;
    if (isSupabaseMode && !hasSupabaseSessionCookie(document.cookie)) {
      void Promise.resolve().then(() => {
        if (live) setAnswer({ tool, attempt, access: { usable: false, reason: "signed_out", verifyHref: null } });
      });
      return () => {
        live = false;
      };
    }
    void readToolAccess(tool).then((access) => {
      if (live) setAnswer({ tool, attempt, access });
    });
    return () => {
      live = false;
    };
  }, [tool, admin, attempt]);

  if (admin) return { access: USABLE, retry };
  return { access: answer && answer.tool === tool && answer.attempt === attempt ? answer.access : null, retry };
}
