"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "@/components/ThemeProvider";
import { asCitations, CitedText, SourceList, stripCitationMarkers } from "@/components/ai/CitedAnswer";
import { AI_TOOL_PAGES, aiToolLabelAr } from "@/lib/ai/toolLabels";
import { runPageView, runStatusLabelAr } from "@/lib/ai/runPageView";
import { memoHref } from "@/lib/ai/aiHistory";
import SaveToCaseButton from "@/components/ai/SaveToCaseButton";
import AiResultActions from "@/components/AiResultActions";
import { FOLLOWUPS_LABEL_AR, isUngroundedRun, UNGROUNDED_LABEL_AR, withUngroundedLabel } from "@/lib/ai/runOutputBlocks";
import { memoExportRefusal } from "@/lib/ai/memoBlanks";
import SayeghV2RunView from "@/components/ai/sayegh/SayeghV2RunView";
import SayeghV2StagesPanel from "@/components/ai/sayegh/SayeghV2StagesPanel";
import PracticalInvitation from "@/components/ai/PracticalInvitation";
import { isPracticalOutput } from "@/lib/ai/answerPresentation";
import SimResultView from "@/app/ai/wargaming/_SimResultView";
import { StoredStrengthReport } from "@/app/ai/wargaming/_StrengthPath";
import { asSimResult } from "@/app/ai/wargaming/_simResult";
import { asStrengthReport } from "@/app/ai/wargaming/_strengthReport";
import { ContractReviewReport } from "@/components/contracts/ContractReviewReport";
import { ContractReviewStages } from "@/components/contracts/ContractReviewStages";
import { asContractMap, asContractReview } from "@/components/contracts/contractReviewRun";
import { ContractDealStages } from "@/components/contracts/ContractDealStages";
import { ContractDraftView } from "@/components/contracts/ContractDraftView";
import { asContractsProDraft } from "@/components/contracts/contractsProRun";
import { storedDeal } from "@/lib/contracts/dealStaging";
import { useAiRun } from "@/hooks/useAiRun";
import ResearchResult from "@/components/legal-opinion/ResearchResult";
import { asResearch } from "@/lib/ai/legalResearch";
import StudyResult from "@/components/legal-opinion/StudyResult";
import { asStudy } from "@/lib/ai/legalStudy";
import DueDiligenceResult from "@/components/legal-opinion/DueDiligenceResult";
import { asDueDiligence } from "@/lib/ai/dueDiligence";

/**
 * /ai/runs/<id> — one AI run of the signed-in user, in plain reading: the tool,
 * its status, what was charged, and the stored output whatever the tool's shape.
 * The link target of the activity log and the bells.
 *
 * Everything comes from GET /api/v1/ai/runs/<id>, which shows a user only his
 * own row and applies runVisibility.ts. The proxy sends a signed-out visitor to
 * the login page (/ai/runs is in PROTECTED). The date is formatted here, on the
 * client, after the fetch, so it never passes through the nginx-cached SSR.
 *
 * l28 Track H (owner ٨): a run opened from «سجل أعمالك السابقة في هذه الأداة»
 * whose tool cannot redraw its own screen lands here, so the plain reading has
 * the result bar too: copy, .txt, Word (plainDocx) and print / PDF
 * (AiResultActions), beside «حفظ في القضية». The «أسئلة مقترحة» block (Track F)
 * is shown but never copied or exported.
 */

interface StoredRun {
  id: string;
  tool: string;
  /** C2: a review stopped after its map goes on in its own conversation. */
  conversation_id?: string | null;
  status: string;
  charged_points?: number | null;
  output?: unknown;
  citations?: unknown;
  error_code?: string | null;
  created_at?: string | null;
  refunded_at?: string | null;
}

type Load =
  | { state: "loading" }
  | { state: "not_found" }
  | { state: "error"; message: string }
  | { state: "loaded"; run: StoredRun };

const LOAD_ERROR = "تعذّر تحميل الطلب — حاول مرة أخرى";

async function loadRun(id: string): Promise<Load> {
  try {
    const res = await fetch(`/api/v1/ai/runs/${encodeURIComponent(id)}`, { cache: "no-store" });
    const json = (await res.json().catch(() => ({}))) as { run?: StoredRun; error?: string };
    if (res.status === 404) return { state: "not_found" };
    if (!res.ok || !json.run) return { state: "error", message: json.error || LOAD_ERROR };
    return { state: "loaded", run: json.run };
  } catch {
    return { state: "error", message: LOAD_ERROR };
  }
}

export default function AiRunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { isDark } = useTheme();
  const router = useRouter();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  /** The second stage of a review or a contract that stopped after its first. */
  const nextRun = useAiRun();

  const refresh = useCallback(() => {
    void loadRun(id).then(setLoad);
  }, [id]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const card = isDark
    ? "bg-zinc-900 border border-white/[0.06] rounded-2xl p-5"
    : "bg-white border border-zinc-200/70 rounded-2xl shadow-sm p-5";
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";
  const body = isDark ? "text-zinc-300" : "text-zinc-800";
  const heading = isDark ? "text-[#C8A762]" : "text-[#0B3D2E]";
  const button = `rounded-xl px-4 py-2 text-[13px] font-bold ${isDark ? "bg-white/[0.06] text-zinc-300" : "bg-zinc-100 text-zinc-800"}`;

  if (load.state === "loading") {
    return (
      <div className="mx-auto max-w-3xl p-4" aria-busy="true">
        <p className={`text-[13px] ${muted}`}>جارٍ التحميل…</p>
      </div>
    );
  }
  if (load.state === "not_found") {
    return (
      <div className="mx-auto max-w-3xl p-4">
        <div className={card}>
          <p className={`text-[14px] font-bold ${body}`}>غير موجود</p>
        </div>
      </div>
    );
  }
  if (load.state === "error") {
    return (
      <div className="mx-auto max-w-3xl p-4">
        <div className={`${card} space-y-3`}>
          <p role="alert" className={`text-[13px] ${isDark ? "text-red-400" : "text-red-600"}`}>{load.message}</p>
          <button type="button" onClick={refresh} className={button}>إعادة المحاولة</button>
        </div>
      </div>
    );
  }

  const { run } = load;
  const view = runPageView(run);
  const page = Object.prototype.hasOwnProperty.call(AI_TOOL_PAGES, run.tool) ? AI_TOOL_PAGES[run.tool] : null;
  const cites = view.kind === "output" || view.kind === "held" ? asCitations(run.citations) : [];
  const charged = typeof run.charged_points === "number" ? run.charged_points : 0;
  const created = run.created_at ? new Date(run.created_at) : null;
  // l23 (owner س١٣ / س١٤): a memo of the integrated drafter has its own view — the memo,
  // «تعبئة الفراغات», and the export bar only once no blank is left (SayeghV2RunView).
  const out = run.output as Record<string, unknown> | null | undefined;
  // One stage of «الصائغ المرحلي» or of a memo's review (a one-run result has no conversation): it is read and gone on with in the memo's own page.
  const stagedHref = memoHref(run.tool, run.conversation_id);
  const sayeghMemo = view.kind === "output" && run.tool === "sayegh-v2" && !stagedHref && !!out && typeof out === "object" && out.pipeline === "v2";
  // SIM-1 (owner 20 Dec 2026, A-G9): a past simulation or strength report reopens in its own screen —
  // the same cards and the same export bar (copy, Word, print, letterhead, «حفظ في القضية») as a fresh
  // one — not as the plain reading below.
  const outObj = out && typeof out === "object" ? out : null;
  const simResult = view.kind === "output" && run.tool === "wargaming" ? asSimResult(outObj) : null;
  const strengthReport = view.kind === "output" && run.tool === "analyze-strength" ? asStrengthReport(outObj) : null;
  // C1: a past contract review too — the plain reading below would print its codes («critical», «breach»).
  const contractReview = view.kind === "output" && run.tool === "contract-review" && !isPracticalOutput(run.output) ? asContractReview(outObj) : null;
  // C2: and a map whose clauses are still to be reviewed: it was paid for, and goes on from here.
  const contractMap = view.kind === "output" && run.tool === "contract-review" ? asContractMap(outObj) : null;
  // C3: a contract, and an understanding whose contract is still to be written: it was paid for, and goes on from here.
  const contractDeal = view.kind === "output" && run.tool === "contracts-pro" ? storedDeal(outObj) : null;
  const contractDraft = view.kind === "output" && run.tool === "contracts-pro" && !isPracticalOutput(run.output) ? asContractsProDraft(outObj) : null;
  // OP-2: a research, whose table is its list of sources.
  const research = view.kind === "output" && run.tool === "legal-research" ? asResearch(outObj) : null;
  // OP-3: a study, in its sections.
  const study = view.kind === "output" && run.tool === "legal-study" ? asStudy(outObj) : null;
  // OP-4: a due diligence, the same way.
  const diligence = view.kind === "output" && run.tool === "due-diligence" ? asDueDiligence(outObj) : null;
  const ownView = [stagedHref, simResult, strengthReport, contractReview, contractMap, contractDeal, contractDraft, research, study, diligence].some((v) => v !== null);
  // l21 T09 (owner س٢٢٥): a memo that still carries [....] / [يحتاج تحقق] is not court-ready.
  const notCourtReady = view.kind === "output" && !sayeghMemo && !ownView ? memoExportRefusal(run.output) : null;
  // Owner ٤١٣ option A (review I-4): a general answer with no library text behind it keeps its label here too.
  const ungrounded = view.kind === "output" && isUngroundedRun(run.output);
  // Owner v3 (09 item 3): the server stamped an individual's run practical (GET /api/v1/ai/runs/<id>
  // stripped it): plain text, no chips, no «المصادر», and the invitation to a Nezamy lawyer.
  const practical = view.kind === "output" && isPracticalOutput(run.output);
  // The answer as one text for «حفظ في القضية», copy, Word and print (the suggested questions are not part of it;
  // the ungrounded label goes first, as on the quick-answer page).
  const resultText = withUngroundedLabel(
    view.blocks
      .filter((b) => b.heading !== FOLLOWUPS_LABEL_AR)
      .map((b) => [b.heading ?? "", ...b.paragraphs.map(stripCitationMarkers), ...b.items.map((it) => `- ${stripCitationMarkers(it)}`)]
        .filter((line) => line.trim() !== "")
        .join("\n"))
      .join("\n\n"),
    run.output,
  );

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4">
      <header className={card}>
        <h1 className={`text-[17px] font-black ${isDark ? "text-white" : "text-[#0B3D2E]"}`}>{aiToolLabelAr(run.tool)}</h1>
        <dl className={`mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[12px] ${muted}`}>
          <div className="flex gap-1">
            <dt>الحالة:</dt>
            <dd className="font-bold">{runStatusLabelAr(run.status)}</dd>
          </div>
          <div className="flex gap-1">
            <dt>النقاط المخصومة:</dt>
            <dd className="font-bold">
              {charged.toLocaleString("ar-SA")}
              {run.refunded_at ? " (أُعيدت)" : ""}
            </dd>
          </div>
          {created && !Number.isNaN(created.getTime()) && (
            <div className="flex gap-1">
              <dt>التاريخ:</dt>
              <dd className="font-bold">{created.toLocaleString("ar-SA", { dateStyle: "medium", timeStyle: "short" })}</dd>
            </div>
          )}
        </dl>
      </header>

      {view.message && (
        <div className={`${card} space-y-3`}>
          <p
            role={view.kind === "failed" ? "alert" : undefined}
            className={`text-[13px] leading-relaxed ${view.kind === "failed" ? (isDark ? "text-red-400" : "text-red-600") : body}`}
          >
            {view.message}
          </p>
          {view.kind === "running" && (
            <button type="button" onClick={refresh} className={button}>تحديث</button>
          )}
        </div>
      )}

      {notCourtReady && (
        <p role="alert" className={`${card} text-[13px] font-bold leading-relaxed ${isDark ? "text-amber-300" : "text-amber-800"}`}>
          {notCourtReady}
        </p>
      )}

      {stagedHref && (
        <div className={`${card} space-y-3`}>
          <p className={`text-[13px] leading-relaxed ${body}`}>{run.tool === "brief-check" ? "هذه مراجعة تُعرض على فقرات المذكرة." : "هذه مرحلة من مذكرة تُكتب مرحلة بمرحلة."}</p>
          <Link href={stagedHref} className={`inline-block ${button}`}>افتح المذكرة</Link>
        </div>
      )}

      {sayeghMemo && <SayeghV2RunView runId={run.id} output={out as Record<string, unknown>} cites={cites} isDark={isDark} />}

      {/* owner 20 Dec 2026 (release T1): what each stage produced — any state, so a running run shows
          its stages so far and a failed one the stages it reached. */}
      {run.tool === "sayegh-v2" && !stagedHref && <SayeghV2StagesPanel runId={run.id} cites={cites} isDark={isDark} />}

      {simResult && (
        <SimResultView result={simResult} cites={cites} isDark={isDark} chargedPoints={charged} runId={run.id} onReset={() => router.push("/ai/wargaming?path=full")} />
      )}
      {strengthReport && (
        <StoredStrengthReport report={strengthReport} cites={cites} isDark={isDark} chargedPoints={charged} runId={run.id} onReset={() => router.push("/ai/wargaming?path=strength")} />
      )}
      {contractReview && (
        <ContractReviewReport review={contractReview} isDark={isDark} chargedPoints={charged} runId={run.id} onRestart={() => router.push("/ai/contracts?mode=review")} />
      )}

      {research && (
        <ResearchResult research={research} cites={cites} chargedPoints={charged} runId={run.id} onRestart={() => router.push("/ai/legal-opinion")} restartLabel="بحث جديد" isDark={isDark} />
      )}

      {study && (
        <StudyResult study={study} checks={outObj?.citation_check} cites={cites} chargedPoints={charged} runId={run.id} onRestart={() => router.push("/ai/legal-opinion")} restartLabel="دراسة جديدة" isDark={isDark} />
      )}

      {diligence && (
        <DueDiligenceResult memo={diligence} checks={outObj?.citation_check} cites={cites} chargedPoints={charged} runId={run.id} onRestart={() => router.push("/ai/legal-opinion")} restartLabel="مذكرة جديدة" isDark={isDark} />
      )}

      {contractMap && run.conversation_id && (
        <ContractReviewStages
          map={contractMap}
          conversationId={run.conversation_id}
          run={nextRun}
          chargedPoints={charged}
          onRestart={() => router.push("/ai/contracts?mode=review")}
          isDark={isDark}
        />
      )}

      {contractDraft && (
        <ContractDraftView draft={contractDraft} chargedPoints={charged} creditUsed={false} runId={run.id} onRestart={() => router.push("/ai/contracts")} isDark={isDark} />
      )}
      {contractDeal && run.conversation_id && (
        <ContractDealStages
          deal={contractDeal}
          conversationId={run.conversation_id}
          run={nextRun}
          chargedPoints={charged}
          creditUsed={false}
          onRestart={() => router.push("/ai/contracts")}
          isDark={isDark}
        />
      )}

      {!sayeghMemo && !ownView && view.blocks.length > 0 && (
        <div className={`${card} space-y-4`}>
          {ungrounded && (
            <p role="note" className={`rounded-xl border px-3 py-2 text-[12px] font-bold ${isDark ? "border-amber-900/40 bg-amber-900/10 text-amber-400" : "border-amber-200 bg-amber-50 text-amber-700"}`}>
              {UNGROUNDED_LABEL_AR}
            </p>
          )}
          {view.blocks.map((b, i) => (
            <section key={i} className="space-y-1.5">
              {b.heading && <h2 className={`text-[13px] font-black ${heading}`}>{b.heading}</h2>}
              {b.paragraphs.map((p, j) =>
                practical ? (
                  <p key={j} className={`whitespace-pre-wrap text-[13px] leading-relaxed ${body}`}>{p}</p>
                ) : (
                  <CitedText key={j} text={p} cites={cites} isDark={isDark} className={`text-[13px] leading-relaxed ${body}`} />
                ),
              )}
              {b.items.length > 0 && (
                <ul className={`list-disc space-y-1 pr-5 text-[13px] leading-relaxed ${body}`}>
                  {b.items.map((it, j) => (
                    <li key={j}>{practical ? it : <CitedText text={it} cites={cites} isDark={isDark} />}</li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}

      {view.kind === "output" && !sayeghMemo && !ownView && view.blocks.length > 0 && (
        <SaveToCaseButton
          text={resultText}
          title={aiToolLabelAr(run.tool)}
          runId={run.id}
        />
      )}

      {/* l28 Track H: copy, Word and print beside «حفظ في القضية» (a memo that still has blanks is not exported). */}
      {view.kind === "output" && !sayeghMemo && !ownView && !notCourtReady && resultText.trim() !== "" && (
        <AiResultActions
          text={resultText}
          filename={`nzamy-${run.tool}`}
          title={aiToolLabelAr(run.tool)}
          showCollector={false}
          showSaveToCase={false}
          runId={run.id}
        />
      )}

      {practical && <PracticalInvitation tool={run.tool} runId={run.id} isDark={isDark} />}

      {!practical && !strengthReport && !research && !study && !diligence && cites.length > 0 && (
        <div className={`${card} space-y-2`}>
          <h2 className={`text-[13px] font-black ${heading}`}>المصادر</h2>
          <SourceList cites={cites} isDark={isDark} />
        </div>
      )}

      {page && (
        <Link href={page} className={`inline-block ${button}`}>افتح الأداة</Link>
      )}
    </div>
  );
}
