/**
 * caseMapColors — ENH-15 (owner item ١٦, reference page
 * ENH15_graph_canvas_live_reference.html): the seven card colours of the case
 * map and of the office free-thinking space.
 *
 * No imports on purpose: the thinking-space API routes and the client views
 * both read this table.
 *
 * STORAGE: a case-map card keeps its colour in `GraphNode.customColor`, which
 * the OLD canvas (src/app/dashboard/business/kanban/CaseGraphView.tsx, still
 * mounted on the business case page) applies as a raw Tailwind class list.
 * So the value written here is a class list that canvas renders: the four
 * colours it offered keep its exact strings, the three new ones follow the
 * same shape. Reading maps any of those strings back to its colour; the old
 * canvas's «افتراضي» swatches and anything else mean "no colour".
 */

export type CaseMapColorKey = "gold" | "red" | "emerald" | "blue" | "purple" | "orange" | "grey";

export interface CaseMapColor {
  key: CaseMapColorKey;
  label: string;
  hex: string;
  /** What `GraphNode.customColor` holds for this colour. */
  customColor: string;
}

export const CASE_MAP_COLORS: readonly CaseMapColor[] = [
  { key: "gold", label: "ذهبي", hex: "#C8A762", customColor: "bg-[#3d2f00] text-white border-[#C8A762]/30" },
  { key: "red", label: "أحمر", hex: "#ff4d6d", customColor: "bg-[#5c2424] text-white border-red-400/30" },
  { key: "emerald", label: "زمردي", hex: "#2fd1a0", customColor: "bg-[#114b3a] text-white border-emerald-400/30" },
  { key: "blue", label: "أزرق", hex: "#38b6ff", customColor: "bg-[#1e3a5f] text-white border-blue-400/30" },
  { key: "purple", label: "بنفسجي", hex: "#b388ff", customColor: "bg-[#3b2a5c] text-white border-purple-400/30" },
  { key: "orange", label: "برتقالي", hex: "#ec7a38", customColor: "bg-[#5c3317] text-white border-orange-400/30" },
  { key: "grey", label: "رمادي", hex: "#64748b", customColor: "bg-[#2a3340] text-white border-slate-400/30" },
];

export const CASE_MAP_COLOR_KEYS: readonly CaseMapColorKey[] = CASE_MAP_COLORS.map((c) => c.key);

/** The leading `bg-[#xxxxxx]` token of a stored class list → its colour. */
const BY_BACKGROUND = new Map<string, CaseMapColorKey>(
  CASE_MAP_COLORS.map((c) => [c.customColor.split(" ")[0].toLowerCase(), c.key]),
);

export function isCaseMapColorKey(v: unknown): v is CaseMapColorKey {
  return typeof v === "string" && (CASE_MAP_COLOR_KEYS as readonly string[]).includes(v);
}

export function colorKeyOf(customColor: string | undefined): CaseMapColorKey | null {
  if (typeof customColor !== "string") return null;
  const first = customColor.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
  return BY_BACKGROUND.get(first) ?? null;
}

export function customColorFor(key: CaseMapColorKey | null): string | undefined {
  if (key === null) return undefined;
  return CASE_MAP_COLORS.find((c) => c.key === key)?.customColor;
}

export function colorHex(key: CaseMapColorKey | null): string | null {
  if (key === null) return null;
  return CASE_MAP_COLORS.find((c) => c.key === key)?.hex ?? null;
}
