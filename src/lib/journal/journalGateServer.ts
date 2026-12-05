/**
 * journalGateServer.ts — the database side of the journal gate («AI
 * Multi-Filter Gate», owner replies of 4 Dec 2026, batch l26). SERVER ONLY
 * (service role). The rules are pure: Layer 1 in ./journalGate.ts, Layer 2
 * (two model checks) in ./journalAiReview.ts, the alert text in
 * ./journalRender.ts.
 *
 *   gateUploadedEntries  POST /api/v1/integrations/journal/entries, after the
 *                        write: Layer 1 on every item the agent just wrote
 *                        (and on an unchanged one never gated) → pending
 *                        (passed, the model checks wait for the sweep) or
 *                        held (with the rule codes). Never approves: the
 *                        agent can still correct an item until the sweep.
 *   runJournalGateSweep  POST /api/v1/cron/journal-issue, hourly, under the
 *                        switch journal_ai_gate: a few pending items per run
 *                        (December 2026 on — November is the operator's),
 *                        Layer 1 again on the text as it is now, then the two
 *                        model checks; both pass → approved AND published in
 *                        one write, guarded on the exact text checked
 *                        (updated_at), the gate state, no admin return and
 *                        the draft state; anything else → held. One alert
 *                        (bell + e-mail to the super admins) per sweep, only
 *                        for items held since the last one (an upload-time
 *                        hold is stamped auto_checked_at when alerted).
 *
 * Before 20261226_20 the gate's columns do not exist: the upload answers
 * gate «not_ready», the sweep does nothing, and nothing is approved by the
 * gate (nor by the 28th's build, which needs auto_review_state = 'approved').
 *
 * Server .env: a Gemini backend (src/lib/ai/geminiChecks.ts), and
 * GEMINI_JOURNAL_MODEL + GEMINI_JOURNAL_MODEL_B — no default. Either unset, or
 * the same model twice (journalModelsConfigured) → the sweep reads and writes
 * nothing and answers «not_configured» (one console.error per run): the items
 * stay pending, never approved, and are checked once both models are set
 * (l26 final review — a hold is never re-checked by the sweep).
 */
import "server-only";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createServiceClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/featureFlags/featureFlagsServer";
import { emailConfigured, sendEmail, siteLink } from "@/lib/email/sendEmail";
import { recordNotification } from "@/lib/notify";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { resolveGeminiChecksBackend } from "@/lib/ai/geminiChecks";
import { ENTRY_COLUMNS, ENTRY_GATE_COLUMNS, monthStart, riyadhToday, shiftMonthStart } from "./journal";
import { AUTO_FIRST_PERIOD } from "./journalAuto";
import { heldFromAudit, type AuditEventRow } from "./journalAutoApprove";
import { storageKeyForMediaPath, type AgentEntryReport } from "./journalAgent";
import { issueStatusByEntry, storedMediaNames } from "./journalAgentServer";
import { superAdminRecipients } from "./journalAutoServer";
import { mediaFileFor } from "./journalMediaPath";
import { isJournalSchemaMissing } from "./journalServer";
import {
  ISSUE_LOCKED_REASON,
  JOURNAL_GATE_FLAG,
  RETURNED_REASON,
  gateReasonAr,
  layer1Check,
  layer1Reason,
  libraryTargets,
  type GateEntry,
  type Layer1Result,
} from "./journalGate";
import { dualJournalAiReview, journalModelsConfigured, type JournalAiDecision, type JournalAiLaw } from "./journalAiReview";
import { gateAlertBell, gateAlertEmail, gateAlertEmailKey, type GateAlertItem } from "./journalRender";

type Db = Awaited<ReturnType<typeof createServiceClient>>;

export function journalGateEnabled(): Promise<boolean> {
  return isFeatureOn(JOURNAL_GATE_FLAG);
}

/** Items checked per sweep (two parallel model calls each). */
export const GATE_SWEEP_MAX = 10;
/** No new item is started after this much of a run (the cron's HTTP call must not time out). */
export const GATE_SWEEP_BUDGET_MS = 30_000;

const ADMIN_JOURNAL_PATH = "/dashboard/admin/journal";

/** ENTRY_COLUMNS plus the gate's columns (one select: a missing column is 42703 for all of it). */
const GATE_SELECT = `${ENTRY_COLUMNS}, ${ENTRY_GATE_COLUMNS.split(", ").filter((c) => c !== "id").join(", ")}`;

interface GateRow extends GateEntry {
  id: string;
  title: string;
  status: string;
  source_key: string | null;
  updated_at: string;
  auto_review_state: string | null;
  auto_review_reason: string | null;
  auto_checked_at: string | null;
  returned_at: string | null;
}

const unique = <T,>(xs: Iterable<T>): T[] => [...new Set(xs)];

/** The picture paths that exist: shipped under public/, or uploaded to Storage; null when Storage could not be read. */
async function existingMedia(paths: readonly unknown[]): Promise<Set<string> | null> {
  const publicDir = join(process.cwd(), "public");
  const found = new Set<string>();
  const byMonth = new Map<string, Array<{ path: string; key: string }>>();
  for (const p of unique(paths.filter((x): x is string => typeof x === "string" && x.trim() !== ""))) {
    const file = mediaFileFor(p, publicDir);
    if (file && existsSync(file)) {
      found.add(p);
      continue;
    }
    const key = storageKeyForMediaPath(p);
    if (!key) continue;
    const month = key.slice(0, 7);
    byMonth.set(month, [...(byMonth.get(month) ?? []), { path: p, key }]);
  }
  for (const [month, list] of byMonth) {
    const names = await storedMediaNames(month);
    if (!names) return null;
    for (const { path, key } of list) if (names.has(key.slice(month.length + 1))) found.add(path);
  }
  return found;
}

/** Layer 1 of each row against the facts read now, and the linked laws (for Layer 2); null when a fact could not be read. */
async function layer1ForRows(
  db: Db,
  rows: readonly GateRow[],
  now: Date,
): Promise<{ results: Map<string, Layer1Result>; laws: Map<string, JournalAiLaw> } | null> {
  const results = new Map<string, Layer1Result>();
  const laws = new Map<string, JournalAiLaw>();
  if (!rows.length) return { results, laws };
  const targets = rows.flatMap((r) => libraryTargets(r.library_links));
  const slugs = unique(targets.map((t) => t.slug).filter((s): s is string => !!s));
  const articleIds = unique(targets.map((t) => t.articleId).filter((s): s is string => !!s));
  const lib = db.schema("library");
  const [lawRead, articleRead] = await Promise.all([
    slugs.length ? lib.from("laws").select("slug, title, issuing_body").in("slug", slugs) : Promise.resolve({ data: [], error: null }),
    articleIds.length ? lib.from("articles").select("id, law_slug").in("id", articleIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (lawRead.error || articleRead.error) {
    console.error("[journal-gate] library read:", (lawRead.error ?? articleRead.error)?.code ?? "no-code");
    return null;
  }
  for (const l of (lawRead.data ?? []) as Array<{ slug: string; title: string | null; issuing_body: string | null }>) {
    laws.set(l.slug.normalize("NFC"), { slug: l.slug, title: l.title, issuing_body: l.issuing_body });
  }
  const articles = new Map<string, string>();
  for (const a of (articleRead.data ?? []) as Array<{ id: string; law_slug: string }>) articles.set(a.id.normalize("NFC"), a.law_slug.normalize("NFC"));

  const images = await existingMedia(rows.map((r) => r.image_path));
  if (!images) {
    console.error("[journal-gate] storage read failed");
    return null;
  }

  // the twin rule: this month and the one before, for every month among the rows
  const months = rows.map((r) => monthStart(r.published_on)).sort();
  const { data: others, error } = await db
    .from("journal_entries").select("id, source_key, title, published_on")
    .gte("published_on", shiftMonthStart(months[0], -1)).lt("published_on", shiftMonthStart(months[months.length - 1], 1)).limit(5000);
  if (error) {
    console.error("[journal-gate] month read:", error.code ?? "no-code");
    return null;
  }
  const facts = {
    today: riyadhToday(now),
    laws: new Set(laws.keys()),
    articles,
    images,
    others: (others ?? []) as Array<{ id: string; source_key: string | null; title: string; published_on: string }>,
  };
  for (const r of rows) results.set(r.id, layer1Check(r, facts));
  return { results, laws };
}

// ── the upload ──────────────────────────────────────────────────────────────

export type UploadGateReport =
  | { state: "checked"; entries: Array<{ source_key: string; state: "pending" | "held"; reasons: string[] }> }
  | { state: "not_ready" | "failed" | "manual" };

/**
 * Layer 1 on what the agent just wrote: inserted / updated drafts, and an
 * unchanged one that was never gated (uploaded before 20261226_20). The new
 * state is written only while the row is still the text that was checked.
 * A month before December 2026 is the operator's: never gated ("manual"),
 * so nothing of it is held out of «اعتماد كل المسودات». Not tied to the
 * switch: an item uploaded while it is off is still pending for later.
 */
export async function gateUploadedEntries(db: Db, month: string, results: readonly AgentEntryReport[]): Promise<UploadGateReport> {
  const written = results.filter((r) => r.result === "inserted" || r.result === "updated" || r.result === "unchanged").map((r) => r.source_key);
  if (!written.length) return { state: "checked", entries: [] };
  const start = `${month}-01`;
  if (start < AUTO_FIRST_PERIOD) return { state: "manual" };
  try {
    const { data, error } = await db
      .from("journal_entries").select(GATE_SELECT)
      .in("source_key", written).gte("published_on", start).lt("published_on", shiftMonthStart(start, 1));
    if (error) {
      if (isJournalSchemaMissing(error)) return { state: "not_ready" };
      console.error("[journal-gate] upload read:", error.code ?? "no-code");
      return { state: "failed" };
    }
    const fresh = new Set(results.filter((r) => r.result === "inserted" || r.result === "updated").map((r) => r.source_key));
    const rows = ((data ?? []) as unknown as GateRow[]).filter(
      (r) =>
        r.status === "draft" && r.source_key !== null && r.published_on >= AUTO_FIRST_PERIOD &&
        (fresh.has(r.source_key) || r.auto_review_state === null),
    );
    // A fact that cannot be read now leaves the item pending: the sweep runs Layer 1 again.
    const l1 = await layer1ForRows(db, rows, new Date());
    const entries: Array<{ source_key: string; state: "pending" | "held"; reasons: string[] }> = [];
    for (const row of rows) {
      const check = l1?.results.get(row.id) ?? { ok: true as const };
      const held = !check.ok;
      const { data: done, error: wErr } = await db
        .from("journal_entries")
        .update({ auto_review_state: held ? "held" : "pending", auto_review_reason: held ? layer1Reason(check.codes) : null, auto_checked_at: null })
        .eq("id", row.id).eq("status", "draft").eq("updated_at", row.updated_at)
        .select("id").maybeSingle();
      if (wErr) console.error("[journal-gate] upload state:", wErr.code ?? "no-code");
      if (wErr || !done) continue;
      entries.push({ source_key: row.source_key!, state: held ? "held" : "pending", reasons: held ? check.codes : [] });
    }
    return { state: "checked", entries };
  } catch (err) {
    console.error("[journal-gate] upload threw:", err instanceof Error ? err.name : "error");
    return { state: "failed" };
  }
}

// ── the sweep ───────────────────────────────────────────────────────────────

/** One bell notice and one e-mail per super admin; never throws. */
async function alertAdmins(db: Db, held: readonly GateAlertItem[], errored: number, sweepIso: string): Promise<number> {
  try {
    const recipients = await superAdminRecipients(db);
    if (!recipients?.length) return 0;
    const bell = gateAlertBell(held.length);
    const mail = gateAlertEmail({ held, errored, adminHref: siteLink(ADMIN_JOURNAL_PATH) });
    const canMail = emailConfigured(process.env);
    let reached = 0;
    for (const r of recipients) {
      await recordNotification({ userId: r.userId, title: bell.title, body: bell.body, href: ADMIN_JOURNAL_PATH });
      reached += 1;
      if (!canMail) continue;
      await sendEmail({
        to: r.email,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        tag: "journal_gate",
        idempotencyKey: gateAlertEmailKey(sweepIso, r.userId),
        userIds: [r.userId],
      });
    }
    return reached;
  } catch (err) {
    console.error("[journal-gate] alert failed:", err instanceof Error ? err.name : "error");
    return 0;
  }
}

export type GateSweepReport =
  | { state: "switched_off" | "schema_missing" | "read_failed" }
  | { state: "not_configured"; reason: "ai_model_missing" | "ai_models_identical" }
  | { state: "ok"; checked: number; approved: number; held: number; errored: number; skipped: number; deferred: number; alerted: number };

/** The sweep (see the header). Safe to call at any time; does nothing twice. */
export async function runJournalGateSweep(now: Date = new Date()): Promise<GateSweepReport> {
  // l26 final review: both models first. Not configured → no item is read or
  // written (a hold here would never be re-checked); the items stay pending.
  const modelA = (process.env.GEMINI_JOURNAL_MODEL ?? "").trim();
  const modelB = (process.env.GEMINI_JOURNAL_MODEL_B ?? "").trim();
  const models = journalModelsConfigured(modelA, modelB);
  if (!models.ok) {
    console.error(`[journal-gate] sweep not run (${models.reason}): set GEMINI_JOURNAL_MODEL and GEMINI_JOURNAL_MODEL_B to two different models`);
    return { state: "not_configured", reason: models.reason };
  }
  const started = Date.now();
  const nowIso = now.toISOString();
  try {
    const db = await createServiceClient();
    // 1. upload-time holds not alerted yet, and the pending items (oldest first, a few per run)
    const [unalerted, pending] = await Promise.all([
      db.from("journal_entries").select("id, title, auto_review_reason, updated_at")
        .eq("status", "draft").gte("published_on", AUTO_FIRST_PERIOD)
        .eq("auto_review_state", "held").is("auto_checked_at", null).limit(100),
      db.from("journal_entries").select(GATE_SELECT)
        .eq("status", "draft").gte("published_on", AUTO_FIRST_PERIOD).eq("auto_review_state", "pending")
        .order("updated_at", { ascending: true }).limit(GATE_SWEEP_MAX),
    ]);
    const readErr = unalerted.error ?? pending.error;
    if (readErr) {
      if (isJournalSchemaMissing(readErr)) return { state: "schema_missing" };
      console.error("[journal-gate] sweep read:", readErr.code ?? "no-code");
      return { state: "read_failed" };
    }
    const rows = (pending.data ?? []) as unknown as GateRow[];
    const report = { state: "ok" as const, checked: 0, approved: 0, held: 0, errored: 0, skipped: 0, deferred: 0, alerted: 0 };
    const newlyHeld: GateAlertItem[] = [];

    for (const h of (unalerted.data ?? []) as Array<{ id: string; title: string; auto_review_reason: string | null; updated_at: string }>) {
      const { data: stamped } = await db
        .from("journal_entries").update({ auto_checked_at: nowIso })
        .eq("id", h.id).eq("auto_review_state", "held").is("auto_checked_at", null).eq("updated_at", h.updated_at)
        .select("id").maybeSingle();
      if (stamped) newlyHeld.push({ title: h.title, reasonAr: gateReasonAr(h.auto_review_reason ?? "") });
    }

    if (rows.length) {
      const ids = rows.map((r) => r.id);
      const [locks, audit, l1] = await Promise.all([
        issueStatusByEntry(db, ids),
        db.from("admin_audit_events").select("target_id, action, created_at, metadata")
          .eq("target_type", "journal_entry").in("target_id", ids).like("action", "journal_entry_%")
          .order("created_at", { ascending: true }).limit(10000),
        layer1ForRows(db, rows, now),
      ]);
      if ("error" in locks || audit.error || !l1) {
        console.error("[journal-gate] sweep facts read failed");
        return { state: "read_failed" };
      }
      // q٤٢: returned by an admin — the stamp, or the audit trail (the stamp's fallback)
      const returned = heldFromAudit((audit.data ?? []) as AuditEventRow[]);
      for (const r of rows) if (r.returned_at) returned.add(r.id);
      const backend = resolveGeminiChecksBackend(process.env);

      for (const row of rows) {
        if (Date.now() - started > GATE_SWEEP_BUDGET_MS) {
          report.deferred += 1;
          continue;
        }
        report.checked += 1;
        const lock = locks.map.get(row.id);
        const check = l1.results.get(row.id);
        let decision: JournalAiDecision;
        if (returned.has(row.id)) decision = { state: "held", reason: RETURNED_REASON, errored: false };
        // inside an approved / sent issue: never approved here (held, so it does not wait in the queue forever)
        else if (lock && lock !== "draft") decision = { state: "held", reason: ISSUE_LOCKED_REASON, errored: false };
        else if (!check || !check.ok) decision = { state: "held", reason: check ? layer1Reason(check.codes) : "l1:", errored: false };
        else {
          const laws = unique(libraryTargets(row.library_links).map((t) => t.slug).filter((s): s is string => !!s))
            .map((s) => l1.laws.get(s))
            .filter((l): l is JournalAiLaw => !!l);
          decision = await dualJournalAiReview({ backend, modelA, modelB, entry: row, laws });
        }

        if (decision.state === "approved") {
          const { data: after, error } = await db
            .from("journal_entries")
            .update({ status: "approved", approved_by: null, approved_at: nowIso, auto_review_state: "approved", auto_review_reason: decision.reason, auto_checked_at: nowIso })
            .eq("id", row.id).eq("status", "draft").eq("auto_review_state", "pending").eq("updated_at", row.updated_at).is("returned_at", null)
            .select(ENTRY_COLUMNS).maybeSingle();
          if (error || !after) {
            // changed since the read (the next sweep checks the new text), or the database refused (P0001: returned)
            if (error) console.error("[journal-gate] approve:", error.code ?? "no-code");
            report.skipped += 1;
            continue;
          }
          report.approved += 1;
          await logAdminAction({
            actorId: null,
            actorType: "system",
            action: "journal_entry_approve",
            targetType: "journal_entry",
            targetId: row.id,
            before: { status: "draft", auto_review_state: "pending" },
            after,
            metadata: { auto: true, gate: true },
          });
          continue;
        }

        const { data: held, error } = await db
          .from("journal_entries")
          .update({ auto_review_state: "held", auto_review_reason: decision.reason, auto_checked_at: nowIso })
          .eq("id", row.id).eq("status", "draft").eq("auto_review_state", "pending").eq("updated_at", row.updated_at)
          .select("id").maybeSingle();
        if (error || !held) {
          if (error) console.error("[journal-gate] hold:", error.code ?? "no-code");
          report.skipped += 1;
          continue;
        }
        report.held += 1;
        if (decision.errored) report.errored += 1;
        newlyHeld.push({ title: row.title, reasonAr: gateReasonAr(decision.reason) });
      }
    }

    if (newlyHeld.length > 0) report.alerted = await alertAdmins(db, newlyHeld, report.errored, nowIso);
    return report;
  } catch (err) {
    console.error("[journal-gate] sweep threw:", err instanceof Error ? err.name : "error");
    return { state: "read_failed" };
  }
}
