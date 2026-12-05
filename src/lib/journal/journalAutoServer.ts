/**
 * journalAutoServer.ts — the database side of the journal's automatic
 * monthly publication (batch l23, owner 1-Dec §٢ ENH-17). SERVER ONLY
 * (service role). The schedule and the decisions are pure in ./journalAuto.ts,
 * the draft plan in ./journalAutoApprove.ts, the preview e-mail in
 * ./journalRender.ts. Called by POST /api/v1/cron/journal-issue only, after
 * its secret and the journal switch.
 *
 *   runAutoBuild    the build step (28th, 09:00 Riyadh): approve the month's
 *                   clean drafts the journal gate approved and no admin
 *                   returned (system, l26), build the issue as a draft, claim
 *                   the preview (preview_sent_at + auto_publish_at, once), and
 *                   e-mail it to the super admins. No accepted e-mail → the
 *                   claim is released: no preview, no automatic publication.
 *   runAutoPublish  the publish step: a previewed, not vetoed draft whose
 *                   auto_publish_at has come is approved by the system (the
 *                   database refuses an early / vetoed one — 20261223_20);
 *                   the cron's existing send loop then e-mails it.
 * Every write is guarded on the state it read, so a second run (or a run in
 * parallel) does nothing twice; every change writes an audit row with the
 * system as the actor.
 */
import "server-only";
import { createServiceClient } from "@/lib/supabase/server";
import { isFeatureOn } from "@/lib/featureFlags/featureFlagsServer";
import { emailConfigured, isPlainEmail, sendEmail, siteLink } from "@/lib/email/sendEmail";
import { recordNotification } from "@/lib/notify";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { ENTRY_COLUMNS, ENTRY_GATE_COLUMNS, issuePaths, issueTitleAr, periodLabelAr, shiftMonthStart } from "./journal";
import {
  AUTO_COLUMNS,
  AUTO_FIRST_PERIOD,
  JOURNAL_AUTO_FLAG,
  autoApproveMonths,
  autoPublishAtFor,
  autoTargetPeriod,
  itemsCountAr,
  planAutoBuild,
  planAutoPublish,
  riyadhDateTimeAr,
  type AutoIssueRow,
} from "./journalAuto";
import { autoApproveUpdate, heldFromAudit, planAutoApprove, type AuditEventRow, type AutoDraftRow } from "./journalAutoApprove";
import { autoPreviewEmail, autoPreviewEmailKey } from "./journalRender";
import { issueStatusByEntry } from "./journalAgentServer";
import { buildIssue, isJournalSchemaMissing, loadIssue } from "./journalServer";

type Db = Awaited<ReturnType<typeof createServiceClient>>;

export function autoPublishEnabled(): Promise<boolean> {
  return isFeatureOn(JOURNAL_AUTO_FLAG);
}

/** The admin journal page, pointed at one issue. */
export function adminIssuePath(issueId: string): string {
  return `/dashboard/admin/journal#issue-${encodeURIComponent(issueId)}`;
}

type Read<T> = { ok: true; value: T } | { ok: false; schemaMissing: boolean };

/** The automation columns of the issue of `period`, or null when there is none. */
export async function readAutoIssue(db: Db, period: string): Promise<Read<AutoIssueRow | null>> {
  const { data, error } = await db.from("journal_issues").select(AUTO_COLUMNS).eq("period_month", period).maybeSingle();
  if (error) {
    if (!isJournalSchemaMissing(error)) console.error("[journal-auto] issue read:", error.code ?? "no-code");
    return { ok: false, schemaMissing: isJournalSchemaMissing(error) };
  }
  return { ok: true, value: (data as unknown as AutoIssueRow | null) ?? null };
}

/** id → the automation columns (admin page); null when 20261223_20 has not run or the read failed. */
export async function readAutoRows(db: Db, ids: string[]): Promise<Map<string, AutoIssueRow> | null> {
  const out = new Map<string, AutoIssueRow>();
  if (!ids.length) {
    // Still tell "not run yet" apart from "no issue": a 0-row read of the columns.
    const { error } = await db.from("journal_issues").select(AUTO_COLUMNS).limit(0);
    return error ? null : out;
  }
  const { data, error } = await db.from("journal_issues").select(AUTO_COLUMNS).in("id", ids);
  if (error) {
    if (!isJournalSchemaMissing(error)) console.error("[journal-auto] rows read:", error.code ?? "no-code");
    return null;
  }
  for (const r of (data ?? []) as unknown as AutoIssueRow[]) out.set(r.id, r);
  return out;
}

export interface SuperAdmin {
  userId: string;
  email: string;
}

/**
 * The super admins with a usable address: platform_staff rows of role
 * super_admin whose profile is still an admin (a demoted admin's leftover row
 * is not counted — the same rule as countSuperAdmins). At most 20. Never an
 * address from the repository or the environment.
 */
export async function superAdminRecipients(db: Db): Promise<SuperAdmin[] | null> {
  const { data: staff, error } = await db.from("platform_staff").select("user_id").eq("staff_role", "super_admin").limit(20);
  if (error) {
    console.error("[journal-auto] super admins read:", error.code ?? "no-code");
    return null;
  }
  const ids = ((staff ?? []) as Array<{ user_id?: unknown }>).map((r) => r.user_id).filter((id): id is string => typeof id === "string");
  if (!ids.length) return [];
  const { data: profiles, error: pErr } = await db.from("profiles").select("id, email").in("id", ids).eq("user_type", "admin");
  if (pErr) {
    console.error("[journal-auto] super admin profiles read:", pErr.code ?? "no-code");
    return null;
  }
  return ((profiles ?? []) as Array<{ id: string; email: string | null }>)
    .map((p) => ({ userId: p.id, email: (p.email ?? "").trim() }))
    .filter((p) => p.email !== "" && isPlainEmail(p.email));
}

export interface AutoApproveReport {
  ok: boolean;
  approved: number;
  locked: number;
  held: number;
  /** Not approved by the journal gate (l26). */
  ungated: number;
  unclean: number;
  skipped: number;
  /** 20261226_20 has not run: nothing approved (the issue is still built from the approved items). */
  gate?: "not_ready";
}

type GateCols = { auto_review_state: string | null; returned_at: string | null };

/**
 * id → the gate's columns (ENTRY_GATE_COLUMNS, 20261226_20), read apart from
 * ENTRY_COLUMNS so a missing column (42703) is told apart from a failed read.
 */
export async function readGateRows(db: Db, ids: string[]): Promise<Map<string, GateCols> | "schema_missing" | "error"> {
  const out = new Map<string, GateCols>();
  const { data, error } = ids.length
    ? await db.from("journal_entries").select(ENTRY_GATE_COLUMNS).in("id", ids)
    : await db.from("journal_entries").select(ENTRY_GATE_COLUMNS).limit(0);
  if (error) {
    if (isJournalSchemaMissing(error)) return "schema_missing";
    console.error("[journal-auto] gate columns read:", error.code ?? "no-code");
    return "error";
  }
  for (const r of (data ?? []) as unknown as Array<GateCols & { id: string }>) {
    out.set(r.id, { auto_review_state: r.auto_review_state ?? null, returned_at: r.returned_at ?? null });
  }
  return out;
}

/**
 * The build step's «اعتماد كل المسودات» for the month of `period` (and the
 * late news of the month before, from December 2026 on — autoApproveMonths),
 * as the system: the same set and write as the admin's bulk approve, minus a
 * draft an admin ever returned to draft (returned_at, or the audit trail —
 * q٤٢), a draft the journal gate did not approve (l26) and a draft that would
 * not pass the admin form. A failed read approves nothing (ok: false); the
 * gate's columns missing (20261226_20 not run) approves nothing either, but
 * lets the issue be built from the items already approved.
 */
export async function autoApproveDrafts(db: Db, period: string, nowIso: string): Promise<AutoApproveReport> {
  const fail: AutoApproveReport = { ok: false, approved: 0, locked: 0, held: 0, ungated: 0, unclean: 0, skipped: 0 };
  const months = autoApproveMonths(period);
  if (!months.length) return { ...fail, ok: true };
  const month = period.slice(0, 7);
  const { data, error } = await db
    .from("journal_entries").select(ENTRY_COLUMNS)
    .eq("status", "draft").gte("published_on", months[0]).lt("published_on", shiftMonthStart(period, 1)).limit(2000);
  if (error) {
    console.error("[journal-auto] drafts read:", error.code ?? "no-code");
    return fail;
  }
  const rows = (data ?? []) as unknown as Array<Record<string, unknown> & { id: string; status: string; published_on: string }>;
  if (!rows.length) return { ...fail, ok: true };
  const ids = rows.map((r) => r.id);
  const st = await issueStatusByEntry(db, ids);
  if ("error" in st) {
    console.error("[journal-auto] drafts issue read:", st.error?.code ?? "no-code");
    return fail;
  }
  const gate = await readGateRows(db, ids);
  if (gate === "schema_missing") return { ...fail, ok: true, gate: "not_ready" };
  if (gate === "error") return fail;
  const { data: events, error: aErr } = await db
    .from("admin_audit_events").select("target_id, action, created_at, metadata")
    .eq("target_type", "journal_entry").in("target_id", ids).like("action", "journal_entry_%")
    .order("created_at", { ascending: true }).limit(10000);
  if (aErr) {
    console.error("[journal-auto] drafts audit read:", aErr.code ?? "no-code");
    return fail;
  }
  const held = heldFromAudit((events ?? []) as AuditEventRow[]);
  const drafts: AutoDraftRow[] = rows.map((r) => {
    const g = gate.get(r.id);
    if (g?.returned_at) held.add(r.id);
    return {
      ...r,
      issue_id: st.map.has(r.id) ? "linked" : null,
      issue_status: st.map.get(r.id) ?? null,
      auto_review_state: g?.auto_review_state ?? null,
      returned_at: g?.returned_at ?? null,
    };
  });
  const plans = months.map((m) => planAutoApprove(drafts, m.slice(0, 7), held));
  const plan = {
    approve: plans.flatMap((x) => x.approve),
    locked: plans.flatMap((x) => x.locked),
    held: plans.flatMap((x) => x.held),
    ungated: plans.flatMap((x) => x.ungated),
    unclean: plans.flatMap((x) => x.unclean),
  };
  const byId = new Map(rows.map((r) => [r.id, r]));
  const report: AutoApproveReport = {
    ok: true,
    approved: 0,
    locked: plan.locked.length,
    held: plan.held.length,
    ungated: plan.ungated.length,
    unclean: plan.unclean.length,
    skipped: 0,
  };
  for (const id of plan.approve) {
    // the database's trigger (20261226_20) also refuses a system approval of a returned draft
    const { data: after, error: uErr } = await db
      .from("journal_entries").update(autoApproveUpdate(nowIso))
      .eq("id", id).eq("status", "draft").eq("auto_review_state", "approved").is("returned_at", null)
      .select(ENTRY_COLUMNS).maybeSingle();
    if (uErr || !after) {
      if (uErr) console.error("[journal-auto] approve:", uErr.code ?? "no-code");
      report.skipped += 1;
      continue;
    }
    report.approved += 1;
    await logAdminAction({
      actorId: null,
      actorType: "system",
      action: "journal_entry_approve",
      targetType: "journal_entry",
      targetId: id,
      before: byId.get(id),
      after,
      metadata: { bulk: true, auto: true, month },
    });
  }
  return report;
}

export type AutoBuildReport = {
  period: string;
  state:
    | "before_automation" | "not_draft" | "vetoed" | "preview_sent"
    | "schema_missing" | "read_failed" | "email_unavailable" | "no_recipients" | "approve_failed"
    | "preview_in_progress" | "no_entries" | "build_failed" | "claim_lost" | "preview_failed" | "arm_failed" | "previewed";
  issueId?: string;
  entries?: number;
  approved?: AutoApproveReport;
  recipients?: number;
  autoPublishAt?: string;
};

/** The build step. Safe to call at any time: it acts only on the month whose build moment has come. */
export async function runAutoBuild(db: Db, now: Date = new Date()): Promise<AutoBuildReport> {
  const period = autoTargetPeriod(now);
  if (period < AUTO_FIRST_PERIOD) return { period, state: "before_automation" };
  const read = await readAutoIssue(db, period);
  if (!read.ok) return { period, state: read.schemaMissing ? "schema_missing" : "read_failed" };
  const decision = planAutoBuild(period, read.value, now);
  if (!decision.act) return { period, state: decision.reason };

  // Nothing is approved or built for a preview nobody can receive.
  if (!emailConfigured(process.env)) return { period, state: "email_unavailable" };
  const recipients = await superAdminRecipients(db);
  if (recipients === null) return { period, state: "read_failed" };
  if (recipients.length === 0) return { period, state: "no_recipients" };

  const nowIso = now.toISOString();
  const approved = await autoApproveDrafts(db, period, nowIso);
  if (!approved.ok) return { period, state: "approve_failed", approved };

  const outcome = await buildIssue(db, period, null);
  if (!outcome.ok) {
    return { period, state: outcome.reason === "no_entries" ? "no_entries" : outcome.reason === "schema_missing" ? "schema_missing" : "build_failed", approved };
  }
  await logAdminAction({
    actorId: null,
    actorType: "system",
    action: outcome.rebuilt ? "journal_issue_rebuild" : "journal_issue_build",
    targetType: "journal_issue",
    targetId: outcome.issueId,
    after: { period_month: period, entries: outcome.entries },
    metadata: { auto: true },
  });

  // Claim the preview once: only the run that sets preview_sent_at sends it. The
  // publish time is written only AFTER an e-mail was accepted (two phases), so a
  // run that dies in between can never let the issue publish unseen.
  const autoPublishAt = autoPublishAtFor(period, now);
  let claim = db
    .from("journal_issues")
    .update({ preview_sent_at: nowIso })
    .eq("id", outcome.issueId).eq("status", "draft").is("vetoed_at", null).is("auto_publish_at", null);
  claim = decision.staleClaim ? claim.eq("preview_sent_at", decision.staleClaim) : claim.is("preview_sent_at", null);
  const { data: claimed, error: cErr } = await claim.select("id").maybeSingle();
  if (cErr || !claimed) {
    if (cErr) console.error("[journal-auto] preview claim:", cErr.code ?? "no-code");
    return { period, state: "claim_lost", issueId: outcome.issueId, entries: outcome.entries, approved };
  }

  const title = issueTitleAr(period);
  const mail = autoPreviewEmail({
    title,
    periodMonth: period,
    entries: outcome.entries,
    previewHref: siteLink(issuePaths(outcome.issueId).page),
    adminHref: siteLink(adminIssuePath(outcome.issueId)),
    autoPublishAt,
  });
  let sent = 0;
  for (const r of recipients) {
    const result = await sendEmail({
      to: r.email,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      tag: "journal_preview",
      idempotencyKey: autoPreviewEmailKey(outcome.issueId, r.userId),
      userIds: [r.userId],
    });
    if (result === "sent") sent += 1;
  }

  if (sent === 0) {
    // Nobody received it: the owner's 48 hours never started. Release the claim
    // (the next run tries again); without a preview nothing is published.
    const { error: rErr } = await db
      .from("journal_issues").update({ preview_sent_at: null })
      .eq("id", outcome.issueId).eq("preview_sent_at", nowIso).is("auto_publish_at", null);
    if (rErr) console.error("[journal-auto] preview release:", rErr.code ?? "no-code");
    return { period, state: "preview_failed", issueId: outcome.issueId, entries: outcome.entries, approved, recipients: 0 };
  }

  // Phase two: an e-mail was accepted — arm the publication (≥ 48 h after preview_sent_at, CHECK).
  const { data: armed, error: aErr } = await db
    .from("journal_issues").update({ auto_publish_at: autoPublishAt.toISOString() })
    .eq("id", outcome.issueId).eq("preview_sent_at", nowIso).is("auto_publish_at", null)
    .select("id").maybeSingle();
  if (aErr || !armed) {
    // Not armed → never published automatically; the stale claim is retried after 30 minutes.
    if (aErr) console.error("[journal-auto] arm:", aErr.code ?? "no-code");
    return { period, state: "arm_failed", issueId: outcome.issueId, entries: outcome.entries, approved, recipients: sent };
  }

  await Promise.all(
    recipients.map((r) =>
      recordNotification({
        userId: r.userId,
        title: `عدد ${periodLabelAr(period)} من المجلة التشريعية جاهز للمعاينة`,
        body: `فيه ${itemsCountAr(outcome.entries)}. يُنشر ويُرسل تلقائياً يوم ${riyadhDateTimeAr(autoPublishAt)} ما لم توقفه.`,
        href: adminIssuePath(outcome.issueId),
      }),
    ),
  );
  await logAdminAction({
    actorId: null,
    actorType: "system",
    action: "journal_issue_auto_preview",
    targetType: "journal_issue",
    targetId: outcome.issueId,
    after: { preview_sent_at: nowIso, auto_publish_at: autoPublishAt.toISOString() },
    metadata: { auto: true, period_month: period, entries: outcome.entries, recipients: sent, drafts_approved: approved.approved },
  });
  return {
    period,
    state: "previewed",
    issueId: outcome.issueId,
    entries: outcome.entries,
    approved,
    recipients: sent,
    autoPublishAt: autoPublishAt.toISOString(),
  };
}

export interface AutoPublishItem {
  issueId: string;
  period: string;
  state: "published" | "not_due" | "empty" | "entry_not_approved" | "refused" | "changed" | "failed";
  entries?: number;
}

export type AutoPublishReport =
  | { state: "schema_missing" | "read_failed" }
  | { state: "ok"; items: AutoPublishItem[] };

/** The publish step: approves (as the system) every previewed, not vetoed draft whose time has come. */
export async function runAutoPublish(db: Db, now: Date = new Date()): Promise<AutoPublishReport> {
  const nowIso = now.toISOString();
  const { data, error } = await db
    .from("journal_issues").select(AUTO_COLUMNS)
    .eq("status", "draft").gte("period_month", AUTO_FIRST_PERIOD)
    .not("preview_sent_at", "is", null).is("vetoed_at", null).lte("auto_publish_at", nowIso)
    .order("period_month", { ascending: true }).limit(3);
  if (error) {
    if (isJournalSchemaMissing(error)) return { state: "schema_missing" };
    console.error("[journal-auto] due read:", error.code ?? "no-code");
    return { state: "read_failed" };
  }
  const items: AutoPublishItem[] = [];
  for (const row of (data ?? []) as unknown as AutoIssueRow[]) {
    const base = { issueId: row.id, period: row.period_month };
    if (!planAutoPublish(row, now).due) {
      items.push({ ...base, state: "not_due" });
      continue;
    }
    const loaded = await loadIssue(db, row.id);
    if (!loaded || loaded === "schema_missing") {
      items.push({ ...base, state: "failed" });
      continue;
    }
    // The admin's own approval rules: never an empty issue, never an item that is not approved.
    if (loaded.rows.length === 0) {
      items.push({ ...base, state: "empty" });
      continue;
    }
    if (loaded.rows.some((r) => r.status !== "approved")) {
      items.push({ ...base, state: "entry_not_approved" });
      continue;
    }
    const { data: after, error: uErr } = await db
      .from("journal_issues")
      .update({ status: "approved", approved_by: null, approved_at: nowIso })
      .eq("id", row.id).eq("status", "draft").is("vetoed_at", null)
      .not("preview_sent_at", "is", null).lte("auto_publish_at", nowIso)
      .select("id, status, approved_at").maybeSingle();
    if (uErr) {
      // P0001: the database's own guard (20261223_20) refused it — early, vetoed or never previewed.
      console.error("[journal-auto] publish:", uErr.code ?? "no-code");
      items.push({ ...base, state: uErr.code === "P0001" ? "refused" : "failed" });
      continue;
    }
    if (!after) {
      items.push({ ...base, state: "changed" });
      continue;
    }
    await logAdminAction({
      actorId: null,
      actorType: "system",
      action: "journal_issue_approve",
      targetType: "journal_issue",
      targetId: row.id,
      before: { status: "draft" },
      after,
      metadata: {
        auto: true,
        period_month: row.period_month,
        entries: loaded.rows.length,
        preview_sent_at: row.preview_sent_at,
        auto_publish_at: row.auto_publish_at,
      },
    });
    items.push({ ...base, state: "published", entries: loaded.rows.length });
  }
  return { state: "ok", items };
}
