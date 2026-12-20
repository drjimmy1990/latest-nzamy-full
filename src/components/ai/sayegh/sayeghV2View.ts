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
import { documentParagraphs } from "../../../lib/docx/exportPolicy.ts";
import type { DocBlock } from "../../../lib/docx/ooxml.ts";
import { runOutputBlocks } from "../../../lib/ai/runOutputBlocks.ts";
import { DRAFT_FACTS_MIN } from "../../../lib/ai/tools.ts";
import {
  SAYEGH_V2_LAWYER_PATH_BUILT, STAGE_LABEL_AR, V2_DONE_STAGES, stageDoneLineAr, type V2DoneStage,
} from "../../../lib/ai/sayeghV2Platform.ts";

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

/**
 * l28 Track L: the memo for the letterhead export — what memoPlainText exports
 * (title, preamble, each section's heading and paragraphs, the requests), as
 * blocks. The Najiz copy stays off the paper. The export's last wall
 * (exportableBlocks) strips any source marker.
 */
export function sayeghV2MemoBlocks(memo: SayeghV2MemoParts): DocBlock[] {
  const blocks: DocBlock[] = [];
  if (memo.title) blocks.push({ kind: "title", text: memo.title });
  blocks.push(...documentParagraphs(memo.preamble));
  for (const s of memo.sections) {
    if (s.heading) blocks.push({ kind: "heading", text: s.heading });
    blocks.push(...documentParagraphs(s.body));
  }
  if (memo.requests.length > 0) blocks.push({ kind: "heading", text: "الطلبات" }, { kind: "list", ordered: true, items: memo.requests });
  return blocks;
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

// ── l26: the studio in /ai/draft (SayeghV2Studio) ───────────────────────────

/** What the wizard holds for one v2 run. `files`: the readable attachments sent with it. */
export interface StudioWizard {
  kind: string;
  clientRole: string;
  facts: string;
  notes: string;
  files: number;
  legalBranch: string;
  plaintiffName: string;
  defendantName: string;
  judgment: { court: string; number: string; date: string; text: string; reasons: string };
}

/**
 * The run's input: the wizard's kind, role, facts and notes, and the branch, the
 * parties and the judgment he typed (an empty one is left out: the workflow takes it
 * from the files); `intake: true` when files are attached, so the attachment digest
 * stage reads them first. The server
 * checks everything again (tools.ts sayeghV2Input: phase «draft», the stages).
 */
export function sayeghV2StudioInput(w: StudioWizard): Record<string, unknown> {
  const notes = w.notes.trim();
  const branch = w.legalBranch.trim();
  const plaintiff = w.plaintiffName.trim();
  const defendant = w.defendantName.trim();
  const judgment = Object.fromEntries(Object.entries(w.judgment).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
  return {
    kind: w.kind,
    client_role: w.clientRole,
    facts: w.facts.trim(),
    // «أخرى» names no branch: the model infers it.
    ...(branch && branch !== "أخرى" ? { branch } : {}),
    ...(plaintiff ? { plaintiff_name: plaintiff } : {}),
    ...(defendant ? { defendant_name: defendant } : {}),
    ...(Object.keys(judgment).length ? { judgment } : {}),
    ...(notes ? { notes } : {}),
    ...(w.files > 0 ? { intake: true } : {}),
  };
}

/**
 * l27 P0 (owner item ٢): what still keeps «ابدأ الصياغة المتكاملة» shut. An attached
 * case file stands for the facts — the digest stage writes them and the platform
 * reads them before the library search (tools.ts sayeghV2Input, runCore seedFromFiles).
 */
export function sayeghV2StudioBlock(w: Pick<StudioWizard, "clientRole" | "facts" | "files">): "facts" | "role" | null {
  if (w.clientRole !== "plaintiff" && w.clientRole !== "defendant") return "role";
  if (w.files === 0 && w.facts.trim().length < DRAFT_FACTS_MIN) return "facts";
  return null;
}

export type StudioStageState = "done" | "skipped" | "running" | "waiting";

/**
 * The stages on the waiting screen, from the run's own lines (callback stageDoneLineAr:
 * «اكتملت مرحلة: …» / «تُجووزت مرحلة: …»). Monotonic: every stage before the furthest
 * one reported counts as done, so a line that fell out of the 60 kept still counts.
 * While the run works, the stage after it is the running one.
 */
export function sayeghV2StudioStages(
  events: ReadonlyArray<{ label: string }>,
  withIntake: boolean,
  working: boolean,
): Array<{ stage: V2DoneStage; label: string; state: StudioStageState }> {
  const order = V2_DONE_STAGES.filter((s) => withIntake || s !== "intake");
  let reached = -1;
  const skipped = new Set<V2DoneStage>();
  for (const e of events) {
    order.forEach((stage, i) => {
      if (e.label === stageDoneLineAr({ stage, skipped: false, output: null })) reached = Math.max(reached, i);
      else if (e.label === stageDoneLineAr({ stage, skipped: true, output: null })) {
        reached = Math.max(reached, i);
        skipped.add(stage);
      }
    });
  }
  return order.map((stage, i) => ({
    stage,
    label: STAGE_LABEL_AR[stage],
    state: skipped.has(stage) ? "skipped" : i <= reached ? "done" : working && i === reached + 1 ? "running" : "waiting",
  }));
}

/**
 * Who sees the studio: the tool-status answer (useToolUsable — the run path's own
 * rule) and, for an admin, the super_admin in the admin display. useToolUsable says
 * yes to every admin in that display without asking; while the tool is not «live»
 * the server runs it for the super_admin alone (runCore sayeghV2StaffRefusedWith),
 * so another staff role is not shown a button it would be refused. An admin
 * previewing a role's limits sees what that role sees (hidden). A customer waits for
 * the priced lawyer path (SAYEGH_V2_LAWYER_PATH_BUILT): the studio shows no price and
 * sends no expectedPrice, so the owner's «live» switch alone must not open it.
 */
export function sayeghV2StudioShown(v: {
  usable: boolean | null;
  userType: string | null | undefined;
  staffRole: string | null | undefined;
  adminShowAll: boolean;
}): boolean {
  if (v.usable !== true) return false;
  if (v.userType !== "admin") return SAYEGH_V2_LAWYER_PATH_BUILT && v.usable === true;
  return v.adminShowAll && v.staffRole === "super_admin";
}
