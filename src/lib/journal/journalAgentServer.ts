/**
 * journalAgentServer.ts — the database and Storage side of the owner's
 * agent upload (batch l22). SERVER ONLY (service role). The rules are pure
 * in ./journalAgent.ts; the routes are /api/v1/integrations/journal/*,
 * /journal/[month]/[file] (the pictures) and the bulk admin route.
 */
import "server-only";
import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/featureFlags/featureFlagsServer";
import { issueTitleAr } from "./journal";
import {
  AGENT_LIMITS,
  JOURNAL_AGENT_FLAG,
  JOURNAL_MEDIA_BUCKET,
  checkAgentKey,
  planAgentEntry,
  planAgentIssue,
  sniffJournalImage,
  storageKeyForMediaPath,
  twinKey,
  type AgentEntry,
  type AgentEntryReport,
  type AgentIssueInput,
  type ExistingEntry,
} from "./journalAgent";

type Db = Awaited<ReturnType<typeof createServiceClient>>;

const NO_STORE = { "Cache-Control": "no-store" };

/** An agent-route JSON answer, never cached. */
export function agentJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

/**
 * The agent's gate, in this order so an unauthenticated caller learns
 * nothing about the switch: key not set on the server → 503 not_configured;
 * wrong / missing key → 401 unauthorized; the owner's switch off → 403
 * disabled. null = go on. The Authorization header is never logged.
 */
export async function agentGate(authorization: string | null): Promise<NextResponse | null> {
  const key = checkAgentKey(authorization, process.env.JOURNAL_AGENT_KEY);
  if (!key.ok) {
    return key.code === "not_configured"
      ? agentJson({ error: "رفع الوكيل غير مُعدّ على الخادم", code: "not_configured" }, 503)
      : agentJson({ error: "مفتاح غير صحيح", code: "unauthorized" }, 401);
  }
  if (!(await isFeatureOn(JOURNAL_AGENT_FLAG))) {
    return agentJson({ error: "رفع الوكيل موقوف من إدارة الموقع", code: "disabled" }, 403);
  }
  return null;
}

/** The request body as bytes, refused past `max` (Content-Length first, then while reading). */
export async function readBodyCapped(request: Request, max: number): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; status: 411 | 413 | 400 }> {
  const len = (request.headers.get("content-length") ?? "").trim();
  if (len && (!/^\d+$/.test(len))) return { ok: false, status: 400 };
  if (len && Number(len) > max) return { ok: false, status: 413 };
  if (!request.body) return { ok: true, bytes: new Uint8Array(0) };
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return { ok: false, status: 413 };
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return { ok: true, bytes: out };
}

// ── pictures in Storage ─────────────────────────────────────────────────────

/** "already exists" from Storage (same name = same bytes here). */
function isAlreadyExists(err: { message?: string; statusCode?: string | number } | null | undefined): boolean {
  if (!err) return false;
  const code = String((err as { statusCode?: unknown }).statusCode ?? "");
  return code === "409" || /already exists|duplicate/i.test(err.message ?? "");
}

export type MediaUpload = { ok: true; created: boolean } | { ok: false; reason: "bucket_missing" | "storage_error" };

/** Stores the picture at `key` once; a second upload of the same bytes is a success. */
export async function storeAgentMedia(key: string, bytes: Uint8Array, mime: string): Promise<MediaUpload> {
  const db = await createServiceClient();
  const up = await db.storage.from(JOURNAL_MEDIA_BUCKET).upload(key, bytes, { contentType: mime, upsert: false, cacheControl: "31536000" });
  if (!up.error) return { ok: true, created: true };
  if (isAlreadyExists(up.error as { message?: string })) return { ok: true, created: false };
  const msg = up.error.message ?? "";
  if (/bucket/i.test(msg) && /not found/i.test(msg)) return { ok: false, reason: "bucket_missing" };
  console.error("[journal-agent media] upload failed:", msg.slice(0, 120));
  return { ok: false, reason: "storage_error" };
}

/** The names stored for `month` (one list call), or null when it could not be read. */
export async function storedMediaNames(month: string): Promise<Set<string> | null> {
  const db = await createServiceClient();
  const { data, error } = await db.storage.from(JOURNAL_MEDIA_BUCKET).list(month, { limit: 1000 });
  if (error) return null;
  return new Set((data ?? []).map((o) => o.name));
}

/** One stored picture's bytes (≤ 2 MB, a real webp / png / jpg), or null — cut after `timeoutMs`. */
export async function downloadJournalMedia(key: string, timeoutMs = 5_000): Promise<{ bytes: Uint8Array; mime: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const db = await createServiceClient();
    const { data, error } = await db.storage.from(JOURNAL_MEDIA_BUCKET).download(key, {}, { signal: controller.signal });
    if (error || !data) return null;
    if (data.size > AGENT_LIMITS.imageMaxBytes) return null;
    const bytes = new Uint8Array(await data.arrayBuffer());
    const kind = sniffJournalImage(bytes);
    return kind && key.endsWith(`.${kind.ext}`) ? { bytes, mime: kind.mime } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// The PDF reads the same pictures again and again; names are content-hashed,
// so a fetched picture never changes. Small per-process cache.
const pdfCache = new Map<string, string>();

/**
 * For the PDF (its browser fetches nothing): every path not found by
 * `fromDisk` is fetched from Storage into a data: URI, in parallel, each cut
 * after 5 s. Paths that fail are simply absent (the PDF prints without them).
 */
export async function storedMediaDataUris(paths: ReadonlyArray<string | null | undefined>, fromDisk: (path: string) => string | null): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const wanted = [...new Set(paths.filter((p): p is string => typeof p === "string"))]
    .filter((p) => storageKeyForMediaPath(p) && fromDisk(p) === null)
    .slice(0, 60);
  await Promise.all(
    wanted.map(async (p) => {
      const hit = pdfCache.get(p);
      if (hit) {
        out.set(p, hit);
        return;
      }
      const got = await downloadJournalMedia(storageKeyForMediaPath(p)!);
      if (!got) return;
      const uri = `data:${got.mime};base64,${Buffer.from(got.bytes).toString("base64")}`;
      if (pdfCache.size >= 32) pdfCache.clear();
      pdfCache.set(p, uri);
      out.set(p, uri);
    }),
  );
  return out;
}

// ── entries ──────────────────────────────────────────────────────────────────

const EXISTING_COLUMNS =
  "id, status, title, published_on, issuing_body, source_url, impact_lines, badge, effective_on, section_code, image_path, library_links, is_featured, source_key";

type DbError = { code?: string | null; message?: string } | null;

/** Each key's row and the status of the issue it is in. */
async function readExisting(db: Db, keys: string[]): Promise<{ rows: Map<string, ExistingEntry>; error: DbError }> {
  const rows = new Map<string, ExistingEntry>();
  if (keys.length === 0) return { rows, error: null };
  const { data, error } = await db.from("journal_entries").select(EXISTING_COLUMNS).in("source_key", keys);
  if (error) return { rows, error };
  const list = (data ?? []) as unknown as Array<Omit<ExistingEntry, "issue_status"> & { source_key: string }>;
  const statusByEntry = await issueStatusByEntry(db, list.map((r) => r.id));
  if ("error" in statusByEntry) return { rows, error: statusByEntry.error };
  for (const r of list) rows.set(r.source_key, { ...r, issue_status: statusByEntry.map.get(r.id) ?? null });
  return { rows, error: null };
}

/** entry id → the status of the issue it is in. */
export async function issueStatusByEntry(db: Db, ids: string[]): Promise<{ map: Map<string, string> } | { error: DbError }> {
  const map = new Map<string, string>();
  if (ids.length === 0) return { map };
  const { data: links, error } = await db.from("journal_issue_entries").select("entry_id, issue_id").in("entry_id", ids);
  if (error) return { error };
  const l = (links ?? []) as Array<{ entry_id: string; issue_id: string }>;
  const issueIds = [...new Set(l.map((x) => x.issue_id))];
  if (issueIds.length === 0) return { map };
  const { data: issues, error: iErr } = await db.from("journal_issues").select("id, status").in("id", issueIds);
  if (iErr) return { error: iErr };
  const st = new Map(((issues ?? []) as Array<{ id: string; status: string }>).map((i) => [i.id, i.status]));
  for (const x of l) map.set(x.entry_id, st.get(x.issue_id) ?? "draft");
  return { map };
}

/** Typed-in entries (no key) of the month, as twin keys (date|title). */
async function typedInTwins(db: Db, month: string, nextMonthStart: string): Promise<{ set: Set<string>; error: DbError }> {
  const { data, error } = await db
    .from("journal_entries").select("title, published_on")
    .is("source_key", null).gte("published_on", `${month}-01`).lt("published_on", nextMonthStart).limit(2000);
  if (error) return { set: new Set(), error };
  return { set: new Set(((data ?? []) as Array<{ title: string; published_on: string }>).map((r) => twinKey(r.published_on, r.title))), error: null };
}

export interface UpsertOutcome {
  ok: boolean;
  results: AgentEntryReport[];
  error?: DbError;
}

const KEPT: AgentEntryReport["message"] = "الخبر معتمد أو داخل عدد معتمد — لم يُغيَّر";

/**
 * Applies the plan of each valid entry (planAgentEntry). Writes are guarded
 * by the state they were planned on: an insert is ON CONFLICT DO NOTHING, an
 * update touches a row only while it is still a draft; a write that touched
 * nothing re-reads the row and reports what it now is.
 */
export async function upsertAgentEntries(db: Db, month: string, nextMonthStart: string, entries: AgentEntry[]): Promise<UpsertOutcome> {
  const results: AgentEntryReport[] = [];
  const existing = await readExisting(db, entries.map((e) => e.source_key));
  if (existing.error) return { ok: false, results, error: existing.error };
  const twins = await typedInTwins(db, month, nextMonthStart);
  if (twins.error) return { ok: false, results, error: twins.error };

  for (const entry of entries) {
    const key = entry.source_key;
    const plan = planAgentEntry(entry, existing.rows.get(key) ?? null, twins.set.has(twinKey(entry.input.published_on, entry.input.title)));
    if (plan.action === "none") {
      results.push(
        plan.result === "kept_approved"
          ? { source_key: key, result: "kept_approved", error: "approved_locked", message: KEPT }
          : plan.result === "skipped_duplicate"
            ? { source_key: key, result: "skipped_duplicate", error: "typed_in_twin", message: "خبر مُدخل يدوياً بالعنوان والتاريخ نفسيهما موجود — لم يُكرَّر" }
            : { source_key: key, result: "unchanged" },
      );
      continue;
    }
    if (plan.action === "insert") {
      const { data, error } = await db
        .from("journal_entries")
        .upsert(plan.row, { onConflict: "source_key", ignoreDuplicates: true })
        .select("id");
      if (error) {
        results.push({ source_key: key, result: "invalid", error: "db_refused", message: "رفضت قاعدة البيانات الخبر" });
        console.error("[journal-agent entries] insert", error.code ?? "no-code");
        continue;
      }
      if ((data ?? []).length === 0) {
        results.push({ source_key: key, result: "kept_approved", error: "concurrent_write", message: "أُنشئ الخبر للتو بطلب آخر — أعد الإرسال لتحديثه" });
        continue;
      }
      results.push({ source_key: key, result: "inserted" });
      continue;
    }
    const { data, error } = await db
      .from("journal_entries")
      .update(plan.patch)
      .eq("id", plan.id)
      .eq("status", "draft")
      .select("id");
    if (error) {
      results.push({ source_key: key, result: "invalid", error: "db_refused", message: "رفضت قاعدة البيانات الخبر" });
      console.error("[journal-agent entries] update", error.code ?? "no-code");
      continue;
    }
    results.push((data ?? []).length ? { source_key: key, result: "updated" } : { source_key: key, result: "kept_approved", error: "approved_locked", message: KEPT });
  }
  return { ok: true, results };
}

// ── the month's issue ───────────────────────────────────────────────────────

export type IssueOutcome = { result: "inserted" | "updated" | "unchanged" | "kept_approved" } | { result: "invalid"; error: string };

/** The agent's `issue` object for the month (planAgentIssue). */
export async function upsertAgentIssue(db: Db, periodMonth: string, input: AgentIssueInput): Promise<IssueOutcome> {
  const { data, error } = await db
    .from("journal_issues").select("id, status, title, cover_path, banner_path, social_path").eq("period_month", periodMonth).maybeSingle();
  if (error) return { result: "invalid", error: "db_refused" };
  const plan = planAgentIssue(input, data as Parameters<typeof planAgentIssue>[1], periodMonth, issueTitleAr(periodMonth));
  if (plan.action === "none") return { result: plan.result };
  if (plan.action === "insert") {
    const ins = await db.from("journal_issues").upsert(plan.row, { onConflict: "period_month", ignoreDuplicates: true }).select("id");
    if (ins.error) return { result: "invalid", error: "db_refused" };
    return (ins.data ?? []).length ? { result: "inserted" } : { result: "kept_approved" };
  }
  const up = await db.from("journal_issues").update(plan.patch).eq("id", plan.id).eq("status", "draft").select("id");
  if (up.error) return { result: "invalid", error: "db_refused" };
  return (up.data ?? []).length ? { result: "updated" } : { result: "kept_approved" };
}
