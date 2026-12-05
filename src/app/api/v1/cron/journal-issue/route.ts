import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { cronSecretMatches } from "@/lib/payments/fulfillDecision";
import { issuePeriodFor } from "@/lib/journal/journal";
import { buildIssue, isJournalSchemaMissing, journalEnabled, sendIssueBatch } from "@/lib/journal/journalServer";
import { autoPublishEnabled, runAutoBuild, runAutoPublish } from "@/lib/journal/journalAutoServer";
import { journalGateEnabled, runJournalGateSweep } from "@/lib/journal/journalGateServer";

/**
 * POST /api/v1/cron/journal-issue — «المجلة التشريعية», the monthly issue
 * (owner Q191/Q192, batch l13; automatic publication: owner 1-Dec §٢ ENH-17,
 * batch l23). Safe to call at any time — every step decides by the Riyadh
 * clock and does nothing twice; the schedule is hourly
 * (n8n/workflows/wf-5.1-journal-auto-publish.json).
 *
 *   G. THE GATE (switch journal_ai_gate, default ON — journalGateServer.ts,
 *      batch l26): a few of the agent's pending news items per run go
 *      through both layers (the strict rules again, then two model checks);
 *      both pass → the item is approved; anything else → held, and the super
 *      admins get one bell notice + e-mail for the items held this run. Runs
 *      before the journal switch: approving a news item is not opening the
 *      page, and the 28th's build below can include what it approved. A
 *      journal model unset, or the same model twice → gate {state:
 *      "not_configured"}: nothing read or written, the items stay pending.
 *   0. AUTOMATIC (switch journal_auto_publish, default ON — journalAutoServer.ts):
 *      a. BUILD on the 28th 09:00 Riyadh (27 Feb in a common year), or the
 *         next run after it: the month's clean drafts the gate approved and
 *         no admin returned, approved by the system,
 *         the month's issue built as a draft, and a preview e-mailed to the
 *         super admins with «يُنشر تلقائياً يوم … ما لم توقفه». The 48 hours
 *         start only when a preview e-mail was accepted.
 *      b. PUBLISH at the issue's auto_publish_at (the 1st 09:00, never less
 *         than 48 h after the preview): a previewed draft nobody vetoed is
 *         approved by the system; step 2 below sends it.
 *      Never before December 2026 (November is published by hand).
 *   1. BUILD (switch journal_auto_publish OFF, or 20261223_20 not run): the
 *      issue of the previous Gregorian month (Riyadh date) when it does not
 *      exist yet and approved entries are waiting — so on the 1st, and on the
 *      next run if the 1st was missed. An existing issue is never rebuilt here
 *      (the admin does that while it is a draft). The issue is born a DRAFT:
 *      an admin approves it on /dashboard/admin/journal.
 *   2. SEND: every issue that is APPROVED (approved / sending — by an admin,
 *      or by step 0b) gets one batch of e-mails (sendIssueBatch: «النشرة» on,
 *      once per account, suspended accounts and test accounts never reached,
 *      the PDF link when CHROMIUM_PATH is set). The next run continues; the
 *      issue becomes «أُرسل» when nobody is left.
 *
 * ── AUTH — fails CLOSED ─────────────────────────────────────────────────────
 * Header `x-cron-secret` must equal CRON_SECRET (cronSecretMatches). Unset
 * secret or a wrong header → 401.
 *
 * Journal switch off → 200 {skipped: "journal_disabled", gate}: nothing built,
 * previewed, published or sent (the gate's sweep has run, under its own switch). Before 20261203_70 → {skipped: "schema_missing"}.
 */
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!cronSecretMatches(request.headers.get("x-cron-secret"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const now = new Date();
  // G. the journal gate (its own switch; its own service client)
  const gate = (await journalGateEnabled()) ? await runJournalGateSweep(now) : { state: "switched_off" };
  if (!(await journalEnabled())) return NextResponse.json({ ok: true, skipped: "journal_disabled", gate });

  const db = await createServiceClient();
  const period = issuePeriodFor();

  // 0. the automatic build / preview and publication
  let automation: Record<string, unknown> = { enabled: false };
  let automated = false;
  if (await autoPublishEnabled()) {
    const autoBuild = await runAutoBuild(db, now);
    const autoPublish = await runAutoPublish(db, now);
    automation = { enabled: true, build: autoBuild, publish: autoPublish };
    // Without its columns (20261223_20 not run) the automation cannot work: the legacy build stays.
    automated = autoBuild.state !== "schema_missing" && autoPublish.state !== "schema_missing";
  }

  // 1. build (only while the automation is off)
  let build: Record<string, unknown> = { period, state: "automatic" };
  if (!automated) {
    const { data: existing, error: exErr } = await db.from("journal_issues").select("id").eq("period_month", period).maybeSingle();
    if (exErr) {
      if (isJournalSchemaMissing(exErr)) return NextResponse.json({ ok: true, skipped: "schema_missing", gate });
      console.error("[cron/journal-issue] read:", exErr.code ?? "no-code");
      return NextResponse.json({ error: "read_failed" }, { status: 500 });
    }
    build = { period, state: "exists" };
    if (!existing) {
      const outcome = await buildIssue(db, period, null);
      build = outcome.ok
        ? { period, state: "built", issueId: outcome.issueId, entries: outcome.entries }
        : { period, state: outcome.reason };
    }
  }

  // 2. send the approved issues, one batch each
  const { data: approved, error: aErr } = await db
    .from("journal_issues").select("id").in("status", ["approved", "sending"]).order("period_month", { ascending: true }).limit(3);
  if (aErr) {
    console.error("[cron/journal-issue] approved read:", aErr.code ?? "no-code");
    return NextResponse.json({ ok: false, gate, automation, build, error: "approved_read_failed" }, { status: 500 });
  }
  const sends: Array<Record<string, unknown>> = [];
  for (const row of (approved ?? []) as Array<{ id: string }>) {
    const report = await sendIssueBatch(db, row.id);
    sends.push({ issueId: row.id, ...report });
  }
  return NextResponse.json({ ok: true, gate, automation, build, sends });
}
