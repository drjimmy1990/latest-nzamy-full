"use client";

import { ArrowCounterClockwise, CheckCircle, ShieldCheck, Warning, XCircle } from "@phosphor-icons/react";
import AiResultActions from "@/components/AiResultActions";
import CitationCheckList from "@/components/ai/CitationCheckList";
import { ContractStageBar } from "@/components/contracts/ContractStageBar";
import { contractsProBlocks, contractsProText, PROTECTION_AR, sectionSource, type ContractsProDraft } from "@/components/contracts/contractsProRun";
import { FOUNDER_CREDIT_USED_TEXT } from "@/lib/membership/founderPlan";
import { qualityGate, type GateState } from "@/lib/contracts/qualityGate";

/**
 * The contract «محترف العقود» wrote, on the wizard's last step and on /ai/runs/<id>.
 * C3 (owner 20 Dec 2026, contracts.html): each clause with the article it rests on, and
 * «بوابة الجودة» above the export. Both are for the lawyer on screen: neither is copied,
 * exported or printed with the contract. A contract written before C3 has no such line.
 */
export function ContractDraftView({ draft, chargedPoints, creditUsed, runId, onRestart, onReview, isDark }: {
  draft: ContractsProDraft;
  chargedPoints: number;
  /** The run was paid with the founder's independent output (P3). */
  creditUsed: boolean;
  runId?: string | null;
  onRestart: () => void;
  /** «راجع مخاطر هذا العقد»: opens the review with this text; it starts no run. */
  onReview?: () => void;
  isDark: boolean;
}) {
  const card = isDark ? "bg-zinc-900 border border-white/[0.07] rounded-2xl" : "bg-white border border-zinc-200/70 rounded-2xl";
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";

  return (
    <div className="space-y-4">
      {draft.staged && <ContractStageBar of="draft" at={4} isDark={isDark} />}
      <div className={`${card} p-5 space-y-5`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className={`text-[15px] font-bold ${isDark ? "text-white" : "text-zinc-900"}`}>{draft.title}</h2>
          <button type="button" onClick={onRestart}
            className={`flex items-center gap-1.5 text-[11px] underline ${isDark ? "text-zinc-500 hover:text-zinc-300" : "text-zinc-400 hover:text-zinc-600"}`}>
            <ArrowCounterClockwise size={12} /> عدّل البيانات واكتب مسودة جديدة
          </button>
        </div>
        {draft.protection && <p className={`text-[11px] ${muted}`}>مستوى الحماية: {PROTECTION_AR[draft.protection]}</p>}
        {draft.alt && (
          <p className={`text-[11px] ${muted}`}>عقد ثنائي اللغة: {draft.primary} ومقابلها {draft.alt}، بنداً بنداً.</p>
        )}
        {draft.preamble && (
          <Facing isDark={isDark} alt={!!draft.alt} primary={draft.preamble} secondary={draft.preamble_alt} />
        )}
        <div className="space-y-4 max-h-[640px] overflow-y-auto" tabIndex={0} role="region" aria-label="بنود العقد">
          {draft.sections.map((s, n) => {
            const source = sectionSource(draft, s);
            return (
              <section key={n} className={`pt-4 ${n ? (isDark ? "border-t border-white/[0.06]" : "border-t border-zinc-100") : ""}`}>
                <Facing isDark={isDark} alt={!!draft.alt} heading primary={s.heading} secondary={s.heading_alt ?? ""} />
                <Facing isDark={isDark} alt={!!draft.alt} primary={s.body} secondary={s.body_alt ?? ""} />
                {source && <p className={`mt-1.5 text-[11.5px] leading-relaxed ${muted}`}><span className="font-bold">السند: </span>{source}</p>}
              </section>
            );
          })}
        </div>
      </div>

      <QualityGate draft={draft} isDark={isDark} />

      <div>
        <CitationCheckList
          items={draft.citation_check}
          isDark={isDark}
          title="المواد التي يستند إليها العقد وحالتها في مكتبة الأنظمة"
          empty="لا يستند العقد إلى مواد نظامية مرقّمة."
        />
        <p className={`mt-2 text-[11px] leading-relaxed ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>
          مسودة كتبها الذكاء الاصطناعي من بياناتك؛ الفراغات [....] بيانات لم تذكرها. حالة كل مادة من مكتبة نظامي لا من الذكاء الاصطناعي.
          {creditUsed ? <> · {FOUNDER_CREDIT_USED_TEXT}</> : chargedPoints > 0 && <> · خُصمت {chargedPoints.toLocaleString("ar-SA")} نقطة</>}
        </p>
      </div>

      <div className={`flex gap-3 rounded-2xl border p-4 ${isDark ? "border-amber-500/20 bg-amber-500/5" : "border-amber-200 bg-amber-50"}`}>
        <Warning size={16} weight="duotone" className="text-amber-500 shrink-0 mt-0.5" />
        <p className={`text-[12px] leading-relaxed ${isDark ? "text-amber-500/80" : "text-amber-800/80"}`}>
          مسودة آلية للمساعدة. راجعها واملأ الفراغات قبل التوقيع، ويُستحسن عرضها على محامٍ مرخّص.
        </p>
      </div>

      <AiResultActions
        text={contractsProText(draft)}
        filename="nzamy-contract"
        collectorSource="other"
        className="justify-start"
        runId={runId ?? undefined}
        letterhead={{ title: draft.title, blocks: contractsProBlocks(draft) }}
      />
      {onReview && (
        <button type="button" onClick={onReview}
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-[12px] font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] ${isDark ? "border-white/[0.07] text-zinc-300" : "border-zinc-200 text-zinc-600"}`}>
          <ShieldCheck size={14} aria-hidden="true" /> راجع مخاطر هذا العقد
        </button>
      )}
    </div>
  );
}

const GATE: Readonly<Record<GateState, { word: string; Icon: typeof CheckCircle; dark: string; light: string }>> = {
  ok: { word: "سليم", Icon: CheckCircle, dark: "text-emerald-400", light: "text-emerald-700" },
  check: { word: "يحتاج تحقق", Icon: Warning, dark: "text-amber-400", light: "text-amber-700" },
  fail: { word: "يحتاج إصلاحاً", Icon: XCircle, dark: "text-red-400", light: "text-red-700" },
};

/** «بوابة الجودة قبل التسليم»: read by the app out of the finished text. It warns; it blocks nothing. */
function QualityGate({ draft, isDark }: { draft: ContractsProDraft; isDark: boolean }) {
  return (
    <div className={`p-5 ${isDark ? "bg-zinc-900 border border-white/[0.07] rounded-2xl" : "bg-white border border-zinc-200/70 rounded-2xl"}`}>
      <h3 className={`mb-1 text-[14px] font-bold ${isDark ? "text-zinc-100" : "text-zinc-900"}`}>بوابة الجودة قبل التسليم</h3>
      <p className={`mb-3 text-[11.5px] leading-relaxed ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>تفحص المنصة نص العقد آلياً. هذا الفحص لا يغني عن مراجعتك.</p>
      <ul className="space-y-2.5">
        {qualityGate(draft, draft.citation_check).map(({ id, state, text, clauses }) => {
          const { word, Icon, dark, light } = GATE[state];
          return (
            <li key={id} className={`flex items-start gap-2 text-[12.5px] leading-relaxed ${isDark ? "text-zinc-300" : "text-zinc-700"}`}>
              <Icon size={15} weight="fill" aria-hidden="true" className={`mt-1 shrink-0 ${isDark ? dark : light}`} />
              <span>
                <span className={`font-bold ${isDark ? dark : light}`}>{word}</span> — {text}
                {clauses.length > 0 && <span dir="auto" className="block text-[11.5px]">{clauses.join("، ")}</span>}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** One text, and beside it its translation when the contract is bilingual. */
function Facing({ isDark, alt, primary, secondary, heading = false }: {
  isDark: boolean; alt: boolean; primary: string; secondary: string; heading?: boolean;
}) {
  const cls = heading
    ? `text-[13px] font-bold mb-1.5 ${isDark ? "text-zinc-100" : "text-zinc-900"}`
    : `text-[13px] leading-loose whitespace-pre-wrap ${isDark ? "text-zinc-300" : "text-zinc-700"}`;
  if (!alt) return <p dir="auto" className={cls}>{primary}</p>;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <p dir="auto" className={cls}>{primary}</p>
      <p dir="auto" className={cls}>{secondary}</p>
    </div>
  );
}
