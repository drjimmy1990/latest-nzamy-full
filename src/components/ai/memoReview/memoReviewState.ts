/**
 * memoReviewState.ts — a reviewed memo as he works on it: his decisions in order, replayed over the paragraphs
 * he confirmed and the notes on them. One list, so undo is the list without its last step, the log is the list
 * read aloud, and an earlier version is the list up to a step.
 *
 * The list is his browser tab's (sessionStorage); the server keeps the memo and its notes, never what he did
 * with them (R4 adds the tables). Pure, storage injected.
 */
import { locate, type MemoFinding, type Withheld } from "../../../lib/ai/memoReview.ts";

export type Decision =
  | { do: "apply" | "ignore" | "recall"; note: number }
  /** An emptied paragraph leaves the memo and keeps its place on the screen. `run`: the rewriting it was taken from. */
  | { do: "write"; id: string; text: string; by: "hand" | "model"; run?: string }
  | { do: "refuse"; run: string }
  | { do: "add"; after: string; text: string }
  /** The memo as it was after the first `to` steps. */
  | { do: "restore"; to: number };

export interface MemoLine {
  /** "3" the memo's fourth paragraph, "f2" the third note's, "a5" added at the sixth step. */
  id: string;
  text: string;
}
export type NoteState = "open" | "applied" | "ignored";
export interface MemoState { lines: MemoLine[]; notes: NoteState[] }

const WITHHELD: Readonly<Record<Withheld, string>> = {
  quote: "لم يُعثر على العبارة المقصودة في الفقرة مرة واحدة، فلا تُستبدل آليًا — عدّل الفقرة بنفسك إن رأيت الملاحظة صحيحة",
  basis: "تذكر الصياغة المقترحة مادة ليست في مذكرتك ولا في النصوص التي بُحث فيها، فلا تُطبّق",
  purity: "لم تخلُ الصياغة المقترحة من كلام خارج المذكرة، فلم تُعرض",
  long: "الصياغة المقترحة أطول من أن تُطبّق دفعة واحدة — انقل منها ما تحتاجه",
};

/** Why «طبّق» is off for a note on the memo as it reads now; null when it can be applied. */
export function cannotApply(state: MemoState, notes: readonly MemoFinding[], n: number): string | null {
  const note = notes[n];
  if (!note || state.notes[n] !== "open") return "انتهيت من هذه الملاحظة";
  if (note.withheld) return WITHHELD[note.withheld];
  if (note.action === "none") return "ملاحظة بلا صياغة مقترحة — عالجها بنفسك";
  const line = state.lines.find((l) => l.id === String(note.paragraph));
  if (!line) return WITHHELD.quote;
  if (note.action === "insert") return null;
  const place = locate(line.text, note.quote);
  if (place === "none") return "تغيّر نص الفقرة ولم تعد العبارة المقصودة فيها";
  return place === "twice" ? "وردت العبارة المقصودة أكثر من مرة في الفقرة بعد تعديلها" : null;
}

function after(lines: readonly MemoLine[], id: string, line: MemoLine): MemoLine[] {
  let at = lines.findIndex((l) => l.id === id) + 1;
  if (at === 0) return [...lines];
  // Two notes that each add a paragraph after the same one stand in the order he applied them.
  while (lines[at]?.id.startsWith("f")) at++;
  return [...lines.slice(0, at), line, ...lines.slice(at)];
}

function step(state: MemoState, notes: readonly MemoFinding[], d: Decision, index: number): MemoState {
  const mark = (n: number, as: NoteState) => state.notes.map((s, i) => (i === n ? as : s));
  switch (d.do) {
    case "ignore": return { ...state, notes: mark(d.note, "ignored") };
    case "recall": return { ...state, notes: mark(d.note, "open") };
    case "write": return { ...state, lines: state.lines.map((l) => (l.id === d.id ? { ...l, text: d.text.trim() } : l)) };
    case "add": return { ...state, lines: after(state.lines, d.after, { id: `a${index}`, text: d.text.trim() }) };
    case "apply": {
      if (cannotApply(state, notes, d.note)) return state;
      const note = notes[d.note];
      const id = String(note.paragraph);
      if (note.action === "insert") return { lines: after(state.lines, id, { id: `f${d.note}`, text: note.text }), notes: mark(d.note, "applied") };
      return {
        lines: state.lines.map((l) => {
          const place = l.id === id ? locate(l.text, note.quote) : null;
          return place && typeof place === "object" ? { ...l, text: l.text.slice(0, place.start) + note.text + l.text.slice(place.end) } : l;
        }),
        notes: mark(d.note, "applied"),
      };
    }
    default: return state;
  }
}

export function replay(paragraphs: readonly string[], notes: readonly MemoFinding[], decisions: readonly Decision[]): MemoState {
  const versions: MemoState[] = [{ lines: paragraphs.map((text, n) => ({ id: String(n), text })), notes: notes.map(() => "open") }];
  decisions.forEach((d, i) => versions.push((d.do === "restore" ? versions[d.to] : step(versions[i], notes, d, i)) ?? versions[i]));
  return versions[decisions.length];
}

export const memoTextOf = (state: MemoState): string => state.lines.map((l) => l.text).filter(Boolean).join("\n\n");

const digits = (n: number) => n.toLocaleString("ar-SA");
/** What a line is called to him; a paragraph that was not in his memo has no number of its own. */
export const lineName = (id: string): string => (/^\d+$/u.test(id) ? `الفقرة ${digits(Number(id) + 1)}` : "الفقرة المضافة");

/** Each step in words; `changes`: the memo or its notes are different after it, so it is a version he can go back to. */
export function logOf(notes: readonly MemoFinding[], decisions: readonly Decision[]): Array<{ label: string; changes: boolean }> {
  return decisions.map((d) => {
    switch (d.do) {
      case "apply": return { label: `طبّقت: ${notes[d.note]?.title ?? ""}`, changes: true };
      case "ignore": return { label: `تجاهلت: ${notes[d.note]?.title ?? ""}`, changes: false };
      case "recall": return { label: `أعدت: ${notes[d.note]?.title ?? ""}`, changes: false };
      case "refuse": return { label: "رفضت الصياغة المكتوبة بطلبك", changes: false };
      case "add": return { label: `أضفت فقرة بعد ${lineName(d.after)}`, changes: true };
      case "restore": return { label: d.to === 0 ? "عدت إلى المذكرة كما كانت قبل المراجعة" : `عدت إلى المذكرة بعد الخطوة ${digits(d.to)}`, changes: true };
      default: return { label: !d.text.trim() ? `حذفت ${lineName(d.id)}` : d.by === "model" ? `اعتمدت صياغة ${lineName(d.id)}` : `عدّلت ${lineName(d.id)} بنفسك`, changes: true };
    }
  });
}

/** The open note to begin with: the first of the most serious. */
export function urgentNote(state: MemoState, notes: readonly MemoFinding[]): number | null {
  for (const severity of ["high", "medium", "low"]) {
    const n = notes.findIndex((f, i) => f.severity === severity && state.notes[i] === "open");
    if (n >= 0) return n;
  }
  return null;
}

export function countsOf(state: MemoState, notes: readonly MemoFinding[]): { open: number; serious: number; unverified: number; applied: number } {
  const open = notes.filter((_, i) => state.notes[i] === "open");
  return {
    open: open.length,
    serious: open.filter((f) => f.severity === "high").length,
    unverified: open.filter((f) => f.basis.length === 0).length,
    applied: state.notes.filter((s) => s === "applied").length,
  };
}

/** The last paragraph rewritten at his request, as the server keeps it. */
export interface MemoEdit { runId: string; paragraph: string; text: string; note: string; citations: unknown[] }

/** The line a rewriting is offered for; null once he took or refused it, or the paragraph is not what was sent. `chosen`: the one he asked about, of two alike. */
export function openSuggestion(state: MemoState, decisions: readonly Decision[], edit: MemoEdit | null, chosen?: string | null): MemoLine | null {
  if (!edit || decisions.some((d) => (d.do === "write" || d.do === "refuse") && d.run === edit.runId)) return null;
  const alike = state.lines.filter((l) => l.text === edit.paragraph);
  return alike.find((l) => l.id === chosen) ?? alike[0] ?? null;
}

const STATE_AR: Readonly<Record<NoteState, string>> = { open: "لم تُعالج", applied: "طُبّقت", ignored: "تُجوهلت" };
export const SEVERITY_AR = { high: "خطيرة", medium: "متوسطة", low: "يسيرة" } as const;

/** The notes as a paper of their own, for him and never for the court. */
export function notesReport(summary: string, notes: readonly MemoFinding[], state: MemoState, basisOf: (note: MemoFinding) => string): string {
  return [
    "ملاحظات المراجعة — تقرير داخلي للمحامي، ليس جزءًا من المذكرة",
    summary,
    ...notes.map((f, n) => [
      `${digits(n + 1)}. ${f.title} (${SEVERITY_AR[f.severity]} — ${STATE_AR[state.notes[n]]})`,
      `الموضع: ${f.paragraph === null ? "المذكرة عمومًا" : lineName(String(f.paragraph))}`,
      f.why,
      `السند: ${basisOf(f)}`,
      ...(f.doubtful?.length ? [`يحتاج تحققًا: ${f.doubtful.join("، ")}`] : []),
    ].filter(Boolean).join("\n")),
  ].filter(Boolean).join("\n\n");
}

// ── kept in the tab ─────────────────────────────────────────────────────────

type TabStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const keyOf = (conversation: string) => `nzamy:memo-review:${conversation}`;

function isDecision(v: unknown): v is Decision {
  if (typeof v !== "object" || v === null) return false;
  const d = v as Record<string, unknown>;
  const texts = (...keys: string[]) => keys.every((k) => typeof d[k] === "string");
  switch (d.do) {
    case "apply": case "ignore": case "recall": return Number.isInteger(d.note);
    case "write": return texts("id", "text") && (d.by === "hand" || d.by === "model") && (d.run === undefined || texts("run"));
    case "refuse": return texts("run");
    case "add": return texts("after", "text");
    case "restore": return Number.isInteger(d.to);
    default: return false;
  }
}

/** False when the browser keeps nothing: he is told, for a reload would lose them. */
export function keepDecisions(storage: TabStorage | null, conversation: string, decisions: readonly Decision[]): boolean {
  try {
    if (!storage) return false;
    if (decisions.length) storage.setItem(keyOf(conversation), JSON.stringify(decisions));
    else storage.removeItem(keyOf(conversation));
    return true;
  } catch {
    return false;
  }
}

export function keptDecisions(storage: TabStorage | null, conversation: string): Decision[] {
  try {
    const kept: unknown = JSON.parse(storage?.getItem(keyOf(conversation)) ?? "[]");
    return Array.isArray(kept) && kept.every(isDecision) ? kept : [];
  } catch {
    return [];
  }
}
