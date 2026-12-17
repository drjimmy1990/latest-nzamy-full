/**
 * Who may change which part of a task (audit 2026-12-10, A-01).
 *
 * - The owner edits everything.
 * - The colleague the task is assigned to (a task a teammate handed him, or
 *   the prep task AddHearingModal creates for him) moves its status and ticks
 *   its steps. Title, priority, category, due date, notes and the assignee
 *   stay the owner's (owner v9, 16 Dec 2026, rule ح٧).
 * - Anyone else who can merely SEE the task (a firm colleague on an
 *   unrestricted case, through `can_access_case_row`) is refused.
 *
 * The database says the same (20270115_30: only the owner and the assignee
 * update a task, and check_task_assignee_changes keeps the assignee to the
 * status and the steps); the route says it out loud instead of answering
 * success on 0 rows.
 */

export const TASK_ASSIGNEE_FIELDS: readonly string[] = ["status", "subtasks"];

export const TASK_NOT_FOUND_AR = "المهمة غير موجودة.";
export const TASK_EDIT_NOT_ALLOWED_AR = "لا يعدّل المهمة إلا صاحبها أو من أُسندت إليه.";
export const TASK_ASSIGNEE_FIELDS_AR =
  "من أُسندت إليه المهمة يغيّر حالتها وخطواتها فقط؛ باقي التعديل لصاحبها.";
/** The row moved between the read and the write (reassigned, or deleted). */
export const TASK_CHANGED_AR = "تغيّرت المهمة قبل الحفظ؛ أعد تحميل الصفحة ثم حاول مجدداً.";

export interface TaskOwnershipRow {
  owner_user_id: string;
  assignee_user_id: string | null;
}

export type TaskEditDecision =
  | { ok: true; as: "owner" | "assignee" }
  | { ok: false; status: 403 | 404; error: string };

export function taskEditDecision(input: {
  row: TaskOwnershipRow | null;
  callerId: string;
  /** The body keys the caller sent (besides taskId). */
  fields: readonly string[];
}): TaskEditDecision {
  const { row, callerId, fields } = input;
  if (!row) return { ok: false, status: 404, error: TASK_NOT_FOUND_AR };
  if (row.owner_user_id === callerId) return { ok: true, as: "owner" };
  if (row.assignee_user_id !== callerId) {
    return { ok: false, status: 403, error: TASK_EDIT_NOT_ALLOWED_AR };
  }
  if (fields.some((f) => !TASK_ASSIGNEE_FIELDS.includes(f))) {
    return { ok: false, status: 403, error: TASK_ASSIGNEE_FIELDS_AR };
  }
  return { ok: true, as: "assignee" };
}
