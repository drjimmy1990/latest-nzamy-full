/**
 * sayeghV2View.ts — the pure half of SayeghV2RunView (batch l23 «sayegh», owner
 * س١٣ / س١٤): the memo's parts, the drafter's notes to the lawyer in Arabic, the
 * blank groups and their Arabic labels. No internal word reaches the screen
 * (owner rule «صفر تسريب تقني»): stage ids, «v2», engine and model names are
 * dropped or put in Arabic.
 *
 * Pure: relative imports only, so `node --test` runs it.
 */
import type { BlankSlot } from "../../../lib/ai/memoBlankFill.ts";
import { runOutputBlocks } from "../../../lib/ai/runOutputBlocks.ts";
import { STAGE_LABEL_AR } from "../../../lib/ai/sayeghV2Platform.ts";

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const ar = (n: number) => n.toLocaleString("ar-SA");

export interface SayeghV2MemoParts {
  title: string;
  preamble: string;
  sections: Array<{ heading: string; body: string }>;
  requests: string[];
  najiz: { text: string; overLimit: boolean } | null;
  /** The memo's own keys, for the plain-text export. */
  raw: Record<string, unknown>;
}

export function sayeghV2Memo(output: unknown): SayeghV2MemoParts {
  const o = isObject(output) ? output : {};
  const sections = (Array.isArray(o.sections) ? o.sections : [])
    .filter(isObject)
    .map((s) => ({ heading: text(s.heading), body: text(s.body) }))
    .filter((s) => s.heading || s.body);
  const requests = (Array.isArray(o.requests) ? o.requests : []).map(text).filter(Boolean);
  const najizText = isObject(o.najiz) ? text(o.najiz.text) : "";
  return {
    title: text(o.title),
    preamble: text(o.preamble),
    sections,
    requests,
    najiz: najizText ? { text: najizText, overLimit: isObject(o.najiz) && o.najiz.over_limit === true } : null,
    raw: { title: o.title, preamble: o.preamble, sections: o.sections, requests: o.requests },
  };
}

const NOTE_STAGES = ["intake", "extraction", "adversary", "refine"] as const;

/** The drafter's report to the lawyer: one block per stage note, then the skipped stages. */
export function lawyerNotesBlocks(notes: unknown): Array<{ heading: string; lines: string[] }> {
  if (!isObject(notes)) return [];
  const out: Array<{ heading: string; lines: string[] }> = [];
  for (const stage of NOTE_STAGES) {
    const v = notes[stage];
    if (v === undefined || v === null) continue;
    const lines = typeof v === "string"
      ? [v.trim()].filter(Boolean)
      : runOutputBlocks(isObject(v) ? v : { items: v }).flatMap((b) => [...b.paragraphs, ...b.items]);
    if (lines.length) out.push({ heading: STAGE_LABEL_AR[stage], lines: lines.slice(0, 60) });
  }
  const skipped = (Array.isArray(notes.skipped) ? notes.skipped : [])
    .filter((s): s is { stage: keyof typeof STAGE_LABEL_AR; reason?: unknown } => isObject(s) && typeof s.stage === "string" && s.stage in STAGE_LABEL_AR)
    .map((s) => `${STAGE_LABEL_AR[s.stage]}: ${s.reason === "deadline" ? "انتهت المهلة قبل إكمالها" : "تعذّر إكمالها"}`);
  if (skipped.length) out.push({ heading: "مراحل لم تكتمل", lines: skipped });
  return out;
}

/** The blanks by group (one box per group), in the order of their first slot. */
export function groupsOf(blanks: readonly BlankSlot[]): Array<{ group: number; slots: BlankSlot[] }> {
  const map = new Map<number, BlankSlot[]>();
  for (const b of blanks) {
    const list = map.get(b.group);
    if (list) list.push(b);
    else map.set(b.group, [b]);
  }
  return [...map.entries()].map(([group, slots]) => ({ group, slots }));
}

function placeAr(where: string): string {
  if (where === "title") return "العنوان";
  if (where === "preamble") return "التمهيد";
  if (where === "najiz") return "نسخة ناجز";
  const m = /^(section|request):(\d+)$/.exec(where);
  if (m) return `${m[1] === "section" ? "القسم" : "الطلب"} ${ar(Number(m[2]))}`;
  return "المذكرة";
}

/** «القسم ٢» — or «القسم ١ ونسخة ناجز» when one value fills two places. */
export function blankPlaceAr(slots: readonly BlankSlot[]): string {
  const places = [...new Set(slots.map((s) => placeAr(s.where)))];
  return places.join(" و");
}

/** «لم يبقَ فراغ.» / «بقي فراغ واحد.» / «بقي فراغان.» / «بقي ٣ فراغات.» / «بقي ١١ فراغاً.» */
export function blanksLeftAr(n: number): string {
  if (n <= 0) return "لم يبقَ فراغ.";
  if (n === 1) return "بقي فراغ واحد.";
  if (n === 2) return "بقي فراغان.";
  return n <= 10 ? `بقي ${ar(n)} فراغات.` : `بقي ${ar(n)} فراغاً.`;
}
