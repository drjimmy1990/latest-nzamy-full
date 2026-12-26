"use client";

import { useEffect, useRef, useState } from "react";
import {
  Sparkle, CheckCircle, XCircle, Plus, Trash, Warning, FileDoc, Gavel, ArrowCounterClockwise, PencilSimple,
} from "@phosphor-icons/react";
import { useAiRun } from "@/hooks/useAiRun";
import AiResultActions from "@/components/AiResultActions";
import InsertFromLibraryButton from "@/components/library/InsertFromLibraryButton";
import ArticleRefAssist from "@/components/ai/ArticleRefAssist";
import { DRAFT_FACTS_MAX } from "@/lib/ai/tools";
import CitationCheckList from "@/components/ai/CitationCheckList";
import { AiThinkingStage } from "@/components/ai/AiThinkingStage";
import LibraryToolRefusalNote from "@/components/ai/LibraryToolRefusalNote";
import { libraryToolRefusal } from "@/lib/ai/libraryToolRefusal";
import { freeStageFailure } from "@/lib/ai/runErrors";
import { aiToolLabelAr } from "@/lib/ai/toolLabels";
import { RUN_HELD_MESSAGE_AR } from "@/lib/ai/runPageView";
import { RUN_STILL_RUNNING_CODE } from "@/lib/ai/aiRunClient";
import { CitedText, SourceList, asCitations } from "@/components/ai/CitedAnswer";
import { DRAFT_KINDS, draftKindPrice, type DraftKindId } from "@/lib/ai/draftKinds";
import FounderCreditChoice from "@/components/membership/FounderCreditChoice";
import { creditKindForRun, founderCreditChoiceKey, FOUNDER_DRAFTING_WORK_PRICE_TEXT, FOUNDER_CREDIT_USED_TEXT } from "@/lib/membership/founderPlan";
import {
  analysisInput, asDraftAnalysis, asEditedSection, asPleading, canAnalyse, draftBlocker, draftInput, pleadingBlocks, pleadingText, struckRefs,
  sectionEditInput, withEditedSections,
  type DraftAnalysis, type EditedSection, type WizardFacts,
} from "@/components/draft/legalDraft";
import {
  NO_SECTION_EDITS, SECTION_EDITS_INCLUDED_DEFAULT, SECTION_INSTRUCTION_MAX, asSectionEditCounts, sectionEditAllowanceText, sectionEditLimitText,
  sectionEditPriceText, sectionEditQuote, sectionEditsIncludedFrom, withSectionEdit, type SectionEditCounts,
} from "@/lib/ai/sectionEdits";
import { aiSkippedNote } from "@/components/ai/aiReadable";
import { AI_TEXT_FILES_ON } from "@/lib/ai/aiTextFilesFlag";
import ToolPointsAvailable from "@/components/payments/ToolPointsAvailable";
import AiPointsBar from "@/components/ai/AiPointsBar";

/**
 * StepAiDraft — L14 الصائغ القانوني (plan §5 wave 5; owner LIVE-F02 and
 * NOTE-22): the pleading is written by the AI by default, in two steps of
 * one paid work —
 *
 *   1. «تحليل الوقائع»: facts, issues and proposed defences, which the lawyer
 *      keeps, rejects or edits (the StepDefenses look);
 *   2. «اكتب المذكرة»: the pleading from what he kept, grounded in the library
 *      and checked against it (citation_check).
 *
 * The price is charged once, on the analysis; the draft is free, and a failed
 * draft is tried again free. A review by the Nzamy team is a separate,
 * optional order below this card (the page renders it), never the default.
 *
 * A founder lawyer may pay the analysis with one of his drafting works
 * instead (P3 «استخدم رصيد باقة المؤسس»): FounderCreditChoice, shown only for
 * a kind that spends a work; the draft (turn 1) never sends useCredit.
 *
 * Owner ٤١٠ «عدّل هذا القسم»: once written, each section may be rewritten on
 * its own (a later run of the same conversation). Owner ١٦٦ (batch l13): the
 * edits are included in the memo price up to the admin's number (5), and the
 * next one is refused (src/lib/ai/sectionEdits.ts); the screen shows how many
 * are left, read with the prices from /api/v1/pricing/draft-prices, and sends
 * the price (0) as `expectedPrice`. Never a founder credit.
 */

interface Props {
  isDark: boolean;
  kind: DraftKindId;
  /**
   * l11 (T8-Q511a): the wizard's own fields, kept instead of the analysis
   * input when the analysis is refused for insufficient points; the page
   * puts them back after a top-up (useToolDraft "legal-drafter").
   */
  draftState?: Record<string, unknown>;
  facts: WizardFacts;
  fileIds: string[];
  skippedFiles: string[];
  /** The pleading as text once written ("" before): the optional team review carries it. */
  onPleading: (text: string) => void;
  /**
   * The analysis cannot run for this account: the tool is switched off (`tool_off`), or the
   * library's AI tier refused it (`library_tier`: the account type may run it, but the
   * library's Pro rule stands). The page offers the team order instead, with a note for the latter.
   */
  onToolOff: (code: "tool_off" | "library_tier") => void;
}

export function StepAiDraft({ isDark, kind, draftState, facts, fileIds, skippedFiles, onPleading, onToolOff }: Props) {
  const analysis = useAiRun();
  const writing = useAiRun();
  const [sent, setSent] = useState<Record<string, unknown> | null>(null);
  // The lawyer's copy of the analysis; until he edits it, the analysis as read.
  const [changes, setChanges] = useState<DraftAnalysis | null>(null);
  // N01-24: «إدراج من مسودة المكتبة / مجلداتي» inserts at this box's cursor.
  const factsRef = useRef<HTMLTextAreaElement>(null);
  // Driven by FounderCreditChoice: false whenever it is hidden.
  const [useCredit, setUseCredit] = useState(false);
  // Owner ٤١٠: the section edits of this memo.
  const editing = useAiRun();
  const [draftSent, setDraftSent] = useState<Record<string, unknown> | null>(null);
  const [edits, setEdits] = useState<Record<number, EditedSection>>({});
  const [editCites, setEditCites] = useState<Record<number, ReturnType<typeof asCitations>>>({});
  const [editCounts, setEditCounts] = useState<SectionEditCounts>(NO_SECTION_EDITS);
  const [editOpen, setEditOpen] = useState<number | null>(null);
  const [instruction, setInstruction] = useState("");
  const pendingEdit = useRef<{ index: number; price: number } | null>(null);

  const spec = DRAFT_KINDS[kind];
  // l12 (owner N6): the price is the admin's setting, read from the server;
  // until it answers, the code default. The price SHOWN is always sent as
  // expectedPrice, so a price the lawyer did not see is refused uncharged
  // (409 price_changed) — and the screen then reads the prices again.
  const [serverPrices, setServerPrices] = useState<Partial<Record<string, number>> | null>(null);
  const [pricesRead, setPricesRead] = useState(0);
  // Owner ١٦٦ (l13): the memo's included edits, the admin setting; the code default until the server answers.
  const [revisionsIncluded, setRevisionsIncluded] = useState(SECTION_EDITS_INCLUDED_DEFAULT);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/pricing/draft-prices", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body: { prices?: unknown; revisions_included?: unknown } | null) => {
        if (!cancelled && body && body.revisions_included !== undefined) {
          setRevisionsIncluded(sectionEditsIncludedFrom({ included: body.revisions_included }));
        }
        const prices = body?.prices;
        if (!cancelled && prices && typeof prices === "object" && !Array.isArray(prices)) {
          setServerPrices(prices as Partial<Record<string, number>>);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [pricesRead]);
  const kindPrice = draftKindPrice(kind, serverPrices ?? undefined);
  const read = analysis.phase === "done" ? asDraftAnalysis(analysis.output) : null;
  const edited = read ? changes ?? read : null;
  const sourcesA = asCitations(analysis.citations);
  const struck = read ? struckRefs(analysis.output) : [];
  const draftOnly = writing.phase === "done" ? asPleading(writing.output) : null;
  // The memo with its edited sections in place: shown, copied and exported.
  const pleading = draftOnly ? withEditedSections(draftOnly, edits) : null;
  const sourcesB = asCitations(writing.citations);
  const blocker = edited ? draftBlocker(edited) : null;
  const written = pleading ? pleadingText(pleading) : "";
  useEffect(() => { onPleading(written); }, [written, onPleading]);
  // A section edit settled: put it in place and count it at the price confirmed
  // (the server refused any other). A refusal with the server's counts resyncs.
  useEffect(() => {
    const pending = pendingEdit.current;
    if (!pending) return;
    if (editing.phase === "done") {
      const edit = asEditedSection(editing.output);
      pendingEdit.current = null;
      if (edit && edit.index === pending.index) {
        setEdits((e) => ({ ...e, [edit.index]: edit }));
        setEditCites((c) => ({ ...c, [edit.index]: asCitations(editing.citations) }));
        setEditCounts((c) => withSectionEdit(c, pending.index, pending.price));
        setEditOpen(null);
        setInstruction("");
      }
    } else if (editing.phase === "error") {
      pendingEdit.current = null;
      const counts = asSectionEditCounts(editing.details?.sectionEdits);
      if (counts) setEditCounts(counts);
    }
  }, [editing.phase, editing.output, editing.citations, editing.details]);
  // l12 (N6): the admin changed the price since this screen read it — read it again
  useEffect(() => {
    if (analysis.code === "price_changed") setPricesRead((n) => n + 1);
  }, [analysis.code]);
  const toolOff = analysis.code === "tool_off" || analysis.code === "library_tier" ? analysis.code : null;
  useEffect(() => { if (toolOff) onToolOff(toolOff); }, [toolOff, onToolOff]);
  // The analysis is fixed while the draft is written and once it exists: the
  // work is one analysis and one draft (a third run is refused).
  const locked = writing.busy || !!pleading;
  // The analysis is the work's first turn; every kind spends a work (owner ٤١٠).
  const creditEligible = creditKindForRun("legal-drafter", analysisInput(facts), 0) === "drafting_work";
  // Before the analysis settles, the choice; after it, what the server charged.
  const paidByCredit = analysis.phase === "done" || analysis.phase === "review" ? analysis.creditUsed : useCredit && creditEligible;

  const card = isDark ? "bg-zinc-900 border border-white/[0.06] rounded-2xl" : "bg-white border border-zinc-200/70 rounded-2xl";
  const muted = isDark ? "text-zinc-500" : "text-zinc-400";
  const field = `w-full rounded-xl p-2.5 text-[12px] border ${isDark ? "bg-zinc-950 border-white/[0.07] text-zinc-200" : "bg-white border-zinc-200 text-zinc-800"}`;

  function startAnalysis() {
    const input = analysisInput(facts);
    setSent(input);
    setChanges(null);
    writing.reset();
    setDraftSent(null);
    resetEdits();
    void analysis.start(
      "legal-drafter",
      input,
      { fileIds, ...(useCredit && creditEligible ? { useCredit: true } : {}), expectedPrice: kindPrice },
      draftState,
    );
  }

  function startDraft() {
    if (!sent || !edited || blocker || !analysis.conversationId) return;
    const input = draftInput(sent, edited, sourcesA);
    setDraftSent(input);
    void writing.start("legal-drafter", input, { conversationId: analysis.conversationId });
  }

  function resetEdits() {
    editing.reset();
    pendingEdit.current = null;
    setEdits({});
    setEditCites({});
    setEditCounts(NO_SECTION_EDITS);
    setEditOpen(null);
    setInstruction("");
  }

  // Owner ٤١٠: the price shown is the price sent; the server refuses another.
  function startEdit(index: number) {
    if (!pleading || !draftSent || !analysis.conversationId || editing.busy) return;
    const text = instruction.trim();
    if (!text) return;
    const quote = sectionEditQuote(editCounts, index, revisionsIncluded);
    if (quote.limitReached) return;
    pendingEdit.current = { index, price: quote.price };
    void editing.start("legal-drafter", sectionEditInput(draftSent, pleading, index, text), {
      conversationId: analysis.conversationId,
      expectedPrice: quote.price,
    });
  }

  const update = (patch: Partial<DraftAnalysis>) => { if (edited) setChanges({ ...edited, ...patch }); };

  // OWN18-04 / row 1.2 (owner v10, 19 Dec 2026): the points are read again when any of the three runs starts or ends.
  const pointsRecheck = `${analysis.phase}|${writing.phase}|${editing.phase}`;

  return (
    <div className="space-y-4" dir="rtl">
      {/* OWN18-04: the quota, the points and this work's cost, from the server; no price when a founder credit pays, nor once the analysis is paid (the memo and its edits are in it). */}
      <AiPointsBar tool="legal-drafter" query={`kind=${encodeURIComponent(kind)}`} paidByCredit={paidByCredit} alreadyPaid={edited !== null} recheck={pointsRecheck} />
      <div className={`${card} p-5 space-y-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className={`flex items-center gap-2 text-[15px] font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>
              <Sparkle size={16} weight="fill" className="text-[#C8A762]" /> الصياغة بالذكاء الاصطناعي — {spec.label}
            </h2>
            <p className={`text-[12px] ${muted}`}>
              خطوتان: يحلّل الوقائع ويقترح المسائل والدفوع فتراجعها، ثم يكتب المذكرة مما اعتمدته، مستنداً إلى المكتبة القانونية.
            </p>
          </div>
          <span className="rounded-full border border-[#C8A762]/30 bg-[#C8A762]/10 px-3 py-1 text-[11px] font-bold text-[#C8A762]">
            {paidByCredit ? `${FOUNDER_DRAFTING_WORK_PRICE_TEXT}، تشمل التحليل والصياغة` : `${kindPrice.toLocaleString("ar-SA")} نقطة — تشمل التحليل والصياغة`}
          </span>
          {!paidByCredit && <ToolPointsAvailable tool="legal-drafter" price={edited ? null : kindPrice} className="text-[11px]" recheck={pointsRecheck} />}
        </div>

        {/* ── 1. the analysis ─────────────────────────────────────────── */}
        {!edited && (
          <div className="space-y-3">
            {skippedFiles.length > 0 && (
              <p className={`text-[11px] ${isDark ? "text-amber-400" : "text-amber-700"}`}>
                {AI_TEXT_FILES_ON
                  ? aiSkippedNote(skippedFiles)
                  : `لا يقرأ الذكاء الاصطناعي ملفات Word؛ لن تُرسل: ${skippedFiles.join("، ")}. أرفقها PDF إن كانت فيها الوقائع.`}
              </p>
            )}
            {!canAnalyse(facts) && (
              <p className={`text-[11px] ${isDark ? "text-amber-400" : "text-amber-700"}`}>
                {AI_TEXT_FILES_ON
                  ? "اكتب الوقائع (٣٠ حرفاً على الأقل) أو أرفق مستنداتها في الخطوة السابقة."
                  : "اكتب الوقائع (٣٠ حرفاً على الأقل) أو أرفق مستنداتها بصيغة PDF أو صورة في الخطوة السابقة."}
              </p>
            )}
            <RunStatus isDark={isDark} run={analysis} />
            {/* While a run may still be going, another press is a second charge. */}
            {analysis.code !== RUN_STILL_RUNNING_CODE && (<>
            <FounderCreditChoice key={founderCreditChoiceKey(analysis.phase, analysis.creditUsed, analysis.runId)} kind="drafting_work" value={useCredit} onChange={setUseCredit} eligible={creditEligible} isDark={isDark} disabled={analysis.busy} />
            <button
              type="button"
              onClick={startAnalysis}
              disabled={analysis.busy || !canAnalyse(facts)}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0B3D2E] px-6 py-3 text-[13px] font-bold text-white shadow-md disabled:opacity-40"
            >
              <Sparkle size={15} /> {analysis.busy ? "جارٍ التحليل..." : analysis.phase === "error" ? "أعد التحليل" : "تحليل الوقائع"}
            </button>
            </>)}
          </div>
        )}

        {edited && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <p className={`text-[12px] font-bold ${isDark ? "text-emerald-400" : "text-emerald-700"}`}>
                التحليل جاهز — راجعه وعدّله، فالمذكرة تُكتب مما تعتمده هنا وحده.
              </p>
              {analysis.creditUsed
                ? <span className={`text-[11px] ${muted}`}>{FOUNDER_CREDIT_USED_TEXT}</span>
                : analysis.chargedPoints > 0 && <span className={`text-[11px] ${muted}`}>خُصمت {analysis.chargedPoints.toLocaleString("ar-SA")} نقطة</span>}
            </div>

            <div className="block space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="draft-facts-summary" className={`text-[12px] font-semibold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>الوقائع كما ستُكتب في المذكرة</label>
                <InsertFromLibraryButton isDark={isDark} targetRef={factsRef} value={edited.facts_summary} onChange={(v) => update({ facts_summary: v })} disabled={locked} maxLength={DRAFT_FACTS_MAX} />
                <ArticleRefAssist isDark={isDark} targetRef={factsRef} value={edited.facts_summary} onChange={(v) => update({ facts_summary: v })} disabled={locked} maxLength={DRAFT_FACTS_MAX} />
              </div>
              <textarea id="draft-facts-summary" ref={factsRef} rows={7} value={edited.facts_summary} onChange={(e) => update({ facts_summary: e.target.value })} className={field} disabled={locked} />
            </div>

            <section className="space-y-2">
              <h3 className={`text-[12px] font-bold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>المسائل محل النزاع</h3>
              {edited.issues.map((issue, n) => (
                <div key={n} className={`rounded-xl border p-3 space-y-2 ${isDark ? "border-white/[0.06]" : "border-zinc-100"}`}>
                  <div className="flex items-center gap-2">
                    <span className={`text-[11px] font-black ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>{(n + 1).toLocaleString("ar-SA")}</span>
                    <input value={issue.title} onChange={(e) => update({ issues: edited.issues.map((x, i) => (i === n ? { ...x, title: e.target.value } : x)) })} className={field} disabled={locked} />
                    <button type="button" aria-label="حذف المسألة" disabled={locked} onClick={() => update({ issues: edited.issues.filter((_, i) => i !== n) })} className="text-red-500 disabled:opacity-40"><Trash size={14} /></button>
                  </div>
                  <textarea rows={2} value={issue.detail} onChange={(e) => update({ issues: edited.issues.map((x, i) => (i === n ? { ...x, detail: e.target.value } : x)) })} className={field} disabled={locked} />
                </div>
              ))}
              {edited.issues.length < 12 && (
                <button type="button" disabled={locked} onClick={() => update({ issues: [...edited.issues, { title: "", detail: "" }] })} className={`flex items-center gap-1 text-[11px] font-semibold ${muted}`}>
                  <Plus size={12} /> أضف مسألة
                </button>
              )}
            </section>

            <section className="space-y-2">
              <h3 className={`flex items-center gap-1.5 text-[12px] font-bold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}><Gavel size={14} /> الدفوع والأسانيد المقترحة — اعتمد أو استبعد</h3>
              {edited.defenses.map((d, n) => (
                <div key={n} className={`rounded-xl border p-3 space-y-2 transition-opacity ${d.kept ? "" : "opacity-55"} ${
                  d.kept ? (isDark ? "border-emerald-500/20" : "border-emerald-200") : isDark ? "border-white/[0.06]" : "border-zinc-100"
                }`}>
                  <div className="flex items-center gap-2">
                    <button type="button" aria-label="اعتماد الدفع" disabled={locked} onClick={() => update({ defenses: edited.defenses.map((x, i) => (i === n ? { ...x, kept: true } : x)) })}
                      className={`h-7 w-7 shrink-0 rounded-lg flex items-center justify-center ${d.kept ? "bg-emerald-500 text-white" : isDark ? "bg-zinc-800 text-zinc-500" : "bg-zinc-100 text-zinc-400"}`}>
                      <CheckCircle size={13} weight="fill" />
                    </button>
                    <button type="button" aria-label="استبعاد الدفع" disabled={locked} onClick={() => update({ defenses: edited.defenses.map((x, i) => (i === n ? { ...x, kept: false } : x)) })}
                      className={`h-7 w-7 shrink-0 rounded-lg flex items-center justify-center ${!d.kept ? "bg-red-500 text-white" : isDark ? "bg-zinc-800 text-zinc-500" : "bg-zinc-100 text-zinc-400"}`}>
                      <XCircle size={13} weight="fill" />
                    </button>
                    <input value={d.title} onChange={(e) => update({ defenses: edited.defenses.map((x, i) => (i === n ? { ...x, title: e.target.value } : x)) })} className={field} disabled={locked} />
                    {d.issue !== null && <span className={`shrink-0 text-[10px] ${muted}`}>المسألة {d.issue.toLocaleString("ar-SA")}</span>}
                  </div>
                  {d.basis && <CitedText text={d.basis} cites={sourcesA} isDark={isDark} className={`text-[12px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-600"}`} />}
                </div>
              ))}
              {edited.defenses.length < 15 && (
                <button type="button" disabled={locked} onClick={() => update({ defenses: [...edited.defenses, { title: "", basis: "", issue: null, kept: true }] })} className={`flex items-center gap-1 text-[11px] font-semibold ${muted}`}>
                  <Plus size={12} /> أضف دفعاً
                </button>
              )}
            </section>

            <section className="space-y-2">
              <h3 className={`text-[12px] font-bold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>الطلبات</h3>
              {edited.requests.map((r, n) => (
                <div key={n} className="flex items-center gap-2">
                  <input value={r} onChange={(e) => update({ requests: edited.requests.map((x, i) => (i === n ? e.target.value : x)) })} className={field} disabled={locked} />
                  <button type="button" aria-label="حذف الطلب" disabled={locked} onClick={() => update({ requests: edited.requests.filter((_, i) => i !== n) })} className="text-red-500 disabled:opacity-40"><Trash size={14} /></button>
                </div>
              ))}
              {edited.requests.length < 10 && (
                <button type="button" disabled={locked} onClick={() => update({ requests: [...edited.requests, ""] })} className={`flex items-center gap-1 text-[11px] font-semibold ${muted}`}>
                  <Plus size={12} /> أضف طلباً
                </button>
              )}
            </section>

            {edited.missing.length > 0 && (
              <div className={`rounded-xl border p-3 ${isDark ? "border-amber-900/40 bg-amber-900/10" : "border-amber-200 bg-amber-50"}`}>
                <p className={`mb-1 flex items-center gap-1.5 text-[12px] font-bold ${isDark ? "text-amber-400" : "text-amber-700"}`}><Warning size={13} /> ما ينقص المذكرة</p>
                <ul className={`list-disc ps-5 text-[11px] ${isDark ? "text-amber-300" : "text-amber-800"}`}>
                  {edited.missing.map((m) => <li key={m}>{m}</li>)}
                </ul>
              </div>
            )}

            {sourcesA.length > 0 && (
              <div className="space-y-1.5">
                <p className={`text-[12px] font-semibold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>المصادر من المكتبة</p>
                <SourceList cites={sourcesA} isDark={isDark} compact />
              </div>
            )}
            {struck.length > 0 && (
              <CitationCheckList items={struck} isDark={isDark} title="إحالات عُدّلت أو حُذفت من التحليل" empty="" />
            )}

            {!pleading && (
              <div className="space-y-2">
                <RunStatus isDark={isDark} run={writing} free />
                {blocker && <p className={`text-[11px] ${isDark ? "text-amber-400" : "text-amber-700"}`}>{blocker}</p>}
                {/* While a run may still be going a retry answers 409 conversation_full and wipes the link. */}
                {writing.code !== RUN_STILL_RUNNING_CODE && (<>
                <button
                  type="button"
                  onClick={startDraft}
                  disabled={writing.busy || !!blocker || !analysis.conversationId}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0B3D2E] px-6 py-3 text-[13px] font-bold text-white shadow-md disabled:opacity-40"
                >
                  <FileDoc size={15} /> {writing.busy ? "جارٍ الكتابة..." : writing.phase === "error" ? "أعد المحاولة — دون خصم" : "اكتب المذكرة"}
                </button>
                <p className={`text-center text-[10px] ${muted}`}>الصياغة مشمولة بنقاط التحليل.</p>
                </>)}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── 2. the pleading ───────────────────────────────────────────── */}
      {pleading && (
        <div className={`${card} p-5 space-y-4`}>
          <h2 className={`text-center text-[17px] font-black ${isDark ? "text-white" : "text-zinc-900"}`}>{pleading.title}</h2>
          {sectionEditQuote(editCounts, 0, revisionsIncluded).limitReached && (
            <p role="status" className={`text-center text-[11px] ${muted}`}>{sectionEditLimitText(revisionsIncluded)}</p>
          )}
          {pleading.sections.map((s, n) => {
            const quote = sectionEditQuote(editCounts, n, revisionsIncluded);
            const open = editOpen === n;
            return (
              <section key={n} className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className={`text-[13px] font-bold ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>{s.heading}</h3>
                  {!open && (
                    <button type="button" disabled={editing.busy || quote.limitReached}
                      onClick={() => { editing.reset(); pendingEdit.current = null; setInstruction(""); setEditOpen(n); }}
                      className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold disabled:opacity-40 ${isDark ? "border-white/[0.08] text-zinc-300" : "border-zinc-200 text-zinc-600"}`}>
                      <PencilSimple size={12} /> عدّل هذا القسم
                    </button>
                  )}
                </div>
                {/* An edited section's [S…] markers are its own run's sources, not the draft's. */}
                <CitedText text={s.body} cites={edits[n] ? editCites[n] ?? [] : sourcesB} isDark={isDark} className={`text-[13px] leading-loose ${isDark ? "text-zinc-200" : "text-zinc-800"}`} />
                {edits[n] && <p className={`text-[10px] ${muted}`}>عُدّل هذا القسم بطلبك.</p>}
                {edits[n]?.uncited && <p role="note" className={`text-[11px] ${isDark ? "text-amber-400" : "text-amber-700"}`}>لا يستند هذا القسم بعد التعديل إلى نص من المكتبة. راجعه قبل تقديم المذكرة.</p>}
                {open && (
                  <div className={`space-y-2 rounded-xl border p-3 ${isDark ? "border-white/[0.08] bg-zinc-950" : "border-zinc-200 bg-zinc-50"}`}>
                    <label className="block space-y-1">
                      <span className={`text-[12px] font-semibold ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>ماذا تريد أن يتغيّر في هذا القسم؟</span>
                      <textarea rows={3} value={instruction} maxLength={SECTION_INSTRUCTION_MAX} disabled={editing.busy}
                        onChange={(e) => setInstruction(e.target.value.slice(0, SECTION_INSTRUCTION_MAX))}
                        placeholder="مثال: اختصر الفقرة الثانية وأضف الإشارة إلى تاريخ الإنذار"
                        className={field} />
                    </label>
                    <p className={`text-[11px] ${isDark ? "text-zinc-400" : "text-zinc-600"}`}>{sectionEditAllowanceText(quote)}</p>
                    <p className={`text-[12px] font-bold ${quote.free ? (isDark ? "text-emerald-400" : "text-emerald-700") : "text-[#C8A762]"}`}>
                      {sectionEditPriceText(quote)}
                    </p>
                    <RunStatus isDark={isDark} run={editing} free />
                    {editing.code !== RUN_STILL_RUNNING_CODE && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button type="button" onClick={() => startEdit(n)}
                          disabled={editing.busy || !instruction.trim() || quote.limitReached}
                          className="flex items-center gap-1.5 rounded-xl bg-[#0B3D2E] px-4 py-2 text-[12px] font-bold text-white disabled:opacity-40">
                          <Sparkle size={13} /> {editing.busy ? "جارٍ التعديل..." : "أكّد التعديل"}
                        </button>
                        <button type="button" disabled={editing.busy} onClick={() => { setEditOpen(null); setInstruction(""); }}
                          className={`rounded-xl border px-3 py-2 text-[12px] font-semibold disabled:opacity-40 ${isDark ? "border-white/[0.07] text-zinc-300" : "border-zinc-200 text-zinc-600"}`}>
                          إلغاء
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </section>
            );
          })}
          {pleading.requests.length > 0 && (
            <section className="space-y-1.5">
              <h3 className={`text-[13px] font-bold ${isDark ? "text-[#C8A762]" : "text-[#0B3D2E]"}`}>الطلبات</h3>
              <ol className={`list-decimal ps-5 text-[13px] leading-loose ${isDark ? "text-zinc-200" : "text-zinc-800"}`}>
                {pleading.requests.map((r) => <li key={r}>{r}</li>)}
              </ol>
            </section>
          )}
          <SourceList cites={sourcesB} isDark={isDark} compact />
          {Object.entries(editCites).map(([k, cites]) => cites.length > 0 && (
            <div key={k} className="space-y-1">
              <p className={`text-[11px] font-semibold ${isDark ? "text-zinc-400" : "text-zinc-600"}`}>مصادر القسم المعدّل: {edits[Number(k)]?.heading}</p>
              <SourceList cites={cites} isDark={isDark} compact />
            </div>
          ))}
          <CitationCheckList
            items={pleading.citation_check}
            isDark={isDark}
            title="التحقق من المواد المستشهد بها في المكتبة"
            empty="لم تستشهد المذكرة بمادة نظامية برقمها."
          />
          <p className={`text-[11px] ${muted}`}>
            مسودة يكتبها الذكاء الاصطناعي من الوقائع والدفوع التي اعتمدتها — راجعها قبل تقديمها؛ المسؤولية المهنية عن المذكرة لك.
          </p>
          {/* l28 Track L: one bar — the letterhead (toggle, ON by default) or the plain .docx and print. */}
          <div className="flex flex-wrap items-center gap-2">
            <AiResultActions text={written} filename={spec.label} collectorSource="other" letterhead={{ title: pleading.title, blocks: pleadingBlocks(pleading) }} />
            <button type="button" onClick={() => { if (window.confirm(analysis.creditUsed
              ? `صياغة جديدة تبدأ تحليلاً جديداً يُدفع من جديد: بعمل آخر من باقة المؤسس إن بقي لك واخترته، وإلا تُخصم له ${kindPrice.toLocaleString("ar-SA")} نقطة. المذكرة الحالية تبقى في سجل الذكاء الاصطناعي. متابعة؟`
              : `صياغة جديدة تبدأ تحليلاً جديداً وتُخصم لها ${kindPrice.toLocaleString("ar-SA")} نقطة. المذكرة الحالية تبقى في سجل الذكاء الاصطناعي. متابعة؟`)) { writing.reset(); analysis.reset(); setSent(null); setChanges(null); setDraftSent(null); resetEdits(); } }}
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-[12px] font-semibold ${isDark ? "border-white/[0.07] text-zinc-300" : "border-zinc-200 text-zinc-600"}`}>
              <ArrowCounterClockwise size={14} /> صياغة جديدة (بخصم جديد)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** `free`: a run the analysis already paid for, so its failure returned nothing. */
function RunStatus({ isDark, run, free = false }: { isDark: boolean; run: ReturnType<typeof useAiRun>; free?: boolean }) {
  const stage = <AiThinkingStage run={run} isDark={isDark} toolLabel={aiToolLabelAr("legal-drafter")} />;
  // Lawyers and firms (owner ٤١٧, 8 Nov); the library's AI tier still gates the drafter.
  // `library_tier` hands over to the team order (onToolOff); `library_closed` is said here.
  const library = run.phase === "error" && run.code === "library_closed" ? libraryToolRefusal(run.code, "الصائغ القانوني", null) : null;
  if (library) return <LibraryToolRefusalNote refusal={library} isDark={isDark} />;
  if (run.phase === "error" && run.error) {
    return (
      <div className="space-y-2">
        <p role="alert" className={`rounded-xl border px-3 py-2 text-[12px] ${isDark ? "border-red-900/40 bg-red-900/10 text-red-400" : "border-red-200 bg-red-50 text-red-600"}`}>
          {free ? freeStageFailure(run.error) : run.error}
        </p>
        {stage}
      </div>
    );
  }
  if (run.phase === "review") {
    return (
      <p role="status" className={`rounded-xl border px-3 py-2 text-[12px] ${isDark ? "border-amber-900/40 bg-amber-900/10 text-amber-400" : "border-amber-200 bg-amber-50 text-amber-700"}`}>
        {RUN_HELD_MESSAGE_AR}
      </p>
    );
  }
  return stage;
}
