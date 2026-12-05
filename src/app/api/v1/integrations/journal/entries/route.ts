import { NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { shiftMonthStart } from "@/lib/journal/journal";
import { isJournalSchemaMissing } from "@/lib/journal/journalServer";
import {
  AGENT_LIMITS,
  parseAgentEntry,
  parseAgentIssue,
  parseAgentMonth,
  storageKeyForMediaPath,
  type AgentEntry,
  type AgentEntryReport,
} from "@/lib/journal/journalAgent";
import { agentGate, agentJson, readBodyCapped, storedMediaNames, upsertAgentEntries, upsertAgentIssue } from "@/lib/journal/journalAgentServer";
import { gateUploadedEntries } from "@/lib/journal/journalGateServer";
import { mediaFileFor } from "@/lib/journal/journalMediaPath";
import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * /api/v1/integrations/journal/entries — the owner's agent uploads the
 * month's «المجلة التشريعية» news as DRAFTS (batch l22). Auth: Bearer
 * JOURNAL_AGENT_KEY + the switch journal_agent_ingest (agentGate).
 *
 * POST {month:"YYYY-MM", entries:[…≤40], issue?:{title?,cover_path?,banner_path?,social_path?}}
 *   Each entry: source_key (its stable key) + the admin form's fields,
 *   validated by parseEntryInput; published_on inside `month`; a picture
 *   under /journal/<month>/ that exists (a site file or an uploaded one).
 *   Upsert by source_key with the loader's rules (20261220_61): new → draft;
 *   a draft → refreshed; approved / in an approved or sent issue → never
 *   touched (kept_approved). The agent never approves, never un-approves.
 *   Per-entry results; one entry's failure does not stop the others.
 *   Then Layer 1 of the journal gate (l26, journalGateServer.ts) on what was
 *   written: gate.entries[] says pending (the model checks follow, hourly)
 *   or held (with the rule codes). Approval is the hourly sweep's, never the
 *   upload's; gate.state "not_ready" = 20261226_20 has not run.
 * GET ?month=YYYY-MM — what the site holds for the month: each entry's key,
 *   status, approved_at; the month's issue and its status.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const SCHEMA_MISSING = { error: "جداول المجلة غير موجودة بعد على الخادم", code: "schema_missing" };
const DB_FAIL = { error: "تعذّر الوصول إلى قاعدة البيانات الآن — أعد المحاولة", code: "db_error" };

export async function POST(request: NextRequest) {
  const refused = await agentGate(request.headers.get("authorization"));
  if (refused) return refused;

  const body = await readBodyCapped(request, AGENT_LIMITS.jsonMaxBytes);
  if (!body.ok) return agentJson({ error: "حجم الطلب يتجاوز ١ ميجابايت", code: body.status === 413 ? "too_large" : "bad_request" }, body.status === 413 ? 413 : 400);
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(body.bytes));
  } catch {
    return agentJson({ error: "الطلب ليس JSON صالحاً", code: "bad_json" }, 400);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return agentJson({ error: "الطلب كائن JSON", code: "bad_json" }, 400);
  const req = raw as Record<string, unknown>;
  const month = parseAgentMonth(req.month);
  if (!month) return agentJson({ error: "الشهر مطلوب بالصيغة YYYY-MM", code: "bad_month" }, 400);
  const list = req.entries === undefined ? [] : req.entries;
  if (!Array.isArray(list)) return agentJson({ error: "entries مصفوفة", code: "bad_entries" }, 400);
  if (list.length > AGENT_LIMITS.entriesMax) {
    return agentJson({ error: `${AGENT_LIMITS.entriesMax} خبراً على الأكثر في الطلب الواحد`, code: "too_many_entries" }, 400);
  }
  let issueInput: Parameters<typeof upsertAgentIssue>[2] | null = null;
  if (req.issue !== undefined && req.issue !== null) {
    const p = parseAgentIssue(req.issue, month);
    if (!p.ok) return agentJson({ error: p.textAr, code: p.code }, 400);
    issueInput = p.value;
  }
  if (list.length === 0 && !issueInput) return agentJson({ error: "لا أخبار ولا بيانات عدد في الطلب", code: "empty" }, 400);

  // 1. validate each entry (results keep the request's order)
  const results: Array<AgentEntryReport | null> = [];
  const valid: Array<{ at: number; entry: AgentEntry }> = [];
  const seen = new Set<string>();
  for (const item of list) {
    const p = parseAgentEntry(item, month);
    if (!p.ok) {
      results.push({ source_key: p.key, result: "invalid", error: p.code, message: p.message });
      continue;
    }
    if (seen.has(p.value.source_key)) {
      results.push({ source_key: p.value.source_key, result: "invalid", error: "duplicate_in_request", message: "المفتاح نفسه مكرر في الطلب" });
      continue;
    }
    seen.add(p.value.source_key);
    valid.push({ at: results.length, entry: p.value });
    results.push(null);
  }

  // 2. every picture named must exist: a file shipped with the site, or one uploaded to Storage
  const paths = [
    ...valid.map((v) => v.entry.input.image_path),
    issueInput?.cover_path, issueInput?.banner_path, issueInput?.social_path,
  ].filter((p): p is string => typeof p === "string");
  const missing = new Set<string>();
  if (paths.length) {
    const publicDir = join(process.cwd(), "public");
    const notOnDisk = paths.filter((p) => {
      const f = mediaFileFor(p, publicDir);
      return !f || !existsSync(f);
    });
    if (notOnDisk.length) {
      const names = await storedMediaNames(month);
      if (!names) return agentJson({ error: "تعذّر التحقق من الصور الآن — أعد المحاولة", code: "storage_error" }, 502);
      for (const p of notOnDisk) {
        const key = storageKeyForMediaPath(p);
        if (!key || !names.has(key.slice(month.length + 1))) missing.add(p);
      }
    }
  }
  if (issueInput) {
    for (const k of ["cover_path", "banner_path", "social_path"] as const) {
      const p = issueInput[k];
      if (typeof p === "string" && missing.has(p)) return agentJson({ error: `صورة العدد ${p} غير مرفوعة`, code: "image_not_found" }, 400);
    }
  }
  const toWrite: Array<{ at: number; entry: AgentEntry }> = [];
  for (const v of valid) {
    const img = v.entry.input.image_path;
    if (img && missing.has(img)) {
      results[v.at] = { source_key: v.entry.source_key, result: "invalid", error: "image_not_found", message: `الصورة ${img} غير مرفوعة — ارفعها أولاً` };
    } else {
      toWrite.push(v);
    }
  }

  try {
    const db = await createServiceClient();
    const nextMonth = shiftMonthStart(`${month}-01`, 1);
    const outcome = await upsertAgentEntries(db, month, nextMonth, toWrite.map((v) => v.entry));
    if (!outcome.ok) {
      if (isJournalSchemaMissing(outcome.error)) return agentJson(SCHEMA_MISSING, 503);
      console.error("[integrations/journal/entries POST]", outcome.error?.code ?? "no-code");
      return agentJson(DB_FAIL, 500);
    }
    outcome.results.forEach((r, i) => {
      results[toWrite[i].at] = r;
    });
    const gate = await gateUploadedEntries(db, month, outcome.results);
    const issue = issueInput ? await upsertAgentIssue(db, `${month}-01`, issueInput) : null;

    const final = results as AgentEntryReport[];
    const totals = { inserted: 0, updated: 0, unchanged: 0, kept_approved: 0, skipped_duplicate: 0, invalid: 0 };
    for (const r of final) totals[r.result] += 1;
    if (totals.inserted || totals.updated || (issue && (issue.result === "inserted" || issue.result === "updated"))) {
      await logAdminAction({
        actorId: null,
        actorType: "system",
        action: "journal_agent_upload",
        targetType: "journal_month",
        targetId: month,
        metadata: {
          via: "journal_agent",
          totals,
          issue: issue?.result ?? null,
          written: final.filter((r) => r.result === "inserted" || r.result === "updated").map((r) => `${r.result}:${r.source_key}`).slice(0, 40),
        },
      });
    }
    return agentJson({ month, results: final, totals, issue, gate });
  } catch (err) {
    console.error("[integrations/journal/entries POST] threw:", err instanceof Error ? err.name : "error");
    return agentJson(DB_FAIL, 500);
  }
}

export async function GET(request: NextRequest) {
  const refused = await agentGate(request.headers.get("authorization"));
  if (refused) return refused;
  const month = parseAgentMonth(request.nextUrl.searchParams.get("month"));
  if (!month) return agentJson({ error: "الشهر مطلوب بالصيغة YYYY-MM", code: "bad_month" }, 400);
  try {
    const db = await createServiceClient();
    const start = `${month}-01`;
    const [entries, issue] = await Promise.all([
      db.from("journal_entries")
        .select("id, source_key, title, published_on, status, approved_at, image_path, updated_at")
        .gte("published_on", start).lt("published_on", shiftMonthStart(start, 1))
        .order("published_on", { ascending: true }).limit(1000),
      db.from("journal_issues").select("id, status, title, cover_path, banner_path, social_path, approved_at, sent_at").eq("period_month", start).maybeSingle(),
    ]);
    const err = entries.error ?? issue.error;
    if (err) {
      if (isJournalSchemaMissing(err)) return agentJson(SCHEMA_MISSING, 503);
      console.error("[integrations/journal/entries GET]", err.code ?? "no-code");
      return agentJson(DB_FAIL, 500);
    }
    const rows = (entries.data ?? []) as Array<{ id: string; source_key: string | null; title: string; published_on: string; status: string; approved_at: string | null; image_path: string | null; updated_at: string }>;
    const links = rows.length
      ? await db.from("journal_issue_entries").select("entry_id").in("entry_id", rows.map((r) => r.id))
      : { data: [], error: null };
    if (links.error) return agentJson(DB_FAIL, 500);
    const inIssue = new Set(((links.data ?? []) as Array<{ entry_id: string }>).map((l) => l.entry_id));
    const iss = issue.data as { status: string; title: string; cover_path: string | null; banner_path: string | null; social_path: string | null; approved_at: string | null; sent_at: string | null } | null;
    return agentJson({
      month,
      entries: rows.map((r) => ({
        source_key: r.source_key,
        title: r.title,
        published_on: r.published_on,
        status: r.status,
        approved_at: r.approved_at,
        image_path: r.image_path,
        in_issue: inIssue.has(r.id),
        updated_at: r.updated_at,
      })),
      issue: iss
        ? { exists: true, status: iss.status, title: iss.title, cover_path: iss.cover_path, banner_path: iss.banner_path, social_path: iss.social_path, approved_at: iss.approved_at, sent_at: iss.sent_at }
        : { exists: false },
    });
  } catch (err) {
    console.error("[integrations/journal/entries GET] threw:", err instanceof Error ? err.name : "error");
    return agentJson(DB_FAIL, 500);
  }
}
