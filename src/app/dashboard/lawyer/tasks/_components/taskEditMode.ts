/**
 * R1-1 (review of the 2026-12-10 fixes, finding A-01): which editor a task
 * card opens, and what its save sends.
 *
 * The route lets the colleague a task is assigned to change its status and
 * its steps only (`TASK_ASSIGNEE_FIELDS`). The editor used to send the title
 * and the priority on every save, so every save of his was refused and he was
 * told to retry. He now gets a steps-only editor whose save carries only the
 * keys that list allows.
 */
import { TASK_ASSIGNEE_FIELDS } from "../../../../api/v1/lawyer/tasks/_editRights.ts";
import type { Priority, Task } from "../_types.ts";

export type TaskEditorMode = "full" | "steps";

/**
 * "steps" when the task is someone else's (he was assigned it); "full" for
 * his own task, and whenever the owner or the viewer is not known (demo
 * data, a row read before the owner was returned) — the server still decides.
 */
export function taskEditorMode(
  task: { ownerUserId?: string | null },
  viewerId: string | null | undefined,
): TaskEditorMode {
  if (!task.ownerUserId || !viewerId) return "full";
  return task.ownerUserId === viewerId ? "full" : "steps";
}

export interface TaskEditDraft {
  title: string;
  priority: Priority;
  subtasks: NonNullable<Task["subtasks"]>;
  notes?: string;
  /** Present only when the assignee was changed in the editor. */
  assignee?: { assigneeUserId: string | null; assigneeName?: string };
}

export function taskEditPatch(mode: TaskEditorMode, draft: TaskEditDraft): Partial<Task> {
  const full: Partial<Task> = {
    title: draft.title,
    priority: draft.priority,
    subtasks: draft.subtasks,
    ...(draft.notes !== undefined ? { notes: draft.notes } : {}),
    ...(draft.assignee
      ? { assigneeUserId: draft.assignee.assigneeUserId, assigneeName: draft.assignee.assigneeName }
      : {}),
  };
  if (mode === "full") return full;
  return Object.fromEntries(
    Object.entries(full).filter(([key]) => TASK_ASSIGNEE_FIELDS.includes(key)),
  ) as Partial<Task>;
}
