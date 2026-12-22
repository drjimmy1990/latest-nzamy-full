"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowsLeftRight, CircleNotch, PencilSimple, Plus, Trash } from "@phosphor-icons/react";
import AiResultActions from "@/components/AiResultActions";
import { AiThinkingStage } from "@/components/ai/AiThinkingStage";
import { InternalReport, stagedUi } from "@/components/ai/sayegh/staged/StagedParts";
import { Doubts, IssuePanel } from "@/components/contracts/negotiation/IssuePanel";
import { AgreeForm, ConcedeForm, DealForm, IssueForm } from "@/components/contracts/negotiation/NegotiationForms";
import { negotiationsApi } from "@/components/contracts/negotiation/negotiationApi";
import { answerFor, CONSENT_AR, dropIssue, LIMIT_NAMES, negotiationText, nothingNew, packagesFor, roundOffer } from "@/components/contracts/negotiation/negotiationView";
import { SAVED, sheetSaver, type SaveState } from "@/components/contracts/negotiation/sheetSaver";
import { useAiRun } from "@/hooks/useAiRun";
import { RUN_STILL_RUNNING_CODE } from "@/lib/ai/aiRunClient";
import type { NegotiationView } from "@/lib/ai/negotiationStore";
import { freeStageFailure } from "@/lib/ai/runErrors";
import { checkSheet, LIMIT_AR, NEGOTIATION_OPEN, PRIORITY_AR, roundInput, ROUNDS_MAX, STATUS_AR, type Issue, type IssueStatus, type Sheet } from "@/lib/contracts/negotiation";

/**
 * One negotiation at work: its issues, the round asked about them, and what was agreed and conceded. The sheet is
 * his and is saved at every press; a round reads it and never writes to it.
 */

/** How often a round started elsewhere is looked at again. */
const WATCH_MS = 6000;
const ENDED_AR = "لم تكتمل الجولة الأخيرة، وبقيت المفاوضة كما كانت قبلها. أعد تجهيزها.";
const ar = (n: number) => n.toLocaleString("ar-SA");
const blankIssue = (): Issue => ({ id: crypto.randomUUID(), title: "", text: "", ours: "", theirs: "", priority: "important", status: "open", owner: "", agreed_text: "", barred: false });

/** The one form that is open; a round reads the sheet, so none is started on words still being written. */
type OpenForm = { kind: "deal" } | { kind: "add"; blank: Issue } | { kind: "edit" | "agree" | "concede"; id: string };

export function NegotiationRoom({ id, view, onDeleted, isDark }: { id: string; view: NegotiationView; onDeleted: () => void; isDark: boolean }) {
  const ui = stagedUi(isDark);
  const ai = useAiRun();
  const [sheet, setSheet] = useState<Sheet>(view.sheet);
  const [work, setWork] = useState({ rounds: view.rounds, running: view.running, nextRound: view.nextRound });
  const [save, setSave] = useState<SaveState>(SAVED);
  const [saver] = useState(() => sheetSaver({
    rev: view.rev,
    put: async (next, rev) => {
      const reply = await negotiationsApi<{ rev: number }>("PUT", id, { sheet: next, rev });
      return reply.ok ? { ok: true, rev: reply.body.rev } : { ok: false, error: reply.error, stale: reply.code === "stale" };
    },
    onState: setSave,
  }));
  const [form, setForm] = useState<OpenForm | null>(null);
  const [selected, setSelected] = useState<string | null>(view.sheet.issues[0]?.id ?? null);
  /** The round he looks at; null: the last. */
  const [looked, setLooked] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** The last run started here whose round was read after it. */
  const [readRun, setReadRun] = useState<string | null>(null);
  const [misses, setMisses] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const told = useRef<HTMLDivElement>(null);
  const savedLine = useRef<HTMLDivElement>(null);

  // ── the sheet ────────────────────────────────────────────────────────────

  /** Judged as the server will judge it, then shown and saved; the answer is why not. */
  function commit(next: Sheet): string | null {
    const checked = checkSheet(next);
    if (!checked.ok) return checked.error;
    setSheet(checked.sheet);
    void saver.save(checked.sheet);
    return null;
  }
  /** For a form: it closes once its sheet is taken. */
  const commitForm = (next: Sheet): string | null => {
    const why = commit(next);
    if (!why) setForm(null);
    return why;
  };
  const withIssue = (issue: Issue): Sheet => ({ ...sheet, issues: sheet.issues.some((i) => i.id === issue.id) ? sheet.issues.map((i) => (i.id === issue.id ? issue : i)) : [...sheet.issues, issue] });
  const issue = sheet.issues.find((i) => i.id === selected) ?? null;

  function setStatus(status: IssueStatus) {
    if (!issue) return;
    if (status === "agreed") return setForm({ kind: "agree", id: issue.id });
    setProblem(commit(withIssue({ ...issue, status })));
  }
  function drop() {
    if (!issue || !window.confirm(`تُحذف مسألة «${issue.title}» من المفاوضة. هل تتابع؟`)) return;
    const next = dropIssue(sheet, issue.id);
    if (!next.ok) return setProblem(next.error);
    setProblem(commit(next.sheet));
    setSelected(next.sheet.issues[0]?.id ?? null);
  }
  const concede = (issueId: string, gave: string, got: string): Sheet => ({ ...sheet, concessions: [...sheet.concessions, { round: Math.max(1, work.rounds.length), issue: issueId, gave, got }] });

  const unsaved = save.saving || save.problem !== null;
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  // ── the rounds ───────────────────────────────────────────────────────────

  /** The rounds as the server keeps them now; the sheet on the screen is his and stays. */
  const refresh = useCallback(async ({ run, watched }: { run?: string; watched?: NegotiationView["running"] } = {}) => {
    const reply = await negotiationsApi<NegotiationView>("GET", id);
    if (!reply.ok) {
      setProblem(reply.error);
      setMisses((n) => n + 1);
      return;
    }
    const { rounds, running, nextRound } = reply.body;
    setWork({ rounds, running, nextRound });
    setProblem(watched && !running && !rounds.some((r) => r.runId === watched.runId) ? ENDED_AR : null);
    if (run) setReadRun(run);
  }, [id, setProblem]);

  const over = !!ai.runId && (ai.phase === "done" || (ai.phase === "error" && ai.code === RUN_STILL_RUNNING_CODE));
  const unread = over && readRun !== ai.runId;
  const lastRun = ai.runId;
  useEffect(() => {
    if (unread && lastRun) void Promise.resolve().then(() => refresh({ run: lastRun }));
  }, [unread, lastRun, refresh]);

  const running = ai.busy ? null : work.running;
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => void refresh({ watched: running }), WATCH_MS);
    return () => clearTimeout(timer);
  }, [running, misses, refresh]);

  const working = starting || ai.busy || running !== null || unread;
  const locked = form !== null || starting || save.stale;
  const last = work.rounds.at(-1) ?? null;
  const round = work.rounds.find((r) => r.round === looked) ?? last;
  const offer = roundOffer({ sheet, nextRound: work.nextRound, formOpen: form !== null, stale: save.stale });
  const trades = round ? packagesFor(round, sheet) : null;

  async function startRound() {
    if (working || offer.blocked) return;
    setProblem(null);
    setLooked(null);
    setStarting(true);
    // The round is asked about the sheet the server has: written first, so one changed or deleted in another window stops it.
    if (await saver.save(sheet)) {
      await ai.start("contract-negotiator", roundInput(sheet, work.nextRound, last && { issues: last.asked }), { conversationId: id, ...(work.nextRound > 1 ? { expectedPrice: 0 } : {}) });
    }
    setStarting(false);
  }
  async function remove() {
    if (!window.confirm("تُحذف المفاوضة وجولاتها نهائيًا، ولا يمكن استرجاعها. هل تتابع؟")) return;
    const reply = await negotiationsApi<{ ok: true }>("DELETE", id);
    if (reply.ok) onDeleted();
    else setProblem(reply.error);
  }

  const failure = ai.phase === "error" && !over && ai.error ? (work.nextRound > 1 ? freeStageFailure(ai.error, ai.code) : ai.error) : null;
  const trouble = problem ?? failure;
  // What went wrong is said above the issues; the button he pressed may be a screen or more below it.
  useEffect(() => {
    if (save.problem) savedLine.current?.scrollIntoView({ block: "nearest" });
  }, [save.problem]);
  useEffect(() => {
    if (trouble) told.current?.scrollIntoView({ block: "nearest" });
  }, [trouble]);
  const line = isDark ? "border-white/[0.06]" : "border-zinc-200";
  const th = `border-b px-3 py-2 text-right text-[12px] font-bold ${line} ${isDark ? "text-zinc-400" : "text-zinc-600"}`;
  const td = `border-b px-3 py-2 align-top text-[12.5px] leading-relaxed ${line} ${isDark ? "text-zinc-300" : "text-zinc-800"}`;
  const answer = issue && round ? answerFor(work.rounds, issue.id, round.round) : null;

  return (
    <div className="space-y-4">
      <section className={`${ui.card} space-y-3`}>
        <div className="flex flex-wrap items-start gap-2">
          <div className="min-w-0 flex-1">
            <h2 className={ui.title}>{sheet.party}{sheet.other && ` — أمام ${sheet.other}`}</h2>
            {sheet.contract_type && <p className={ui.muted}>{sheet.contract_type}</p>}
          </div>
          <button type="button" className={`${ui.button} print:hidden`} disabled={locked} onClick={() => setForm({ kind: "deal" })}><PencilSimple size={13} aria-hidden="true" /> عدّل البيانات</button>
        </div>
        {form?.kind === "deal"
          ? <DealForm start={sheet} submit="احفظ البيانات" onSave={(deal) => commitForm({ ...sheet, ...deal })} onCancel={() => setForm(null)} isDark={isDark} />
          : <p className={sheet.mandate ? ui.body : ui.warn}>{sheet.mandate ? <><span className="font-bold">تفويض الموكّل: </span>{sheet.mandate}</> : "لم يُكتب تفويض الموكّل: كل حزمة مقايضة تُعلَّم بأنها تحتاج موافقته."}</p>}
        <div ref={savedLine} role="status" className={`flex scroll-mt-28 flex-wrap items-center gap-2 ${save.problem ? ui.error : ui.muted}`}>
          {save.problem ?? (save.saving ? "يُحفظ…" : "محفوظة في حسابك.")}
          {save.problem && (save.stale
            // A full load: the sheet on the screen is the older one.
            ? <button type="button" className={ui.button} onClick={() => window.location.reload()}>حدّث الصفحة</button>
            : <button type="button" className={ui.button} onClick={() => void saver.flush()}>أعد الحفظ</button>)}
        </div>
      </section>

      {trouble && (
        <div ref={told} role="alert" className={`${ui.card} scroll-mt-28 space-y-2`}>
          <p className={ui.error}>{trouble}</p>
          {unread && problem && <button type="button" className={ui.button} onClick={() => void refresh({ run: ai.runId ?? undefined })}>إعادة المحاولة</button>}
        </div>
      )}

      <section className={`${ui.card} space-y-3`}>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className={`flex-1 ${ui.title}`}>قائمة المسائل</h2>
          <button type="button" className={`${ui.button} print:hidden`} disabled={locked} onClick={() => setForm({ kind: "add", blank: blankIssue() })}><Plus size={13} aria-hidden="true" /> أضف مسألة</button>
        </div>
        {sheet.issues.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] border-collapse">
              <thead><tr>{["الأولوية", "البند", "موقفنا", "موقفهم", "الحالة", "صاحب القرار"].map((h) => <th key={h} scope="col" className={th}>{h}</th>)}</tr></thead>
              <tbody>
                {sheet.issues.map((i) => (
                  <tr key={i.id} className={i.id === selected ? (isDark ? "bg-[#C8A762]/10" : "bg-[#0B3D2E]/5") : ""}>
                    <td className={td}>{PRIORITY_AR[i.priority]}</td>
                    <td className={td}>
                      <button
                        type="button" disabled={locked} aria-pressed={i.id === selected}
                        className="text-right font-bold underline-offset-4 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C8A762] disabled:no-underline"
                        onClick={() => { setSelected(i.id); panel.current?.scrollIntoView({ block: "nearest" }); }}
                      >{i.title}</button>
                      {i.barred && <span className={`mr-2 ${ui.chip("warn")}`}>لا تُقايض</span>}
                    </td>
                    <td className={td}><span className="line-clamp-2">{i.ours || "—"}</span></td>
                    <td className={td}><span className="line-clamp-2">{i.theirs || "لم يُسجّل"}</span></td>
                    <td className={td}><span className={ui.chip(i.status === "agreed" ? "ok" : i.status === "hold" ? "grey" : "warn")}>{STATUS_AR[i.status]}</span></td>
                    <td className={td}>{i.owner || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {form?.kind === "add" && (
          <IssueForm
            start={form.blank} isDark={isDark} onCancel={() => setForm(null)}
            onSave={(next) => { const why = commitForm(withIssue(next)); if (!why) setSelected(next.id); return why; }}
          />
        )}
        <p className={ui.muted}>{sheet.issues.length ? "لا يصير البند «متفقًا» بسكوت الطرف الآخر؛ تُسجَّل الحالة بقرار صريح." : "أضف البنود التي تتفاوضان عليها، ثم جهّز الجولة الأولى."}</p>
      </section>

      <section className={`${ui.card} space-y-3 print:hidden`}>
        <h2 className={ui.title}>{work.nextRound > ROUNDS_MAX ? "الجولات" : `الجولة ${ar(work.nextRound)}`}</h2>
        <AiThinkingStage run={ai} isDark={isDark} toolLabel="مفاوض العقود" />
        {running && (
          <p role="status" className={`flex items-center gap-2 ${ui.body}`}>
            <CircleNotch size={16} className="motion-safe:animate-spin" aria-hidden="true" />
            الجولة {ar(running.round)} قيد التجهيز. تظهر هنا فور اكتمالها، ولك أن تغلق الصفحة وتعود إليها.
          </p>
        )}
        {!working && (
          <>
            {offer.issues.length > 0 && <p className={ui.body}>تُجهّز فيها حدود المسائل المفتوحة: {offer.issues.map((i) => i.title).join("، ")}.</p>}
            {offer.leftOut.length > 0 && <p className={ui.warn}>لا تتسع الجولة لهذه المسائل: {offer.leftOut.map((i) => i.title).join("، ")}. علّق غيرها أو غيّر أولويتها لتدخل.</p>}
            {offer.blocked ? <p className={ui.muted}>{offer.blocked}</p> : nothingNew(sheet, last) && <p className={ui.warn}>لم تسجّل موقفهم بعد الجولة {ar(work.nextRound - 1)}. اكتبه في كل مسألة قبل أن تجهّز الجولة التالية، فعليه تُبنى حدودها.</p>}
            {work.nextRound <= ROUNDS_MAX && (
              <button type="button" className={ui.primary} disabled={offer.blocked !== null} onClick={() => void startRound()}>
                <ArrowsLeftRight size={15} aria-hidden="true" /> جهّز الجولة {ar(work.nextRound)}
              </button>
            )}
            <p className={ui.muted}>{offer.price > 0 ? `${ar(offer.price)} نقطة للمفاوضة كلها، تُخصم مع جولتها الأولى، وتشمل حتى ${ar(ROUNDS_MAX)} جولات.` : "الجولات التالية مشمولة في سعر المفاوضة."}{!NEGOTIATION_OPEN && " للمدير العام قبل فتحها للمحامين: تُشغَّل باسمك دون خصم نقاط، وتعليمات الجولات من صياغة فريق المنصة إلى أن تصل نصوص المالك المعتمدة."}</p>
          </>
        )}
      </section>

      {round && (
        <InternalReport title={`خطة الجولة ${ar(round.round)}`} note="للمحامي وفريقه: فيه حدود الموكّل، فلا يُرسل إلى الطرف الآخر" isDark={isDark}>
          {work.rounds.length > 1 && (
            <div className="flex flex-wrap gap-2 print:hidden" role="group" aria-label="الجولات السابقة">
              {work.rounds.map((r) => <button key={r.runId} type="button" aria-pressed={r === round} className={ui.choice(r === round)} onClick={() => setLooked(r.round)}>الجولة {ar(r.round)}</button>)}
            </div>
          )}
          <p dir="auto" className={`whitespace-pre-line ${ui.body}`}>{String(round.output.summary ?? "")}</p>
        </InternalReport>
      )}

      {issue && (
        <section ref={panel} aria-label={issue.title} className={`${ui.card} space-y-4 scroll-mt-24`}>
          {/* Above what it is about: its button is at the panel's top. */}
          {form?.kind === "edit" && <IssueForm start={issue} onSave={(next) => commitForm(withIssue(next))} onCancel={() => setForm(null)} isDark={isDark} />}
          {form?.kind === "agree" && (
            <AgreeForm
              title={issue.title} start={issue.agreed_text} isDark={isDark} onCancel={() => setForm(null)}
              offers={LIMIT_NAMES.flatMap((name) => { const l = name === "walk_away" ? null : answer?.issue.limits[name]; return l ? [{ label: LIMIT_AR[name], wording: l.wording }] : []; })}
              onSave={(text) => commitForm(withIssue({ ...issue, status: "agreed", agreed_text: text }))}
            />
          )}
          {form?.kind === "concede" && <ConcedeForm title={issue.title} onSave={({ gave, got }) => commitForm(concede(issue.id, gave, got))} onCancel={() => setForm(null)} isDark={isDark} />}
          <IssuePanel
            issue={issue} answer={answer} locked={locked} isDark={isDark} onStatus={setStatus} onDrop={drop}
            onEdit={() => setForm({ kind: "edit", id: issue.id })} onConcede={() => setForm({ kind: "concede", id: issue.id })}
          />
        </section>
      )}

      {trades && (trades.packages.length > 0 || trades.barred > 0) && (
        <section className={`${ui.card} space-y-3`}>
          <h2 className={ui.title}>حزم المقايضة</h2>
          {trades.packages.map((p, n) => (
            <div key={n} className={`space-y-2 ${ui.inner}`}>
              <div className="grid gap-3 sm:grid-cols-2">
                <div><p className={ui.label}>ما نعطيه — {p.giveTitle}</p><p dir="auto" className={ui.body}>{p.give.text}</p></div>
                <div><p className={ui.label}>ما نأخذه — {p.getTitle}</p><p dir="auto" className={ui.body}>{p.get.text}</p></div>
              </div>
              {p.link && <p className={ui.muted}><span className="font-bold">الترابط: </span>{p.link}</p>}
              {p.beyond_mandate && <p className={ui.warn}>{CONSENT_AR}</p>}
              <Doubts of={p} isDark={isDark} />
              {p.taken ? <p className={ui.muted}>سُجّلت في التنازلات.</p> : p.settled
                ? <p className={ui.muted}>لم تعد إحدى المسألتين مفتوحة.</p>
                : <button type="button" className={`${ui.button} print:hidden`} disabled={locked} onClick={() => setProblem(commit(concede(p.give.id, p.give.text, p.get.text)))}>قُبلت: سجّلها في التنازلات</button>}
            </div>
          ))}
          <p className={ui.muted}>
            لا يدخل في حزمة قاعدة آمرة أو امتثال نظامي أو حماية بيانات.
            {trades.barred > 0 && ` استُبعد ${ar(trades.barred)} من الحزم المقترحة لهذا السبب.`}
          </p>
        </section>
      )}

      {sheet.issues.length > 0 && (
        <section className={`${ui.card} space-y-3`}>
          <h2 className={ui.title}>سجل التنازلات عبر الجولات</h2>
          {sheet.concessions.length === 0 ? <p className={ui.muted}>لا تنازلات بعد.</p> : (
            <ul className="space-y-2">
              {sheet.concessions.map((c, n) => (
                <li key={n} className={`flex flex-wrap items-start gap-2 ${ui.inner}`}>
                  <p className={`min-w-0 flex-1 ${ui.body}`}>
                    <span className="font-bold">الجولة {ar(c.round)}، {sheet.issues.find((i) => i.id === c.issue)?.title}: </span>
                    أعطينا {c.gave}{c.got ? ` مقابل ${c.got}` : <span className={ui.warn}> بلا مقابل مسجّل</span>}
                  </p>
                  <button type="button" aria-label="احذف هذا التنازل" className={`${ui.button} print:hidden`} disabled={locked} onClick={() => setProblem(commit({ ...sheet, concessions: sheet.concessions.filter((_, k) => k !== n) }))}><Trash size={13} aria-hidden="true" /></button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="flex flex-wrap items-center gap-2 print:hidden">
        {sheet.issues.length > 0 && <AiResultActions text={negotiationText(sheet, work.rounds)} runId={last?.runId ?? null} title="ورقة تفاوض داخلية" filename="nzamy-negotiation" collectorSource="other" />}
        <button type="button" className={ui.button} disabled={working || locked} onClick={() => void remove()}><Trash size={13} aria-hidden="true" /> احذف المفاوضة</button>
      </div>
    </div>
  );
}
