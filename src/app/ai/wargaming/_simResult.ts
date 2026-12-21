/**
 * The L9 result as the screen reads it. The server has already kept only the
 * points for the targets asked (tools.ts wargamingOutput) and replaced the
 * model's cited list with the library's verdict (citation_check). There is
 * no probability anywhere (owner ١٩٣).
 *
 * Pure: `node --test` runs it.
 */
import { documentParagraphs } from "../../../lib/docx/exportPolicy.ts";
import { stripCitationMarkers } from "../../../lib/ai/citationMarkers.ts";
import type { DocBlock } from "../../../lib/docx/ooxml.ts";

export type SimSource = "opponent" | "court" | "critique" | "plea";

export interface SimResultPoint {
  source: SimSource;
  /** null: the simulation gave no severity (owner ١٧٤ — never a made-up «خطر متوسط»). */
  severity: "high" | "medium" | "low" | null;
  title: string;
  detail: string;
  counter: string;
}

export interface SimResult {
  summary: string;
  points: SimResultPoint[];
  plea_script: string;
  citation_check: unknown[];
}

export const SOURCE_LABEL: Record<SimSource, string> = {
  opponent: "محاكاة الخصم",
  court: "ما ستفحصه المحكمة",
  critique: "نقض المذكرة",
  plea: "تدريب المرافعة",
};
export const SEVERITY_LABEL = { high: "خطر عالٍ", medium: "خطر متوسط", low: "تحسين" } as const;
/** Owner ١٧٤: the words for a point the simulation did not rate. */
export const UNRATED_SEVERITY_LABEL = "بلا تصنيف";
export const severityLabel = (s: SimResultPoint["severity"]): string => (s ? SEVERITY_LABEL[s] : UNRATED_SEVERITY_LABEL);
const ORDER: SimSource[] = ["opponent", "court", "critique", "plea"];
const RANK = { high: 0, medium: 1, low: 2 } as const;

export function asSimResult(output: Record<string, unknown> | null): SimResult | null {
  if (!output || typeof output.summary !== "string" || !Array.isArray(output.points)) return null;
  return {
    summary: output.summary,
    // SIM-2: a title is a heading, so a source marker in it is dropped; the chips are in the text under it.
    points: (output.points as SimResultPoint[]).map((p) => ({ ...p, title: stripCitationMarkers(String(p.title ?? "")).trim() })),
    plea_script: typeof output.plea_script === "string" ? output.plea_script : "",
    citation_check: Array.isArray(output.citation_check) ? output.citation_check : [],
  };
}

/** The points by target, in the wizard's order, the most serious first in each. */
export function groupPoints(points: readonly SimResultPoint[]): { source: SimSource; points: SimResultPoint[] }[] {
  return ORDER.map((source) => ({
    source,
    points: points.filter((p) => p.source === source).sort((a, b) => (a.severity ? RANK[a.severity] : 3) - (b.severity ? RANK[b.severity] : 3)),
  })).filter((g) => g.points.length > 0);
}

// ── l27 (owner 6 Dec §٧.١): the result screen as comparison cards ──────────────
// The export text above keeps its own labels (SOURCE_LABEL); these are the
// screen's words only. No severity is ever made up: a point the simulation did
// not rate is «unrated» («بلا تصنيف»), never counted as medium (owner ١٧٤).

/** A point's severity as the screen files it. */
export type SeverityKey = "high" | "medium" | "low" | "unrated";
export const severityKey = (s: SimResultPoint["severity"]): SeverityKey => s || "unrated";

/**
 * Each axis on the screen: its name, what its side of a point card shows, and
 * the lawyer's side («دفعك» — the point's counter, «ما تفعله»).
 */
export const AXIS_VIEW: Record<SimSource, { name: string; side: string; reply: string }> = {
  opponent: { name: "هجوم الخصم", side: "ما سيدفع به الخصم", reply: "دفعك — ما تفعله" },
  court: { name: "نظر المحكمة", side: "ما ستفحصه المحكمة", reply: "دفعك — ما تفعله" },
  critique: { name: "نقض المذكرة", side: "الثغرة في مذكرتك", reply: "التصحيح — ما تفعله" },
  plea: { name: "تدريب المرافعة", side: "ملاحظة على مرافعتك", reply: "في الجلسة — ما تفعله" },
};

export interface AxisSummary {
  high: number;
  medium: number;
  low: number;
  unrated: number;
  total: number;
  /** The most serious rating among the axis's points («unrated» when none is rated). */
  worst: SeverityKey;
}

/** An axis's points counted by severity. */
export function axisSummary(points: readonly SimResultPoint[]): AxisSummary {
  const out: AxisSummary = { high: 0, medium: 0, low: 0, unrated: 0, total: points.length, worst: "unrated" };
  for (const p of points) out[severityKey(p.severity)] += 1;
  out.worst = out.high ? "high" : out.medium ? "medium" : out.low ? "low" : "unrated";
  return out;
}

const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
/** «نقطة واحدة» · «نقطتان» · «٣ نقاط» · «١١ نقطة» — the Arabic count of an axis's points. */
export function pointsCountAr(n: number): string {
  const d = String(n).replace(/[0-9]/g, (x) => AR_DIGITS[Number(x)]);
  if (n === 1) return "نقطة واحدة";
  if (n === 2) return "نقطتان";
  return n >= 3 && n <= 10 ? `${d} نقاط` : `${d} نقطة`;
}

/** The axes open when the result arrives: those with a high-risk point; with none, the first axis. */
export function axesOpenByDefault(groups: readonly { source: SimSource; points: readonly SimResultPoint[] }[]): SimSource[] {
  const high = groups.filter((g) => g.points.some((p) => p.severity === "high")).map((g) => g.source);
  if (high.length > 0) return high;
  return groups.length > 0 ? [groups[0].source] : [];
}

/** The text that leaves the screen: without the library markers (SIM-2: on the screen they are the source chips). */
export function simResultText(r: SimResult): string {
  return stripCitationMarkers([
    r.summary,
    "",
    ...groupPoints(r.points).flatMap((g) => [
      `${SOURCE_LABEL[g.source]}:`,
      ...g.points.map((p) => `• [${severityLabel(p.severity)}] ${p.title} — ${p.detail}${p.counter ? `\n  ما تفعله: ${p.counter}` : ""}`),
      "",
    ]),
    ...(r.plea_script ? ["سكريبت المرافعة:", r.plea_script] : []),
  ].join("\n")).trim();
}

/** The line under every result, on screen and last in the letterhead copy (owner ١٩٣: no probability). */
export const SIM_DISCLAIMER =
  "محاكاة آلية مبدئية لا تتوقع الحكم؛ المحكمة تحكم بقناعتها والقرار للمحامي. حالة كل مادة من مكتبة نظامي لا من الذكاء الاصطناعي.";

/** Owner 20 Dec 2026 (SIM-1): the result on the office letterhead — Word and print, as the legal opinion's. */
export function simResultBlocks(r: SimResult): DocBlock[] {
  const blocks: DocBlock[] = [{ kind: "title", text: "المحاكاة الشاملة للقضية" }, ...documentParagraphs(r.summary)];
  for (const g of groupPoints(r.points)) {
    blocks.push(
      { kind: "heading", text: SOURCE_LABEL[g.source] },
      {
        kind: "list",
        ordered: false,
        items: g.points.map((p) => stripCitationMarkers(`[${severityLabel(p.severity)}] ${p.title} — ${p.detail}${p.counter ? ` — ما تفعله: ${p.counter}` : ""}`).trim()),
      },
    );
  }
  if (r.plea_script) blocks.push({ kind: "heading", text: "سكريبت المرافعة" }, ...documentParagraphs(r.plea_script));
  blocks.push({ kind: "para", text: SIM_DISCLAIMER });
  return blocks;
}
