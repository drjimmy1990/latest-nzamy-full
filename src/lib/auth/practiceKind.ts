/**
 * Art. 18 of نظام المحاماة: an independent legal consultant (مستشار قانوني)
 * may not plead or manage hearings. `lawyer_profiles.practice_kind` says which
 * of the two a lawyer is, and the paths below are the tools a consultant may
 * not open.
 *
 * Pure, with no imports, so `node --test` can load it through a relative `.ts`
 * import and every gate shares one list.
 */
export type PracticeKind = "advocate" | "consultant";

/** Anything but the exact value 'consultant' reads as 'advocate' (today's behaviour). */
export function toPracticeKind(v: unknown): PracticeKind {
  return v === "consultant" ? "consultant" : "advocate";
}

/**
 * The professional title on the lawyer's own profile (screen and printed
 * copy). Art. 18: a consultant is «مستشار قانوني», never «محامٍ».
 */
export function practiceTitleAr(v: unknown): string {
  return toPracticeKind(v) === "consultant" ? "مستشار قانوني" : "محامٍ ومستشار قانوني";
}

export const CONSULTANT_BLOCKED_PREFIXES = [
  "/dashboard/lawyer/hearings",
  "/dashboard/lawyer/deadlines",
  "/ai/najiz-optimizer",
  "/ai/wargaming",
  // l28 item F (owner ٩): a 308 to /ai/draft?tab=review now (CONSULTANT_BLOCKED_TABS);
  // the entry stays, so the statutory floor never depends on the redirect.
  "/ai/brief-check",
  // Ruling R1 (owner ٤٠٩, 7 Nov 2026): the strength analysis is part of the simulator.
  // l28 (owner ٩): the address is a 308 to /ai/wargaming?path=strength now; the
  // entry stays, so the statutory floor never depends on the redirect.
  "/ai/analyze-strength",
  // D-73 (batch l16): /ai/memo-studio re-exports the simulator (wargaming).
  "/ai/memo-studio",
] as const;

/**
 * l28 item F (owner ٩): the brief check is a TAB of /ai/draft now (?tab=review),
 * a page a consultant keeps for the specialist documents. A link to that tab is
 * a court tool's link, so the link filters (the hub, the sidebars, the quick
 * tools) refuse it through isConsultantBlockedPath below. The proxy reads a
 * pathname, never this; the tab locks itself (ConsultantGate) and the order
 * route refuses a consultant (assertCourtPractice).
 */
export const CONSULTANT_BLOCKED_TABS: readonly { path: string; tab: string }[] = [
  { path: "/ai/draft", tab: "review" },
];

/**
 * Segment-exact: a path matches a prefix when it equals it or continues with
 * "/". A query, a hash and trailing slashes are dropped first, so
 * "/ai/wargaming/?x" is blocked and "/ai/brief-checker" is not. Case-sensitive,
 * because Next routes are lowercase. A tab (CONSULTANT_BLOCKED_TABS) is the one
 * rule that reads the query: "/ai/draft?tab=review" is blocked, "/ai/draft" is not.
 */
export function isConsultantBlockedPath(pathname: string): boolean {
  if (typeof pathname !== "string") return false;
  const path = pathname.split(/[?#]/, 1)[0].replace(/\/+$/, "");
  if (CONSULTANT_BLOCKED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))) return true;
  const query = pathname.split("#", 1)[0].split("?")[1];
  if (!query) return false;
  const tab = new URLSearchParams(query).get("tab");
  return CONSULTANT_BLOCKED_TABS.some((t) => t.path === path && t.tab === tab);
}

export const CONSULTANT_BLOCKED_MESSAGE =
  "هذه الأداة للمحامي المرخّص بالترافع؛ المستشار القانوني لا يترافع ولا يدير الجلسات (المادة ١٨ من نظام المحاماة).";

/**
 * Owner decision (22-23 Nov 2026): the independent consultant's account is the
 * library; the legal drafter, contracts pro and the legal opinion belong to the
 * licensed advocate and the law firm. This is the refusal text of every AI tool
 * a consultant may not run that is not one of the Art. 18 pleading tools. The
 * delegation that would open them (a lawyer's or a firm's) is a later phase.
 */
export const CONSULTANT_RESERVED_MESSAGE =
  "حساب المستشار القانوني المستقل مخصّص للمكتبة القانونية. هذه الأداة للمحامي السعودي المرخّص، وتُفتح لك حين تنضم إلى مكتب أو محامٍ سعودي يفوّضك بها.";
