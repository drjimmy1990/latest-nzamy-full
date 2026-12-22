"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CircleNotch } from "@phosphor-icons/react";
import { AiThinkingStage } from "@/components/ai/AiThinkingStage";
import { ConfirmText, MemoIntake } from "@/components/ai/memoReview/MemoIntake";
import { MemoWorkspace } from "@/components/ai/memoReview/MemoWorkspace";
import { keepDecisions, keptDecisions, type Decision } from "@/components/ai/memoReview/memoReviewState";
import { BLANK_CASE, caseFields, type CaseForm } from "@/components/ai/memoReview/memoReviewView";
import { stagedUi } from "@/components/ai/sayegh/staged/StagedParts";
import { useAiRun } from "@/hooks/useAiRun";
import { useOrderAttachments } from "@/hooks/useOrderAttachments";
import { RUN_STILL_RUNNING_CODE } from "@/lib/ai/aiRunClient";
import { BRIEF_REVIEW_HREF } from "@/app/ai/draft/_tab";
import { MEMO_REVIEW_PAGE, MEMO_REVIEW_PATH, type MemoStage } from "@/lib/ai/memoReview";
import type { MemoReviewView } from "@/lib/ai/memoReviewRead";
import { freeStageFailure } from "@/lib/ai/runErrors";
import { BRIEF_CHECK_PRICE } from "@/lib/ai/tools";

/**
 * «مراجعة المذكرة فقرة فقرة» (owner v10, memo-review.html): the memo read or pasted, reviewed, then worked on in
 * the same screen. The memo and its notes are kept on the server; what he does with them is this tab's, and the
 * page says so.
 */

const LOAD_FAILED = "تعذّر تحميل المراجعة — حاول بعد قليل";
const WATCH_FAILED = "تعذّر تحديث حالة المراجعة — تُعاد المحاولة تلقائياً";
const NOTHING_KEPT = "لا توجد مراجعة محفوظة بهذا العنوان — ابدأها من جديد";
/** How often a run started elsewhere is looked at again. */
const WATCH_MS = 6000;
const AT_WORK: Readonly<Record<MemoStage, string>> = { read: "تُقرأ المذكرة من ملفها", review: "تُراجع المذكرة", edit: "تُعاد كتابة الفقرة التي طلبتها" };

const tab = (): Storage | null => {
  try { return window.sessionStorage; } catch { return null; }
};

export default function MemoReviewStudio({ page, conversation, onBegun, preview, isDark }: {
  /** The key it stands under (stagedView.pageKey). */
  page: string;
  /** The memo the page was opened on; read once, for the address changes when a memo begins here. */
  conversation: string | null;
  /** A memo began on this page. */
  onBegun: (page: string, conversation: string) => void;
  preview: boolean;
  isDark: boolean;
}) {
  const ui = stagedUi(isDark);
  const ai = useAiRun();
  const files = useOrderAttachments();
  const [opened] = useState(conversation);
  const [memo, setMemo] = useState<MemoReviewView | null>(null);
  const [form, setForm] = useState<CaseForm>(BLANK_CASE);
  /** The memo as he typed it, or as he corrects what was read; null until one of the two. */
  const [text, setText] = useState<string | null>(null);
  const [decisions, setDecisions] = useState<Decision[] | null>(null);
  const [kept, setKept] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  /** The memo the page was opened on is still to be read. */
  const [unopened, setUnopened] = useState(opened !== null);
  /** The last run started here whose memo was read after it. */
  const [readRun, setReadRun] = useState<string | null>(null);
  const [misses, setMisses] = useState(0);

  /** The memo as the server keeps it now. Until it answers, nothing may be started: it could be paid for again. */
  const load = useCallback(async (id: string, { run, watched }: { run?: string; watched?: MemoReviewView["running"] } = {}) => {
    const missed = (why?: string) => {
      setProblem(watched ? WATCH_FAILED : why || LOAD_FAILED);
      setMisses((n) => n + 1);
    };
    try {
      const res = await fetch(`/api/v1/ai/memo-review/${encodeURIComponent(id)}`, { cache: "no-store" });
      const json = (await res.json().catch(() => ({}))) as Partial<MemoReviewView> & { error?: string };
      if (res.status === 404) {
        setMemo(null);
        setProblem(NOTHING_KEPT);
      } else if (!res.ok || !json.case) {
        return missed(json.error);
      } else {
        const next = json as MemoReviewView;
        setMemo(next);
        if (next.read) setText((t) => t ?? next.read!.paragraphs.join("\n\n"));
        setDecisions((d) => d ?? keptDecisions(tab(), id));
        const ended = watched && !next.running && (watched.stage === "edit" ? next.edit?.runId !== watched.runId : !next[watched.stage]);
        setProblem(ended ? "لم يكتمل الطلب الأخير، وبقيت المذكرة كما كانت قبله — أعده بلا نقاط إضافية" : null);
      }
      setUnopened(false);
      if (run) setReadRun(run);
    } catch {
      missed();
    }
  }, []);

  useEffect(() => {
    if (opened) void Promise.resolve().then(() => load(opened));
  }, [opened, load]);

  // `null`: the router takes the new address as its own; given its own state back it would put the old address on again.
  useEffect(() => {
    if (!ai.conversationId || ai.conversationId === opened) return;
    onBegun(page, ai.conversationId);
    window.history.replaceState(null, "", `${MEMO_REVIEW_PAGE}?c=${ai.conversationId}`);
  }, [page, ai.conversationId, opened, onBegun]);

  // A run ended here, or this page stopped watching one that may still be at work: read the memo again.
  const over = !!ai.runId && !!ai.conversationId && (ai.phase === "done" || (ai.phase === "error" && ai.code === RUN_STILL_RUNNING_CODE));
  const unread = unopened || (over && readRun !== ai.runId);
  const { runId: lastRun, conversationId: lastMemo } = ai;
  useEffect(() => {
    if (over && lastRun && lastMemo && readRun !== lastRun) void Promise.resolve().then(() => load(lastMemo, { run: lastRun }));
  }, [over, lastRun, lastMemo, readRun, load]);
  const readAgain = () => {
    setProblem(null);
    if (over && ai.conversationId && ai.runId) void load(ai.conversationId, { run: ai.runId });
    else if (opened) void load(opened);
  };

  const running = ai.busy ? null : memo?.running ?? null;
  useEffect(() => {
    if (!running || !memo) return;
    const timer = setTimeout(() => void load(memo.conversationId, { watched: running }), WATCH_MS);
    return () => clearTimeout(timer);
  }, [running, memo, misses, load]);

  const working = ai.busy || running !== null || unread;

  function start(stage: MemoStage, input: Record<string, unknown>, fileIds?: string[]) {
    if (working || memo?.running) return;
    setProblem(null);
    void ai.start("brief-check", { ...input, path: MEMO_REVIEW_PATH, stage }, memo ? { conversationId: memo.conversationId, expectedPrice: 0 } : fileIds ? { fileIds } : undefined);
  }
  function decide(list: Decision[]) {
    if (!memo) return;
    setDecisions(list);
    setKept(keepDecisions(tab(), memo.conversationId, list));
  }

  const failure = ai.phase === "error" && !over && ai.error ? (memo ? freeStageFailure(ai.error, ai.code) : ai.error) : null;
  const thinking = ai.busy ? <AiThinkingStage run={ai} isDark={isDark} toolLabel="مراجعة المذكرة" /> : null;
  const review = memo?.review ?? null;
  const news = (
    <>
      {(problem || failure) && (
        <div role="alert" className={`${ui.card} space-y-2`}>
          <p className={ui.error}>{problem ?? failure}</p>
          {unread && problem && <button type="button" className={ui.button} onClick={readAgain}>إعادة المحاولة</button>}
        </div>
      )}
      {thinking}
    </>
  );

  return (
    <div className="space-y-4" dir="rtl">
      {!review && news}
      {unread && !problem && !review && <p aria-busy="true" className={ui.muted}>جارٍ تحميل المراجعة…</p>}
      {running && (
        <p role="status" className={`${ui.card} flex items-center gap-2 ${ui.body}`}>
          <CircleNotch size={16} className="motion-safe:animate-spin" aria-hidden="true" />
          {AT_WORK[running.stage]} الآن. تظهر النتيجة هنا فور اكتمالها، ولك أن تغلق الصفحة وتعود إليها من سجلّك.
        </p>
      )}

      {!working && !memo && (
        <MemoIntake
          form={form} onForm={(part) => setForm((f) => ({ ...f, ...part }))} text={text ?? ""} onText={setText} files={files} isDark={isDark}
          onRead={() => start("read", caseFields(form), files.attachments.map((a) => a.documentId))}
          onReview={() => start("review", { ...caseFields(form), text })}
        />
      )}
      {!working && memo?.read && !review && (
        <ConfirmText unreadable={memo.read.unreadable} text={text ?? ""} onText={setText} isDark={isDark} onReview={() => start("review", { ...memo.case, text })} />
      )}
      {memo && review && decisions && (
        <>
          {!kept && <p role="alert" className={`${ui.card} ${ui.warn}`}>متصفحك لا يحفظ ما تفعله هنا: نزّل المذكرة قبل أن تغلق الصفحة.</p>}
          <MemoWorkspace
            memo={memo} review={review} decisions={decisions} onDecisions={decide} isDark={isDark}
            busy={working} news={news} onAsk={(input) => start("edit", input)}
          />
        </>
      )}

      <p className={`${ui.muted} print:hidden`}>
        {preview ? "للمشرف الرئيسي قبل فتحها للمحامين: تُشغَّل باسمك دون خصم نقاط. " : `${BRIEF_CHECK_PRICE.toLocaleString("ar-SA")} نقطة للمراجعة كلها، وإعادة كتابة فقراتها بلا نقاط إضافية. `}
        المذكرة وملاحظاتها محفوظة في سجلّك. أما ما تطبّقه وتعدّله فيبقى في هذه النافذة من متصفحك وحدها: نزّل المذكرة قبل أن تغلقها.{" "}
        {/* A full load: the page starts with nothing of this memo. */}
        {memo && !working && <a href={MEMO_REVIEW_PAGE} className="font-bold underline underline-offset-2">راجع مذكرة أخرى</a>}
        {!memo && !working && <Link href={BRIEF_REVIEW_HREF} className="font-bold underline underline-offset-2">عد إلى المراجعة السريعة</Link>}
      </p>
    </div>
  );
}
