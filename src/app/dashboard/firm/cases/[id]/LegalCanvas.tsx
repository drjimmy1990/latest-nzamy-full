"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { useTheme } from "@/components/ThemeProvider";
import CaseMapModeSwitch from "@/components/dashboard/caseBoard/CaseMapModeSwitch";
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
 */
const CaseGraphView = dynamic(
  () => import("@/app/dashboard/business/kanban/CaseGraphView"),
  { ssr: false },
);

// T18-P1-32 (batch l11): the named boards of the case map, as on the lawyer case file.
const CaseBoardSwitcher = dynamic(() => import("@/app/dashboard/business/kanban/CaseBoardSwitcher"), { ssr: false });
// Owner ١٦ (batch l24): the free board «لوحة» is no longer a tab of its own —
// it is the «لوحة سريعة» view of this tab, the same table and the same cards.
const CaseFreeBoard = dynamic(() => import("@/components/dashboard/caseBoard/CaseFreeBoard"), { ssr: false });

// Batch l26: the view is driven by the case page (`mode` / `onModeChange`) so
// `?tab=graph&map=quick` opens «لوحة سريعة» straight from a link, as on the
// lawyer case file; without the props the canvas keeps its own view.
export default function LegalCanvas({ caseId, mode: modeProp, onModeChange }: {
  caseId?: string;
  mode?: CaseMapMode;
  onModeChange?: (mode: CaseMapMode) => void;
}) {
  const { isDark } = useTheme();
  const [board, setBoard] = useState<string | null>(null);
  const [rev, setRev] = useState(0);
  const [ownMode, setOwnMode] = useState<CaseMapMode>("strategic");
  const mode = modeProp ?? ownMode;
  const setMode = onModeChange ?? setOwnMode;
  // ONE view mounted at a time: both autosave and both listen to the keyboard.
  const quick = mode === "quick" && !!caseId;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {caseId && <CaseMapModeSwitch value={mode} onChange={setMode} isDark={isDark} />}
        {caseId && !quick && <CaseBoardSwitcher caseId={caseId} value={board} onChange={setBoard} onRenamed={() => setRev((n) => n + 1)} isDark={isDark} />}
      </div>
      <div className={`overflow-hidden rounded-2xl ${quick ? (isDark ? "border border-white/[0.06] bg-zinc-900/60" : "border border-slate-100 bg-white") : ""}`} style={{ height: "580px" }}>
        {quick && caseId
          ? <CaseFreeBoard caseId={caseId} isDark={isDark} />
          : <CaseGraphView key={`${board ?? "main"}:${rev}`} isDark={isDark} isGlobal={false} caseId={caseId} boardId={board} enableCaseImport />}
      </div>
    </div>
  );
}
