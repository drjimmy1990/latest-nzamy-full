"use client";

/**
 * useCaseMapPersistence — ENH-15: load, autosave, local draft and conflict
 * handling of one case-map board, ported 1:1 from the old canvas
 * (src/app/dashboard/business/kanban/CaseGraphView.tsx, "Persistence"),
 * minus the drawing. The services are the same ones: caseGraphService (save
 * queue + version check → 409) and GraphAutosave (1.5 s debounce, retries,
 * conflict stop, draft).
 *
 * SAVE RULES
 * - "loading"   reading the saved board; nothing on screen is trustworthy yet.
 * - "ready"     the read succeeded (a board, or confirmed none): autosave on.
 * - "readError" the read failed: autosave STAYS OFF — saving now could write
 *   an empty board over a real one we simply could not read. retryLoad()
 *   reads again.
 * - Seeding the board from a read is not a change: skipNextAutosave.
 * - A draft from an earlier visit is OFFERED back (never applied silently),
 *   and only if it differs from what the server holds.
 * - Leaving (unmount) sends what is unconfirmed; closing the page keeps the
 *   draft and asks first while anything is unconfirmed.
 *
 * The board is passed back through `onLoaded(doc, viewport, recorded)`:
 * recorded=false for a read (the view dispatches "load", not undoable),
 * true for a restored draft (dispatch "replace": it IS a change and saves).
 */
import { useEffect, useRef, useState } from "react";
import type { Point } from "@/app/dashboard/business/kanban/_graph-model";
import { normalizeLoadedBoard } from "@/app/dashboard/business/kanban/_graph-sanitize";
import { getCaseGraph, saveCaseGraph } from "@/lib/services/caseGraphService";
import { GraphAutosave, canonicalJson, type AutosaveStatus } from "@/lib/services/caseGraphAutosave";
import { useUser } from "@/hooks/useUser";
import type { CaseMapDoc } from "./caseMapModel";
import {
  caseMapDraftKey,
  clearCaseMapDraft,
  payloadViewport,
  readCaseMapDraft,
  writeCaseMapDraft,
  type CaseMapDraft,
  type CaseMapPayload,
} from "./caseMapDraft";

export type CaseMapLoadState = "loading" | "ready" | "readError";
export interface CaseMapView { pan: Point; scale: number }

const READ_AGAIN_FAILED = "تعذّرت قراءة النسخة المحفوظة — حاول مرة أخرى.";

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function viewOf(raw: unknown): CaseMapView | null {
  const vp = raw as { pan?: Point; scale?: number } | null | undefined;
  if (!vp) return null;
  if (!vp.pan && typeof vp.scale !== "number") return null;
  return { pan: vp.pan ?? { x: 0, y: 0 }, scale: typeof vp.scale === "number" ? vp.scale : 1 };
}

export function useCaseMapPersistence({
  caseId,
  boardId,
  doc,
  viewport,
  readViewport,
  onLoaded,
}: {
  caseId: string;
  boardId: string | null;
  doc: CaseMapDoc;
  /** The view state: changes only when a person pans, zooms or fits. */
  viewport: CaseMapView;
  /**
   * The camera on screen now (null before the board is drawn). Read when a
   * change is sent, never stored on open: a board fitted on open saves
   * nothing until it is edited, and then saves the fitted camera.
   */
  readViewport?: () => CaseMapView | null;
  onLoaded: (doc: CaseMapDoc, viewport: CaseMapView | null, recorded: boolean) => void;
}) {
  const [loadState, setLoadState] = useState<CaseMapLoadState>("loading");
  const [saveState, setSaveState] = useState<AutosaveStatus>("idle");
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [offeredDraft, setOfferedDraft] = useState<CaseMapDraft | null>(null);
  const [loadTry, setLoadTry] = useState(0);
  const autosave = useRef<GraphAutosave<CaseMapPayload> | null>(null);
  const skipNextAutosave = useRef(false);
  const loadedSnapshot = useRef<string | null>(null);
  const draftChecked = useRef(false);
  const boardRef = useRef<string | null>(boardId);
  const onLoadedRef = useRef(onLoaded);
  useEffect(() => { onLoadedRef.current = onLoaded; }, [onLoaded]);
  const readViewportRef = useRef(readViewport);
  useEffect(() => { readViewportRef.current = readViewport; }, [readViewport]);

  const { userId } = useUser();
  const draftKey = caseMapDraftKey(userId, caseId, boardId);
  const draftKeyRef = useRef<string | null>(draftKey);
  useEffect(() => { draftKeyRef.current = draftKey; }, [draftKey]);

  // ── read ────────────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    setLoadState("loading");
    draftChecked.current = false;
    setOfferedDraft(null);
    getCaseGraph(caseId, boardRef.current)
      .then((saved) => {
        if (cancelled) return;
        loadedSnapshot.current = canonicalJson({ nodes: saved?.nodes ?? [], edges: saved?.edges ?? [], viewport: saved?.viewport ?? {} });
        const board = normalizeLoadedBoard(saved);
        skipNextAutosave.current = true;
        onLoadedRef.current(board, viewOf(saved?.viewport), false);
        setLoadState("ready");
      })
      .catch((err) => {
        console.error("[CaseMap] failed to load saved graph:", err);
        if (!cancelled) setLoadState("readError");
      });
    return () => { cancelled = true; };
  }, [caseId, loadTry]);

  // ── one autosave controller per loaded board ────────────────────────────
  useEffect(() => {
    if (loadState !== "ready") return;
    const ctl = new GraphAutosave<CaseMapPayload>({
      send: (p) => saveCaseGraph(caseId, p, boardRef.current),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      onStatus: (s, m) => {
        if (s === "retrying" || s === "error" || s === "conflict") console.error("[CaseMap] autosave:", s, m);
        setSaveState(s);
        setSaveMessage(m ?? null);
      },
      draft: {
        write: (p) => {
          const k = draftKeyRef.current;
          const st = storage();
          if (k && st) writeCaseMapDraft(st, k, p, new Date().toISOString());
        },
        clear: () => {
          const k = draftKeyRef.current;
          const st = storage();
          if (k && st) clearCaseMapDraft(st, k);
        },
      },
    });
    autosave.current = ctl;
    const onPageHide = () => ctl.persistDraft();
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!ctl.dirty) return;
      ctl.persistDraft();
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
      if (autosave.current === ctl) autosave.current = null;
      void ctl.dispose();
    };
  }, [caseId, loadState]);

  // ── every change after the read goes to the controller ──────────────────
  useEffect(() => {
    if (loadState !== "ready") return;
    if (skipNextAutosave.current) {
      skipNextAutosave.current = false;
      return;
    }
    autosave.current?.change({ nodes: doc.nodes, edges: doc.edges, viewport: payloadViewport(viewport, readViewportRef.current, doc.groups) });
  }, [loadState, doc, viewport]);

  // ── a draft left by an earlier visit: offered once, if it differs ──────
  useEffect(() => {
    if (loadState !== "ready" || !draftKey || draftChecked.current) return;
    draftChecked.current = true;
    const st = storage();
    if (!st) return;
    const d = readCaseMapDraft(st, draftKey);
    if (!d) return;
    if (canonicalJson(d.payload) === loadedSnapshot.current) clearCaseMapDraft(st, draftKey);
    else setOfferedDraft(d);
  }, [loadState, draftKey]);

  const restoreDraft = () => {
    if (!offeredDraft) return;
    const { payload } = offeredDraft;
    setOfferedDraft(null);
    const board = normalizeLoadedBoard(payload);
    const vp = viewOf(payload.viewport);
    onLoadedRef.current(board, vp, true);
  };

  const dismissDraft = () => {
    const st = storage();
    if (draftKey && st) clearCaseMapDraft(st, draftKey);
    setOfferedDraft(null);
  };

  // After a 409: «حمّل النسخة المحفوظة» drops the local change and shows the
  // server's board; «احتفظ بنسختي» re-reads the version and saves over it.
  const loadSavedCopy = async () => {
    const ctl = autosave.current;
    if (!ctl) return;
    try {
      const saved = await getCaseGraph(caseId, boardRef.current);
      ctl.discard();
      const board = normalizeLoadedBoard(saved);
      skipNextAutosave.current = true;
      onLoadedRef.current(board, viewOf(saved?.viewport), false);
    } catch {
      setSaveMessage(READ_AGAIN_FAILED);
    }
  };

  const keepMine = async () => {
    const ctl = autosave.current;
    if (!ctl) return;
    try {
      await getCaseGraph(caseId, boardRef.current);
      ctl.resume();
    } catch {
      setSaveMessage(READ_AGAIN_FAILED);
    }
  };

  return {
    loadState,
    saveState,
    saveMessage,
    offeredDraft,
    restoreDraft,
    dismissDraft,
    loadSavedCopy,
    keepMine,
    retryLoad: () => setLoadTry((n) => n + 1),
  };
}
