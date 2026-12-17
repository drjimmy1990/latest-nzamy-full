/**
 * runOutputBlocks.ts — a stored run's output as headed blocks, for the one
 * viewer that must show every tool (/ai/runs/[id]). Each tool has its own rich
 * screen; this is the plain reading, so it knows no tool's shape:
 *
 *   a string or number          → a paragraph
 *   an array of strings/numbers → items
 *   an array of objects         → items, each the object's values joined by « — »
 *   an object                   → its keys, each a block of its own
 *
 * A known key gets a heading; an unknown one gets none, but its content is still
 * shown, never dropped. Three levels of nesting under the output are read and a
 * fourth is ignored; at most 200 blocks. Booleans and nulls are flags, not
 * content, and are left out.
 *
 * Pure (the labels only), so a page may import it and `node --test` runs it.
 */
import { citationVerdictAr } from "./citationLabels.ts";

export interface RunOutputBlock {
  heading: string | null;
  paragraphs: string[];
  items: string[];
}

const MAX_DEPTH = 3;
const MAX_BLOCKS = 200;

/** l28 Track F: the heading of a library / advisor answer's suggested next questions (never copied or exported with the answer). */
export const FOLLOWUPS_LABEL_AR = "أسئلة مقترحة";

/**
 * Owner ٤١٣ option A: a general answer with no library text behind it
 * (quick-answer, floating; runCore flags it `ungrounded: true`) carries this
 * label wherever it is shown, copied or exported. The words of
 * QUICK_ANSWER_UNGROUNDED_LABEL (_quickAnswer.ts, which Track M moves; tested
 * equal in l28-history-ui.test.ts), so /ai/runs/<id> imports neither home.
 */
export const UNGROUNDED_LABEL_AR = "إجابة عامة بلا سند مرجعي — تحقق منها";

/** True only for a stored output flagged `ungrounded: true` (the boolean itself). */
export function isUngroundedRun(output: unknown): boolean {
  return isPlainObject(output) && output.ungrounded === true;
}

/** The answer text that leaves the page (copy, .txt, Word, print, «حفظ في القضية»): the label first, as quickAnswerExportText does. */
export function withUngroundedLabel(text: string, output: unknown): string {
  return isUngroundedRun(output) && text.trim() !== "" ? `${UNGROUNDED_LABEL_AR}\n\n${text}` : text;
}

const OUTPUT_KEY_LABELS_AR: Readonly<Record<string, string>> = {
  followups: FOLLOWUPS_LABEL_AR,
  summary: "الخلاصة",
  findings: "الملاحظات",
  sections: "الأقسام",
  answer: "الإجابة",
  reply: "الرد",
  text: "النص",
  conclusion: "الخلاصة",
  citation_check: "التحقق من الإحالات",
  options: "الخيارات",
  questions: "أسئلة",
};

/**
 * l21 (owner v4.5, zero tech leak — TC-29): bookkeeping keys a tool stores for the
 * app, never content for the reader. Sayegh v2 adds `pipeline`, `court_ready` /
 * `blanks` (the page says it in Arabic instead), `skipped` (stage ids), the Najiz
 * copy's `chars`, extraction's `sid` / `dropped`; `phase` is the drafter's step id.
 * They stay in the stored data; this viewer leaves them out at every depth.
 */
// consulted_sources (l27): the principles a library answer was given and did not cite — listed under the sources, never a block.
const INTERNAL_KEYS: ReadonlySet<string> = new Set(["pipeline", "phase", "court_ready", "blanks", "skipped", "chars", "sid", "dropped", "engine", "consulted_sources"]);
/** A finding's severity in Arabic (the tools store the English enum). */
const SEVERITY_AR: Readonly<Record<string, string>> = { high: "عالية", medium: "متوسطة", low: "منخفضة" };

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const heading = (key: string): string | null =>
  Object.prototype.hasOwnProperty.call(OUTPUT_KEY_LABELS_AR, key) ? OUTPUT_KEY_LABELS_AR[key] : null;

/** A scalar worth showing, trimmed; null for a blank string, a boolean or a null. */
function scalar(v: unknown): string | null {
  if (typeof v === "string") return v.trim() || null;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}

/** Every scalar under a container at `depth`, in order. */
function leaves(v: unknown, depth: number): string[] {
  const one = scalar(v);
  if (one !== null) return [one];
  if (depth > MAX_DEPTH) return [];
  if (Array.isArray(v)) return v.flatMap((x) => leaves(x, depth + 1));
  if (isPlainObject(v)) {
    return Object.entries(v)
      .filter(([k]) => !INTERNAL_KEYS.has(k))
      .flatMap(([k, x]) => (k === "severity" && typeof x === "string" && SEVERITY_AR[x] ? [SEVERITY_AR[x]] : leaves(x, depth + 1)));
  }
  return [];
}

function walk(key: string, value: unknown, depth: number, out: RunOutputBlock[]): void {
  if (out.length >= MAX_BLOCKS || INTERNAL_KEYS.has(key)) return;
  const one = scalar(value);
  if (one !== null) {
    out.push({ heading: heading(key), paragraphs: [one], items: [] });
    return;
  }
  if (depth > MAX_DEPTH) return;
  if (Array.isArray(value)) {
    // A checked reference is its sentence and its state, never the codes and ids it is stored with.
    if (key === "citation_check") {
      const items = value.filter((c) => isPlainObject(c) && typeof c.cited === "string").map((c) => `${c.cited} — ${citationVerdictAr(c as never)}`);
      if (items.length > 0) out.push({ heading: heading(key), paragraphs: [], items });
      return;
    }
    const items = value.map((el) => leaves(el, depth + 1).join(" — ")).filter(Boolean);
    if (items.length > 0) out.push({ heading: heading(key), paragraphs: [], items });
    return;
  }
  if (isPlainObject(value)) {
    for (const [k, v] of Object.entries(value)) walk(k, v, depth + 1, out);
  }
}

export function runOutputBlocks(output: unknown): RunOutputBlock[] {
  if (!isPlainObject(output)) return [];
  const out: RunOutputBlock[] = [];
  for (const [key, value] of Object.entries(output)) walk(key, value, 1, out);
  return out;
}
