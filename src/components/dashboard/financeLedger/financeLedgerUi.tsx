"use client";

/**
 * Shared bits of the l6-ledger screens (time / expenses / trust / fee
 * statement): money text, the case + client pickers, the void-with-reason
 * box and the theme classes. Dark mode follows src/lib/ui/darkModeGuard:
 * no text-gray-100/200 (they are dark SURFACES in this app).
 */

import { useCallback, useEffect, useState } from "react";
import { formatSar } from "@/lib/financeLedger/financeLedgerRules";
import { pickerTruncationNotice } from "@/lib/finance/ledgerPickerNotice";
import { getLawyerCaseOptions } from "@/lib/services/casesService";
import { caseSearchNote, caseSearchTerm, withSelectedCase } from "@/lib/services/casesServicePicker";
import { getLawyerClients } from "@/lib/services/lawyerClientsService";

export const sar = (h: number) => `${formatSar(h)} ر.س`;

export function themeCls(isDark: boolean) {
  return {
    card: isDark
      ? "rounded-2xl border border-white/[0.06] bg-zinc-900/60"
      : "rounded-2xl border border-slate-200/70 bg-white shadow-sm",
    title: isDark ? "text-white" : "text-slate-800",
    text: isDark ? "text-zinc-300" : "text-slate-700",
    muted: isDark ? "text-zinc-500" : "text-slate-500",
    input: isDark
      ? "w-full rounded-xl border border-white/10 bg-zinc-950/60 px-3 py-2 text-[13px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-[#C8A762]"
      : "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#0B3D2E]",
    label: `block text-[11px] font-bold mb-1 ${isDark ? "text-zinc-400" : "text-slate-600"}`,
    primary: "inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0B3D2E] px-4 py-2 text-[13px] font-bold text-white hover:bg-[#0B3D2E]/90 disabled:opacity-50",
    ghost: isDark
      ? "inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/10 px-3 py-1.5 text-[12px] font-semibold text-zinc-300 hover:bg-white/[0.05] disabled:opacity-50"
      : "inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 text-[12px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50",
    row: isDark ? "border-b border-white/[0.05]" : "border-b border-slate-100",
    error: isDark ? "rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2 text-[12px] text-red-300" : "rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700",
    warn: isDark ? "rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-300" : "rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800",
    chip: (tone: "green" | "amber" | "red" | "gray") => {
      const map = {
        green: isDark ? "bg-emerald-500/15 text-emerald-300" : "bg-emerald-50 text-emerald-700",
        amber: isDark ? "bg-amber-500/15 text-amber-300" : "bg-amber-50 text-amber-700",
        red: isDark ? "bg-red-500/15 text-red-300" : "bg-red-50 text-red-700",
        gray: isDark ? "bg-white/[0.06] text-zinc-400" : "bg-slate-100 text-slate-500",
      };
      return `inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${map[tone]}`;
    },
  };
}

export interface PickOption { id: string; label: string }

/**
 * A-56: the case list's server-side search. Offered once the first page came
 * back cut (the server holds more of his cases than it sent) or while a term
 * is typed; each term is asked of the server, so any case stays reachable.
 */
export interface CaseSearch {
  failed: boolean;
  query: string;
  setQuery: (q: string) => void;
  /** The first page was cut: the search box is shown. */
  offered: boolean;
  /** A term is typed and its answer has not arrived yet. */
  searching: boolean;
  /** The last answer was itself cut. */
  resultCut: boolean;
  /** The name a case was listed under (for a picked case a later search did not return). */
  labelOf: (id: string) => string | null;
}

/**
 * The caller's cases and client cards, for the add forms and the statement.
 * A-56: the cases are his own case rows (getLawyerCaseOptions — the ids the
 * ledger stores), bounded; a cut list offers a server-side search
 * (`caseSearch`, drawn by CaseSelect) instead of loading every case.
 * A-24: a failed read is said (`error`) and `retry` reads both again.
 */
export function useFinancePickers(enabled: boolean) {
  const [cases, setCases] = useState<PickOption[] | null>(null);
  const [clients, setClients] = useState<PickOption[] | null>(null);
  const [casesFailed, setCasesFailed] = useState(false);
  const [clientsFailed, setClientsFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [caseQuery, setCaseQuery] = useState("");
  // The term actually asked (normalised, debounced) and the term the shown
  // list answers; they differ while a search is in flight.
  const [caseTerm, setCaseTerm] = useState("");
  const [casesFor, setCasesFor] = useState<string | null>(null);
  const [offered, setOffered] = useState(false);
  const [resultCut, setResultCut] = useState(false);
  const [caseLabels, setCaseLabels] = useState<Record<string, string>>({});

  useEffect(() => {
    const term = caseSearchTerm(caseQuery);
    const timer = setTimeout(() => setCaseTerm(term), term ? 300 : 0);
    return () => clearTimeout(timer);
  }, [caseQuery]);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    getLawyerClients().then((k) => {
      if (!alive) return;
      if (k.ok) setClients(k.items.map((x) => ({ id: String(x.id), label: x.name || "موكل" })));
      else setClients([]);
      setClientsFailed(!k.ok);
      // Only the client part here: a cut case list is said under its own
      // picker, beside the search that reaches the rest (CaseSelect).
      setNotice(pickerTruncationNotice(
        { ok: false },
        k.ok ? { ok: true, truncated: k.truncated, shown: k.items.length, total: k.total } : { ok: false },
      ));
    });
    return () => { alive = false; };
  }, [enabled, attempt]);

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    // A slower answer to an older term never replaces the current list: the
    // cleanup below marks it stale as soon as the term changes.
    getLawyerCaseOptions({ q: caseTerm }).then((c) => {
      if (!alive) return;
      if (c.ok) {
        setCaseLabels((prev) => ({ ...prev, ...Object.fromEntries(c.options.map((o) => [o.id, o.title])) }));
        setCases(c.options.map((o) => ({ id: o.id, label: o.title })));
        setResultCut(c.cut);
        if (!caseTerm && c.cut) setOffered(true);
      } else {
        setCases([]);
        setResultCut(false);
      }
      setCasesFailed(!c.ok);
      setCasesFor(caseTerm);
    });
    return () => { alive = false; };
  }, [enabled, attempt, caseTerm]);

  const error = casesFailed || clientsFailed ? "تعذّر تحميل قائمة القضايا أو الموكلين كاملة." : null;
  const labelOf = useCallback((id: string) => caseLabels[id] ?? null, [caseLabels]);
  const caseSearch: CaseSearch = {
    failed: casesFailed,
    query: caseQuery,
    setQuery: setCaseQuery,
    offered,
    searching: casesFor !== caseSearchTerm(caseQuery),
    resultCut,
    labelOf,
  };
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  // A-56 (Wave 4): `caseSearch` added beside the Wave 3 fields (pinned in
  // ledgerAudit.w3.test.ts, updated with it).
  return { cases, clients, error, notice, retry, caseSearch };
}

/**
 * A-56: the case select of the ledger forms and the fee statement. When the
 * list was cut it carries a search box that asks the server; a picked case
 * stays listed even when a later search does not return it.
 */
export function CaseSelect({
  isDark, pickers, value, onChange, emptyLabel,
}: {
  isDark: boolean;
  pickers: { cases: PickOption[] | null; caseSearch?: CaseSearch };
  value: string;
  onChange: (v: string) => void;
  emptyLabel: string;
}) {
  const t = themeCls(isDark);
  const s = pickers.caseSearch;
  const selected = value ? { id: value, label: s?.labelOf(value) ?? "القضية المختارة" } : null;
  const options = withSelectedCase(pickers.cases ?? [], value, selected);
  const showSearch = !!s && (s.offered || s.query !== "");
  const note = s && !s.failed
    ? caseSearchNote({
        offered: showSearch,
        query: s.query,
        searching: s.searching,
        resultCount: (pickers.cases ?? []).length,
        resultCut: s.resultCut,
      })
    : null;
  return (
    <>
      {showSearch && s && (
        <input
          type="search"
          className={`${t.input} mb-1.5`}
          value={s.query}
          maxLength={80}
          onChange={(e) => s.setQuery(e.target.value)}
          placeholder="ابحث عن قضية بالعنوان أو اسم الموكل…"
          aria-label="ابحث عن قضية"
        />
      )}
      <select className={t.input} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{pickers.cases === null || s?.searching ? "جارٍ التحميل…" : emptyLabel}</option>
        {options.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
      </select>
      {note && <p className={`mt-1 text-[11px] ${t.muted}`}>{note}</p>}
    </>
  );
}

/** A-24 / A-56: the pickers' failed read (with a retry) and their "list cut" notice. */
export function PickersNotice({
  isDark, pickers, className = "",
}: {
  isDark: boolean;
  pickers: { error: string | null; notice: string | null; retry: () => void };
  className?: string;
}) {
  const t = themeCls(isDark);
  if (!pickers.error && !pickers.notice) return null;
  return (
    <>
      {pickers.error && (
        <p role="alert" className={`${className} ${t.warn}`}>
          {pickers.error}{" "}
          <button type="button" className="font-bold underline underline-offset-2" onClick={pickers.retry}>إعادة المحاولة</button>
        </p>
      )}
      {pickers.notice && <p className={`${className} ${t.warn}`}>{pickers.notice}</p>}
    </>
  );
}

/** The void-with-reason box: the reason is required (3+ characters), never a confirm() click. */
export function VoidBox({
  isDark, busy, onCancel, onConfirm,
}: { isDark: boolean; busy: boolean; onCancel: () => void; onConfirm: (reason: string) => void }) {
  const t = themeCls(isDark);
  const [reason, setReason] = useState("");
  const ok = reason.trim().length >= 3;
  return (
    <div className={`mt-2 rounded-xl p-3 ${isDark ? "bg-red-500/[0.06]" : "bg-red-50/60"}`}>
      <label className={t.label}>سبب الإلغاء (يبقى القيد ظاهراً بعلامة «ملغى» ولا يُحذف)</label>
      <input className={t.input} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)}
        placeholder="مثال: قيد مكرر، مبلغ خاطئ" autoFocus />
      <div className="mt-2 flex gap-2">
        <button type="button" className={t.primary.replace("bg-[#0B3D2E]", "bg-red-600").replace("hover:bg-[#0B3D2E]/90", "hover:bg-red-700")}
          disabled={!ok || busy} onClick={() => onConfirm(reason.trim())}>
          {busy ? "جارٍ الإلغاء…" : "إلغاء القيد"}
        </button>
        <button type="button" className={t.ghost} onClick={onCancel} disabled={busy}>تراجع</button>
      </div>
    </div>
  );
}

/** Case / client selects. A fixed case (the case page) hides the case select. */
export function TargetFields({
  isDark, pickers, caseId, clientId, onCase, onClient, fixedCase, requireClient,
}: {
  isDark: boolean;
  pickers: { cases: PickOption[] | null; clients: PickOption[] | null; caseSearch?: CaseSearch };
  caseId: string;
  clientId: string;
  onCase: (v: string) => void;
  onClient: (v: string) => void;
  fixedCase?: boolean;
  requireClient?: boolean;
}) {
  const t = themeCls(isDark);
  return (
    <>
      {!fixedCase && (
        <div>
          <label className={t.label}>القضية{requireClient ? " (اختياري)" : ""}</label>
          <CaseSelect isDark={isDark} pickers={pickers} value={caseId} onChange={onCase} emptyLabel="— بدون قضية —" />
        </div>
      )}
      <div>
        <label className={t.label}>الموكل{requireClient ? "" : " (اختياري إن اخترت قضية)"}</label>
        <select className={t.input} value={clientId} onChange={(e) => onClient(e.target.value)}>
          <option value="">{pickers.clients === null ? "جارٍ التحميل…" : "— بدون موكل —"}</option>
          {(pickers.clients ?? []).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </div>
    </>
  );
}

export function riyadhTodayIso(): string {
  return new Date(Date.now() + 3 * 3_600_000).toISOString().slice(0, 10);
}
