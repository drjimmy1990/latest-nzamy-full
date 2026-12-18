"use client";

import { useEffect, useState } from "react";

/** setTimeout's longest wait; a later deadline re-arms when it fires. */
const MAX_WAIT_MS = 2_147_483_647;

/**
 * The time to render with, moved forward when the nearest future deadline
 * passes (release 30, track F, review L4: a founder sale's last day ends and
 * its card and strip line go without a reload), and whenever the tab becomes
 * visible again (a sleeping tab's timer may fire late).
 */
export function useDeadlineClock(deadlines: readonly (number | null)[]): number {
  const [now, setNow] = useState(() => Date.now());
  const next = deadlines.filter((d): d is number => d !== null && d > now).sort((a, b) => a - b)[0];
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") setNow(Date.now());
    };
    document.addEventListener("visibilitychange", onVisible);
    const timer = next === undefined ? null : window.setTimeout(() => setNow(Date.now()), Math.min(Math.max(next - Date.now(), 0) + 50, MAX_WAIT_MS));
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [next, now]);
  return now;
}
