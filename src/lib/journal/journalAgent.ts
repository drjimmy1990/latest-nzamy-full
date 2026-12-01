/**
 * journalAgent.ts — the owner's agent uploads «المجلة التشريعية» news as
 * DRAFTS (batch l22, owner 2026-12-01: «الوكيل يرفع أخبار الشهر وصورها،
 * وأنا أعتمد الكل بضغطة أو أحذفها أو أوقف الرفع»).
 *
 * Pure: no I/O but node:crypto, relative imports only, so `node --test`
 * loads it. The database and Storage side is journalAgentServer.ts; the
 * routes are /api/v1/integrations/journal/* and the bulk admin route.
 *
 *   KEY      env JOURNAL_AGENT_KEY (≥ 32 characters), sent as
 *            `Authorization: Bearer <key>`; SHA-256 digests compared with
 *            timingSafeEqual. Missing / short env → not_configured (closed).
 *   PICTURE  one raw image per request, ≤ 2 MB, type read from the BYTES
 *            (webp / png / jpg); stored in the private bucket journal-media
 *            at <YYYY-MM>/<base>_<8 hex of sha256>.<ext>, served at
 *            /journal/<YYYY-MM>/<file> (content-hashed: same bytes → same
 *            path, a new picture → a new path).
 *   ENTRIES  upsert by source_key with the loader's rules (20261220_61):
 *            new → draft; existing draft → refreshed (stays a draft);
 *            approved, or inside an approved / sending / sent issue → never
 *            touched («kept_approved»). The agent can never approve nor
 *            return anything to draft.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import {
  cleanMediaPath,
  isIsoDay,
  parseEntryInput,
  periodFromMonthInput,
  shiftMonthStart,
  type JournalEntryInput,
} from "./journal.ts";

// ── switch, bucket, limits ───────────────────────────────────────────────────

/** The feature flag the owner switches off in /dashboard/admin/features (default ON). */
export const JOURNAL_AGENT_FLAG = "journal_agent_ingest" as const;

/** The private Storage bucket of uploaded pictures (20261222_10). */
export const JOURNAL_MEDIA_BUCKET = "journal-media";

export const AGENT_LIMITS = Object.freeze({
  keyMin: 32,
  /** Same as the PDF's MAX_BYTES (journalMedia.ts) and the bucket's limit. */
  imageMaxBytes: 2 * 1024 * 1024,
  entriesMax: 40,
  /** A JSON body of 40 full entries stays far below this. */
  jsonMaxBytes: 1024 * 1024,
  /** base + "_" + 8 hex ≤ 80 (the database's [a-z0-9_]{1,80}). */
  baseMax: 71,
});

// ── the key ──────────────────────────────────────────────────────────────────

export type AgentKeyCheck = { ok: true } | { ok: false; code: "not_configured" | "unauthorized" };

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();

/**
 * The Authorization header against env JOURNAL_AGENT_KEY. A missing or short
 * env key closes the door (not_configured) whatever is sent; the comparison
 * is of SHA-256 digests (equal length) with timingSafeEqual.
 */
export function checkAgentKey(authorization: string | null | undefined, envKey: string | null | undefined): AgentKeyCheck {
  const expected = (envKey ?? "").trim();
  if (expected.length < AGENT_LIMITS.keyMin) return { ok: false, code: "not_configured" };
  const m = /^Bearer\s+(\S+)\s*$/i.exec(authorization ?? "");
  if (!m) return { ok: false, code: "unauthorized" };
  const sent = m[1];
  const same = timingSafeEqual(digest(sent), digest(expected));
  return same && sent.length >= AGENT_LIMITS.keyMin ? { ok: true } : { ok: false, code: "unauthorized" };
}

/** True when the server has a usable key (the admin page shows «مفعّل» — never the key). */
export function agentKeyConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return (env.JOURNAL_AGENT_KEY ?? "").trim().length >= AGENT_LIMITS.keyMin;
}

// ── pictures ─────────────────────────────────────────────────────────────────

export type JournalImageExt = "webp" | "png" | "jpg";

export const JOURNAL_IMAGE_MIME: Readonly<Record<JournalImageExt, string>> = Object.freeze({
  webp: "image/webp",
  png: "image/png",
  jpg: "image/jpeg",
});

/** The picture's type from its first bytes (never the name or Content-Type), or null. */
export function sniffJournalImage(bytes: Uint8Array): { ext: JournalImageExt; mime: string } | null {
  const b = bytes;
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
    return { ext: "webp", mime: JOURNAL_IMAGE_MIME.webp };
  }
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
      b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) {
    return { ext: "png", mime: JOURNAL_IMAGE_MIME.png };
  }
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
    return { ext: "jpg", mime: JOURNAL_IMAGE_MIME.jpg };
  }
  return null;
}

/** "YYYY-MM" (a real month 1900–2200), else null. */
export function parseAgentMonth(v: unknown): string | null {
  return periodFromMonthInput(v) ? (v as string) : null;
}

const BASE = new RegExp(`^[a-z0-9][a-z0-9_]{0,${AGENT_LIMITS.baseMax - 1}}$`);

/** The agent's file base name ([a-z0-9_], ≤ 71, starts with a letter or digit), else null — refused, never truncated. */
export function parseAgentBase(v: unknown): string | null {
  return typeof v === "string" && BASE.test(v) ? v : null;
}

/** The stored name: <base>_<first 8 hex of the bytes' SHA-256>.<ext>. */
export function agentMediaFileName(base: string, bytes: Uint8Array, ext: JournalImageExt): string {
  const hex8 = createHash("sha256").update(bytes).digest("hex").slice(0, 8);
  return `${base}_${hex8}.${ext}`;
}

/** The site path of a stored picture: /journal/<YYYY-MM>/<file> (passes JOURNAL_MEDIA_PATH). */
export function agentMediaSitePath(month: string, file: string): string {
  return `/journal/${month}/${file}`;
}

/** A /journal/<YYYY-MM>/<file> path → its key in the bucket "<YYYY-MM>/<file>", or null. */
export function storageKeyForMediaPath(path: unknown): string | null {
  const clean = cleanMediaPath(path);
  return clean ? clean.slice("/journal/".length) : null;
}

/** The picture route's two segments → the bucket key, or null (anything else is a 404). */
export function storageKeyForSegments(month: unknown, file: unknown): string | null {
  if (typeof month !== "string" || typeof file !== "string") return null;
  return storageKeyForMediaPath(`/journal/${month}/${file}`);
}

/** The content type a stored key is served with (from its checked extension). */
export function mimeForMediaKey(key: string): string | null {
  const ext = key.slice(key.lastIndexOf(".") + 1) as JournalImageExt;
  return Object.hasOwn(JOURNAL_IMAGE_MIME, ext) ? JOURNAL_IMAGE_MIME[ext] : null;
}

/** True when a picture path belongs to `month` (/journal/<month>/…). */
export function mediaPathInMonth(path: string, month: string): boolean {
  return cleanMediaPath(path) === path && path.startsWith(`/journal/${month}/`);
}

// ── entries ──────────────────────────────────────────────────────────────────

/** Same rule as the database check journal_entries_source_key_check. */
export const SOURCE_KEY = /^[a-z0-9][a-z0-9_./-]{0,119}$/;

export type AgentEntryResult = "inserted" | "updated" | "unchanged" | "kept_approved" | "skipped_duplicate" | "invalid";

export interface AgentEntryReport {
  source_key: string | null;
  result: AgentEntryResult;
  /** A stable code for the agent (invalid / skipped_duplicate / kept_approved). */
  error?: string;
  /** The same in plain Arabic. */
  message?: string;
}

/** One entry as the agent may set it: the admin form's fields, validated by parseEntryInput, plus its key. */
export interface AgentEntry {
  source_key: string;
  input: JournalEntryInput;
}

export type AgentEntryParse = { ok: true; value: AgentEntry } | { ok: false; key: string | null; code: string; message: string };

/** The fields the agent may send (anything else — status, approved_*, id — is ignored, never written). */
const AGENT_FIELDS = [
  "title", "published_on", "issuing_body", "source_url", "impact_lines", "badge",
  "effective_on", "section_code", "image_path", "library_links", "is_featured",
] as const;

/**
 * One raw entry → a valid AgentEntry for `month`, or the reason. The fields
 * are copied by name (so status / approved_by can never ride along), checked
 * by parseEntryInput exactly as the admin form, then: published_on inside
 * `month`, and the picture (if any) under /journal/<month>/.
 */
export function parseAgentEntry(raw: unknown, month: string): AgentEntryParse {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, key: null, code: "not_an_object", message: "كل خبر كائن JSON" };
  const r = raw as Record<string, unknown>;
  const key = typeof r.source_key === "string" ? r.source_key.trim() : "";
  if (!SOURCE_KEY.test(key)) {
    return { ok: false, key: key || null, code: "bad_source_key", message: "المفتاح source_key مطلوب: حروف إنجليزية صغيرة وأرقام و _ . / - (١٢٠ حرفاً على الأكثر)" };
  }
  const picked: Record<string, unknown> = {};
  for (const f of AGENT_FIELDS) if (Object.hasOwn(r, f)) picked[f] = r[f];
  const parsed = parseEntryInput(picked, false);
  if (!parsed.ok) return { ok: false, key, code: "invalid_field", message: parsed.error };
  const input = parsed.value as JournalEntryInput;
  const start = `${month}-01`;
  const end = shiftMonthStart(start, 1);
  if (!isIsoDay(input.published_on) || input.published_on < start || input.published_on >= end) {
    return { ok: false, key, code: "published_on_outside_month", message: `تاريخ الخبر خارج شهر ${month}` };
  }
  if (input.image_path && !mediaPathInMonth(input.image_path, month)) {
    return { ok: false, key, code: "image_outside_month", message: `الصورة يجب أن تكون تحت /journal/${month}/` };
  }
  return { ok: true, value: { source_key: key, input } };
}

/** What the database holds for one key (and the issue it sits in). */
export interface ExistingEntry {
  id: string;
  status: string;
  title: string;
  published_on: string;
  issuing_body: string | null;
  source_url: string | null;
  impact_lines: string[] | null;
  badge: string | null;
  effective_on: string | null;
  section_code: string | null;
  image_path: string | null;
  library_links: unknown;
  is_featured: boolean | null;
  /** Status of the issue the entry is in, or null. */
  issue_status: string | null;
}

/** A value in a canonical form: object keys sorted, undefined dropped (Postgres re-orders jsonb keys). */
function canon(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as Record<string, unknown>).sort()) {
      const x = (v as Record<string, unknown>)[k];
      if (x !== undefined) out[k] = canon(x);
    }
    return out;
  }
  return v === undefined ? null : v;
}

const sameValue = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

/** True when the stored draft already says exactly what the agent sends. */
export function entryMatches(existing: ExistingEntry, input: JournalEntryInput): boolean {
  return (
    existing.title === input.title &&
    existing.published_on === input.published_on &&
    (existing.issuing_body ?? null) === input.issuing_body &&
    (existing.source_url ?? null) === input.source_url &&
    sameValue(existing.impact_lines ?? [], input.impact_lines) &&
    (existing.badge ?? null) === input.badge &&
    (existing.effective_on ?? null) === input.effective_on &&
    (existing.section_code ?? null) === input.section_code &&
    (existing.image_path ?? null) === input.image_path &&
    sameValue(existing.library_links ?? [], input.library_links) &&
    (existing.is_featured === true) === input.is_featured
  );
}

/** Locked: approved, or inside an issue that is no longer a draft. */
export function entryLocked(e: Pick<ExistingEntry, "status" | "issue_status">): boolean {
  return e.status !== "draft" || (e.issue_status !== null && e.issue_status !== "draft");
}

export type AgentEntryPlan =
  | { action: "insert"; row: Record<string, unknown> }
  | { action: "update"; id: string; patch: Record<string, unknown> }
  | { action: "none"; result: "unchanged" | "kept_approved" | "skipped_duplicate" };

/**
 * THE rule for one key. The written row is built from the validated input
 * only: status is always 'draft' on insert and never part of an update, so
 * the agent can neither approve nor un-approve. A typed-in entry (no key)
 * with the same title and date → skipped_duplicate (the loader's twin rule).
 */
export function planAgentEntry(entry: AgentEntry, existing: ExistingEntry | null, typedInTwin: boolean): AgentEntryPlan {
  if (existing) {
    if (entryLocked(existing)) return { action: "none", result: "kept_approved" };
    if (entryMatches(existing, entry.input)) return { action: "none", result: "unchanged" };
    return { action: "update", id: existing.id, patch: { ...entry.input } };
  }
  if (typedInTwin) return { action: "none", result: "skipped_duplicate" };
  return { action: "insert", row: { ...entry.input, source_key: entry.source_key, status: "draft" } };
}

/** The twin key of a typed-in entry: its date and its title, whitespace-collapsed. */
export function twinKey(publishedOn: string, title: string): string {
  return `${publishedOn}|${title.replace(/\s+/g, " ").trim()}`;
}

// ── the month's issue (cover / banner / share card) ─────────────────────────

export interface AgentIssueInput {
  title?: string;
  cover_path?: string | null;
  banner_path?: string | null;
  social_path?: string | null;
}

export type AgentIssueParse = { ok: true; value: AgentIssueInput } | { ok: false; code: string; textAr: string };

/** The optional `issue` object: a title (3–200) and pictures under /journal/<month>/ ("" or null clears one). */
export function parseAgentIssue(raw: unknown, month: string): AgentIssueParse {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, code: "issue_not_an_object", textAr: "حقل issue كائن JSON" };
  const r = raw as Record<string, unknown>;
  const out: AgentIssueInput = {};
  if (Object.hasOwn(r, "title") && r.title !== null && r.title !== undefined && r.title !== "") {
    const t = typeof r.title === "string" ? r.title.replace(/\s+/g, " ").trim() : "";
    if (t.length < 3 || t.length > 200) return { ok: false, code: "issue_bad_title", textAr: "عنوان العدد من ٣ إلى ٢٠٠ حرف" };
    out.title = t;
  }
  for (const k of ["cover_path", "banner_path", "social_path"] as const) {
    if (!Object.hasOwn(r, k)) continue;
    const v = r[k];
    if (v === null || v === "") {
      out[k] = null;
      continue;
    }
    if (typeof v !== "string" || !mediaPathInMonth(v.trim(), month)) {
      return { ok: false, code: "issue_bad_media_path", textAr: `${k}: مسار صورة تحت /journal/${month}/` };
    }
    out[k] = v.trim();
  }
  return { ok: true, value: out };
}

export type AgentIssuePlan =
  | { action: "insert"; row: Record<string, unknown> }
  | { action: "update"; id: string; patch: Record<string, unknown> }
  | { action: "none"; result: "unchanged" | "kept_approved" };

/** The month's issue: missing → a DRAFT; a draft → the sent fields refreshed; approved / sending / sent → untouched. */
export function planAgentIssue(
  input: AgentIssueInput,
  existing: { id: string; status: string; title: string; cover_path: string | null; banner_path: string | null; social_path: string | null } | null,
  periodMonth: string,
  defaultTitle: string,
): AgentIssuePlan {
  if (!existing) {
    return { action: "insert", row: { period_month: periodMonth, title: input.title ?? defaultTitle, status: "draft", ...pickIssueMedia(input) } };
  }
  if (existing.status !== "draft") return { action: "none", result: "kept_approved" };
  const patch: Record<string, unknown> = {};
  if (input.title !== undefined && input.title !== existing.title) patch.title = input.title;
  for (const k of ["cover_path", "banner_path", "social_path"] as const) {
    if (input[k] !== undefined && (input[k] ?? null) !== (existing[k] ?? null)) patch[k] = input[k] ?? null;
  }
  return Object.keys(patch).length ? { action: "update", id: existing.id, patch } : { action: "none", result: "unchanged" };
}

function pickIssueMedia(input: AgentIssueInput): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const k of ["cover_path", "banner_path", "social_path"] as const) if (input[k] !== undefined) out[k] = input[k] ?? null;
  return out;
}

// ── the owner's bulk actions ─────────────────────────────────────────────────

export type BulkAction = "approve_drafts" | "delete_drafts";

export interface BulkRow {
  id: string;
  status: string;
  published_on: string;
  /** The issue the entry is in (null: none) and that issue's status. */
  issue_id: string | null;
  issue_status: string | null;
}

/**
 * Which drafts of `month` the owner's «اعتماد الكل» / «حذف الكل» acts on.
 *   approve: every draft of the month except one inside a non-draft issue
 *            (the same lock as the single approve — 409 there);
 *   delete:  only drafts that are in NO issue at all.
 * Anything else is counted as skipped (never touched).
 */
export function planBulk(rows: readonly BulkRow[], month: string, action: BulkAction): { act: string[]; skipped: string[] } {
  const start = `${month}-01`;
  const end = shiftMonthStart(start, 1);
  const act: string[] = [];
  const skipped: string[] = [];
  for (const r of rows) {
    if (r.status !== "draft" || !(r.published_on >= start && r.published_on < end)) continue;
    const ok = action === "approve_drafts" ? !(r.issue_id && r.issue_status !== "draft") : !r.issue_id;
    (ok ? act : skipped).push(r.id);
  }
  return { act, skipped };
}

/** The update the single approve writes (PATCH {action:"approve"}) — shared so the bulk path writes the same. */
export function approveUpdate(actorId: string, nowIso: string): { status: "approved"; approved_by: string; approved_at: string } {
  return { status: "approved", approved_by: actorId, approved_at: nowIso };
}
