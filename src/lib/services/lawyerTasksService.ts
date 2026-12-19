/**
 * lawyerTasksService.ts
 * ─────────────────────────────────────────────────────────
 * Typed client for /api/v1/lawyer/tasks (Phase 1, public.tasks + task_steps).
 *
 * `status` is the UI vocabulary directly now (todo/in_progress/done/
 * archived) — `public.tasks.status` stores exactly that, so the
 * DB_TO_TASK_STATUS / taskStatusToDbStatus translation this module used to
 * export is gone. There is nothing left to translate.
 */

"use client";

import { apiGet, apiMutate, isSupabaseMode } from "@/lib/services/api";
import { listOk, listFailed, listFromApi, type ListRead } from "@/lib/services/listRead";

// ─── Types ────────────────────────────────────────────────────────────────────

/** One checklist step, stored as its own row in task_steps. */
export interface LawyerSubtask {
  id: string;
  title: string;
  done: boolean;
}

/**
 * The four values `public.tasks.status` accepts (CHECK constraint, migration
 * 20260903_phase1_case_tables.sql) — and exactly what PATCH /api/v1/lawyer/
 * tasks validates against. A union, not `string`, on purpose: the standalone
 * tasks page kept a leftover mapper to the OLD service_requests enum
 * (pending_assignment/assigned/completed/cancelled) after the Phase 1 rewrite,
 * and with a `string` parameter tsc had no way to notice that every status
 * change on that page was being refused with a 400. Now it does.
 */
export type LawyerTaskStatus = "todo" | "in_progress" | "done" | "archived";

export interface LawyerTask {
  id: string;
  title: string;
  /** todo / in_progress / done / archived */
  status: string;
  priority: string;
  createdAt: string;
  updatedAt: string;
  /** UI category (case/document/admin/deadline/client) */
  category?: string;
  dueDate?: string | null;
  /** tasks.case_request_id — the case this task hangs off, if any. */
  caseId?: string;
  /** Free-text case label (tasks.metadata.caseRef) for when no real case is linked. */
  caseRef?: string;
  notes?: string;
  subtasks?: LawyerSubtask[];
  /** tasks.assignee_user_id — null when the task has no assignee. */
  assigneeUserId?: string | null;
  /** The assignee's profiles.display_name, resolved server-side; null when unknown. «المحامي المُكلَّف» (owner item 59). */
  assigneeName?: string | null;
  /** tasks.owner_user_id — who created the task (A-09: a case page lists colleagues' tasks too). */
  ownerUserId?: string | null;
  /** R30 Q17: false = in its owner's personal space. */
  inFirm?: boolean;
  /** The owner's display name when it is not the caller and the server could show it. */
  ownerName?: string | null;
}

export interface CreateLawyerTaskInput {
  title: string;
  category?: string;
  priority?: string;
  dueDate?: string;
  caseId?: string;
  caseRef?: string;
  notes?: string;
  subtasks?: LawyerSubtask[];
  /** «المحامي المُكلَّف»: null/absent = nobody. The route accepts only the caller or an active member of their firm. */
  assigneeUserId?: string | null;
  /** R30 Q17: the space of the screen, for a task on no case (useWorkSpace().spaceScope). */
  entityScope?: "personal" | "firm";
}

/**
 * A partial task edit. Every field is optional and only the ones actually
 * present are sent — presence is tested with `!== undefined`, so `notes: ""`
 * (cleared the note) and `subtasks: []` (deleted the last step) reach the
 * server instead of being swallowed as falsy.
 */
export interface UpdateLawyerTaskInput {
  title?: string;
  priority?: string;
  category?: string;
  /** null clears the due date. */
  dueDate?: string | null;
  notes?: string;
  subtasks?: LawyerSubtask[];
  /** null clears the assignee; omitted leaves it alone. */
  assigneeUserId?: string | null;
}

/** One option of the «المحامي المُكلَّف» picker (GET /api/v1/lawyer/tasks/assignees). */
export interface TaskAssigneeOption {
  userId: string;
  /** profiles.display_name; null when the member has none. */
  name: string | null;
  isSelf: boolean;
}

// ─── Service functions ────────────────────────────────────────────────────────

/**
 * The lawyer's task list.
 *
 * Returns `ListRead<LawyerTask>` so a failed read is unmissable — the tasks
 * page (src/app/dashboard/lawyer/tasks/page.tsx) calls `apiGet` directly
 * instead of this wrapper for that same reason, kept even now that the route
 * no longer swallows failures: two independent code paths reaching a 500 the
 * same way is a cheap redundancy, not a risk.
 */
export async function getLawyerTasks(
  opts?: { caseId?: string; limit?: number },
): Promise<ListRead<LawyerTask>> {
  // Demo mode: no task store exists behind this endpoint. Hardcoded, not read.
  if (!isSupabaseMode) {
    return listOk([]);
  }

  try {
    const body = await apiGet<{ data: LawyerTask[]; total?: number }>("/api/v1/lawyer/tasks", {
      caseId: opts?.caseId,
      limit: opts?.limit,
    });
    return listFromApi(body);
  } catch (error) {
    console.error("[lawyerTasksService] getLawyerTasks failed:", error);
    return listFailed<LawyerTask>();
  }
}

/**
 * Create a task. Unlike the getters, this THROWS on failure — a save button
 * has to be able to tell the lawyer it failed, and a swallowed error there is
 * exactly the "success screen over a task that does not exist" bug.
 */
export async function createLawyerTask(input: CreateLawyerTaskInput): Promise<LawyerTask> {
  const title = input.title.trim();
  if (!title) throw new Error("عنوان المهمة مطلوب");

  if (!isSupabaseMode) {
    // Demo mode has no store behind this endpoint. Say so rather than
    // returning a fake row the caller would render as saved.
    throw new Error("حفظ المهام غير متاح في وضع العرض التجريبي");
  }

  const res = await apiMutate<{ data: LawyerTask }>("/api/v1/lawyer/tasks", "POST", {
    ...input,
    title,
  });
  if (!res?.data) throw new Error("لم يصل تأكيد الحفظ من الخادم");
  return res.data;
}

/**
 * Who the «المحامي المُكلَّف» picker may offer: the caller, plus every active
 * member of their firm. null when it could not be read (or in demo mode,
 * which has no task store) — the forms then hide the picker rather than offer
 * a list they cannot vouch for. The route re-checks every choice anyway.
 * `space` speaks for a task on no case: "personal" offers only the caller (R30 Q17).
 */
export async function getTaskAssigneeOptions(space?: "personal" | "firm"): Promise<TaskAssigneeOption[] | null> {
  if (!isSupabaseMode) return null;
  try {
    const res = await apiGet<{ data?: TaskAssigneeOption[] }>("/api/v1/lawyer/tasks/assignees" + (space ? "?entityScope=" + space : ""));
    return Array.isArray(res.data) ? res.data : null;
  } catch (e) {
    console.error("[lawyerTasksService] getTaskAssigneeOptions failed:", e);
    return null;
  }
}

export async function updateLawyerTaskStatus(taskId: string, status: LawyerTaskStatus): Promise<boolean> {
  if (!isSupabaseMode) return false;

  try {
    await apiMutate("/api/v1/lawyer/tasks", "PATCH", { taskId, status });
    return true;
  } catch {
    return false;
  }
}

export interface UpdateLawyerTaskResult {
  /** false = nothing was written; the caller must roll its optimistic edit back. */
  ok: boolean;
}

/**
 * Persist a partial task edit (title / priority / category / dueDate / notes /
 * subtasks). Never throws, like updateLawyerTaskStatus — the callers are
 * optimistic UI handlers that roll back and show an Arabic message.
 *
 * Every field is its own column server-side, so — unlike the old jsonb
 * version — there is no merge to reason about here either: omitting a field
 * leaves that column untouched because the route only updates what the body
 * names.
 */
export async function updateLawyerTask(
  taskId: string,
  patch: UpdateLawyerTaskInput,
): Promise<UpdateLawyerTaskResult> {
  if (!taskId) return { ok: false };

  const body: Record<string, unknown> = { taskId };
  if (patch.title !== undefined) body.title = patch.title;
  if (patch.priority !== undefined) body.priority = patch.priority;
  if (patch.category !== undefined) body.category = patch.category;
  if (patch.dueDate !== undefined) body.dueDate = patch.dueDate;
  if (patch.notes !== undefined) body.notes = patch.notes;
  if (patch.subtasks !== undefined) body.subtasks = patch.subtasks;
  if (patch.assigneeUserId !== undefined) body.assigneeUserId = patch.assigneeUserId;

  // Nothing to send — treat as a no-op success rather than a phantom failure.
  if (Object.keys(body).length === 1) return { ok: true };

  if (!isSupabaseMode) return { ok: false };

  try {
    await apiMutate<{ success?: boolean }>("/api/v1/lawyer/tasks", "PATCH", body);
    return { ok: true };
  } catch (e) {
    console.error("[lawyerTasksService] updateLawyerTask failed:", e);
    return { ok: false };
  }
}

/**
 * Persist the whole checklist. The array is replaced wholesale (that is how
 * the route treats it — upsert-by-id then prune whatever is not in the list),
 * so ticking one step is last-write-wins against another edit of a different
 * step on the same task.
 */
export async function updateLawyerTaskSubtasks(
  taskId: string,
  subtasks: LawyerSubtask[],
): Promise<boolean> {
  const res = await updateLawyerTask(taskId, { subtasks });
  return res.ok;
}
