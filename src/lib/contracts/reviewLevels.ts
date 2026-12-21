/**
 * reviewLevels.ts — the contract review's six clause levels and their weights
 * (C1, owner's preview contracts.html and 04:51): حرج ١٠، مرتفع ٥، متوسط ٣،
 * منخفض ١، محايد ٠، لصالح الموكل −٢. The run's validator (tools.ts) and the
 * screen's verdict (reviewVerdict.ts) read the same table. No imports.
 */
export const REVIEW_LEVELS = ["critical", "high", "medium", "low", "neutral", "favourable"] as const;
export type ReviewLevel = (typeof REVIEW_LEVELS)[number];

export const REVIEW_LEVEL_AR: Readonly<Record<ReviewLevel, string>> = {
  critical: "حرج", high: "مرتفع", medium: "متوسط", low: "منخفض", neutral: "محايد", favourable: "لصالح الموكل",
};

export const REVIEW_LEVEL_WEIGHT: Readonly<Record<ReviewLevel, number>> = {
  critical: 10, high: 5, medium: 3, low: 1, neutral: 0, favourable: -2,
};

/** The three-word risk an older run (or the run's risk matrix) knows, for each level. */
export const LEVEL_RISK: Readonly<Record<ReviewLevel, "high" | "medium" | "low">> = {
  critical: "high", high: "high", medium: "medium", low: "low", neutral: "low", favourable: "low",
};

/** A mandatory-rule flag on a clause: the model says «مخالف» or «يحتاج تحقق»; no flag is «لا تعارض ظاهر». */
export const MANDATORY_FLAGS = ["breach", "check"] as const;
export type MandatoryFlag = (typeof MANDATORY_FLAGS)[number];

/** The level the model meant: its English word, or the Arabic one; anything else is null. */
export function reviewLevel(v: unknown): ReviewLevel | null {
  if (typeof v !== "string") return null;
  const word = v.trim();
  const lower = word.toLowerCase();
  if ((REVIEW_LEVELS as readonly string[]).includes(lower)) return lower as ReviewLevel;
  if (lower === "favorable") return "favourable";
  return REVIEW_LEVELS.find((l) => REVIEW_LEVEL_AR[l] === word) ?? null;
}

const NO_FLAG = new Set(["", "none", "clear", "ok", "no", "لا تعارض", "لا تعارض ظاهر"]);
/** The flag the model meant. A word we do not know is «يحتاج تحقق», not nothing: a warning never disappears. */
export function mandatoryFlag(v: unknown): MandatoryFlag | null {
  if (typeof v !== "string") return null;
  const word = v.trim().toLowerCase();
  if (NO_FLAG.has(word)) return null;
  return word === "breach" || word === "مخالف" ? "breach" : "check";
}
