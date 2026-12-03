/**
 * memoBlankFill.ts — owner س١٤ (1 Dec 2026, batch l23 «sayegh»): «شاشة تعبئة
 * الفراغات [....] داخل المنصة» for a Sayegh v2 memo.
 *
 * The drafter writes «[....]» where the lawyer gave no fact and «[يحتاج تحقق]»
 * where a fact could not be confirmed (memoBlanks.ts). This module:
 *   - lists every blank of a memo, in ONE fixed order (title, preamble, each
 *     section's heading then body, each request, the Najiz copy) — the order
 *     findMemoBlanks uses — each with the sentence around it, so the lawyer
 *     knows what is asked;
 *   - groups the blanks that sit in the same sentence at the same place (the
 *     Najiz copy repeats the memo), so one value fills them all;
 *   - checks the lawyer's values (never a bracket: a value must not fake a
 *     blank or a citation marker such as [S1]);
 *   - fills a copy of the memo; the original stays as the drafter wrote it.
 *
 * The filled copy is court-ready when no blank is left (the workflow's own
 * court_ready is blank-only too — n8n/ai/legalDrafterV2.mjs), so an export is
 * allowed exactly then (memoBlanks.memoExportRefusal on the merged output).
 *
 * Pure: relative imports only, so `node --test` runs it and a page may import it.
 */
import { courtReadiness, type BlankMarker, type MemoBlank } from "./memoBlanks.ts";

/** Both markers, in one pattern (the same two as memoBlanks.ts / the workflow). */
const TOKEN_SOURCE = String.raw`\[\s*(?:\.{2,}|…)[\s.…]*\]|\[\s*يحتاج\s+(?:إلى\s+)?تحقق\s*\]`;
const tokenRe = () => new RegExp(TOKEN_SOURCE, "g");
const isNeedsCheck = (token: string) => token.includes("يحتاج");

/** A memo with more blanks than this cannot be filled here (the drafter should run again with more facts). */
export const MAX_FILL_BLANKS = 200;
/** The longest value one blank takes. */
export const FILL_VALUE_MAX = 400;
/** The sentence shown around a blank: at most this many characters on each side. */
const CONTEXT_SIDE_MAX = 160;
/** A sentence shorter than this (blanks removed) is not grouped: too little to be sure it is the same place. */
const GROUP_MIN_CHARS = 12;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** One text field of the memo, in the fixed order. */
interface Field {
  where: string;
  text: string;
  /** Writes a new text into a memo copy. */
  put: (memo: Record<string, unknown>, text: string) => void;
}

function fieldsOf(memo: Record<string, unknown>): Field[] {
  const out: Field[] = [];
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  const title = str(memo.title);
  if (title !== null) out.push({ where: "title", text: title, put: (m, t) => { m.title = t; } });
  const preamble = str(memo.preamble);
  if (preamble !== null) out.push({ where: "preamble", text: preamble, put: (m, t) => { m.preamble = t; } });
  (Array.isArray(memo.sections) ? memo.sections : []).forEach((s, i) => {
    if (!isObject(s)) return;
    const where = `section:${i + 1}`;
    const heading = str(s.heading);
    if (heading !== null) out.push({ where, text: heading, put: (m, t) => { ((m.sections as Record<string, unknown>[])[i]).heading = t; } });
    const body = str(s.body);
    if (body !== null) out.push({ where, text: body, put: (m, t) => { ((m.sections as Record<string, unknown>[])[i]).body = t; } });
  });
  (Array.isArray(memo.requests) ? memo.requests : []).forEach((r, i) => {
    if (typeof r === "string") out.push({ where: `request:${i + 1}`, text: r, put: (m, t) => { (m.requests as unknown[])[i] = t; } });
  });
  if (isObject(memo.najiz) && typeof memo.najiz.text === "string") {
    out.push({ where: "najiz", text: memo.najiz.text, put: (m, t) => { (m.najiz as Record<string, unknown>).text = t; } });
  }
  return out;
}

export interface BlankSlot {
  /** 0-based, across the whole memo, in the fixed order. */
  index: number;
  where: string;
  marker: BlankMarker;
  /** The sentence before the blank (other blanks in it stay as written). */
  before: string;
  /** The sentence after the blank. */
  after: string;
  /** The index of the first slot of its group: one value fills every slot of a group. */
  group: number;
}

const BOUNDARY = /[.!؟?؛\n]/;

/** The sentence around [start, end): blanks are masked so their dots are not sentence ends. */
function sentenceAround(text: string, start: number, end: number): { before: string; after: string } {
  const masked = text.replace(tokenRe(), (t) => "_".repeat(t.length));
  let from = start;
  while (from > 0 && !BOUNDARY.test(masked[from - 1])) from--;
  let to = end;
  while (to < masked.length && !BOUNDARY.test(masked[to])) to++;
  if (to < masked.length) to++; // keep the sentence's own full stop
  let before = text.slice(from, start).replace(/^\s+/, "");
  let after = text.slice(end, to).replace(/\s+$/, "");
  if (before.length > CONTEXT_SIDE_MAX) before = "…" + before.slice(before.length - CONTEXT_SIDE_MAX);
  if (after.length > CONTEXT_SIDE_MAX) after = after.slice(0, CONTEXT_SIDE_MAX) + "…";
  return { before, after };
}

const squash = (s: string) => s.replace(tokenRe(), "[....]").replace(/\s+/g, " ").trim();

/**
 * Every blank of the memo with its sentence and group. `tooMany` when the memo
 * has more than MAX_FILL_BLANKS (none listed then).
 */
export function listMemoBlanks(memo: unknown): { slots: BlankSlot[]; total: number; tooMany: boolean } {
  if (!isObject(memo)) return { slots: [], total: 0, tooMany: false };
  const slots: BlankSlot[] = [];
  const groups = new Map<string, number>();
  let total = 0;
  for (const f of fieldsOf(memo)) {
    for (const m of f.text.matchAll(tokenRe())) {
      total++;
      if (total > MAX_FILL_BLANKS) continue;
      const start = m.index ?? 0;
      const { before, after } = sentenceAround(f.text, start, start + m[0].length);
      const marker: BlankMarker = isNeedsCheck(m[0]) ? "needs_check" : "blank";
      const plain = (before + after).replace(tokenRe(), "").replace(/[\s…]/g, "");
      const index = slots.length;
      let group = index;
      if (plain.length >= GROUP_MIN_CHARS) {
        const key = `${marker}\u0000${squash(before)}\u0000${squash(after)}`;
        const first = groups.get(key);
        if (first === undefined) groups.set(key, index);
        else group = first;
      }
      slots.push({ index, where: f.where, marker, before, after, group });
    }
  }
  if (total > MAX_FILL_BLANKS) return { slots: [], total, tooMany: true };
  return { slots, total, tooMany: false };
}

export const FILL_COPY = {
  count: "عدد القيم لا يطابق عدد الفراغات — حدّث الصفحة ثم أعد المحاولة",
  bracket: "القيمة لا تحتوي أقواساً مربعة [ ]",
  long: `القيمة أطول من ${FILL_VALUE_MAX.toLocaleString("ar-SA")} حرف`,
  control: "القيمة تحتوي رموزاً غير مقبولة",
  tooMany: `فراغات هذه المذكرة أكثر من ${MAX_FILL_BLANKS.toLocaleString("ar-SA")}، فلا تُعبّأ هنا — أعد تشغيل الصائغ بوقائع أكمل`,
} as const;

export type FillCheck =
  | { ok: true; values: Array<string | null> }
  | { ok: false; error: string; index: number | null };

/**
 * The lawyer's values, checked and normalised: one per blank, a string or
 * null (left blank). Spaces are squashed; an empty value is null. Refused:
 * the wrong count, a non-string, a bracket of any kind, a control character,
 * a value over FILL_VALUE_MAX.
 */
export function checkFillValues(raw: unknown, total: number): FillCheck {
  if (!Array.isArray(raw) || raw.length !== total) return { ok: false, error: FILL_COPY.count, index: null };
  const values: Array<string | null> = [];
  for (let i = 0; i < raw.length; i++) {
    const v = raw[i];
    if (v === null || v === undefined) {
      values.push(null);
      continue;
    }
    if (typeof v !== "string") return { ok: false, error: FILL_COPY.count, index: i };
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f‪-‮⁦-⁩]/.test(v)) return { ok: false, error: FILL_COPY.control, index: i };
    if (/[[\]［］⟦⟧〚〛]/.test(v)) return { ok: false, error: FILL_COPY.bracket, index: i };
    const clean = v.replace(/\s+/g, " ").trim();
    if (clean.length > FILL_VALUE_MAX) return { ok: false, error: FILL_COPY.long, index: i };
    values.push(clean === "" ? null : clean);
  }
  return { ok: true, values };
}

/** The memo keys the filled copy carries (the rest of the output is not the memo). */
const MEMO_KEYS = ["title", "preamble", "sections", "requests", "najiz"] as const;

export interface FilledMemo {
  /** A copy of the memo's own keys, the values written in. */
  filled: Record<string, unknown>;
  total: number;
  left: number;
  court_ready: boolean;
  blanks: MemoBlank[];
}

/**
 * Writes the values into a COPY of the memo, blank by blank in the fixed
 * order; a null value leaves its blank as it was. The memo passed in is never
 * changed. court_ready = no blank left in the copy.
 */
export function fillMemoBlanks(memo: unknown, values: ReadonlyArray<string | null>): FilledMemo {
  const src = isObject(memo) ? memo : {};
  const copy: Record<string, unknown> = {};
  for (const k of MEMO_KEYS) {
    if (src[k] !== undefined) copy[k] = JSON.parse(JSON.stringify(src[k]));
  }
  let k = 0;
  let total = 0;
  for (const f of fieldsOf(copy)) {
    const next = f.text.replace(tokenRe(), (token) => {
      total++;
      const v = values[k++];
      return typeof v === "string" && v !== "" ? v : token;
    });
    if (next !== f.text) f.put(copy, next);
  }
  if (isObject(copy.najiz) && typeof copy.najiz.text === "string") copy.najiz.chars = copy.najiz.text.length;
  // every blank still in the copy (findMemoBlanks lists at most 100, so it is counted here)
  const left = fieldsOf(copy).reduce((n, f) => n + [...f.text.matchAll(tokenRe())].length, 0);
  const { court_ready, blanks } = courtReadiness(copy);
  return { filled: copy, total, left, court_ready: court_ready && left === 0, blanks };
}

/**
 * The run's output as an export reads it: the stored output with the filled
 * memo over it, and court_ready / blanks of the FILLED copy. No fill (null) →
 * the output unchanged.
 */
export function outputWithFill(output: unknown, fill: { filled?: unknown } | null | undefined): unknown {
  if (!isObject(output) || !fill || !isObject(fill.filled)) return output;
  const merged: Record<string, unknown> = { ...output };
  for (const k of MEMO_KEYS) {
    if (fill.filled[k] !== undefined) merged[k] = fill.filled[k];
  }
  const { court_ready, blanks } = courtReadiness(merged);
  merged.court_ready = court_ready;
  merged.blanks = blanks;
  return merged;
}

/** The memo as plain text for an export (citation markers are the caller's to strip). */
export function memoPlainText(memo: unknown): string {
  if (!isObject(memo)) return "";
  const lines: string[] = [];
  if (typeof memo.title === "string" && memo.title.trim()) lines.push(memo.title.trim(), "");
  if (typeof memo.preamble === "string" && memo.preamble.trim()) lines.push(memo.preamble.trim(), "");
  for (const s of Array.isArray(memo.sections) ? memo.sections : []) {
    if (!isObject(s)) continue;
    if (typeof s.heading === "string" && s.heading.trim()) lines.push(s.heading.trim());
    if (typeof s.body === "string" && s.body.trim()) lines.push(s.body.trim());
    lines.push("");
  }
  const requests = (Array.isArray(memo.requests) ? memo.requests : []).filter((r): r is string => typeof r === "string" && r.trim() !== "");
  if (requests.length) {
    lines.push("الطلبات");
    requests.forEach((r, i) => lines.push(`${(i + 1).toLocaleString("ar-SA")}. ${r.trim()}`));
  }
  return lines.join("\n").trim();
}
