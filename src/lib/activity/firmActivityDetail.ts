/**
 * firmActivityDetail.ts — owner v9 (16 Dec 2026), rule ح٨: «تقييد التفاصيل حسب
 * الدور (مدير الموارد البشرية لا يطلع على أسرار القضايا أو المالية)».
 *
 * The office log is one list; what a line SAYS depends on the reader's role:
 *   - the firm account, the managing partner, a partner and a senior lawyer
 *     (the roles that distribute the cases) read every line in full;
 *   - the firm's other lawyers and consultants read a line in full when it is
 *     theirs, or on a case they can open;
 *   - every other role (HR, office admin, compliance, secretary, trainee,
 *     finance) reads its own lines and the lines of a case assigned to it.
 * Any other line is the fact alone: who, when, and what kind of work. No title,
 * no reason, no outcome, no link. A line on a restricted case or on a
 * colleague's consultation (rule ح٦) is not shown at all.
 *
 * The database holds the same rule for a direct read (20270119_21). The role
 * lists are kept equal by firmActivityDetail.test.ts.
 *
 * Pure (no imports), so `node --test` loads it.
 */

export const FIRM_ACTIVITY_FULL_ROLES: readonly string[] = ["managing_partner", "partner", "senior_lawyer"];
export const FIRM_ACTIVITY_CASE_ROLES: readonly string[] = ["lawyer", "legal_consultant", "in_house_counsel", "external_of_counsel"];

export interface ActivityRowParties {
  kind: string;
  case_request_id: string | null;
  actor_user_id: string | null;
  owner_user_id?: string | null;
}

export interface ActivityReader {
  uid: string;
  isOwner: boolean;
  /** firm_members.role of the active membership in the row's own firm; null = not a member. */
  role: string | null;
  /** The cases of this page the reader's own session can read. */
  readableCaseIds: ReadonlySet<string>;
}

export function seesActivityDetail(reader: ActivityReader, row: ActivityRowParties): boolean {
  if (!reader.uid) return false;
  if (row.actor_user_id === reader.uid || row.owner_user_id === reader.uid) return true;
  if (reader.isOwner) return true;
  if (!reader.role) return false;
  if (FIRM_ACTIVITY_FULL_ROLES.includes(reader.role)) return true;
  // For the office roles the session reads only the cases assigned to them.
  return row.case_request_id !== null && reader.readableCaseIds.has(row.case_request_id);
}

/** What a line without its details says: the kind of work, nothing about it. */
export function maskedActivityTitle(kind: string): string {
  const area = kind.split(".")[0];
  switch (area) {
    case "hearing": return "نشاط على جلسة";
    case "task": return "نشاط على مهمة";
    case "deadline": return "نشاط على مهلة";
    case "case_stage": return "نشاط على مرحلة قضية";
    case "ledger": return "قيد في سجل الصادر والوارد";
    default: return "نشاط مسجَّل";
  }
}
