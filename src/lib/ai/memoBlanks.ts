/**
 * memoBlanks.ts — owner س٢٢٥ / T09 (batch l21, Sayegh v2 staging): a memo that
 * still carries a blank is not ready for the court.
 *
 * Two markers, both written by the drafter on purpose:
 *   - «[....]»: a fact the lawyer did not give (the write stage's rule «ضع مكانه
 *     فراغاً هكذا [....]»). Two dots or more, or the ellipsis «…», spaces allowed.
 *   - «[يحتاج تحقق]»: a fact the intake or the refiner could not confirm.
 *
 * Not blanks: a citation marker «[S1]», a numbered note «[1]», or any other
 * bracketed text. The purity gate (memoPurityGate.ts) still lets the blanks
 * through — they are the lawyer's to fill — and this module is what stops an
 * export (Word, Najiz, the add-in's insert) until he has filled them.
 *
 * The app computes `court_ready` and `blanks` from the memo itself; a workflow's
 * own `court_ready` can only make it stricter (false), never clear a blank.
 *
 * Pure: relative imports only, so `node --test` runs it.
 */

export type BlankMarker = "blank" | "needs_check";

export interface MemoBlank {
  /** Where it is: "title", "preamble", "section:<n>" (1-based), "request:<n>" or "najiz". */
  where: string;
  marker: BlankMarker;
}

/** At most this many are listed (a memo with more is not court-ready all the same). */
export const MAX_LISTED_BLANKS = 100;

const BLANK = /\[\s*(?:\.{2,}|…)[\s.…]*\]/g;
const NEEDS_CHECK = /\[\s*يحتاج\s+(?:إلى\s+)?تحقق\s*\]/g;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** The blanks of one text, in order of appearance. */
export function textBlanks(text: unknown): BlankMarker[] {
  if (typeof text !== "string" || !text) return [];
  const found: Array<{ at: number; marker: BlankMarker }> = [];
  for (const m of text.matchAll(BLANK)) found.push({ at: m.index ?? 0, marker: "blank" });
  for (const m of text.matchAll(NEEDS_CHECK)) found.push({ at: m.index ?? 0, marker: "needs_check" });
  return found.sort((a, b) => a.at - b.at).map((f) => f.marker);
}

/** Every blank of a memo: title, preamble, sections (heading and body), requests, and the Najiz copy. */
export function findMemoBlanks(memo: unknown): MemoBlank[] {
  if (!isObject(memo)) return [];
  const out: MemoBlank[] = [];
  const add = (where: string, text: unknown) => {
    for (const marker of textBlanks(text)) {
      if (out.length >= MAX_LISTED_BLANKS) return;
      out.push({ where, marker });
    }
  };
  add("title", memo.title);
  add("preamble", memo.preamble);
  (Array.isArray(memo.sections) ? memo.sections : []).forEach((s, i) => {
    if (isObject(s)) {
      add(`section:${i + 1}`, s.heading);
      add(`section:${i + 1}`, s.body);
    }
  });
  (Array.isArray(memo.requests) ? memo.requests : []).forEach((r, i) => add(`request:${i + 1}`, r));
  if (isObject(memo.najiz)) add("najiz", memo.najiz.text);
  return out;
}

/**
 * The memo's readiness: court_ready is true only when the app finds no blank
 * AND the workflow did not say false.
 */
export function courtReadiness(memo: unknown, workflowSays?: unknown): { court_ready: boolean; blanks: MemoBlank[] } {
  const blanks = findMemoBlanks(memo);
  return { court_ready: blanks.length === 0 && workflowSays !== false, blanks };
}

/** The Arabic count line: «فراغ واحد» / «فراغان» / «٣ فراغات» / «١١ فراغاً». */
function blanksCountAr(n: number): string {
  if (n === 1) return "فراغ واحد";
  if (n === 2) return "فراغان";
  const digits = n.toLocaleString("ar-SA");
  return n >= 3 && n <= 10 ? `${digits} فراغات` : `${digits} فراغاً`;
}

/**
 * Why an export is refused, in Arabic, or null when it may go ahead. Only an
 * output that carries `court_ready: false` is refused: an output without the
 * field (a run from before T09, or the L14 drafter) is unchanged.
 */
export function memoExportRefusal(output: unknown): string | null {
  if (!isObject(output) || output.court_ready !== false) return null;
  const listed = Array.isArray(output.blanks) ? output.blanks.length : 0;
  const count = listed > 0 ? `فيها ${blanksCountAr(listed)} ` : "فيها مواضع ";
  // l23 (owner س١٤): the fill screen exists now («تعبئة الفراغات» on the memo's page,
  // memoBlankFill.ts), so the message points to it — on the site and in the add-ins.
  return `المذكرة غير جاهزة للتقديم بعد: ${count}بين قوسين ([....] أو [يحتاج تحقق]) مكان معلومة لم تُذكر أو لم يُتحقق منها. أكمِل هذه المواضع من «تعبئة الفراغات» في صفحة المذكرة على منصة نظامي، ثم صدّرها.`;
}
