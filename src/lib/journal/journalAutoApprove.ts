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
 * system as the actor (approved_by null) and three more refusals:
 *   CLEAN  the draft must still pass the admin form's own rules
 *          (parseEntryInput) — a row that would not save is never published;
 *   HELD   a draft an admin RETURNED to draft — «إعادة إلى مسودة», or an
 *          edit of an approved item — stays a draft, even if it was edited
 *          afterwards (q٤٢, l26: «أي خبر يعيده مشرف لمسودة لا يُعاد اعتماده
 *          تلقائياً»): its returned_at stamp (20261226_20) or any audit row
 *          that returned it (heldFromAudit);
 *   GATED  (l26) only a draft the journal gate approved — both layers passed
 *          (auto_review_state = 'approved', journalGate.ts / journalAiReview.ts).
 *          Pending, held, never gated (typed in) or unknown (20261226_20 not
 *          run) → not approved here.
 */
import { parseEntryInput } from "./journal.ts";
import { planBulk, type BulkRow } from "./journalAgent.ts";
import { AUTO_FIRST_PERIOD } from "./journalAuto.ts";

/** The admin form's fields of a stored row (ENTRY_COLUMNS). */
export interface EntryFields {
  title?: unknown;
  published_on: string;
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

/** A draft as the build step reads it (ENTRY_COLUMNS + the gate's columns) plus its issue's status. */
export interface AutoDraftRow extends BulkRow, EntryFields {
  /** 20261226_20 (ENTRY_GATE_COLUMNS); undefined when the columns are not there yet. */
  auto_review_state?: unknown;
  returned_at?: unknown;
}

/** A stored row → the admin form's fields, so parseEntryInput judges it exactly as a save would. */
export function entryInputOf(row: EntryFields): Record<string, unknown> {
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
  /** admin_audit_events.metadata; the edit of an approved item carries returned_to_draft: true (l26). */
  metadata?: unknown;
}

/** True when this audit row returned an item to draft. */
function returnsToDraft(e: AuditEventRow): boolean {
  if (e.action === "journal_entry_unapprove") return true;
  const m = e.metadata;
  return e.action === "journal_entry_update" && !!m && typeof m === "object" && (m as Record<string, unknown>).returned_to_draft === true;
}

/**
 * The entries an admin EVER returned to draft: an «إعادة إلى مسودة»
 * (journal_entry_unapprove), or an edit of an approved item (l26: its audit
 * row says returned_to_draft). Whatever came after — an edit, even an
 * approval and a second return — does not release it (q٤٢, Review Focus 4).
 */
export function heldFromAudit(events: readonly AuditEventRow[]): Set<string> {
  const held = new Set<string>();
  for (const e of events) if (e.target_id && returnsToDraft(e)) held.add(e.target_id);
  return held;
}

export interface AutoApprovePlan {
  approve: string[];
  /** In an approved / sent issue (the admin's lock). */
  locked: string[];
  /** Returned to draft by an admin (returned_at, or the audit trail). */
  held: string[];
  /** Not approved by the journal gate (pending, held, never gated, or the columns missing). */
  ungated: string[];
  /** Would not pass the admin form. */
  unclean: string[];
}

/** Which drafts of `month` (YYYY-MM) the build step approves. */
export function planAutoApprove(rows: readonly AutoDraftRow[], month: string, held: ReadonlySet<string>): AutoApprovePlan {
  const bulk = planBulk(rows, month, "approve_drafts");
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out: AutoApprovePlan = { approve: [], locked: [...bulk.skipped], held: [], ungated: [], unclean: [] };
  for (const id of bulk.act) {
    const row = byId.get(id);
    if (!row) continue;
    if (held.has(id) || (row.returned_at !== null && row.returned_at !== undefined)) out.held.push(id);
    else if (row.auto_review_state !== "approved") out.ungated.push(id);
    else if (!draftIsClean(row)) out.unclean.push(id);
    else out.approve.push(id);
  }
  return out;
}

/**
 * The admin's own «اعتماد كل المسودات» button (entries/bulk, l26): a draft the
 * journal gate HELD, or one an admin ever RETURNED to draft, is approved one
 * by one after a look, never in a bulk press. Pending and never-gated drafts
 * (typed in) stay bulk-approvable: the press is an admin's approval.
 * November 2026 and before stay the operator's, untouched by the gate: never
 * excluded. Columns missing (20261226_20 not run) → nothing excluded.
 */
export function bulkApproveExcluded(row: { published_on: string; auto_review_state?: unknown; returned_at?: unknown }): boolean {
  if (row.published_on < AUTO_FIRST_PERIOD) return false;
  return row.auto_review_state === "held" || (row.returned_at !== null && row.returned_at !== undefined);
}

/** The system's approval write: the approved stamp with no admin (the audit row names the system). */
export function autoApproveUpdate(nowIso: string): { status: "approved"; approved_by: null; approved_at: string } {
  return { status: "approved", approved_by: null, approved_at: nowIso };
}
