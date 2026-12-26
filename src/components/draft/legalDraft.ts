/**
 * L14 الصائغ القانوني (plan §5 wave 5): what the wizard sends to the two runs
 * and how it reads them back. The run validates both ends again (tools.ts
 * legalDrafterInput / legalDrafterOutput); these only shape them.
 *
 *   analysis («issues») — the wizard's facts or files → facts, issues,
 *                         proposed defences, requests, what is missing;
 *   draft               — what the lawyer kept and edited → the pleading.
 *
 * Pure: `node --test` runs it.
 */
import type { CitationVerdict } from "@/components/ai/CitationCheckList";
import { citedSourceIds, stripCitationMarkers } from "../../lib/ai/citationMarkers.ts";
import { documentParagraphs } from "../../lib/docx/exportPolicy.ts";
import type { DocBlock } from "../../lib/docx/ooxml.ts";

export const FACTS_MIN = 30;

export interface DraftIssue { title: string; detail: string }
export interface DraftDefense { title: string; basis: string; issue: number | null; kept: boolean }

export interface DraftAnalysis {
  facts_summary: string;
  issues: DraftIssue[];
  defenses: DraftDefense[];
  requests: string[];
  missing: string[];
}

export interface Pleading {
  title: string;
  sections: Array<{ heading: string; body: string }>;
  requests: string[];
  citation_check: CitationVerdict[];
}

/** What the wizard collected (useDraftState), as the analysis needs it. */
export interface WizardFacts {
  kind: string;
  clientRole: string;
  legalBranch: string;
  caseText: string;
  notes: string;
  plaintiffName: string;
  defendantName: string;
  judgment: { court: string; number: string; date: string; text: string; reasons: string };
  readableFiles: number;
}

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim().length > 0) : [];

const text = (v: unknown): string => (typeof v === "string" ? v : "");

const stripMarkers = stripCitationMarkers;

/** The analysis run's input. Typed facts too short count as "in the files" when there are files to read. */
export function analysisInput(w: WizardFacts): Record<string, unknown> {
  const facts = w.caseText.trim();
  const inFiles = facts.length < FACTS_MIN && w.readableFiles > 0;
  return {
    phase: "issues",
    kind: w.kind,
    client_role: w.clientRole,
    // «أخرى» with nothing typed names no branch: the model infers it.
    branch: w.legalBranch.trim() && w.legalBranch.trim() !== "أخرى" ? w.legalBranch.trim() : null,
    facts: inFiles ? "" : facts,
    facts_in_files: inFiles,
    plaintiff_name: w.plaintiffName,
    defendant_name: w.defendantName,
    notes: w.notes,
    judgment: w.judgment,
  };
}

/** Typed facts or readable files: what the analysis needs before it can start. */
export function canAnalyse(w: Pick<WizardFacts, "caseText" | "readableFiles">): boolean {
  return w.caseText.trim().length >= FACTS_MIN || w.readableFiles > 0;
}

export function asDraftAnalysis(output: Record<string, unknown> | null): DraftAnalysis | null {
  if (!output || output.phase !== "issues" || !Array.isArray(output.issues) || !Array.isArray(output.defenses)) return null;
  return {
    facts_summary: text(output.facts_summary),
    issues: output.issues.map((r) => ({ title: text((r as DraftIssue)?.title), detail: text((r as DraftIssue)?.detail) })),
    defenses: output.defenses.map((r) => {
      const d = r as { title?: unknown; basis?: unknown; issue?: unknown };
      return { title: text(d?.title), basis: text(d?.basis), issue: typeof d?.issue === "number" ? d.issue : null, kept: true };
    }),
    requests: strings(output.requests),
    missing: strings(output.missing),
  };
}

/** What the run accepts of a defence's basis (tools.ts legalDrafterInput). */
const BASIS_MAX = 3000;

/**
 * A defence's basis without its markers, and with the law each stood for: «المادة 419 … [S3]» names no law once the
 * marker is gone, so the draft neither found the article nor could name it (26 Dec 2026).
 */
function basisWithLaws(basis: string, sources: readonly DraftSource[]): string {
  const plain = stripMarkers(basis).trim();
  const ids = citedSourceIds(basis);
  const titles = sources.filter((s) => s.kind === "article" && ids.includes(s.sid)).map((s) => s.title);
  const missing = [...new Set(titles)].filter((title) => !plain.includes(title.split(" — ")[0]));
  const named = missing.length > 0 ? `${plain} (السند: ${missing.join("؛ ")})` : plain;
  return named.length <= BASIS_MAX ? named : plain;
}

/** A library text of the analysis, as its citations list it. */
export interface DraftSource { sid: string; kind: string; title: string }

/** The articles the analysis was sent back for and no longer names (stagedCorrection.ts); its other references are the draft's to check. */
export const struckRefs = (output: Record<string, unknown> | null): CitationVerdict[] =>
  (Array.isArray(output?.citation_check) ? (output.citation_check as CitationVerdict[]) : []).filter((c) => c?.origin === "removed");

/**
 * The draft run's input: the analysis as the lawyer left it. Only the kept
 * defences; blank rows dropped. The [S…] markers are taken out of the bases:
 * the draft searches the library again and numbers its own sources, so an old
 * S2 would point at the wrong text. `sources`: what the markers stood for.
 */
export function draftInput(analysisSent: Record<string, unknown>, edited: DraftAnalysis, sources: readonly DraftSource[] = []): Record<string, unknown> {
  const { facts_in_files: _f, search_text: _s, ...base } = analysisSent;
  void _f; void _s;
  return {
    ...base,
    phase: "draft",
    facts: edited.facts_summary.trim(),
    issues: edited.issues
      .map((i) => ({ title: i.title.trim(), detail: i.detail.trim() }))
      .filter((i) => i.title),
    defenses: edited.defenses
      .filter((d) => d.kept)
      .map((d) => ({ title: d.title.trim(), basis: basisWithLaws(d.basis, sources) }))
      .filter((d) => d.title),
    requests: edited.requests.map((r) => r.trim()).filter(Boolean),
  };
}

/** Why «اكتب المذكرة» is not ready yet, or null when it is. */
export function draftBlocker(edited: DraftAnalysis): string | null {
  if (edited.facts_summary.trim().length < FACTS_MIN) return `الوقائع ${FACTS_MIN} حرفاً على الأقل`;
  if (!edited.issues.some((i) => i.title.trim())) return "أبقِ مسألة واحدة على الأقل";
  if (!edited.defenses.some((d) => d.kept && d.title.trim())) return "اعتمد دفعاً واحداً على الأقل";
  return null;
}

export function asPleading(output: Record<string, unknown> | null): Pleading | null {
  if (!output || output.phase !== "draft" || typeof output.title !== "string" || !Array.isArray(output.sections)) return null;
  const sections = output.sections.filter(
    (s): s is { heading: string; body: string } =>
      !!s && typeof (s as { heading?: unknown }).heading === "string" && typeof (s as { body?: unknown }).body === "string",
  );
  if (sections.length === 0) return null;
  return {
    title: output.title,
    sections,
    requests: strings(output.requests),
    citation_check: Array.isArray(output.citation_check) ? (output.citation_check as CitationVerdict[]) : [],
  };
}

/** One section rewritten by «عدّل هذا القسم» (owner ٤١٠). */
export interface EditedSection {
  index: number;
  heading: string;
  body: string;
  citation_check: CitationVerdict[];
  /** It cites no text of the library and names no article of it, though the section did before (runCore.ts). */
  uncited?: boolean;
}

/**
 * The section-edit run's input (tools.ts sectionEditInput): the section's
 * index and his instruction are what count. The frame and the section text
 * sent with them are ignored: the server rebuilds them, with the section
 * as it now reads, from the stored runs (tools.ts sectionFromDraft).
 */
export function sectionEditInput(
  draftSent: Record<string, unknown>,
  pleading: Pick<Pleading, "title" | "sections">,
  index: number,
  instruction: string,
): Record<string, unknown> {
  const { search_text: _s, phase: _p, ...base } = draftSent;
  void _s; void _p;
  const section = pleading.sections[index];
  return {
    ...base,
    phase: "section",
    section_index: index,
    instruction: instruction.trim(),
    section: { heading: section?.heading ?? "", body: section?.body ?? "" },
    title: pleading.title,
    outline: pleading.sections.map((s) => s.heading),
  };
}

/** A section-edit run's output, or null when it is not one. */
export function asEditedSection(output: Record<string, unknown> | null): EditedSection | null {
  if (!output || output.phase !== "section" || typeof output.heading !== "string" || typeof output.body !== "string") return null;
  const index = output.section_index;
  if (!Number.isInteger(index) || (index as number) < 0) return null;
  return {
    index: index as number,
    uncited: output.ungrounded === true,
    heading: output.heading,
    body: output.body,
    citation_check: Array.isArray(output.citation_check) ? (output.citation_check as CitationVerdict[]) : [],
  };
}

/**
 * The pleading with its edited sections in place: what is shown, copied and
 * exported. The draft's citation check is kept, and each edit's own is added.
 */
export function withEditedSections(p: Pleading, edits: Readonly<Record<number, EditedSection>>): Pleading {
  const sections = p.sections.map((s, i) => (edits[i] ? { heading: edits[i].heading, body: edits[i].body } : s));
  const extra = Object.values(edits).flatMap((e) => e.citation_check);
  return { ...p, sections, citation_check: [...p.citation_check, ...extra] };
}

/** The pleading as one plain text, without the source markers: what is copied and exported. */
export function pleadingText(p: Pleading): string {
  const parts = [p.title];
  for (const s of p.sections) parts.push(`${s.heading}\n${stripMarkers(s.body)}`);
  if (p.requests.length > 0) parts.push(`الطلبات\n${p.requests.map((r, n) => `${n + 1}. ${r}`).join("\n")}`);
  return parts.join("\n\n");
}

/** The pleading for the letterhead export (q345): no source markers anywhere. */
export function pleadingBlocks(p: Pleading): DocBlock[] {
  const blocks: DocBlock[] = [{ kind: "title", text: stripMarkers(p.title).trim() }];
  for (const s of p.sections) {
    blocks.push({ kind: "heading", text: stripMarkers(s.heading).trim() }, ...documentParagraphs(s.body));
  }
  if (p.requests.length > 0) {
    blocks.push({ kind: "heading", text: "الطلبات" }, { kind: "list", ordered: true, items: p.requests.map((r) => stripMarkers(r).trim()) });
  }
  return blocks;
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The pleading as a Word document: HTML that Word opens as a .doc, right to
 * left, one heading per section. No letterhead: pleadingBlocks is the
 * letterhead's export (q345). This stays for those who have no letterhead.
 */
export function pleadingWordHtml(p: Pleading): string {
  const para = (t: string) => esc(t).split(/\n+/).map((l) => `<p>${l}</p>`).join("");
  const body = [
    `<h1>${esc(p.title)}</h1>`,
    ...p.sections.map((s) => `<h2>${esc(s.heading)}</h2>${para(stripMarkers(s.body))}`),
    p.requests.length > 0 ? `<h2>الطلبات</h2><ol>${p.requests.map((r) => `<li>${esc(r)}</li>`).join("")}</ol>` : "",
  ].join("");
  return (
    `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" lang="ar" dir="rtl">` +
    `<head><meta charset="utf-8"><title>${esc(p.title)}</title>` +
    `<style>body{direction:rtl;font-family:'Traditional Arabic','Arial';font-size:14pt;line-height:1.8}h1{text-align:center;font-size:18pt}h2{font-size:15pt;margin-top:14pt}</style>` +
    `</head><body>${body}</body></html>`
  );
}
