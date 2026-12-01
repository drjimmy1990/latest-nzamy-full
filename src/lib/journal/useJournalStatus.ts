"use client";

/**
 * useJournalStatus — the browser's view of GET /api/v1/journal/status
 * (batch l21-journal): is «المجلة التشريعية» open, and its newest approved
 * issue. One request per page load, shared by every caller (the top bar, the
 * dashboard menu, the /laws card). Loading, a failed read or an odd answer →
 * {enabled:false}: a doubt never shows the journal.
 */
import { useEffect, useState } from "react";

export interface JournalStatusView {
  ready: boolean;
  enabled: boolean;
  latest: { id: string; title: string; periodMonth: string; coverPath: string | null } | null;
}

const CLOSED: JournalStatusView = { ready: true, enabled: false, latest: null };

let pending: Promise<JournalStatusView> | null = null;

function parse(body: unknown): JournalStatusView {
  if (!body || typeof body !== "object") return CLOSED;
  const b = body as { enabled?: unknown; latest?: unknown };
  if (b.enabled !== true) return CLOSED;
  const l = b.latest as { id?: unknown; title?: unknown; periodMonth?: unknown; coverPath?: unknown } | null;
  const latest =
    l && typeof l.id === "string" && typeof l.title === "string" && typeof l.periodMonth === "string"
      ? { id: l.id, title: l.title, periodMonth: l.periodMonth, coverPath: typeof l.coverPath === "string" ? l.coverPath : null }
      : null;
  return { ready: true, enabled: true, latest };
}

function fetchStatus(): Promise<JournalStatusView> {
  if (!pending) {
    pending = fetch("/api/v1/journal/status")
      .then((r) => (r.ok ? r.json() : null))
      .then(parse)
      .catch(() => CLOSED);
  }
  return pending;
}

export function useJournalStatus(active = true): JournalStatusView {
  const [state, setState] = useState<JournalStatusView>({ ready: false, enabled: false, latest: null });
  useEffect(() => {
    if (!active) return;
    let live = true;
    void fetchStatus().then((s) => {
      if (live) setState(s);
    });
    return () => {
      live = false;
    };
  }, [active]);
  return state;
}
