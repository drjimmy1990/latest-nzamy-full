"use client";

import Link from "next/link";
import { ArrowDown, ArrowUp, Plus, Trash } from "@phosphor-icons/react";
import { asCitations, CitationStatusPill, CitedText, type Citation } from "@/components/ai/CitedAnswer";
import SayeghGapsSearch from "@/components/ai/sayegh/SayeghGapsSearch";
import { citedSourceIds } from "@/lib/ai/citationMarkers";
import { InternalReport, OwnTexts, stagedUi } from "@/components/ai/sayegh/staged/StagedParts";
import { inSources, move, noteOf, type AddedText, type Analysis, type Drafts, type StagedMemoView } from "@/components/ai/sayegh/staged/stagedView";

/** The stages whose result the lawyer decides on row by row: the analysis, the sources, the extraction, the gaps and the adversary. */

const ar = (n: number) => n.toLocaleString("ar-SA");
type Row = Record<string, unknown>;
const list = (v: unknown): Row[] => (Array.isArray(v) ? (v as Row[]) : []);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : []);

interface ScreenProps {
  memo: StagedMemoView;
  isDark: boolean;
}

const LIMITS = { issues: 12, defenses: 15, requests: 10 } as const;

export function IssuesScreen({ memo, value, onChange, isDark }: ScreenProps & { value: Analysis; onChange: (v: Analysis) => void }) {
  const ui = stagedUi(isDark);
  const out = memo.stages.issues?.output ?? {};
  const cites = asCitations(memo.stages.issues?.citations);
  const missing = strings(out.missing);
  const at = <T,>(rows: readonly T[], n: number, part: Partial<T>) => rows.map((r, i) => (i === n ? { ...r, ...part } : r));
  const without = <T,>(rows: readonly T[], n: number) => rows.filter((_, i) => i !== n);
  const remove = (name: string, run: () => void) => <button type="button" className={ui.button} aria-label={`احذف ${name}`} onClick={run}><Trash size={14} aria-hidden="true" /></button>;
  return (
    <div className="space-y-4">
      {(typeof out.facts_summary === "string" && out.facts_summary) || missing.length > 0 ? (
        <InternalReport title="فهم الصائغ للدعوى" isDark={isDark}>
          <p className={ui.body}>{String(out.facts_summary ?? "")}</p>
          {missing.length > 0 && (
            <div>
              <h3 className={ui.heading}>ما ينقص الملف</h3>
              <ul className={`list-disc space-y-1 pr-5 ${ui.body}`}>{missing.map((m, i) => <li key={i}>{m}</li>)}</ul>
            </div>
          )}
        </InternalReport>
      ) : null}

      <div className={`${ui.card} space-y-3`}>
        <h2 className={ui.title}>المسائل</h2>
        {value.issues.map((x, n) => (
          <div key={n} className={`${ui.inner} space-y-2`}>
            <div className="flex items-center gap-2">
              <input aria-label={`المسألة ${ar(n + 1)}`} dir="auto" maxLength={200} value={x.title} onChange={(e) => onChange({ ...value, issues: at(value.issues, n, { title: e.target.value }) })} className={`${ui.field} font-bold`} />
              {remove(`المسألة ${ar(n + 1)}`, () => onChange({ ...value, issues: without(value.issues, n) }))}
            </div>
            <textarea aria-label={`تفصيل المسألة ${ar(n + 1)}`} dir="auto" rows={2} maxLength={2000} value={x.detail} onChange={(e) => onChange({ ...value, issues: at(value.issues, n, { detail: e.target.value }) })} className={`${ui.field} resize-y`} />
          </div>
        ))}
        {value.issues.length < LIMITS.issues && <button type="button" className={ui.button} onClick={() => onChange({ ...value, issues: [...value.issues, { title: "", detail: "" }] })}><Plus size={14} aria-hidden="true" /> أضف مسألة</button>}
      </div>

      <div className={`${ui.card} space-y-3`}>
        <div>
          <h2 className={ui.title}>الدفوع</h2>
          <p className={ui.muted}>تتبع المذكرة هذا الترتيب. الرمز بين القوسين مثل [S2] يربط الدفع بمصدره في المكتبة: أبقه في مكانه.</p>
        </div>
        {value.defenses.map((d, n) => {
          const from = new Set(citedSourceIds(d.basis));
          const sources = cites.filter((c) => from.has(c.sid));
          return (
            <div key={n} className={`${ui.inner} space-y-2`}>
              <div className="flex items-center gap-1.5">
                <span className={ui.heading}>{ar(n + 1)}</span>
                <input aria-label={`الدفع ${ar(n + 1)}`} dir="auto" maxLength={200} value={d.title} onChange={(e) => onChange({ ...value, defenses: at(value.defenses, n, { title: e.target.value }) })} className={`${ui.field} font-bold`} />
                <button type="button" className={ui.button} disabled={n === 0} aria-label={`ارفع الدفع ${ar(n + 1)}`} onClick={() => onChange({ ...value, defenses: move(value.defenses, n, -1) })}><ArrowUp size={14} aria-hidden="true" /></button>
                <button type="button" className={ui.button} disabled={n === value.defenses.length - 1} aria-label={`أنزل الدفع ${ar(n + 1)}`} onClick={() => onChange({ ...value, defenses: move(value.defenses, n, 1) })}><ArrowDown size={14} aria-hidden="true" /></button>
                {remove(`الدفع ${ar(n + 1)}`, () => onChange({ ...value, defenses: without(value.defenses, n) }))}
              </div>
              <textarea aria-label={`سند الدفع ${ar(n + 1)}`} dir="auto" rows={3} maxLength={3000} value={d.basis} onChange={(e) => onChange({ ...value, defenses: at(value.defenses, n, { basis: e.target.value }) })} className={`${ui.field} resize-y`} />
              {sources.length > 0 && (
                <p className={ui.muted}>يستند إلى: {sources.map((c, i) => <span key={c.sid}>{i > 0 && "، "}[{c.sid}] <SourceLink cite={c} /></span>)}</p>
              )}
            </div>
          );
        })}
        {value.defenses.length < LIMITS.defenses && <button type="button" className={ui.button} onClick={() => onChange({ ...value, defenses: [...value.defenses, { title: "", basis: "" }] })}><Plus size={14} aria-hidden="true" /> أضف دفعاً من عندك</button>}
      </div>

      <div className={`${ui.card} space-y-3`}>
        <h2 className={ui.title}>الطلبات</h2>
        {value.requests.map((r, n) => (
          <div key={n} className="flex items-center gap-2">
            <input aria-label={`الطلب ${ar(n + 1)}`} dir="auto" maxLength={500} value={r} onChange={(e) => onChange({ ...value, requests: value.requests.map((x, i) => (i === n ? e.target.value : x)) })} className={ui.field} />
            {remove(`الطلب ${ar(n + 1)}`, () => onChange({ ...value, requests: without(value.requests, n) }))}
          </div>
        ))}
        {value.requests.length < LIMITS.requests && <button type="button" className={ui.button} onClick={() => onChange({ ...value, requests: [...value.requests, ""] })}><Plus size={14} aria-hidden="true" /> أضف طلباً</button>}
      </div>
    </div>
  );
}

function SourceLink({ cite }: { cite: Pick<Citation, "title" | "url"> }) {
  return cite.url ? <Link href={cite.url} target="_blank" className="font-bold underline-offset-4 hover:underline">{cite.title}</Link> : <span className="font-bold">{cite.title}</span>;
}

export function SourcesScreen({ memo, value, onChange, isDark }: ScreenProps & { value: Drafts["write"]; onChange: (v: Drafts["write"]) => void }) {
  const ui = stagedUi(isDark);
  const note = noteOf(memo, "sources");
  const uses = list(note.uses);
  const missing = list(note.missing);
  const defenses = list(memo.approved.analysis?.defenses);
  const defense = (n: unknown) => (typeof n === "number" && defenses[n - 1] ? `الدفع ${ar(n)}: ${String(defenses[n - 1].title)}` : "");
  return (
    <div className="space-y-4">
      <div className={`${ui.card} space-y-3`}>
        <div>
          <h2 className={ui.title}>ما وُجد في المكتبة لدفوعك</h2>
          <p className={ui.muted}>المذكرة لا تستند إلا إلى ما تُبقيه هنا. أزل العلامة عن كل نص لا تريده.</p>
        </div>
        {memo.sources.length === 0 && <p className={ui.body}>لم يجد البحث نصاً لهذه الدفوع. أضف نصاً من عندك، أو أعد المرحلة بتعقيبك.</p>}
        <ul className="space-y-2">
          {memo.sources.map((s) => {
            const kept = !value.dropped_sids.includes(s.sid);
            const use = uses.find((u) => u.sid === s.sid);
            const serves = (Array.isArray(use?.defenses) ? use.defenses : []).map(defense).filter(Boolean);
            return (
              <li key={s.sid} className={`${ui.inner} space-y-1.5 ${kept ? "" : "opacity-60"}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="checkbox"
                    checked={kept}
                    aria-label={`استند إلى: ${s.title}`}
                    className="h-4 w-4 accent-[#0B3D2E]"
                    onChange={() => onChange({ ...value, dropped_sids: kept ? [...value.dropped_sids, s.sid] : value.dropped_sids.filter((x) => x !== s.sid) })}
                  />
                  <span className={ui.heading}><SourceLink cite={s} /></span>
                  <CitationStatusPill status={s.status} isDark={isDark} />
                </div>
                {serves.length > 0 ? <p className={ui.body}>يخدم {serves.join("، ")}{use?.why ? ` — ${String(use.why)}` : ""}</p> : <p className={ui.muted}>لم يُربط بدفع بعينه.</p>}
                <details>
                  <summary className={`cursor-pointer ${ui.muted}`}>نص المصدر</summary>
                  <blockquote className={`mt-2 max-h-60 overflow-y-auto ${ui.quote}`}>{s.text}</blockquote>
                </details>
              </li>
            );
          })}
        </ul>
      </div>
      {missing.length > 0 && (
        <InternalReport title="ما لم يُعثر له على نص" isDark={isDark}>
          <ul className={`list-disc space-y-1 pr-5 ${ui.body}`}>{missing.map((m, i) => <li key={i}>{String(m.what)}{defense(m.defense) && <span className={ui.muted}> ({defense(m.defense)})</span>}</li>)}</ul>
          <p className={ui.muted}>إن كان النص عندك فأضفه أدناه. ولك بعد المسودة بحث خاص بكل نقطة ناقصة.</p>
        </InternalReport>
      )}
      <div className={`${ui.card} space-y-3`}>
        <h2 className={ui.title}>نصوص من عندك</h2>
        <OwnTexts list={value.own_texts} onChange={(own_texts) => onChange({ ...value, own_texts })} isDark={isDark} />
      </div>
    </div>
  );
}

export function ExtractionScreen({ memo, value, onChange, isDark }: ScreenProps & { value: Drafts["adversary"]; onChange: (v: Drafts["adversary"]) => void }) {
  const ui = stagedUi(isDark);
  const note = noteOf(memo, "extraction");
  const items = list(note.items);
  const conflicts = strings(note.conflicts);
  const dropped = new Set(value.dropped_items);
  return (
    <InternalReport title="النصوص المستخرجة من المسودة" isDark={isDark}>
      <p className={ui.muted}>كل عبارة استندت إليها المسودة، بنصها، وهل طابقت نص المكتبة. ما تستبعده لا يُبنى عليه الفحص ولا التنقيح.</p>
      {items.length === 0 && <p className={ui.body}>لم تُستخرج نصوص من هذه المسودة.</p>}
      <ol className="space-y-2">
        {items.map((x, n) => {
          const out = dropped.has(n);
          const where = `${String(x.law || "نص من المكتبة")}${typeof x.article === "number" ? ` — المادة ${ar(x.article)}` : ""}`;
          return (
            <li key={n} className={`${ui.inner} space-y-1.5 ${out ? "opacity-60" : ""}`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={ui.heading}>{where}</span>
                <span className={ui.chip(x.verified ? "ok" : "warn")}>{x.verified ? "مطابق لنص المكتبة" : "لم يُطابَق حرفياً — راجعه"}</span>
                <button type="button" className={`${ui.button} mr-auto`} aria-pressed={out} aria-label={`${out ? "أعد" : "استبعد"}: ${where}`} onClick={() => onChange({ ...value, dropped_items: out ? value.dropped_items.filter((i) => i !== n) : [...value.dropped_items, n] })}>{out ? "أعده" : "استبعده"}</button>
              </div>
              <blockquote className={ui.quote}>«{String(x.verbatim)}»</blockquote>
              {!!x.supports && <p className={ui.muted}>يدعم: {String(x.supports)}</p>}
            </li>
          );
        })}
      </ol>
      {conflicts.length > 0 && (
        <div>
          <h3 className={ui.heading}>تعارضات بين النصوص</h3>
          <ul className={`list-disc space-y-1 pr-5 ${ui.body}`}>{conflicts.map((c, i) => <li key={i}>{c}</li>)}</ul>
        </div>
      )}
    </InternalReport>
  );
}

const ADDED_MAX = 10;
export function GapsScreen({ memo, value, onChange, isDark }: ScreenProps & { value: Drafts["adversary"]; onChange: (v: Drafts["adversary"]) => void }) {
  const ui = stagedUi(isDark);
  const gaps = strings(noteOf(memo, "extraction").gaps);
  const added = value.library_texts;
  const put = (library_texts: AddedText[]) => onChange({ ...value, library_texts });
  return (
    <div className="space-y-4">
      {/* The search under it has a heading of its own. */}
      <InternalReport title={gaps.length === 0 ? "سدّ الفجوات" : undefined} isDark={isDark}>
        {gaps.length === 0 ? (
          <p className={ui.body}>لم تُسجَّل نقطة بلا نص. تابع، أو أضف نصاً من عندك.</p>
        ) : (
          <SayeghGapsSearch
            runId={memo.stages.extraction!.runId}
            gaps={gaps}
            isDark={isDark}
            sources={{
              has: (t) => added.some((x) => x.url === t.url),
              toggle: (t) => put(added.some((x) => x.url === t.url) ? added.filter((x) => x.url !== t.url) : t.token ? [...added, { title: t.title, text: t.text, url: t.url, token: t.token, ...(t.status ? { status: t.status } : {}) }] : added),
              full: added.length >= ADDED_MAX,
              kept: (t) => inSources(memo, t.url),
            }}
          />
        )}
        {added.length >= ADDED_MAX && <p role="status" className={ui.warn}>بلغت الحد: {ar(ADDED_MAX)} نصوص من المكتبة.</p>}
      </InternalReport>
      {added.length > 0 && (
        <div className={`${ui.card} space-y-2`}>
          <h2 className={ui.title}>أضفتها إلى مصادر المذكرة</h2>
          <ul className="space-y-1">
            {added.map((t) => (
              <li key={t.url} className={`flex items-center gap-2 ${ui.body}`}>
                <SourceLink cite={t} />
                <CitationStatusPill status={t.status} isDark={isDark} />
                <button type="button" className={ui.button} aria-label={`أزل ${t.title}`} onClick={() => put(added.filter((x) => x.url !== t.url))}><Trash size={14} aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className={`${ui.card} space-y-3`}>
        <h2 className={ui.title}>نصوص من عندك لهذه النقاط</h2>
        <OwnTexts list={value.gap_texts} onChange={(gap_texts) => onChange({ ...value, gap_texts })} isDark={isDark} />
      </div>
    </div>
  );
}

const SEVERITY = { high: "عالية", medium: "متوسطة", low: "منخفضة" } as const;
export function AdversaryScreen({ memo, value, onChange, isDark }: ScreenProps & { value: Drafts["decisions"]; onChange: (v: Drafts["decisions"]) => void }) {
  const ui = stagedUi(isDark);
  const note = noteOf(memo, "adversary");
  const cites = asCitations(memo.stages.adversary?.citations);
  const findings = list(note.findings);
  return (
    <InternalReport title="المذكرة بعين الخصم" isDark={isDark}>
      {!!note.verdict && <p className={`font-bold ${ui.body}`}>{String(note.verdict)}</p>}
      {findings.length === 0 && <p className={ui.body}>لم يجد الفاحص ملاحظات.</p>}
      {findings.length > 0 && <p className={ui.muted}>اقبل كل ملاحظة لتُعالج في التنقيح، أو ارفضها واكتب السبب.</p>}
      <ol className="space-y-2">
        {findings.map((f, n) => {
          const d = value[n];
          const set = (part: { accept?: boolean; reason?: string }) => onChange({ ...value, [n]: { accept: d?.accept ?? false, reason: d?.reason ?? "", ...part } });
          const severity = SEVERITY[f.severity as keyof typeof SEVERITY] ?? SEVERITY.medium;
          return (
            <li key={n} className={`${ui.inner} space-y-2`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={ui.chip(f.severity === "high" ? "warn" : "grey")}>خطورة {severity}</span>
                {!!f.where && <span className={ui.muted}>{String(f.where)}</span>}
              </div>
              <CitedText text={String(f.issue)} cites={cites} isDark={isDark} className={`block ${ui.body}`} />
              {!!f.suggestion && <CitedText text={`الاقتراح: ${String(f.suggestion)}`} cites={cites} isDark={isDark} className={`block ${ui.muted}`} />}
              <fieldset className="flex flex-wrap gap-2">
                <legend className="sr-only">قرارك في الملاحظة {ar(n + 1)}</legend>
                {([[true, "أقبلها"], [false, "أرفضها"]] as const).map(([accept, label]) => (
                  <label key={label} className={ui.choice(d?.accept === accept)}>
                    <input type="radio" name={`staged-finding-${n}`} className={ui.radio} checked={d?.accept === accept} onChange={() => set({ accept })} />
                    {label}
                  </label>
                ))}
              </fieldset>
              {d && (
                <input
                  aria-label={d.accept ? `كيف تُعالج الملاحظة ${ar(n + 1)} (اختياري)` : `سبب رفض الملاحظة ${ar(n + 1)}`}
                  dir="auto" maxLength={600} value={d.reason} onChange={(e) => set({ reason: e.target.value })} className={ui.field}
                  placeholder={d.accept ? "كيف تُعالج؟ (اختياري)" : "سبب الرفض"}
                />
              )}
            </li>
          );
        })}
      </ol>
    </InternalReport>
  );
}
