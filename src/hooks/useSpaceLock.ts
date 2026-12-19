"use client";

/**
 * useSpaceLock — is the space a form files in closed to this firm's member by
 * the plan that space follows? (Owner v10, 19 Dec 2026, R30 Q17: what he opens
 * in «مساحتي الشخصية» «تتبع باقته الشخصية».) The database's answer,
 * public.my_office_scope_locked (20270121_30), the one the routes and the case
 * and client limits use. Asked only for a member who works in two spaces; for
 * anyone else, and when the question cannot be read, "open": the form shows and
 * the server decides.
 */
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseMode } from "@/lib/services/api";
import { useUser } from "@/hooks/useUser";
import { spaceLockNote, worksInTwoSpaces, type SpaceRecord, type WorkSpace } from "@/lib/nav/workSpace";

export interface SpaceLock {
  state: "open" | "loading" | "locked";
  /** The words and the ways out, for a closed space. */
  note: (what: SpaceRecord) => { text: string; links: { href: string; label: string }[] };
}

const MEMO_MS = 30_000;
const memo = new Map<string, { at: number; answer: Promise<boolean> }>();

async function readLocked(firmId: string | null): Promise<boolean> {
  try {
    const { data, error } = await createClient().rpc("my_office_scope_locked", { p_firm: firmId });
    if (error) console.error("[useSpaceLock] read failed:", error.code);
    return !error && data === true;
  } catch {
    console.error("[useSpaceLock] read threw");
    return false;
  }
}

/** One answer per account and space for 30 seconds: the button and its form ask together. */
function scopeLocked(userId: string, firmId: string | null): Promise<boolean> {
  const key = `${userId}:${firmId ?? ""}`;
  const kept = memo.get(key);
  if (kept && Date.now() - kept.at < MEMO_MS) return kept.answer;
  const answer = readLocked(firmId);
  memo.set(key, { at: Date.now(), answer });
  return answer;
}

export function useSpaceLock(space: WorkSpace): SpaceLock {
  const user = useUser();
  const userId = user.userId ?? null;
  const firmId = isSupabaseMode && !user.loading && worksInTwoSpaces(user) ? user.firmMembership?.entityId ?? null : null;
  const key = userId && firmId ? `${userId}:${firmId}:${space}` : null;
  const [read, setRead] = useState<{ key: string; locked: boolean; otherOpen: boolean } | null>(null);
  useEffect(() => {
    if (!key || !userId || !firmId) return;
    let alive = true;
    (async () => {
      const locked = await scopeLocked(userId, space === "firm" ? firmId : null);
      const otherOpen = locked && !(await scopeLocked(userId, space === "firm" ? null : firmId));
      if (alive) setRead({ key, locked, otherOpen });
    })();
    return () => { alive = false; };
  }, [key, userId, firmId, space]);

  const answer = key && read?.key === key ? read : null;
  return {
    state: !key ? "open" : !answer ? "loading" : answer.locked ? "locked" : "open",
    note: (what) => spaceLockNote(space, { userType: user.userType, role: user.firmMembership?.role }, what, answer?.otherOpen ?? false),
  };
}
