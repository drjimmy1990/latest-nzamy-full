"use client";

/**
 * The L9 simulation's answer under the submit step: a summary, the points by
 * target (severity in words, what the lawyer does about each), the plea script
 * when «تدريب المرافعة» was asked, and every article the answer relies on
 * with the LIBRARY's verdict. No probability (owner ١٩٣); the severities are
 * labelled «مؤشر مساعد» (owner ٣٨).
 *
 * l27 (owner 6 Dec §٧.١): clearer at a glance —
 *  - a comparison strip of the axes asked («هجوم الخصم»، «نظر المحكمة»، …):
 *    each card counts its points by severity, in words and colour, with a bar
 *    of the same counts; a click opens that axis and goes to it;
 *  - each point is a comparison card: the axis's side (what the opponent will
 *    argue, what the court will examine, …) beside «دفعك — ما تفعله» (its
 *    counter), a severity badge in words with its icon and colour;
 *  - each axis folds and unfolds on its own (a real button, aria-expanded);
 *    the axes with a high-risk point open first, else the first axis; «فتح
 *    المحاور كلها» / «طيّ المحاور كلها». A folded axis is still printed, and the
 *    copy / Word / print buttons export the full text (simResultText), as before.
 * The data contract and the workflow are unchanged; no rating is made up.
 *
 * SIM-3 (owner v10 «لا بوابات مراحل»): a stage bar over the result — the steps
 * behind the user, then المراجعة («اعتمد وتابع» on each axis and on the plea
 * script) → التحقق (the library's verdicts) → التسليم; the copy and the export
 * carry «حالة الجاهزية». The user's own review in the browser; the server does
 * not pause (real per-stage runs come with SIM-5).
 *
 * SIM-2 (same request): the simulation reads the library's texts; a point that
 * relies on one shows its number, which opens the text, and the texts are listed
 * at the end. An article named in the text opens the library's text of it.
 */
import { useId, useMemo, useState } from "react";
import {
  Warning,
  SealWarning,
  Lightbulb,
  ArrowsCounterClockwise,
  CaretDown,
  HandFist,
  Gavel,
  MagnifyingGlass,
  SpeakerHigh,
  ShieldCheck,
  ArrowsOutSimple,
  ArrowsInSimple,
} from "@phosphor-icons/react";
import AiResultActions from "@/components/AiResultActions";
import { CitedText, SourceList, type Citation } from "@/components/ai/CitedAnswer";
import CitationCheckList, { asCitationVerdicts } from "@/components/ai/CitationCheckList";
import {
  AXIS_VIEW,
  axesOpenByDefault,
  axisSummary,
  groupPoints,
  pointsCountAr,
  severityLabel,
  SIM_DISCLAIMER,
  simResultBlocks,
  simResultText,
  type SeverityKey,
  type SimResult,
  type SimResultPoint,
  type SimSource,
} from "./_simResult";
import { FOUNDER_CREDIT_USED_TEXT } from "@/lib/membership/founderPlan";
import AssistIndicatorNote from "@/components/ai/AssistIndicatorNote";
import ReviewStagesBar, { ApprovePartButton, VerifyStepButton } from "@/components/ai/ReviewStagesBar";
import { readinessOf, unverifiedCount, withReadinessBlocks, withReadinessText, type ReviewState } from "@/lib/ai/reviewStages";

/** The wizard's steps that produced the result, behind the user once it shows. */
const SIM_DONE_STEPS = ["بيانات القضية", "أهداف المحاكاة", "المحاكاة"] as const;
const PLEA_PART = "plea_script";

/** Severity in colour — always beside its words and icon, never colour alone. */
const SEVERITY = {
  high:   { Icon: Warning,     light: "border-red-200 bg-red-50 text-red-700",       dark: "border-red-500/30 bg-red-500/10 text-red-300",       stripe: "border-red-500",   bar: "bg-red-500" },
  medium: { Icon: SealWarning, light: "border-amber-200 bg-amber-50 text-amber-800", dark: "border-amber-500/30 bg-amber-500/10 text-amber-300", stripe: "border-amber-500", bar: "bg-amber-500" },
  low:    { Icon: Lightbulb,   light: "border-blue-200 bg-blue-50 text-blue-700",    dark: "border-blue-500/30 bg-blue-500/10 text-blue-300",    stripe: "border-blue-500",  bar: "bg-blue-500" },
} as const;
// Owner ١٧٤: a point the simulation did not rate, in a neutral tone.
const UNRATED = { Icon: SealWarning, light: "border-zinc-300 bg-zinc-50 text-zinc-600", dark: "border-zinc-500/30 bg-zinc-500/10 text-zinc-300", stripe: "border-zinc-400", bar: "bg-zinc-400" } as const;
const toneOf = (s: SimResultPoint["severity"]) => (s && SEVERITY[s]) || UNRATED;
const SEVERITY_ORDER: SeverityKey[] = ["high", "medium", "low", "unrated"];
const severityOfKey = (k: SeverityKey): SimResultPoint["severity"] => (k === "unrated" ? null : k);

const AXIS_ICON: Record<SimSource, typeof HandFist> = {
  opponent: HandFist,
  court: Gavel,
  critique: MagnifyingGlass,
  plea: SpeakerHigh,
};

function SeverityBadge({ severity, isDark, count }: { severity: SimResultPoint["severity"]; isDark: boolean; count?: number }) {
  const s = toneOf(severity);
  return (
    <span className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-[10.5px] font-bold ${isDark ? s.dark : s.light}`}>
      <s.Icon size={11} weight="fill" aria-hidden="true" /> {severityLabel(severity)}
      {count !== undefined && <span className="font-black">{count.toLocaleString("ar-SA")}</span>}
    </span>
  );
}

/** The counts of an axis: a badge per severity present, and a bar of the same counts (decorative). */
function AxisCounts({ points, isDark, bar = false }: { points: readonly SimResultPoint[]; isDark: boolean; bar?: boolean }) {
  const sum = axisSummary(points);
  const present = SEVERITY_ORDER.filter((k) => sum[k] > 0);
  return (
    <span className="flex flex-col gap-1.5">
      {bar && (
        <span aria-hidden="true" className={`flex h-1.5 w-full overflow-hidden rounded-full ${isDark ? "bg-white/[0.06]" : "bg-zinc-100"}`}>
          {present.map((k) => (
            <span key={k} className={toneOf(severityOfKey(k)).bar} style={{ flexGrow: sum[k] }} />
          ))}
        </span>
      )}
      <span className="flex flex-wrap items-center gap-1">
        {present.map((k) => (
          <SeverityBadge key={k} severity={severityOfKey(k)} isDark={isDark} count={sum[k]} />
        ))}
      </span>
    </span>
  );
}

export default function SimResultView({ result, cites, isDark, chargedPoints, creditUsed = false, onReset, runId = null }: {
  result: SimResult; cites: Citation[]; isDark: boolean; chargedPoints: number; creditUsed?: boolean; onReset: () => void;
  /** A stored run reopened from «سجلّي»: «حفظ في القضية» links it to the case. */
  runId?: string | null;
}) {
  const card = isDark ? "bg-zinc-900 border border-white/[0.06] rounded-2xl" : "bg-white border border-zinc-200/70 rounded-2xl";
  const head = `text-[11px] font-black uppercase tracking-wider ${isDark ? "text-zinc-500" : "text-zinc-400"}`;
  const body = isDark ? "text-zinc-300" : "text-zinc-700";
  const strong = isDark ? "text-zinc-100" : "text-zinc-900";
  const muted = isDark ? "text-zinc-400" : "text-zinc-500";
  const press = "transition-transform motion-safe:active:scale-[0.97]";
  const focus = "focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762]";

  const groups = useMemo(() => groupPoints(result.points), [result.points]);
  const uid = useId();
  const bodyIdOf = (s: SimSource) => `${uid}-axis-${s}`;

  // Which axes are open — reset to the defaults when a new result arrives.
  const [openFor, setOpenFor] = useState<{ result: SimResult; open: ReadonlySet<SimSource> }>(() => ({
    result,
    open: new Set(axesOpenByDefault(groups)),
  }));
  const open = openFor.result === result ? openFor.open : new Set(axesOpenByDefault(groups));
  const setOpen = (next: ReadonlySet<SimSource>) => setOpenFor({ result, open: next });
  const toggle = (s: SimSource) => {
    const next = new Set(open);
    if (next.has(s)) next.delete(s);
    else next.add(s);
    setOpen(next);
  };
  const goTo = (s: SimSource) => {
    if (!open.has(s)) setOpen(new Set(open).add(s));
    requestAnimationFrame(() => document.getElementById(`${bodyIdOf(s)}-section`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  // SIM-3: the user's approvals and verify step — reset when a new result arrives.
  const [reviewFor, setReviewFor] = useState<{ result: SimResult; approved: ReadonlySet<string>; verified: boolean }>(() => ({
    result, approved: new Set(), verified: false,
  }));
  const mine = reviewFor.result === result ? reviewFor : { result, approved: new Set<string>(), verified: false };
  const partIds = [...groups.map((g) => g.source as string), ...(result.plea_script ? [PLEA_PART] : [])];
  const review: ReviewState = {
    parts: partIds.length,
    approved: partIds.filter((id) => mine.approved.has(id)).length,
    unverified: unverifiedCount(result.citation_check),
    verified: mine.verified,
  };
  const readiness = readinessOf(review);
  const approve = (id: string) => {
    const approved = new Set(mine.approved);
    const taking = !approved.has(id);
    if (taking) approved.add(id);
    else approved.delete(id);
    // Taking an approval back reopens the review, so the verify step is owed again.
    setReviewFor({ result, approved, verified: taking ? mine.verified : false });
    if (taking && id !== PLEA_PART) {
      // «وتابع»: fold this axis and go to the next one not yet approved.
      const next = groups.find((g) => !approved.has(g.source));
      const nextOpen = new Set(open);
      nextOpen.delete(id as SimSource);
      if (next) nextOpen.add(next.source);
      setOpen(nextOpen);
      if (next) requestAnimationFrame(() => document.getElementById(`${bodyIdOf(next.source)}-section`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
    }
  };

  const allOpen = groups.length > 0 && groups.every((g) => open.has(g.source));
  const allClosed = groups.every((g) => !open.has(g.source));

  return (
    <div className="space-y-4">
      <div className={`${card} p-5`}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className={head}>خلاصة المحاكاة</p>
          <button type="button" onClick={onReset} className={`flex items-center gap-1 text-[11px] font-bold ${isDark ? "text-zinc-400" : "text-zinc-500"}`}>
            <ArrowsCounterClockwise size={12} /> محاكاة جديدة
          </button>
        </div>
        <CitedText text={result.summary} cites={cites} isDark={isDark} className={`text-[13px] leading-relaxed ${body}`} />
        {/* Owner ٣٨: the severities below are an «مؤشر مساعد», never a prediction. */}
        <AssistIndicatorNote isDark={isDark} className="mt-2" />
      </div>

      <ReviewStagesBar done={SIM_DONE_STEPS} state={review} isDark={isDark} />

      <AiResultActions text={withReadinessText(simResultText(result), readiness)} filename="nzamy-wargaming" collectorSource="other" runId={runId}
        letterhead={{ title: "المحاكاة الشاملة للقضية", blocks: withReadinessBlocks(simResultBlocks(result), readiness) }} />

      {/* The axes side by side: how many points each raised, and how serious. */}
      {groups.length >= 2 && (
        <div className="space-y-2 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className={head}>مقارنة المحاور</p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setOpen(new Set(groups.map((g) => g.source)))}
                disabled={allOpen}
                className={`${press} ${focus} inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold disabled:opacity-40 ${isDark ? "border-white/10 text-zinc-300 hover:bg-white/[0.05]" : "border-zinc-200 text-zinc-600 hover:bg-zinc-50"}`}
              >
                <ArrowsOutSimple size={12} aria-hidden="true" /> فتح المحاور كلها
              </button>
              <button
                type="button"
                onClick={() => setOpen(new Set())}
                disabled={allClosed}
                className={`${press} ${focus} inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold disabled:opacity-40 ${isDark ? "border-white/10 text-zinc-300 hover:bg-white/[0.05]" : "border-zinc-200 text-zinc-600 hover:bg-zinc-50"}`}
              >
                <ArrowsInSimple size={12} aria-hidden="true" /> طيّ المحاور كلها
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {groups.map((g) => {
              const Icon = AXIS_ICON[g.source];
              const worst = toneOf(severityOfKey(axisSummary(g.points).worst));
              return (
                <button
                  key={g.source}
                  type="button"
                  onClick={() => goTo(g.source)}
                  aria-controls={bodyIdOf(g.source)}
                  className={`${press} ${focus} rounded-xl border border-t-4 p-3.5 text-start ${worst.stripe} ${
                    isDark ? "border-x-white/[0.06] border-b-white/[0.06] bg-zinc-900 hover:bg-white/[0.03]" : "border-x-zinc-200/70 border-b-zinc-200/70 bg-white hover:bg-zinc-50/60"
                  }`}
                >
                  <span className="mb-2 flex items-center justify-between gap-2">
                    <span className={`flex items-center gap-1.5 text-[13px] font-black ${strong}`}>
                      <Icon size={15} weight="duotone" aria-hidden="true" /> {AXIS_VIEW[g.source].name}
                    </span>
                    <span className={`text-[11px] font-bold ${muted}`}>{pointsCountAr(g.points.length)}</span>
                  </span>
                  <AxisCounts points={g.points} isDark={isDark} bar />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {groups.map((g) => {
        const Icon = AXIS_ICON[g.source];
        const view = AXIS_VIEW[g.source];
        const bodyId = bodyIdOf(g.source);
        const isOpen = open.has(g.source);
        return (
          <section key={g.source} id={`${bodyId}-section`} className={`${card} scroll-mt-24 overflow-hidden`}>
            <h3 className="m-0">
              <button
                type="button"
                onClick={() => toggle(g.source)}
                aria-expanded={isOpen}
                aria-controls={bodyId}
                className={`${focus} flex w-full flex-wrap items-center justify-between gap-2 p-4 text-start ${isDark ? "hover:bg-white/[0.02]" : "hover:bg-zinc-50/60"}`}
              >
                <span className="flex items-center gap-2">
                  <Icon size={16} weight="duotone" aria-hidden="true" className={muted} />
                  <span className={`text-[13.5px] font-black ${strong}`}>{view.name}</span>
                  <span className={`text-[11px] font-bold ${muted}`}>({pointsCountAr(g.points.length)})</span>
                </span>
                <span className="flex items-center gap-2">
                  {mine.approved.has(g.source) && (
                    <span className={`text-[11px] font-bold ${isDark ? "text-emerald-300" : "text-emerald-700"}`}>✓ اعتمدتَه</span>
                  )}
                  <AxisCounts points={g.points} isDark={isDark} />
                  <CaretDown size={14} weight="bold" aria-hidden="true" className={`transition-transform ${isOpen ? "rotate-180" : ""} ${muted}`} />
                </span>
              </button>
            </h3>
            <div id={bodyId} className={`${isOpen ? "" : "hidden print:block"} border-t px-4 pb-4 pt-3 ${isDark ? "border-white/[0.06]" : "border-zinc-100"}`}>
              <ul className="space-y-3">
                {g.points.map((p, i) => {
                  const s = toneOf(p.severity);
                  return (
                    <li key={i} className={`rounded-xl border ${isDark ? "border-white/[0.06]" : "border-zinc-100"}`}>
                      <div className="flex flex-wrap items-center gap-2 px-3.5 pt-3">
                        <SeverityBadge severity={p.severity} isDark={isDark} />
                        <p className={`text-[13px] font-bold ${strong}`}>{p.title}</p>
                      </div>
                      <div className={`grid grid-cols-1 gap-2 p-3.5 ${p.counter ? "sm:grid-cols-2" : ""}`}>
                        <div className={`rounded-lg border-s-4 px-3 py-2.5 ${s.stripe} ${isDark ? "bg-white/[0.03]" : "bg-zinc-50/70"}`}>
                          <p className={`mb-1 flex items-center gap-1 text-[11px] font-bold ${muted}`}>
                            <Icon size={12} aria-hidden="true" /> {view.side}
                          </p>
                          <CitedText text={p.detail} cites={cites} isDark={isDark} className={`text-[13px] leading-relaxed ${body}`} />
                        </div>
                        {p.counter && (
                          <div className={`rounded-lg border-s-4 border-emerald-500 px-3 py-2.5 ${isDark ? "bg-emerald-500/[0.07]" : "bg-emerald-50/70"}`}>
                            <p className={`mb-1 flex items-center gap-1 text-[11px] font-bold ${isDark ? "text-emerald-300" : "text-emerald-800"}`}>
                              <ShieldCheck size={12} weight="fill" aria-hidden="true" /> {view.reply}
                            </p>
                            <CitedText text={p.counter} cites={cites} isDark={isDark} className={`text-[13px] leading-relaxed ${isDark ? "text-emerald-300/90" : "text-emerald-900"}`} />
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              <div className="mt-3 flex justify-end">
                <ApprovePartButton approved={mine.approved.has(g.source)} onToggle={() => approve(g.source)} isDark={isDark} />
              </div>
            </div>
          </section>
        );
      })}

      {result.plea_script && (
        <div className={`${card} p-5`}>
          <p className={`${head} mb-2`}>سكريبت المرافعة</p>
          <CitedText text={result.plea_script} cites={cites} isDark={isDark} className={`text-[13px] leading-loose ${body}`} />
          <div className="mt-3 flex justify-end">
            <ApprovePartButton approved={mine.approved.has(PLEA_PART)} onToggle={() => approve(PLEA_PART)} isDark={isDark} />
          </div>
        </div>
      )}

      <CitationCheckList
        items={asCitationVerdicts(result.citation_check)}
        isDark={isDark}
        title="المواد التي استندت إليها المحاكاة — تحقّقت منها المنصة في مكتبة الأنظمة"
        empty="لم تستند المحاكاة إلى مواد نظامية مرقّمة."
      />
      {cites.length > 0 && (
        <div className={`${card} p-5`}>
          <p className={`${head} mb-2`}>نصوص المكتبة التي استندت إليها المحاكاة</p>
          <SourceList cites={cites} isDark={isDark} />
        </div>
      )}
      <VerifyStepButton state={review} onVerify={() => setReviewFor({ result, approved: mine.approved, verified: true })} isDark={isDark} />

      <p className={`text-[11px] leading-relaxed ${isDark ? "text-zinc-500" : "text-zinc-400"}`}>
        {SIM_DISCLAIMER}
        {creditUsed ? <> · {FOUNDER_CREDIT_USED_TEXT}</> : chargedPoints > 0 && <> · خُصمت {chargedPoints.toLocaleString("ar-SA")} نقطة</>}
      </p>
    </div>
  );
}
