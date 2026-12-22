/**
 * memoReviewView.ts — what the screens of «مراجعة المذكرة فقرة فقرة» show and send. Pure; his decisions on the
 * notes are memoReviewState.ts's.
 */
import type { DocBlock } from "../../../lib/docx/ooxml.ts";
import { JUDICIAL_NONE_AR, NOT_VERIFIED_AR } from "../../../lib/ai/sectionDocument.ts";
import { EDIT_LIMITS, locate, MEMO_REVIEW_COPY, MEMO_REVIEW_OPEN, memoProblem, paragraphsOf, type EditWay, type MemoFinding } from "../../../lib/ai/memoReview.ts";
import { BRIEF_CLIENT_ROLES, type BriefClientRoleId } from "../../../lib/services/briefReviewOrder.ts";
import type { MemoLine } from "./memoReviewState.ts";

/** Whom the page and the link to it are for; the run path refuses anyone else by its own rule. */
export function memoReviewShown(v: { usable: boolean | null; userType: string | null | undefined; staffRole: string | null | undefined; adminShowAll: boolean }): boolean {
  if (v.usable !== true) return false;
  return v.userType === "admin" ? v.adminShowAll && v.staffRole === "super_admin" : MEMO_REVIEW_OPEN;
}

// ── the case and its memo ───────────────────────────────────────────────────

export interface CaseForm { role: BriefClientRoleId | ""; roleOther: string; court: string; caseType: string; notes: string }
export const BLANK_CASE: CaseForm = { role: "", roleOther: "", court: "", caseType: "", notes: "" };
const capacityOf = (f: CaseForm) => (f.role === "other" ? f.roleOther.trim() : BRIEF_CLIENT_ROLES.find((r) => r.id === f.role)?.label ?? "");
export const blockedCase = (f: CaseForm): string | null => (capacityOf(f) ? null : f.role === "other" ? "اكتب صفة موكّلك" : "اختر صفة موكّلك");
export const caseFields = (f: CaseForm) => ({ client_capacity: capacityOf(f), court: f.court.trim(), case_type: f.caseType.trim(), notes: f.notes.trim() });

/** Why the memo cannot be reviewed as it is, as the server would say it. */
export function textProblem(text: string): string | null {
  const wrong = memoProblem(paragraphsOf(text));
  return wrong && MEMO_REVIEW_COPY[wrong];
}

/** What the workflow writes where the file could not be read (n8n/ai/briefCheckStages.mjs). */
const UNREAD = "[تعذرت القراءة]";
export const unreadIn = (text: string): number => text.split(UNREAD).length - 1;
/** Those, and the blanks that a suggested wording leaves for him to fill. */
export const unfinishedIn = (text: string): number => unreadIn(text) + (text.match(/\[\s*(?:\.{2,}|…+)\s*\]/gu)?.length ?? 0);

// ── a note on its paragraph ─────────────────────────────────────────────────

interface Source { sid: string; kind: string; title: string; url: string }

/** What a note stands on, and what must be said when that is not enough. */
const NO_BASIS = "لا سند في المكتبة لهذه النقطة، فلا يُقال إنها خطأ جازمًا. تُراجع يدويًا";
export function basisOf<T extends Source>(note: Pick<MemoFinding, "basis">, cites: readonly T[], none = NO_BASIS): { sources: T[]; says: string | null } {
  const sources = cites.filter((c) => note.basis.includes(c.sid));
  if (sources.length === 0) return { sources, says: `${NOT_VERIFIED_AR} — ${none}` };
  return { sources, says: sources.some((c) => c.kind === "principle") ? null : JUDICIAL_NONE_AR };
}
export function basisText(note: Pick<MemoFinding, "basis">, cites: readonly Source[], none?: string): string {
  const { sources, says } = basisOf(note, cites, none);
  return [sources.map((s) => s.title).join("، "), says].filter(Boolean).join(". ");
}

/** The paragraph cut at the words its open notes are on; of two that overlap the first is marked. */
export function segmentsOf(text: string, quotes: readonly string[]): Array<{ text: string; mark: boolean }> {
  const places = quotes.flatMap((q) => {
    const place = q ? locate(text, q) : "none";
    return typeof place === "object" ? [place] : [];
  }).sort((a, b) => a.start - b.start);
  const out: Array<{ text: string; mark: boolean }> = [];
  let at = 0;
  for (const { start, end } of places) {
    if (start < at) continue;
    if (start > at) out.push({ text: text.slice(at, start), mark: false });
    out.push({ text: text.slice(start, end), mark: true });
    at = end;
  }
  if (at < text.length || out.length === 0) out.push({ text: text.slice(at), mark: false });
  return out;
}

// ── what is sent and handed over ────────────────────────────────────────────

/** One paragraph for rewriting, between its neighbours as they read now. */
export function editInput(lines: readonly MemoLine[], id: string, ask: { way?: EditWay; request?: string }): Record<string, unknown> {
  const full = lines.filter((l) => l.text || l.id === id);
  const n = full.findIndex((l) => l.id === id);
  const request = ask.request?.trim();
  return {
    stage: "edit", paragraph: full[n]?.text ?? "", before: (full[n - 1]?.text ?? "").slice(-EDIT_LIMITS.beside), after: (full[n + 1]?.text ?? "").slice(0, EDIT_LIMITS.beside),
    ...(ask.way ? { way: ask.way } : {}), ...(request ? { request } : {}),
  };
}

const HEAD_MAX = 80;
/** The memo for the letterhead, line by line; a short first line that is no sentence is its heading. */
export function memoBlocks(lines: readonly MemoLine[]): DocBlock[] {
  return lines.flatMap((l) => l.text.split(/\n+/u)).filter((t) => t.trim()).map((text, n) => ({ kind: n === 0 && text.length <= HEAD_MAX && !/[.،؛:]$/u.test(text) ? "title" : "para", text }));
}
