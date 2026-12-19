import { NextResponse, type NextRequest } from "next/server";
import { DB_ERROR_AR } from "@/lib/api/dbError";
import { assertRole } from "@/lib/auth/assertRole";
import { describeActivityEvent, type ActivityBadge } from "@/lib/events";
import { aiRunActivityItem, readAiRunActivity, type AiRunActivityRow } from "@/lib/ai/aiRunActivity";
import { mergeActivityPage, mergeFilteredActivityPage } from "@/lib/activity/activityPage";
import { resolveCallerFirm } from "@/lib/auth/firmMembershipAccess";
import { createServiceClient } from "@/lib/supabase/server";
import { FIRM_CASE_VIEW_ROLES, FIRM_ACTIVITY_PAGE_ROLES } from "@/constants/entityRouteAccess";
import { maskedActivityTitle, seesActivityDetail, showsActivityLine } from "@/lib/activity/firmActivityDetail";
import { hydrateAuthorNames, type CaseNoteRow } from "@/app/api/v1/cases/[id]/notes/_shared";

/**
 * GET /api/v1/firm/activity
 *
 * Backs /dashboard/firm/activity, which used to render a five-row literal
 * array (`EVENTS` — fabricated actors like «الشريك المدير», «مدير القسم»)
 * with its own toast admitting it: "هذه أحداث mock/local فقط حتى ربط
 * AdminAuditEvent وFirmAuditEvent". `activity_events` (Phase 1,
 * migration 20260903_phase1_case_tables.sql) IS that table now.
 *
 * Firm-wide, not personal: `firm_id` is resolved from `firm_profiles.
 * owner_user_id = caller`, not the `firm_members` lookup the lawyer-side
 * hearings/tasks routes use — this page is reached by the FIRM ACCOUNT
 * (UserTypeGuard allowedTypes=["firm","admin"] on /dashboard/firm/layout.tsx),
 * not by an individual lawyer who happens to belong to one.
 *
 * A caller with no firm row (should not happen behind the guard, but not
 * asserted) gets an empty feed, not an error — same "genuinely empty, not
 * unreadable" distinction every other list route in this codebase makes.
 *
 * Owner answer ٤٤٤ part 1 (2026-11-08): the AI runs made by the FIRM ACCOUNT
 * itself show here too — `ai_runs` rows with `user_id = <this account>`, read
 * through the session client (the "own ai runs" policy, 20261027_10) by the
 * same readAiRunActivity() the lawyer log uses. Runs made by the firm's
 * MEMBERS are NOT merged in: each stays in that member's own log (merging is
 * the later item «23»). So the read below is keyed on `user.id`, never on the
 * firm's member list. A failed AI read degrades (`degraded: true`) instead of
 * failing the hearings/tasks feed.
 *
 * Owner v9 (16 Dec 2026), rule ح٨: the details follow the reader's role. The
 * page roles (FIRM_ACTIVITY_PAGE_ROLES) read the list; a line the role may not
 * read in full is the fact alone (who, when, what kind of work), built here
 * from the server's read. The RLS of 20270119_21 hides the same rows from a
 * direct read. A line on a restricted case or on a colleague's consultation is
 * left out for whoever cannot open it.
 */

const PAGE_SIZE = 30;

interface FirmFeedItem {
  id: number | string;
  badge: ActivityBadge;
  title: string;
  description?: string;
  actorName: string | null;
  caseHref: string | null;
  href: string | null;
  createdAt: string;
}

function firmAiRunItem(row: AiRunActivityRow): FirmFeedItem {
  const item = aiRunActivityItem(row);
  return {
    id: item.id,
    badge: item.badge,
    title: item.title,
    ...(item.description ? { description: item.description } : {}),
    actorName: null,
    caseHref: null,
    href: item.requestHref,
    createdAt: item.createdAt,
  };
}

interface FirmActivityRow {
  id: number;
  kind: string;
  owner_user_id: string | null;
  actor_user_id: string | null;
  actor_name: string | null;
  case_request_id: string | null;
  payload: Record<string, unknown> | null;
  created_at: string;
}

export async function GET(request: NextRequest) {
  try {
    // D-53 (l16): the firm account and the admin as before, plus an ACTIVE
    // member whose role opens the page (rule ح٨: FIRM_ACTIVITY_PAGE_ROLES).
    const auth = await assertRole();
    if (!auth.ok) return auth.response;
    const { user, supabase } = auth;
    const isFirmAccount = auth.userType === "firm" || auth.userType === "admin";

    const rawBefore = request.nextUrl.searchParams.get("before");
    const before = rawBefore && !Number.isNaN(Date.parse(rawBefore)) ? rawBefore : null;

    let firm: { id: string } | null = null;
    let memberRole: string | null = null;
    if (isFirmAccount) {
      const { data, error: firmError } = await supabase
        .from("firm_profiles")
        .select("id")
        .eq("owner_user_id", user.id)
        .maybeSingle();
      if (firmError) {
        console.error("[firm/activity GET] firm_profiles lookup failed:", firmError.message);
        return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
      }
      firm = data ? { id: data.id as string } : null;
    } else {
      const { data: callerFirm, error: memberError } = await resolveCallerFirm(supabase, user.id);
      if (memberError) {
        console.error("[firm/activity GET] membership lookup failed:", memberError.message);
        return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
      }
      if (!callerFirm || !(FIRM_ACTIVITY_PAGE_ROLES as readonly string[]).includes(callerFirm.role)) {
        return NextResponse.json({ error: "غير مصرح — صلاحيات غير كافية" }, { status: 403 });
      }
      firm = { id: callerFirm.id };
      memberRole = callerFirm.role;
    }

    // The firm account's OWN runs — user.id, never a member's (owner ٤٤٤); a
    // member reading the office feed sees its events only.
    const aiRes = isFirmAccount
      ? await readAiRunActivity(supabase, user.id, before, PAGE_SIZE)
      : { rows: [] as AiRunActivityRow[], degraded: false };
    const aiItems = aiRes.rows.map(firmAiRunItem);

    if (!firm) {
      // No firm row for this account — a real state (nothing to show yet),
      // not a failure. Same contract as an empty list anywhere else here.
      // The account's own AI runs exist with or without that row.
      const { page, nextCursor } = mergeActivityPage([{ items: aiItems, full: aiRes.rows.length === PAGE_SIZE }], PAGE_SIZE);
      return NextResponse.json({ items: page, degraded: aiRes.degraded, nextCursor });
    }

    // The gate above decided who reads this firm's log; the rows come from the
    // server's read, and every line is cut to the reader's role below.
    const service = await createServiceClient();
    let query = service
      .from("activity_events")
      .select("id, kind, owner_user_id, actor_user_id, actor_name, case_request_id, payload, created_at")
      .eq("firm_id", firm.id);
    if (before) query = query.lt("created_at", before);

    const { data, error } = await query
      .order("created_at", { ascending: false })
      .limit(PAGE_SIZE)
      .returns<FirmActivityRow[]>();

    if (error) {
      console.error("[firm/activity GET] activity_events query failed:", error.message);
      return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
    }

    const rows = data ?? [];
    const caseIds = [...new Set(rows.map((r) => r.case_request_id).filter((v): v is string => !!v))];
    const readable = new Set<string>();
    const closed = new Set<string>();
    // A consultation is no case file: its line names it without a link to one.
    const consultations = new Set<string>();
    if (caseIds.length > 0) {
      const [mine, all] = await Promise.all([
        supabase.from("service_requests").select("id").in("id", caseIds),
        service.from("service_requests").select("id, is_restricted, type").in("id", caseIds),
      ]);
      if (mine.error || all.error) {
        const e = mine.error ?? all.error;
        console.error("[firm/activity GET] case access read failed:", e?.message, e?.code);
        return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
      }
      for (const c of (mine.data ?? []) as Array<{ id: string }>) readable.add(c.id);
      const known = new Map(((all.data ?? []) as Array<{ id: string; is_restricted: boolean | null; type: string | null }>).map((c) => [c.id, c]));
      for (const id of caseIds) {
        const c = known.get(id);
        if (c?.type === "consultation") consultations.add(id);
        if (!readable.has(id) && (!c || c.is_restricted || c.type === "consultation")) closed.add(id);
      }
    }
    const reader = { uid: user.id, isOwner: isFirmAccount, role: memberRole, readableCaseIds: readable };
    const opensCases = isFirmAccount || (FIRM_CASE_VIEW_ROLES as readonly string[]).includes(memberRole ?? "");
    const names = await hydrateAuthorNames(rows.filter((r) => r.actor_user_id).map((r) => ({ author_user_id: r.actor_user_id })) as unknown as CaseNoteRow[]);
    const eventItems: FirmFeedItem[] = rows
      .filter((row) => showsActivityLine(reader, row, closed))
      .map((row) => {
        const detail = seesActivityDetail(reader, row);
        const described = describeActivityEvent({ kind: row.kind, payload: row.payload });
        const caseHref = detail && opensCases && row.case_request_id && readable.has(row.case_request_id) && !consultations.has(row.case_request_id)
          ? `/dashboard/firm/cases/${row.case_request_id}`
          : null;
        return {
          id: row.id,
          badge: described.badge,
          title: detail ? described.title : maskedActivityTitle(row.kind),
          actorName: (row.actor_user_id && names.get(row.actor_user_id)) || row.actor_name || null,
          caseHref,
          href: caseHref,
          createdAt: row.created_at,
        };
      });
    // Two streams merged: the next page exists when either came back full OR
    // the merge itself overflowed the page (two half-full streams), and the
    // cursor never skips or repeats a row of either (src/lib/activity/
    // activityPage.ts) — the same helper as /api/v1/lawyer/activity.
    // Lines left out above (rule ح٨) must not end the log early or let the
    // other stream run past the rows read (mergeFilteredActivityPage).
    const { page, nextCursor } = mergeFilteredActivityPage(
      { items: eventItems, full: rows.length === PAGE_SIZE },
      rows.length === PAGE_SIZE ? rows[rows.length - 1].created_at : null,
      [{ items: aiItems, full: aiRes.rows.length === PAGE_SIZE }],
      PAGE_SIZE,
    );

    return NextResponse.json({ items: page, degraded: aiRes.degraded, nextCursor });
  } catch (err) {
    console.error("[firm/activity GET] Unexpected error:", err);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
