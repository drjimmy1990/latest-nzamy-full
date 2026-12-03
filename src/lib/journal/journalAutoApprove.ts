/**
 * journalAutoApprove.ts — which drafts the build step approves on its own
 * (batch l23, owner 1-Dec §٢ ENH-17). Pure, relative imports only, so
 * `node --test` loads it (server and tests only: journalAgent.ts imports
 * node:crypto, so client pages import ./journalAuto.ts instead).
 *
 * THE SAME SET AS THE OWNER'S «اعتماد كل المسودات» for the month (planBulk:
 * every draft whose date falls in the month, except one inside an approved /
 * sent issue), the same write (the approved stamp, guarded on status =
 * 'draft') and the same audit action (journal_entry_approve) — with the
 * system as the actor (approved_by null) and two more refusals:
 *   CLEAN  the draft must still pass the admin form's own rules
 *          (parseEntryInput) — a row that would not save is never published;
 *   HELD   a draft an admin explicitly RETURNED to draft («إعادة إلى مسودة»:
 *          its latest journal_entry_* audit row is journal_entry_unapprove)
 *          stays a draft — that press means «not this one».
 */
import { parseEntryInput } from "./journal.ts";
import { planBulk, type BulkRow } from "./journalAgent.ts";

/** A draft as the build step reads it (ENTRY_COLUMNS) plus its issue's status. */
export interface AutoDraftRow extends BulkRow {
  title?: unknown;
  issuing_body?: unknown;
  source_url?: unknown;
  impact_lines?: unknown;
  badge?: unknown;
  effective_on?: unknown;
  section_code?: unknown;
  image_path?: unknown;
  library_links?: unknown;
  is_featured?: unknown;
}

/** A stored row → the admin form's fields, so parseEntryInput judges it exactly as a save would. */
export function entryInputOf(row: AutoDraftRow): Record<string, unknown> {
  return {
    title: row.title,
    published_on: row.published_on,
    issuing_body: row.issuing_body ?? "",
    source_url: row.source_url ?? "",
    impact_lines: row.impact_lines ?? [],
    badge: row.badge ?? null,
    effective_on: row.effective_on ?? null,
    section_code: row.section_code ?? null,
    image_path: row.image_path ?? "",
    library_links: row.library_links ?? [],
    is_featured: row.is_featured === true,
  };
}

/** True when the draft would pass the admin form unchanged. */
export function draftIsClean(row: AutoDraftRow): boolean {
  return parseEntryInput(entryInputOf(row)).ok;
}

export interface AuditEventRow {
  target_id: string | null;
  action: string;
  created_at: string;
}

/**
 * The entries whose LATEST journal_entry_* audit row is an admin's
 * «إعادة إلى مسودة» (journal_entry_unapprove). Ties keep the later row of
 * the input (the reader orders by created_at).
 */
export function heldFromAudit(events: readonly AuditEventRow[]): Set<string> {
  const latest = new Map<string, AuditEventRow>();
  for (const e of events) {
    if (!e.target_id || !e.action.startsWith("journal_entry_")) continue;
    const prev = latest.get(e.target_id);
    if (!prev || Date.parse(e.created_at) >= Date.parse(prev.created_at)) latest.set(e.target_id, e);
  }
  const held = new Set<string>();
  for (const [id, e] of latest) if (e.action === "journal_entry_unapprove") held.add(id);
  return held;
}

export interface AutoApprovePlan {
  approve: string[];
  /** In an approved / sent issue (the admin's lock). */
  locked: string[];
  /** Returned to draft by an admin. */
  held: string[];
  /** Would not pass the admin form. */
  unclean: string[];
}

/** Which drafts of `month` (YYYY-MM) the build step approves. */
export function planAutoApprove(rows: readonly AutoDraftRow[], month: string, held: ReadonlySet<string>): AutoApprovePlan {
  const bulk = planBulk(rows, month, "approve_drafts");
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out: AutoApprovePlan = { approve: [], locked: [...bulk.skipped], held: [], unclean: [] };
  for (const id of bulk.act) {
    const row = byId.get(id);
    if (!row) continue;
    if (held.has(id)) out.held.push(id);
    else if (!draftIsClean(row)) out.unclean.push(id);
    else out.approve.push(id);
  }
  return out;
}

/** The system's approval write: the approved stamp with no admin (the audit row names the system). */
export function autoApproveUpdate(nowIso: string): { status: "approved"; approved_by: null; approved_at: string } {
  return { status: "approved", approved_by: null, approved_at: nowIso };
}
