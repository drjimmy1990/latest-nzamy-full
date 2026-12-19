import { NextResponse, NextRequest } from "next/server";
import { officePlanRefusal, officeScopeRefusal } from "@/lib/auth/assertOfficePlan";
import { taskNeedsOfficePlan } from "@/lib/auth/officePages";
import { dbErrorJson, dbWriteErrorJson, DB_ERROR_AR } from "@/lib/api/dbError";
import { assertCaseWorker } from "@/lib/auth/assertCaseWorker";
import { firmForRecord } from "@/lib/auth/firmRecordScope";
import { recordActivity, RequestEvent } from "@/lib/events";
import {
  readSubtasks,
  validateCategory,
  validateDueDate,
  validateNotes,
  validatePriority,
  validateSubtasks,
  validateTaskTitle,
  validateTaskAssignee,
  namesVisibleTo,
  type TaskSubtask,
} from "@/lib/services/taskMetadata";
import {
  readActiveFirmMemberIds, readCallerFirmId, readFirmMemberIdsAnyStatus, readTaskCase, resolveDisplayNames, TASK_PERSONAL_AR, TASK_PRIVATE_CASE_AR,
} from "./_assignees";
import { TASK_CHANGED_AR, taskEditDecision } from "./_editRights";
import { closedCaseIdsOf } from "./_closedCases";
import { refuseConsultationWrite } from "@/lib/firm/consultationGuard";

/**
 * /api/v1/lawyer/tasks — Phase 1, step 2 (خطة_البناء_الكاملة §5).
 *
 * Backed by `public.tasks` + `public.task_steps`
 * (migration 20260903_phase1_case_tables.sql), NOT `service_requests`. A task
 * used to be a service_requests row with `metadata.task = true`, its
 * priority/category/dueDate/notes/checklist all sharing one jsonb column with
 * whatever ELSE that row might be (a client's real request, a manually-added
 * client, a hearing) — so a title edit had to be refused on some rows to
 * avoid renaming a client's own request out from under them, and every
 * partial update was a read-modify-write merge to avoid clobbering the other
 * keys. Neither problem exists here: `public.tasks` rows are never anything
 * but a task, and every field is its own column.
 *
 * `status` is stored AS the UI vocabulary now (todo/in_progress/done/
 * archived) — the DB_TO_TASK_STATUS / taskStatusToDbStatus translation
 * through the old service_requests status enum
 * (draft/pending_assignment/assigned/…) is gone. There is nothing left to
 * translate.
 *
 * `eventsCount`/`lastEvent` from the old response are dropped: grep across
 * the whole repo before this rewrite found no reader of either field on the
 * client — a request_events join that fed nothing on screen.
 */

interface TaskRow {
  id: string;
  /** A-09: a case page lists colleagues' tasks too, named by their owner. */
  owner_user_id: string | null;
  firm_id: string | null;
  case_request_id: string | null;
  title: string;
  description: string;
  status: string;
  priority: string;
  category: string | null;
  due_date: string | null;
  completed_at: string | null;
  /** Owner item 59 («المحامي المُكلَّف»). Nullable; set by POST/PATCH `assigneeUserId`. */
  assignee_user_id: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

const VALID_STATUSES = new Set(["todo", "in_progress", "done", "archived"]);

/**
 * `assigneeName` is resolved from `profiles.display_name` (see
 * `resolveDisplayNames` in ./_assignees); null when the task has no assignee
 * or the name could not be resolved, never guessed.
 */
function toDto(
  row: TaskRow,
  steps: TaskSubtask[],
  assigneeName: string | null = null,
  viewerId?: string,
  ownerName: string | null = null,
) {
  const meta = row.metadata ?? {};
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    priority: row.priority,
    category: row.category ?? undefined,
    dueDate: row.due_date ?? undefined,
    caseId: row.case_request_id ?? undefined,
    caseRef: typeof meta.caseRef === "string" ? meta.caseRef : undefined,
    notes: row.description || undefined,
    subtasks: steps,
    assigneeUserId: row.assignee_user_id ?? null,
    assigneeName: row.assignee_user_id ? assigneeName : null,
    ownerUserId: row.owner_user_id ?? null,
    // R30 Q17: a task on no case in his personal space is given to nobody in the office.
    inFirm: !!row.firm_id,
    // A-09: a colleague's task on a case page shows whose it is.
    ownerName: row.owner_user_id && row.owner_user_id !== viewerId ? ownerName : null,
    createdAt: row.created_at,
    created_at: row.created_at,
    updatedAt: row.updated_at,
  };
}

const TASK_SELECT =
  "id, owner_user_id, case_request_id, title, description, status, priority, category, due_date, completed_at, assignee_user_id, firm_id, metadata, created_at, updated_at";

/**
 * GET /api/v1/lawyer/tasks
 * Query params:
 *   - caseId → only tasks linked to that case (case_request_id).
 *   - limit  → default 200 (was a hard, silent 50 with no way to ask for
 *     more — the plan's own acceptance test for this phase, "a lawyer adds
 *     60 tasks and sees 60", failed on exactly this route).
 *
 * Response: `{ data, total }`, not a bare array. `total` is the server's real
 * count via `{ count: "exact" }`, so a caller can tell a full board from a
 * truncated one instead of assuming `data.length` is everything.
 */
export async function GET(request: NextRequest) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    const { user, supabase } = auth;

    const { searchParams } = new URL(request.url);
    const caseId = searchParams.get("caseId");
    const limitParam = Number(searchParams.get("limit"));
    const limit = Number.isFinite(limitParam) && limitParam > 0 ? Math.min(limitParam, 1000) : 200;

    // N01-18 (owner package 13 Nov): a task handed to me is mine too. RLS
    // already lets the assignee read it ("tasks readable by owner firm or
    // assignee", 20260903). The board (no caseId) lists own and assigned
    // tasks; a case page (A-09) lists every task RLS lets the caller read on
    // that case, each with its owner's name — PATCH still limits who may act
    // (_editRights).
    let query = supabase
      .from("tasks")
      .select(TASK_SELECT, { count: "exact" });

    if (caseId) query = query.eq("case_request_id", caseId);
    else query = query.or(`owner_user_id.eq.${user.id},assignee_user_id.eq.${user.id}`);

    const { data, error, count } = await query
      .order("created_at", { ascending: false })
      .limit(limit);

    if (error) {
      console.error("[lawyer/tasks GET] query failed:", error.message, error.code);
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }

    const rows = (data ?? []) as TaskRow[];

    // One extra query for every step of every returned task, scoped by
    // task_id — cheaper than N+1 per task and simple enough not to need a
    // stored function. RLS on task_steps already follows its parent task
    // (see the migration's "task steps follow their task" policy), so no
    // extra predicate is needed here.
    const taskIds = rows.map((r) => r.id);
    const stepsByTask = new Map<string, TaskSubtask[]>();
    if (taskIds.length > 0) {
      const { data: stepRows, error: stepsError } = await supabase
        .from("task_steps")
        .select("id, task_id, title, done")
        .in("task_id", taskIds)
        .order("position", { ascending: true });

      if (stepsError) {
        // Not fatal — losing the checklist decoration is not worth hiding the
        // whole task board a lawyer needs to see.
        console.error("[lawyer/tasks GET] task_steps query failed:", stepsError.message);
      } else {
        for (const s of stepRows ?? []) {
          const list = stepsByTask.get(s.task_id) ?? [];
          list.push({ id: s.id, title: s.title, done: s.done });
          stepsByTask.set(s.task_id, list);
        }
      }
    }

    // «المحامي المُكلَّف» (owner item 59): one batched name lookup for every
    // distinct assignee on the page — but only for the caller and members of
    // the caller's firm (namesVisibleTo). `assignee_user_id` can be written
    // raw through PostgREST with any user's id, and the lookup runs as the
    // service role, so an unfiltered lookup would leak private names. The
    // roster (any status) is read only when someone other than the caller is
    // named.
    // A-09: the owners of colleagues' tasks on a case page are named the same way.
    const assigneeIds = Array.from(
      new Set(
        rows
          .flatMap((r) => [r.assignee_user_id, r.owner_user_id])
          .filter((v): v is string => typeof v === "string" && v.length > 0),
      ),
    );
    const firmMemberIds = assigneeIds.some((id) => id !== user.id)
      ? await readFirmMemberIdsAnyStatus(supabase, await readCallerFirmId(supabase, user.id))
      : [];
    const namesById = await resolveDisplayNames(
      namesVisibleTo({ ids: assigneeIds, callerId: user.id, firmMemberIds }),
    );

    const tasks = rows.map((row) =>
      toDto(
        row,
        stepsByTask.get(row.id) ?? [],
        row.assignee_user_id ? namesById[row.assignee_user_id] ?? null : null,
        user.id,
        row.owner_user_id ? namesById[row.owner_user_id] ?? null : null,
      ),
    );

    // A-40: the board keeps a closed or cancelled case's tasks out of the
    // active list — from the case rows themselves. null = could not be read
    // (the board then hides nothing rather than guess).
    const caseIds = Array.from(
      new Set(rows.map((r) => r.case_request_id).filter((v): v is string => typeof v === "string" && v.length > 0)),
    );
    let closedCaseIds: string[] | null = [];
    if (caseIds.length > 0) {
      const { data: caseRows, error: caseError } = await supabase
        .from("service_requests")
        .select("id, status")
        .in("id", caseIds);
      if (caseError) {
        console.error("[lawyer/tasks GET] case status read failed:", caseError.message, caseError.code);
        closedCaseIds = null;
      } else {
        closedCaseIds = closedCaseIdsOf(caseRows as { id?: unknown; status?: unknown }[] | null);
      }
    }
    return NextResponse.json({ data: tasks, total: count ?? tasks.length, closedCaseIds });
  } catch (err) {
    console.error("[lawyer/tasks GET] Unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/**
 * POST /api/v1/lawyer/tasks
 * Body: { title, category?, priority?, dueDate?, caseId?, caseRef?, notes?, subtasks?, assigneeUserId?, entityScope? }
 *
 * `assigneeUserId` («المحامي المُكلَّف», owner item 59): null/absent, the
 * caller, or an active member of the caller's firm — checked here against the
 * roster this route reads itself (`validateTaskAssignee`), never against a
 * list the client sent. Anything else is a 400.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    const { user, supabase } = auth;
    const body = await request.json();
    const { title, category, priority, dueDate, caseId, caseRef, notes, subtasks, assigneeUserId, entityScope } = body as {
      title?: string;
      category?: string;
      priority?: string;
      dueDate?: string;
      caseId?: string;
      caseRef?: string;
      notes?: string;
      subtasks?: unknown;
      assigneeUserId?: unknown;
      entityScope?: unknown;
    };
    // Owner ق٢٦-٤ (newer than س٢١٢): «مهامي/البومودورو (بلا قضايا)» is free —
    // only a task linked to a case or given to a colleague is «إدارة المكتب».
    if (taskNeedsOfficePlan({ caseId, assigneeUserId, callerId: user.id })) {
      const locked = await officePlanRefusal(supabase, "tasks", auth.userType);
      if (locked) return locked;
    }

    const parsedTitle = validateTaskTitle(title);
    if (!parsedTitle.ok) return NextResponse.json({ error: parsedTitle.error }, { status: 400 });

    const parsedPriority = priority !== undefined ? validatePriority(priority) : { ok: true as const, value: "normal" };
    if (!parsedPriority.ok) return NextResponse.json({ error: parsedPriority.error }, { status: 400 });

    const parsedCategory = category !== undefined ? validateCategory(category) : { ok: true as const, value: null };
    if (!parsedCategory.ok) return NextResponse.json({ error: parsedCategory.error }, { status: 400 });

    const parsedDueDate = dueDate !== undefined ? validateDueDate(dueDate) : { ok: true as const, value: null };
    if (!parsedDueDate.ok) return NextResponse.json({ error: parsedDueDate.error }, { status: 400 });

    let initialSubtasks: TaskSubtask[] = [];
    if (subtasks !== undefined) {
      const parsed = validateSubtasks(subtasks);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      initialSubtasks = parsed.value;
    }

    // Owner v10 (19 Dec 2026), R30 Q17: a task on a case carries the CASE's
    // firm, never the caller's, so the office reads nothing of a private case;
    // a task on no case is filed in the space the screen names, and one that
    // names none is the lawyer's own (firmForRecord). The owner arm of
    // can_access_case_row keeps a row with no firm visible to its writer.
    const callerFirmId = await readCallerFirmId(supabase, user.id);
    const taskCase = caseId ? await readTaskCase(supabase, user.id, caseId) : null;
    if (taskCase && "error" in taskCase) return NextResponse.json({ error: taskCase.error }, { status: taskCase.status });
    const readOnly = await refuseConsultationWrite(supabase, user.id, caseId);
    if (readOnly) return readOnly;
    const scope = taskCase
      ? { ok: true as const, firmId: taskCase.firmId }
      : await firmForRecord(supabase, user.id, { requestedScope: entityScope, userType: auth.userType });
    if (!scope.ok) return NextResponse.json({ error: scope.error }, { status: scope.status });
    const firmId = scope.firmId;
    const closed = taskNeedsOfficePlan({ caseId, assigneeUserId, callerId: user.id })
      ? await officeScopeRefusal(supabase, { id: user.id, userType: auth.userType }, "tasks", firmId, caseId) : null;
    if (closed) return closed;

    // The roster is read only when the body names someone other than the
    // caller; null and "myself" need no lookup.
    const namesOther = typeof assigneeUserId === "string" && assigneeUserId.trim() !== user.id;
    if (namesOther && (taskCase ? taskCase.isPrivate : !firmId && !!callerFirmId)) return NextResponse.json(
      { error: taskCase ? TASK_PRIVATE_CASE_AR : TASK_PERSONAL_AR }, { status: 400 },
    );
    const activeMemberIds = namesOther ? await readActiveFirmMemberIds(supabase, callerFirmId) : [];
    const parsedAssignee = validateTaskAssignee({
      assigneeId: assigneeUserId,
      callerId: user.id,
      firmMemberIds: activeMemberIds,
    });
    if (!parsedAssignee.ok) return NextResponse.json({ error: parsedAssignee.error }, { status: 400 });

    const metadata: Record<string, unknown> = {};
    if (caseRef && caseRef.trim()) metadata.caseRef = caseRef.trim();

    const { data, error } = await supabase
      .from("tasks")
      .insert({
        case_request_id: caseId || null,
        firm_id: firmId,
        owner_user_id: user.id,
        title: parsedTitle.value,
        description: notes?.trim() || "",
        priority: parsedPriority.value,
        category: parsedCategory.value,
        due_date: parsedDueDate.value,
        // Sent only when set: an unassigned task leaves the column to its default.
        ...(parsedAssignee.value !== null ? { assignee_user_id: parsedAssignee.value } : {}),
        metadata,
      })
      .select(TASK_SELECT)
      .single();

    if (error || !data) {
      return dbWriteErrorJson("lawyer/tasks POST", error);
    }

    let steps: TaskSubtask[] = [];
    if (initialSubtasks.length > 0) {
      const { data: stepRows, error: stepsError } = await supabase
        .from("task_steps")
        .insert(initialSubtasks.map((s, i) => ({ id: s.id, task_id: data.id, title: s.title, done: s.done, position: i })))
        .select("id, title, done");
      if (stepsError) {
        // The task itself is saved; a checklist that failed to attach is not
        // worth failing the whole create over. Logged, reported empty.
        console.error("[lawyer/tasks POST] initial task_steps insert failed:", stepsError.message);
      } else {
        steps = (stepRows ?? []).map((s) => ({ id: s.id, title: s.title, done: s.done }));
      }
    }

    await recordActivity({
      supabase,
      kind: RequestEvent.TASK_CREATED,
      ownerUserId: user.id,
      firmId,
      actorUserId: user.id,
      caseRequestId: caseId || null,
      subjectTable: "tasks",
      subjectId: data.id,
      payload: { title: parsedTitle.value },
    });

    // The same visibility rule as GET, against the roster the validation above
    // already read (the assignee was just checked to be in it, or the caller).
    const created = data as TaskRow;
    const visible = created.assignee_user_id
      ? namesVisibleTo({ ids: [created.assignee_user_id], callerId: user.id, firmMemberIds: activeMemberIds })
      : [];
    const assigneeName = visible.length > 0
      ? (await resolveDisplayNames(visible))[visible[0]] ?? null
      : null;
    return NextResponse.json({ data: toDto(created, steps, assigneeName) });
  } catch (err) {
    console.error("[lawyer/tasks POST] Unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/**
 * PATCH /api/v1/lawyer/tasks
 * Body: { taskId, status?, title?, priority?, category?, dueDate?, notes?, subtasks?, assigneeUserId? }
 *
 * `assigneeUserId`: absent leaves the assignee alone, null clears it, and an
 * id is checked exactly as POST checks it (`validateTaskAssignee`).
 *
 * Every field is its own column now, so — unlike the old jsonb-merge route —
 * this is a plain partial `.update()`: no read-before-write, and no risk of
 * one field's patch clobbering another's. `status → "done"` stamps
 * `completed_at`; moving off "done" clears it.
 *
 * The old `titleSkipped` protection (a task row could secretly BE a client's
 * own request, whose title the client sees, so renaming was refused) no
 * longer applies: every row in `public.tasks` is unambiguously a task. A
 * title edit here always lands.
 */
export async function PATCH(request: NextRequest) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    const { user, supabase } = auth;

    const body = await request.json();
    const { taskId, status, title, priority, category, dueDate, notes, subtasks, assigneeUserId } = body as {
      taskId?: string;
      status?: unknown;
      title?: unknown;
      priority?: unknown;
      category?: unknown;
      dueDate?: unknown;
      notes?: unknown;
      subtasks?: unknown;
      assigneeUserId?: unknown;
    };

    if (!taskId) {
      return NextResponse.json({ error: "taskId required" }, { status: 400 });
    }
    // A-01 (audit 2026-12-10): the owner edits everything; the colleague the
    // task is assigned to moves its status and ticks its steps; anyone else
    // who can merely see it is refused — with a reason, before any write.
    const { data: taskRow, error: readError } = await supabase
      .from("tasks")
      .select("owner_user_id, assignee_user_id, case_request_id, firm_id")
      .eq("id", taskId)
      .maybeSingle();
    if (readError) return dbErrorJson("lawyer/tasks PATCH read", readError);
    const sentFields = Object.entries({ status, title, priority, category, dueDate, notes, subtasks, assigneeUserId })
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key);
    const editRight = taskEditDecision({ row: taskRow, callerId: user.id, fields: sentFields });
    if (!editRight.ok) return NextResponse.json({ error: editRight.error }, { status: editRight.status });
    // ق٢٦-٤: handing a task to a colleague is the paid team; the rest of an edit is free.
    if (taskNeedsOfficePlan({ assigneeUserId, callerId: user.id })) {
      const locked = await officePlanRefusal(supabase, "tasks", auth.userType);
      if (locked) return locked;
    }

    const update: Record<string, unknown> = { updated_at: new Date().toISOString() };

    if (status !== undefined) {
      if (typeof status !== "string" || !VALID_STATUSES.has(status)) {
        return NextResponse.json(
          { error: `status must be one of: ${[...VALID_STATUSES].join(", ")}` },
          { status: 400 },
        );
      }
      update.status = status;
      update.completed_at = status === "done" ? new Date().toISOString() : null;
    }

    if (title !== undefined) {
      const parsed = validateTaskTitle(title);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      update.title = parsed.value;
    }

    if (priority !== undefined) {
      const parsed = validatePriority(priority);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      update.priority = parsed.value;
    }

    if (category !== undefined) {
      const parsed = validateCategory(category);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      update.category = parsed.value;
    }

    if (dueDate !== undefined) {
      const parsed = validateDueDate(dueDate);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      update.due_date = parsed.value;
    }

    if (notes !== undefined) {
      const parsed = validateNotes(notes);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      update.description = parsed.value;
    }

    if (assigneeUserId !== undefined) {
      const namesOther = typeof assigneeUserId === "string" && assigneeUserId.trim() !== user.id;
      // R30 Q17: the same refusal as on create, for a task on his private case.
      const linkedCaseId = (taskRow as { case_request_id?: string | null } | null)?.case_request_id ?? null;
      if (namesOther && linkedCaseId) {
        const taskCase = await readTaskCase(supabase, user.id, linkedCaseId);
        if ("error" in taskCase) return NextResponse.json({ error: taskCase.error }, { status: taskCase.status });
        if (taskCase.isPrivate) return NextResponse.json({ error: TASK_PRIVATE_CASE_AR }, { status: 400 });
      }
      const callerFirmId = namesOther ? await readCallerFirmId(supabase, user.id) : null;
      if (namesOther && !linkedCaseId && callerFirmId && !(taskRow as { firm_id?: string | null } | null)?.firm_id) {
        return NextResponse.json({ error: TASK_PERSONAL_AR }, { status: 400 });
      }
      const parsed = validateTaskAssignee({
        assigneeId: assigneeUserId,
        callerId: user.id,
        firmMemberIds: namesOther ? await readActiveFirmMemberIds(supabase, callerFirmId) : [],
      });
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      update.assignee_user_id = parsed.value;
    }

    let parsedSubtasks: TaskSubtask[] | null = null;
    if (subtasks !== undefined) {
      const parsed = validateSubtasks(subtasks);
      if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
      parsedSubtasks = parsed.value;
    }

    const hasFieldUpdate = Object.keys(update).length > 1; // more than just updated_at
    const hasSubtasksUpdate = parsedSubtasks !== null;

    if (!hasFieldUpdate && !hasSubtasksUpdate) {
      return NextResponse.json(
        { error: "taskId and at least one of status, title, priority, category, dueDate, notes, subtasks or assigneeUserId required" },
        { status: 400 },
      );
    }

    if (hasFieldUpdate) {
      // `.select()` after `.update()` returns the row in the same round trip
      // — needed for the activity event below (title, case link), not just
      // for its own sake.
      const { data: updated, error } = await supabase
        .from("tasks")
        .update(update)
        .eq("id", taskId)
        .eq(editRight.as === "owner" ? "owner_user_id" : "assignee_user_id", user.id)
        .select("id, title, case_request_id, firm_id")
        .maybeSingle();

      if (error) {
        return dbWriteErrorJson("lawyer/tasks PATCH", error);
      }
      // 0 rows: the task was reassigned or deleted between the read and the
      // write. Say so — the old route answered success here (A-01).
      if (!updated) {
        return NextResponse.json({ error: TASK_CHANGED_AR }, { status: 409 });
      }

      if (status !== undefined && updated) {
        await recordActivity({
          supabase,
          kind: RequestEvent.TASK_STATUS_CHANGED,
          ownerUserId: user.id,
          firmId: updated.firm_id,
          actorUserId: user.id,
          caseRequestId: updated.case_request_id,
          subjectTable: "tasks",
          subjectId: updated.id,
          payload: { title: updated.title, status },
        });
      }
    }

    if (hasSubtasksUpdate) {
      const steps = parsedSubtasks as TaskSubtask[];
      // Whole-checklist replace, same semantics the jsonb array always had
      // ("the checklist is replaced wholesale" — lawyerTasksService.ts).
      // Upsert-by-id first, THEN delete whatever is no longer in the list —
      // not delete-then-insert — so a failure here leaves the checklist
      // intact-but-stale rather than emptied.
      if (steps.length === 0) {
        const { error: delError } = await supabase.from("task_steps").delete().eq("task_id", taskId);
        if (delError) {
          console.error("[lawyer/tasks PATCH] clearing task_steps failed:", delError.message);
          return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
        }
      } else {
        const { error: upsertError } = await supabase
          .from("task_steps")
          .upsert(
            steps.map((s, i) => ({ id: s.id, task_id: taskId, title: s.title, done: s.done, position: i })),
            { onConflict: "id" },
          );
        if (upsertError) {
          console.error("[lawyer/tasks PATCH] task_steps upsert failed:", upsertError.message);
          return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
        }
        const { error: pruneError } = await supabase
          .from("task_steps")
          .delete()
          .eq("task_id", taskId)
          .not("id", "in", `(${steps.map((s) => `"${s.id}"`).join(",")})`);
        if (pruneError) {
          console.error("[lawyer/tasks PATCH] task_steps prune failed:", pruneError.message);
          // Not fatal: every step the caller sent IS saved correctly at this
          // point. A stray leftover row is a smaller failure than losing data.
        }
      }
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[lawyer/tasks PATCH] Unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
