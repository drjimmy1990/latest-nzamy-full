/**
 * Small, pure facts the lawyer case page shows in its header, its parties tab
 * and its documents tab (profile audit 2026-12-10, Wave 3).
 *
 *   FILE_STEPS / fileStepIndex   A-19: the header bar is the FILE's progress
 *                                («حالة الملف»), not the court degree, and has
 *                                no step that no status reaches.
 *   courtDegreeLine              A-19: the degree the letterhead summary prints.
 *   clientSeesCaseFiles          A-36: «الموكّل يرى هذا الملف» only when the
 *                                requester can be a client.
 *   caseClientIsCompany          A-37: the account types a company files under.
 *   caseOpponentName             A-37: the opponent typed into «إضافة قضية».
 *
 * Relative imports only, so `node --test` loads it directly.
 */

/** The file's own progress, in order. A cancelled case is not drawn on it. */
export const FILE_STEPS = ["تقديم", "قيد التداول", "إغلاق"] as const;

/** Index into FILE_STEPS from the page's display status. */
export function fileStepIndex(status: "active" | "pending" | "suspended" | "closed" | "cancelled"): number {
  if (status === "pending") return 0;
  if (status === "closed") return 2;
  return 1;
}

/** «الدرجة — المحكمة» for the summary; null when nothing was read. */
export function courtDegreeLine(stage: { degree: string; courtName?: string | null } | null | undefined, open: boolean): string | null {
  if (!stage || !stage.degree) return null;
  const court = stage.courtName?.trim();
  return `${stage.degree}${court ? ` — ${court}` : ""}${open ? "" : " (مغلقة)"}`;
}

/** Account types that file as a lawyer or an office: a requester of that type is a colleague, not the client. */
const PROFESSIONAL_REQUESTER_ROLES: ReadonlySet<string> = new Set(["lawyer", "firm"]);

/**
 * Whether an upload on this case is visible to a client account. The case's
 * own lawyer as requester (a case he filed) shows nothing to anyone else; a
 * lawyer or office that filed an office case is a colleague, not the client.
 * Anything else — including an unknown requester — warns.
 */
export function clientSeesCaseFiles(input: {
  requesterUserId: string | null | undefined;
  requesterRole: unknown;
  caseFirmId: unknown;
  walkInConsultation?: boolean;
  viewerId: string | null | undefined;
}): boolean {
  if (input.walkInConsultation) return false;
  if (input.requesterUserId && input.viewerId && input.requesterUserId === input.viewerId) return false;
  const role = typeof input.requesterRole === "string" ? input.requesterRole.trim().toLowerCase() : "";
  const officeCase = typeof input.caseFirmId === "string" && input.caseFirmId !== "";
  if (officeCase && PROFESSIONAL_REQUESTER_ROLES.has(role)) return false;
  return true;
}

/** Company account types (`corporate`, `micro`), plus «company» as the consultation booking writes it. */
const COMPANY_ROLES: ReadonlySet<string> = new Set(["corporate", "micro", "company"]);

export function caseClientIsCompany(requesterRole: unknown, metadataClientType: unknown): boolean {
  const role = typeof requesterRole === "string" ? requesterRole.trim().toLowerCase() : "";
  if (COMPANY_ROLES.has(role)) return true;
  const kind = typeof metadataClientType === "string" ? metadataClientType.trim().toLowerCase() : "";
  return kind === "corporate" || kind === "company";
}

/**
 * A-17: the parts of the case the detail read could not load, from its
 * `unreadable` list («events», «attachments»). Empty when the read says
 * nothing — a part is said to be unreadable only when the server says so.
 */
export function unreadablePartsOf(detail: unknown): ReadonlySet<string> {
  const v = detail && typeof detail === "object" ? (detail as { unreadable?: unknown }).unreadable : undefined;
  return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
}

/** `metadata.opponentName` as typed into «إضافة قضية», or null. */
export function caseOpponentName(metadata: Record<string, unknown> | null | undefined): string | null {
  const v = metadata?.opponentName;
  return typeof v === "string" && v.trim() ? v.trim() : null;
}
