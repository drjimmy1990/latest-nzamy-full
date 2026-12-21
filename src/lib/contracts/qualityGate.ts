/**
 * qualityGate.ts — C3 (owner 20 Dec 2026, contracts.html «بوابة الجودة قبل التسليم»): four
 * checks the app reads out of the finished contract. No model takes part, nothing is changed
 * and nothing is blocked: the lawyer is told what to look at before he sends it.
 *
 *   clean    no review marks inside the contract's own text
 *   sources  how many clauses rest on an article the library confirmed
 *   blanks   the [....] still waiting for his data, and where
 *   cap      a clause that caps liability excludes fraud and gross error
 *
 * Pure: `node --test` runs it, and the contract's screen shows it.
 */
import type { CitationResult } from "../ai/citationCheck.ts";
import type { Protection } from "./dealStaging.ts";
import { confirmedArticle } from "./reviewVerdict.ts";

export interface GateSection {
  heading: string;
  body: string;
  heading_alt?: string;
  body_alt?: string;
  /** C3: the articles this clause rests on, as its own call listed them. */
  basis?: ReadonlyArray<{ law: string; article: number }>;
}

export interface GateContract {
  preamble: string;
  preamble_alt: string;
  primary: string;
  alt: string | null;
  sections: readonly GateSection[];
  protection: Protection | null;
}

/** «check» asks for the lawyer's eye; «fail» is a defect to mend before the contract is used. */
export type GateState = "ok" | "check" | "fail";
export interface GateLine {
  id: "clean" | "sources" | "blanks" | "cap";
  state: GateState;
  text: string;
  /** The clauses it is about, by heading. */
  clauses: string[];
}

const MARKS = /\[\s*[Ss]\s*[0-9٠-٩]+[^\]]*\]|[【】]|\*\*|~~|```|\{\{|\}\}|<\/?[a-z][^>]*>|\[\s*يحتاج\s+(?:إلى\s+)?تحقق[^\]]*\]|^\s{0,3}#{1,6}\s/m;
const BLANK = /\[\s*(?:\.{2,}|…)[\s.…]*\]|\(\s*(?:\.{2,}|…)[\s.…]*\)|_{3,}|\.{5,}/g;
const number = (n: number) => n.toLocaleString("ar-SA");

/** Letters alone: the marks, the hamza's seat and the ta marbuta do not tell two spellings apart. */
const plain = (s: string) => s
  .replace(/[\u064B-\u0652\u0640]/g, "")
  .replace(/[أإآ]/g, "ا").replace(/[ؤئ]/g, "ء").replace(/ة/g, "ه").replace(/ى/g, "ي")
  .toLowerCase();

interface CapWords { cap: RegExp; fraud: RegExp; gross: RegExp }
const CAP_AR: CapWords = {
  cap: /سقف[^.؛\n]{0,40}مسءوليه|مسءوليه[^.؛\n]{0,120}(?:لا تتجاوز|لا يتجاوز|لا تزيد|لا يزيد|بحد اقصي|الحد الاقصي)|(?:لا تتجاوز|لا يتجاوز|لا تزيد|لا يزيد|الحد الاقصي)[^.؛\n]{0,120}مسءوليه/,
  fraud: /غش|تدليس/,
  gross: /خط[اء]\S*\s+(?:ال)?جسيم|جسيم\S*\s+من\s+(?:ال)?خط/,
};
const CAP_EN: CapWords = {
  cap: /liabilit(?:y|ies)[^.;\n]{0,160}(?:shall not exceed|not exceed|limited to|capped)|(?:cap|limit(?:ation)?) (?:on|of) liabilit/,
  fraud: /fraud|wil+ful misconduct/,
  gross: /gross negligence|gross error/,
};

/** The side of the contract the liability words can be read in, or null (neither side is Arabic or English). */
function capReader(d: GateContract): { words: CapWords; text: (s: GateSection) => string } | null {
  const own = (s: GateSection) => plain(`${s.heading}\n${s.body}`);
  const facing = (s: GateSection) => plain(`${s.heading_alt ?? ""}\n${s.body_alt ?? ""}`);
  if (d.primary === "العربية") return { words: CAP_AR, text: own };
  if (d.alt === "العربية") return { words: CAP_AR, text: facing };
  if (d.primary === "الإنجليزية") return { words: CAP_EN, text: own };
  if (d.alt === "الإنجليزية") return { words: CAP_EN, text: facing };
  return null;
}

function capLine(d: GateContract): GateLine {
  const line = (state: GateState, text: string, clauses: string[] = []): GateLine => ({ id: "cap", state, text, clauses });
  const read = capReader(d);
  if (!read) return line("check", "سقف المسؤولية: لا يُفحص آلياً إلا في عقد عربي أو إنجليزي. راجعه بنفسك.");
  const capped = d.sections.filter((s) => read.words.cap.test(read.text(s)));
  if (capped.length === 0) {
    return d.protection === "strong" || d.protection === "max"
      ? line("check", "سقف المسؤولية: لم أجده في العقد مع أنك اخترت حماية تتضمنه. تحقق أن نوع العقد لا يحتمله.")
      : line("ok", "سقف المسؤولية: لا يحدد العقد سقفاً لها.");
  }
  const open = capped.filter((s) => !read.words.fraud.test(read.text(s)) || !read.words.gross.test(read.text(s)));
  if (open.length > 0) return line("fail", "سقف المسؤولية: لا يستثني البند نفسه الغش والخطأ الجسيم معاً. أضف الاستثناء.", open.map((s) => s.heading));
  return d.protection === "max"
    ? line("check", "سقف المسؤولية: يستثني الغش والخطأ الجسيم، ومستوى «أقصى حماية» يحتاج إلى تحققك من مشروعيته.", capped.map((s) => s.heading))
    : line("ok", "سقف المسؤولية: يستثني الغش والخطأ الجسيم.", capped.map((s) => s.heading));
}

/** The library's word on each article a clause rests on: only the confirmed ones. */
export function clauseSources(s: GateSection, checks: readonly CitationResult[]): CitationResult[] {
  const out: CitationResult[] = [];
  for (const b of s.basis ?? []) {
    const hit = confirmedArticle(`المادة ${b.article} من ${b.law}`, checks);
    if (hit && !out.includes(hit)) out.push(hit);
  }
  return out;
}

/** A contract written before C3 has no sources per clause: that line is left out, not failed. */
export function qualityGate(d: GateContract, checks: readonly CitationResult[]): GateLine[] {
  const parts = [
    { name: "التمهيد", own: d.preamble, facing: d.preamble_alt },
    ...d.sections.map((s) => ({ name: s.heading, own: `${s.heading}\n${s.body}`, facing: `${s.heading_alt ?? ""}\n${s.body_alt ?? ""}` })),
  ];
  const marked = parts.filter((p) => MARKS.test(p.own) || MARKS.test(p.facing)).map((p) => p.name);
  // The translation repeats the same blanks: they are counted once.
  const blanks = parts.map((p) => ({ name: p.name, count: p.own.match(BLANK)?.length ?? 0 })).filter((p) => p.count > 0);
  const lines: GateLine[] = [
    marked.length > 0
      ? { id: "clean", state: "fail", text: "نص العقد: فيه علامات مراجعة. احذفها قبل استخدامه.", clauses: marked }
      : { id: "clean", state: "ok", text: "نص العقد: نظيف بلا علامات مراجعة.", clauses: [] },
  ];
  if (d.sections.some((s) => s.basis !== undefined)) {
    const bare = d.sections.filter((s) => clauseSources(s, checks).length === 0);
    const sourced = d.sections.length - bare.length;
    const amended = d.sections.filter((s) => clauseSources(s, checks).some((c) => c.status === "amended")).map((s) => s.heading);
    lines.push({
      id: "sources",
      state: bare.length === 0 && amended.length === 0 ? "ok" : "check",
      text: `سند البنود: ${number(sourced)} من ${number(d.sections.length)} تستند إلى مادة مؤكدة في مكتبة نظامي${amended.length > 0 ? "، ومنها مادة معدّلة: راجع نصها الحالي" : ""}.${bare.length > 0 ? " والباقي صياغة الأداة، غير متحقق من سنده." : ""}`,
      clauses: amended,
    });
  }
  lines.push(
    blanks.length > 0
      ? { id: "blanks", state: "check", text: `الفراغات: ${number(blanks.reduce((sum, b) => sum + b.count, 0))} تنتظر بياناتك.`, clauses: blanks.map((b) => b.name) }
      : { id: "blanks", state: "ok", text: "الفراغات: لا توجد خانات ناقصة.", clauses: [] },
    capLine(d),
  );
  return lines;
}
