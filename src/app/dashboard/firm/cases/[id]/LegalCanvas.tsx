"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { useTheme } from "@/components/ThemeProvider";
import type { CaseMapMode } from "@/components/dashboard/caseBoard/caseMapMode";

/**
 * LegalCanvas — now a thin wrapper over the REAL case-graph canvas.
 *
 * ── WHAT WAS HERE, AND WHY IT WAS THE WORST KIND OF MOCK ────────────────────
 *
 * `MOCK_NODES` and `MOCK_EDGES`: a complete, invented commercial dispute,
 * rendered on the «canvas» tab of every firm case file.
 *
 *     المحكمة التجارية بالرياض        a named court
 *     شركة الأفق للمقاولات (المدعي)   a named plaintiff company
 *     مؤسسة النور (المدعى عليه)       a named defendant
 *     سلمان العتيبي (محامي)           a named lawyer
 *     مطالبة مالية (١.٢ مليون)        a 1.2 MILLION riyal claim
 *
 * …wired together with real-sounding relations («يطالب بـ», «منظورة أمام»,
 * «مستند داعم»).
 *
 * The component took NO PROPS. Not a fallback for a case with no graph — the
 * SAME fabricated dispute on every case file a firm opened, over whatever real
 * case header sat above it. A partner opening case A and case B saw identical
 * parties and an identical seven-figure claim, and nothing on screen said it
 * was sample data. Matrix row 2 ordered these deleted; the LAWYER case file did
 * delete them (see the note at lawyer/cases/[id]/page.tsx:1283) and this file,
 * on the firm surface, kept its own copy. The same half-fix this wave keeps
 * finding: the shape was closed on one screen and left alive on its sibling.
 *
 * ── WHY A RE-EXPORT AND NOT AN EMPTY DIV ───────────────────────────────────
 *
 * Because the honest version already exists and is already mounted next door.
 * `CaseGraphView` is the canvas the lawyer case file uses: a real editable
 * board with its own empty state, written for exactly this situation —
 * «An empty board is now the honest starting point for a case file». It starts
 * blank and the user builds the map, instead of being handed someone else's.
 *
 * Loaded with `ssr: false` for the same reason the lawyer page does: the canvas
 * measures the DOM.
 *
 * The persisted graph itself (`case_graphs`) shipped 2026-09-03 — `caseId`
 * below is what makes this board load and autosave for real now, the same
 * as the lawyer case file. This component took no props before; the id has
 * to come from its own caller, `firm/cases/[id]/page.tsx`, which itself does
 * not read `[id]` from the URL for anything else on that page today — a
 * separate, larger finding (that whole page is a static mock regardless of
 * which case is opened), flagged but out of scope for this table.
 *
 * ── ENH-15 ───────────────────────────────────────────────────────────────
 *
 * The map is now the shared shell CaseMap (the lawyer case file mounts the
 * same one): the strategic map on @xyflow/react and «لوحة سريعة» under one
 * bar, full screen without a second mount. Without a case there is nothing
 * to load or save, so nothing is drawn — the firm case page always passes
 * the id from its address.
 */
const CaseMap = dynamic(() => import("@/components/dashboard/caseMap/CaseMap"), { ssr: false });

// Batch l26: the view is driven by the case page (`mode` / `onModeChange`) so
// `?tab=graph&map=quick` opens «لوحة سريعة» straight from a link, as on the
// lawyer case file; without the props the canvas keeps its own view.
export default function LegalCanvas({ caseId, mode: modeProp, onModeChange }: {
  caseId?: string;
  mode?: CaseMapMode;
  onModeChange?: (mode: CaseMapMode) => void;
}) {
  const { isDark } = useTheme();
  const [ownMode, setOwnMode] = useState<CaseMapMode>("strategic");
  const mode = modeProp ?? ownMode;
  const setMode = onModeChange ?? setOwnMode;
  if (!caseId) {
    return (
      <p className={`rounded-2xl border p-6 text-center text-sm ${isDark ? "border-white/[0.06] text-zinc-400" : "border-slate-100 text-slate-500"}`}>
        افتح ملف قضية لعرض خريطتها.
      </p>
    );
  }
  return <CaseMap caseId={caseId} isDark={isDark} mode={mode} onModeChange={setMode} />;
}
