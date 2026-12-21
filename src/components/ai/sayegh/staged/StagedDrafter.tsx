"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { CircleNotch } from "@phosphor-icons/react";
import { AiThinkingStage } from "@/components/ai/AiThinkingStage";
import { AdversaryScreen, ExtractionScreen, GapsScreen, IssuesScreen, SourcesScreen } from "@/components/ai/sayegh/staged/StagedReviewScreens";
import { FactsScreen, KindScreen, SourceScreen } from "@/components/ai/sayegh/staged/StagedCaseScreens";
import { DeliveryScreen, MemoScreen } from "@/components/ai/sayegh/staged/StagedMemoScreens";
import { StageActions, StagedStepper, stagedUi } from "@/components/ai/sayegh/staged/StagedParts";
import {
  adversaryInput, analysisInput, blocked, caseInput, decisionsReady, draftsOf, noteOf, openAt, openScreens, refineInput, sameAsApproved, SCREEN_OF,
  STAGED_SCREENS, startInput, writeInput, type CaseForm, type Drafts, type ScreenId, type StagedMemoView,
} from "@/components/ai/sayegh/staged/stagedView";
import { useAiRun } from "@/hooks/useAiRun";
import { useOrderAttachments } from "@/hooks/useOrderAttachments";
import { RUN_STILL_RUNNING_CODE } from "@/lib/ai/aiRunClient";
import { freeStageFailure } from "@/lib/ai/runErrors";
import { STAGED_PAGE, type StagedStage } from "@/lib/ai/sayeghStaged";
import { SAYEGH_V2_TOOL } from "@/lib/ai/sayeghV2Platform";

/**
 * «الصائغ المرحلي» (owner 10 and 20 Dec 2026): the memo one stage at a time, each approved by the
 * lawyer before the next is written. A stage is a run of its own; the server keeps every one, so the
 * page opened again by its address (`?c=<conversation>`) goes on from where it stopped. What he is
 * deciding on the open screen is his alone until he approves it, and the page says so.
 */

const LOAD_FAILED = "تعذّر تحميل المذكرة — حاول بعد قليل";
/** How often a stage started elsewhere is looked at again. */
const WATCH_MS = 6000;

export default function StagedDrafter({ conversation, onBegun, preview, isDark }: {
  /** The memo the page was opened on; read once, for the address changes when a memo begins here. */
  conversation: string | null;
  /** A memo began on this page. */
  onBegun: (conversation: string) => void;
  preview: boolean;
  isDark: boolean;
}) {
  const ui = stagedUi(isDark);
  const ai = useAiRun();
  const files = useOrderAttachments();
  const [opened] = useState(conversation);
  const [memo, setMemo] = useState<StagedMemoView | null>(null);
  const [drafts, setDrafts] = useState<Drafts>(() => draftsOf(null));
  const [mode, setMode] = useState<"files" | "typed">("files");
  const [screen, setScreen] = useState<ScreenId>("kind");
  const [loading, setLoading] = useState(opened !== null);
  const [problem, setProblem] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const handled = useRef<string | null>(null);

  const go = useCallback((id: ScreenId) => {
    setScreen(id);
    top.current?.scrollIntoView({ block: "start" });
  }, []);

  /** The memo as the server keeps it now; `watched`: the stage this page was waiting for. */
  const load = useCallback(async (id: string, watched?: StagedStage) => {
    setProblem(null);
    try {
      const res = await fetch(`/api/v1/ai/drafter-stages/${encodeURIComponent(id)}`, { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as Partial<StagedMemoView> & { error?: string };
      if (!res.ok || !json.stages) {
        setProblem(watched && res.status === 404 ? "لم تكتمل المرحلة الأولى — ابدأ المذكرة من جديد" : json.error || LOAD_FAILED);
        if (res.status === 404) setMemo(null);
        return;
      }
      const next = json as StagedMemoView;
      setMemo(next);
      setDrafts(draftsOf(next));
      setMode(next.stages.intake || next.running?.stage === "intake" ? "files" : "typed");
      go(openAt(next));
      if (watched && !next.running && !next.stages[watched]) setProblem("لم تكتمل المرحلة الأخيرة — اعتمد مرة أخرى لتُعاد بلا نقاط إضافية");
    } catch {
      setProblem(LOAD_FAILED);
    } finally {
      setLoading(false);
    }
  }, [go]);

  useEffect(() => {
    if (opened) void Promise.resolve().then(() => load(opened));
  }, [opened, load]);

  // The address names the memo from its first stage on, so a reload never loses it. `null`: the router
  // takes the new address as its own; given its own state back it would put the old address on again.
  useEffect(() => {
    if (!ai.conversationId || ai.conversationId === opened) return;
    onBegun(ai.conversationId);
    window.history.replaceState(null, "", `${STAGED_PAGE}?c=${ai.conversationId}`);
  }, [ai.conversationId, opened, onBegun]);

  // A stage ended here, or this page stopped watching one that may still be at work: read the memo again.
  useEffect(() => {
    const over = ai.phase === "done" || (ai.phase === "error" && ai.code === RUN_STILL_RUNNING_CODE);
    if (!over || !ai.runId || !ai.conversationId || handled.current === ai.runId) return;
    handled.current = ai.runId;
    void load(ai.conversationId);
  }, [ai.phase, ai.code, ai.runId, ai.conversationId, load]);

  const running = ai.busy ? null : memo?.running ?? null;
  useEffect(() => {
    if (!running || !memo) return;
    const timer = setTimeout(() => void load(memo.conversationId, running.stage), WATCH_MS);
    return () => clearTimeout(timer);
  }, [running, memo, load]);

  const form = drafts.case;
  const onForm = (part: Partial<CaseForm>) => setDrafts((d) => ({ ...d, case: { ...d.case, ...part } }));
  const put = (part: Partial<Drafts>) => setDrafts((d) => ({ ...d, ...part }));

  function start(stage: StagedStage, input: Record<string, unknown>, fileIds?: string[]) {
    if (ai.busy || memo?.running) return;
    setProblem(null);
    void ai.start(SAYEGH_V2_TOOL, startInput(stage, input), memo ? { conversationId: memo.conversationId, expectedPrice: 0 } : fileIds ? { fileIds } : undefined);
  }
  /** What a screen's «اعتمد وتابع» does: writes the next stage, or opens it when it stands on these very decisions. */
  const approving = (stage: Exclude<StagedStage, "intake">, input: Record<string, unknown>) => {
    const same = sameAsApproved(memo, stage, input);
    return {
      approve: () => (same ? go(SCREEN_OF[stage]) : start(stage, input)),
      rewrites: !same && !!memo?.stages[stage],
      left: same ? undefined : memo?.left[stage],
    };
  };
  const redo = (stage: StagedStage) =>
    memo?.stages[stage] ? { left: memo.left[stage], run: (feedback: string) => start(stage, { again: true, feedback }) } : undefined;

  if (loading) return <p aria-busy="true" className={ui.muted}>جارٍ تحميل المذكرة…</p>;

  const working = ai.busy || running !== null;
  const findings = Array.isArray(noteOf(memo, "adversary").findings) ? (noteOf(memo, "adversary").findings as unknown[]).length : 0;
  const failure = ai.phase === "error" && ai.code !== RUN_STILL_RUNNING_CODE && ai.error ? (memo ? freeStageFailure(ai.error) : ai.error) : null;
  const shared = { isDark };

  return (
    <div ref={top} className="scroll-mt-24 space-y-4" dir="rtl">
      <StagedStepper at={screen} open={openScreens(memo, form, mode)} onOpen={go} disabled={working} isDark={isDark} />

      {(problem || failure) && (
        <div role="alert" className={`${ui.card} space-y-2`}>
          <p className={ui.error}>{problem ?? failure}</p>
          {problem === LOAD_FAILED && <button type="button" className={ui.button} onClick={() => void load(memo?.conversationId ?? ai.conversationId ?? opened ?? "")}>إعادة المحاولة</button>}
        </div>
      )}

      {ai.busy && <AiThinkingStage run={ai} isDark={isDark} toolLabel="الصائغ القانوني" />}
      {running && (
        <p role="status" className={`${ui.card} flex items-center gap-2 ${ui.body}`}>
          <CircleNotch size={16} className="motion-safe:animate-spin" aria-hidden="true" />
          مرحلة «{STAGED_SCREENS.find((s) => s.id === SCREEN_OF[running.stage])!.label}» قيد العمل. تُفتح نتيجتها هنا فور اكتمالها، ولك أن تغلق الصفحة وتعود إليها من سجلّك.
        </p>
      )}

      {!working && screen === "kind" && <KindScreen form={form} onForm={onForm} started={memo !== null} onMode={(m) => { if (!memo) setMode(m); go("source"); }} {...shared} />}
      {!working && screen === "source" && (
        <SourceScreen
          form={form} onForm={onForm} memo={memo} mode={mode} files={files} redo={redo("intake")} {...shared}
          onRead={() => start("intake", caseInput(form), files.attachments.map((a) => a.documentId))}
          onNext={() => go("facts")}
        />
      )}
      {!working && screen === "facts" && <FactsScreen form={form} onForm={onForm} memo={memo} {...approving("issues", caseInput(form))} {...shared} />}

      {!working && memo && screen === "issues" && memo.stages.issues && (
        <>
          <IssuesScreen memo={memo} value={drafts.analysis} onChange={(analysis) => put({ analysis })} {...shared} />
          <StageActions {...approving("sources", analysisInput(drafts.analysis))} blockedBy={blocked.analysis(drafts.analysis)} redo={redo("issues")} {...shared} />
        </>
      )}
      {!working && memo && screen === "sources" && memo.stages.sources && (
        <>
          <SourcesScreen memo={memo} value={drafts.write} onChange={(write) => put({ write })} {...shared} />
          <StageActions {...approving("write", writeInput(drafts.write))} blockedBy={blocked.sources(memo, drafts.write)} redo={redo("sources")} {...shared} />
        </>
      )}
      {!working && memo && screen === "write" && memo.stages.write && (
        <>
          <MemoScreen memo={memo} stage="write" {...shared} />
          <StageActions {...approving("extraction", {})} redo={redo("write")} {...shared} />
        </>
      )}
      {!working && memo && screen === "extraction" && memo.stages.extraction && (
        <>
          <ExtractionScreen memo={memo} value={drafts.adversary} onChange={(adversary) => put({ adversary })} {...shared} />
          <StageActions label="تابع إلى سدّ الفجوات" approve={() => go("gaps")} redo={redo("extraction")} {...shared} />
        </>
      )}
      {!working && memo && screen === "gaps" && memo.stages.extraction && (
        <>
          <GapsScreen memo={memo} value={drafts.adversary} onChange={(adversary) => put({ adversary })} {...shared} />
          <StageActions {...approving("adversary", adversaryInput(drafts.adversary))} blockedBy={blocked.own(drafts.adversary.gap_texts)} {...shared} />
        </>
      )}
      {!working && memo && screen === "adversary" && memo.stages.adversary && (
        <>
          <AdversaryScreen memo={memo} value={drafts.decisions} onChange={(decisions) => put({ decisions })} {...shared} />
          <StageActions
            {...approving("refine", refineInput(findings, drafts.decisions))} redo={redo("adversary")} {...shared}
            blockedBy={decisionsReady(findings, drafts.decisions) ? null : "قرّر في كل ملاحظة، واكتب سبب كل رفض"}
          />
        </>
      )}
      {!working && memo && screen === "refine" && memo.stages.refine && (
        <>
          <MemoScreen memo={memo} stage="refine" {...shared} />
          <StageActions approve={() => go("delivery")} redo={redo("refine")} {...shared} />
        </>
      )}
      {!working && memo && screen === "delivery" && memo.stages.refine && <DeliveryScreen memo={memo} onNajiz={() => start("najiz", {})} {...shared} />}

      <p className={`${ui.muted} print:hidden`}>
        {preview ? "للمشرف الرئيسي قبل فتحها للمحامين: تُشغَّل باسمك دون خصم نقاط. " : ""}
        ما اعتمدته محفوظ في سجلّك وتعود إليه متى شئت. أما تعديلاتك على الشاشة المفتوحة فتُحفظ حين تعتمدها.{" "}
        {/* A full load: the page starts with nothing of this memo. */}
        {memo && !working && <a href={STAGED_PAGE} className="font-bold underline underline-offset-2">ابدأ مذكرة جديدة</a>}
        {!memo && !working && <Link href="/ai/draft" className="font-bold underline underline-offset-2">عد إلى الصائغ القانوني</Link>}
      </p>
    </div>
  );
}
