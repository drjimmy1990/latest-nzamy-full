import { NextRequest, NextResponse } from "next/server";
import { DB_ERROR_AR } from "@/lib/api/dbError";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { isJournalSchemaMissing, loadIssue, sendIssueBatch } from "@/lib/journal/journalServer";
import { cleanMediaPath, openUntilAllowed, openUntilFromInput } from "@/lib/journal/journal";
import { AUTO_COLUMNS, AUTO_FIRST_PERIOD, type AutoIssueRow } from "@/lib/journal/journalAuto";

/**
 * PATCH /api/v1/admin/journal/issues/[id] — approve, return to draft, or
 * send one batch of a monthly issue (owner Q192: approved by an admin before
 * it is sent; batch l13). Staff role broadcasts.send; audited.
 *
 *   {action: "approve"}    draft → approved. Refused when the issue is empty
 *                          or carries an entry that is no longer approved.
 *   {action: "unapprove"}  approved → draft, only before any e-mail went out.
 *   Approval IS the permission to send: once the cron is scheduled it sends
 *   every approved issue on its next run, even if nobody presses «إرسال».
 *   {action: "send"}       approved / sending → e-mails one batch (10) to the
 *                          accounts with «النشرة» on (sendIssueBatch); press
 *                          again (or let the cron run) for the next batch.
 *                          Refused while the journal switch is off or e-mail
 *                          is not set up — said plainly, nothing is sent.
 *   {action: "update", cover_path?, banner_path?, social_path?,
 *    open_to_registered_until?}  (l21) the issue's pictures (hosted
 *                          /journal/… files; a draft only) and the date
 *                          until which every registered account reads it in
 *                          full ("YYYY-MM-DD" = to the end of that Riyadh
 *                          day, "" = closed; never later than one month
 *                          after the sending began — or after today, before
 *                          it sends; any status — the first issue
 *                          gets one month automatically when it starts
 *                          sending, owner 11-29).
 *   l23 (owner 1-Dec §٢ ENH-17, the automatic publication):
 *   {action: "veto"}       «إيقاف النشر التلقائي لهذا العدد»: a draft of an
 *                          automated month (December 2026 on) is never
 *                          approved nor sent by the automation while vetoed
 *                          (vetoed_at / vetoed_by; the database refuses it
 *                          too). The admin may still approve and send it.
 *   {action: "unveto"}     «إلغاء الإيقاف»: back to its auto_publish_at — or
 *                          the next run, when that time has passed.
 *   «unapprove» of an issue the automation previewed also vetoes it, so the
 *   next run does not approve it again.
 */
export const dynamic = "force-dynamic";

/** E-mails per «إرسال» press (the cron sends SEND_BATCH = 40 per run). */
const ADMIN_SEND_BATCH = 10;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SKIP_AR: Record<string, string> = {
  journal_disabled: "المجلة مطفأة من «مفاتيح الميزات»، فلا يُرسل العدد حتى تُفعَّل.",
  email_unavailable: "البريد الإلكتروني غير مُعدّ على الخادم، فلم يُرسل شيء.",
  not_approved: "اعتمد العدد أولاً.",
  schema_missing: "جداول المجلة غير موجودة بعد.",
};

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireStaff("broadcasts.send");
  if (!gate.ok) return gate.response;
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "معرّف غير صالح" }, { status: 400 });
  const body = (await request.json().catch(() => null)) as { action?: unknown } | null;
  const action = body?.action;
  if (action !== "approve" && action !== "unapprove" && action !== "send" && action !== "update" && action !== "veto" && action !== "unveto") {
    return NextResponse.json({ error: "إجراء غير معروف" }, { status: 400 });
  }

  try {
    const db = await createServiceClient();

    if (action === "send") {
      // A smaller batch than the cron's: this answers a browser request, which
      // must end before the reverse proxy's read timeout.
      const report = await sendIssueBatch(db, id, ADMIN_SEND_BATCH);
      if (report.skipped) return NextResponse.json({ error: SKIP_AR[report.skipped] ?? "لم يُرسل شيء", data: report }, { status: 409 });
      if (!report.ok) {
        console.error("[admin/journal/issues/[id] send]", report.error ?? "error");
        return NextResponse.json({ error: report.error === "not_found" ? "العدد غير موجود" : "تعذّر إكمال الإرسال الآن — أعد المحاولة", data: report }, { status: report.error === "not_found" ? 404 : 500 });
      }
      await logAdminAction({
        actorId: gate.userId,
        action: "journal_issue_send_batch",
        targetType: "journal_issue",
        targetId: id,
        after: { sent: report.sent, sunk: report.sunk, failed: report.failed, skipped_accounts: report.skippedAccounts, done: report.done },
      });
      return NextResponse.json({ data: report });
    }

    const loaded = await loadIssue(db, id);
    if (loaded === "schema_missing") return NextResponse.json({ error: SKIP_AR.schema_missing, code: "schema_missing" }, { status: 503 });
    if (!loaded) return NextResponse.json({ error: "العدد غير موجود" }, { status: 404 });
    const { issue, rows } = loaded;
    const nowIso = new Date().toISOString();

    if (action === "veto" || action === "unveto") {
      if (issue.status !== "draft") return NextResponse.json({ error: "النشر التلقائي يخصّ عدداً لم يُعتمد بعد" }, { status: 409 });
      if (issue.period_month < AUTO_FIRST_PERIOD) return NextResponse.json({ error: "هذا العدد يُعتمد ويُرسل من هذه الصفحة، فلا نشر تلقائياً له" }, { status: 409 });
      const veto = action === "veto";
      let q = db.from("journal_issues")
        .update(veto ? { vetoed_at: nowIso, vetoed_by: gate.userId } : { vetoed_at: null, vetoed_by: null })
        .eq("id", id).eq("status", "draft");
      q = veto ? q.is("vetoed_at", null) : q.not("vetoed_at", "is", null);
      const { data, error } = await q.select(AUTO_COLUMNS).maybeSingle();
      if (error) {
        if (isJournalSchemaMissing(error)) return NextResponse.json({ error: "النشر التلقائي غير مُعدّ في قاعدة البيانات بعد" }, { status: 503 });
        console.error("[admin/journal/issues/[id] PATCH veto]", error.code ?? "no-code");
        return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
      }
      if (!data) {
        return NextResponse.json({ error: veto ? "النشر التلقائي موقوف لهذا العدد أصلاً، أو تغيّر العدد للتو" : "النشر التلقائي غير موقوف لهذا العدد، أو تغيّر العدد للتو" }, { status: 409 });
      }
      const after = data as unknown as AutoIssueRow;
      await logAdminAction({
        actorId: gate.userId,
        action: veto ? "journal_issue_auto_veto" : "journal_issue_auto_unveto",
        targetType: "journal_issue",
        targetId: id,
        before: { status: issue.status },
        after,
        metadata: { period_month: issue.period_month, preview_sent_at: after.preview_sent_at, auto_publish_at: after.auto_publish_at },
      });
      return NextResponse.json({ data: after });
    }

    if (action === "update") {
      const b = body as Record<string, unknown>;
      const patch: Record<string, unknown> = {};
      for (const k of ["cover_path", "banner_path", "social_path"] as const) {
        if (!Object.hasOwn(b, k)) continue;
        if (issue.status !== "draft") return NextResponse.json({ error: "صور العدد تُعدَّل ما دام مسودة" }, { status: 409 });
        const raw = typeof b[k] === "string" ? (b[k] as string).trim() : "";
        const path = raw ? cleanMediaPath(raw) : null;
        if (raw && !path) return NextResponse.json({ error: "مسار الصورة مثل /journal/2026-11/cover_a4.webp (ملف مرفوع مع الموقع)" }, { status: 400 });
        patch[k] = path;
      }
      if (Object.hasOwn(b, "open_to_registered_until")) {
        const until = openUntilFromInput(b.open_to_registered_until);
        if (until === undefined) return NextResponse.json({ error: "تاريخ الفتح للمسجلين غير صالح" }, { status: 400 });
        // The owner's word: one month from the sending, never longer (an access gate, not a display setting).
        // l21 (money L7 + re-review N1): the month is counted from the sending, or from the approval
        // for an approved issue not sent yet — never from "today" — so it can't be pushed forward
        // day after day; re-saving the date shown (or any date inside that month) is fine.
        if (!openUntilAllowed(until, issue.send_started_at ?? null, new Date(), issue.approved_at ?? null)) {
          return NextResponse.json({ error: "أقصى مدة لفتح العدد للحسابات المسجّلة شهر واحد من بدء إرساله" }, { status: 400 });
        }
        patch.open_to_registered_until = until;
      }
      if (Object.keys(patch).length === 0) return NextResponse.json({ error: "لا توجد حقول للتحديث" }, { status: 400 });
      const { data, error } = await db.from("journal_issues").update(patch).eq("id", id).eq("status", issue.status)
        .select("id, status, cover_path, banner_path, social_path, open_to_registered_until").maybeSingle();
      if (error) {
        if (isJournalSchemaMissing(error)) return NextResponse.json({ error: SKIP_AR.schema_missing }, { status: 503 });
        console.error("[admin/journal/issues/[id] PATCH update]", error.code ?? "no-code");
        return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
      }
      if (!data) return NextResponse.json({ error: "تغيّر العدد للتو — أعد تحميل الصفحة" }, { status: 409 });
      await logAdminAction({
        actorId: gate.userId,
        action: "journal_issue_update",
        targetType: "journal_issue",
        targetId: id,
        before: {
          cover_path: issue.cover_path ?? null,
          banner_path: issue.banner_path ?? null,
          social_path: issue.social_path ?? null,
          open_to_registered_until: issue.open_to_registered_until ?? null,
        },
        after: data,
      });
      return NextResponse.json({ data });
    }

    let update: Record<string, unknown>;
    let from: string;
    if (action === "approve") {
      if (issue.status !== "draft") return NextResponse.json({ error: "العدد ليس بانتظار الاعتماد" }, { status: 409 });
      if (rows.length === 0) return NextResponse.json({ error: "العدد فارغ — أعد بنائه بعد اعتماد الأخبار" }, { status: 409 });
      if (rows.some((r) => r.status !== "approved")) {
        return NextResponse.json({ error: "في العدد خبر لم يعد معتمداً — أعد بناء العدد" }, { status: 409 });
      }
      update = { status: "approved", approved_by: gate.userId, approved_at: nowIso };
      from = "draft";
    } else {
      if (issue.status !== "approved") return NextResponse.json({ error: "لا يُعاد إلى المسودة إلا عدد معتمد لم يبدأ إرساله" }, { status: 409 });
      const { count, error: cErr } = await db.from("journal_issue_sends").select("user_id", { count: "exact", head: true }).eq("issue_id", id);
      if (cErr) throw new Error(cErr.code ?? "count");
      if ((count ?? 0) > 0) return NextResponse.json({ error: "بدأ إرسال هذا العدد، فلا يُعاد إلى المسودة" }, { status: 409 });
      update = { status: "draft", approved_by: null, approved_at: null };
      from = "approved";
      // l23: an issue the automation previewed would be approved again by its next run —
      // returning it to draft also stops its automatic publication (un-veto to re-arm).
      const { data: autoRow, error: autoErr } = await db.from("journal_issues").select(AUTO_COLUMNS).eq("id", id).maybeSingle();
      if (!autoErr && (autoRow as unknown as AutoIssueRow | null)?.preview_sent_at) {
        Object.assign(update, { vetoed_at: nowIso, vetoed_by: gate.userId });
      }
    }

    const { data, error } = await db.from("journal_issues").update(update).eq("id", id).eq("status", from).select("id, status, approved_at").maybeSingle();
    if (error) {
      if (isJournalSchemaMissing(error)) return NextResponse.json({ error: SKIP_AR.schema_missing }, { status: 503 });
      console.error("[admin/journal/issues/[id] PATCH]", error.code ?? "no-code");
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }
    if (!data) return NextResponse.json({ error: "تغيّر العدد للتو — أعد تحميل الصفحة" }, { status: 409 });
    await logAdminAction({
      actorId: gate.userId,
      action: action === "approve" ? "journal_issue_approve" : "journal_issue_unapprove",
      targetType: "journal_issue",
      targetId: id,
      before: { status: issue.status },
      after: data,
      metadata: { period_month: issue.period_month, entries: rows.length },
    });
    return NextResponse.json({ data });
  } catch (err) {
    console.error("[admin/journal/issues/[id] PATCH] threw:", err instanceof Error ? err.name : "error");
    return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
  }
}
