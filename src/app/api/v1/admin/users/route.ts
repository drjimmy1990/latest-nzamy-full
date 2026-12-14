import { NextRequest, NextResponse } from "next/server";
import { dbErrorJson } from "@/lib/api/dbError";
import { createServiceClient } from "@/lib/supabase/server";
import { DB_USER_TYPES, type DbUserType } from "@/lib/auth/userTypes";
import { requireStaff } from "@/lib/access-control";
import { readAdminBalances } from "@/lib/payments/pointsAdmin";
import { readPendingAppealIds, readSuspendedIds } from "@/lib/accountSuspension/suspensionServer";
import { adminUserSearchClause } from "@/lib/admin/userSearch";
import { realEmailOrNull } from "@/lib/auth/noEmail";
import { readAccountFacts } from "@/lib/admin/accountFactsServer";
import { accountTypeLabelAr, type AccountKindInput } from "@/lib/admin/accountTypeConvert";
import {
  LIST_STATUSES,
  FROZEN_KEY_FIELD,
  applyUserListFilters,
  embeddedOne,
  isFilterFieldMissing,
  parseFrozenFilter,
  parseUserListFilters,
  pickCurrentSubscription,
  userCountSelect,
  userListSelect,
  type ListStatus,
} from "@/lib/admin/userListFilters";

/**
 * The search box's `or=` clause (name, English name, e-mail, and — owner
 * answer ٢٣٥ §4 — the mobile in any spelling): src/lib/admin/userSearch.ts.
 */
const searchClause = adminUserSearchClause;

/** 20261224_50 not run yet: the plan / status filters cannot be applied. */
const FILTERS_NOT_INSTALLED_AR = "تصفية الخطة والحالة غير متاحة بعد — تحتاج تحديثاً في قاعدة البيانات. بقية القائمة تعمل.";
/** 20270107_40 not run yet: «المجمَّدون» cannot be applied. */
const FROZEN_FILTER_NOT_INSTALLED_AR = "تصفية «المجمَّدون» غير متاحة بعد — تحتاج تحديثاً في قاعدة البيانات. بقية القائمة تعمل.";

/**
 * GET /api/v1/admin/users — List all users with subscription info
 *
 * Query params (src/lib/admin/userListFilters.ts reads and checks them; an
 * unknown value is a 400, never an empty 200):
 *   - search         (display_name / display_name_en / email / phone — a
 *                     Saudi mobile in any spelling, src/lib/admin/userSearch.ts;
 *                     the e-mail arm never matches a no-email placeholder)
 *   - role           (`profiles.user_type`, one of the nine `DB_USER_TYPES`;
 *                     `role=lawyer` alone = every lawyer, both kinds — as before)
 *   - kind           (l24, owner item ١٤: advocate | consultant | unclassified
 *                     — lawyer_profiles.practice_kind, or no lawyer_profiles row)
 *   - tier           (free | ai | pro | corp | max | none — the CURRENT
 *                     subscription's tier; computed field admin_user_plan_key)
 *   - status         (active | pending | trial | suspended — computed field
 *                     admin_user_status_key)
 *   - frozen         (`1` → only the frozen accounts — an open deletion request;
 *                     computed field admin_user_frozen, 20270107_40; owner L-27)
 *   - include_counts (`1` → also return the per-type, per-kind and per-status counts)
 *   - page           (default 1)
 *   - limit          (default 20)
 *
 * l24: `tier` and `status` NARROW the profiles and the count on the server
 * (20261224_50). Before l24 they were applied to the embedded
 * `subscriptions!left(...)` rows and narrowed nothing. Every row carries
 * practice_kind / provider_type (provider_profiles.sub_role), account_kind and
 * account_type_label (accountTypeConvert.ts).
 *
 * Requires: a staff role that may read (requireStaff("read"), C34).
 */
export async function GET(request: NextRequest) {
  // ── Staff gate (C34): the same gate as every other admin read ──────────────
  const gate = await requireStaff("read");
  if (!gate.ok) return gate.response;

  // ── Parse query params ─────────────────────────────────────────────────────
  const { searchParams } = new URL(request.url);
  const search = searchParams.get("search");
  const includeCounts = searchParams.get("include_counts") === "1";
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10));
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get("limit") ?? "20", 10)));
  const offset = (page - 1) * limit;

  // ── role / kind / tier / status must be real values ───────────────────────
  //
  // Refused here rather than handed to `.eq(…)`, which would match nothing and
  // return an empty page with a 200 — on screen indistinguishable from "there
  // are no such accounts" (how the old `judge` chip stayed empty for so long:
  // `judge` is a government_profiles.role, not a profiles.user_type). An empty
  // value (`?role=`) means "no filter".
  const parsed = parseUserListFilters(searchParams);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const filters = parsed.value;
  // «المجمَّدون» (owner L-27, kept by v3 12-11): narrows the list and every count.
  const frozenOnly = parseFrozenFilter(searchParams);

  const adminClient = await createServiceClient();

  try {
    // ── Build the query ────────────────────────────────────────────────────
    const orClause = searchClause(search);
    let query = applyUserListFilters(
      adminClient
        .from("profiles")
        .select(userListSelect(filters.kind), { count: "exact" })
        .order("created_at", { ascending: false }),
      filters,
    );
    if (orClause) {
      query = query.or(orClause);
    }
    if (frozenOnly) query = query.eq(FROZEN_KEY_FIELD, true);

    // ── Counts for the filter bar and the KPI tiles ──────────────────────────
    //
    // Parallel `head` counts rather than one `select("user_type")` tally: an
    // un-ranged select is capped by PostgREST's `max-rows` (1000 by default),
    // so a tally silently undercounts once the table passes that.
    //
    // Gated on `include_counts`: the entitlements screen calls this route once
    // per search keystroke and reads `data` alone.
    //
    // What narrows each count — the same predicates as the list, so a chip's
    // number is exactly the rows it shows:
    //   counts[type]          search + tier + status (not role / kind: the chips
    //                         pick among them)
    //   lawyer_kind_counts    search + tier + status, per practice kind;
    //                         «unclassified» = lawyers − advocates − consultants
    //                         (lawyer_profiles.user_id is the primary key and
    //                         practice_kind is NOT NULL, so the rest have no row)
    //   status_counts         search + role + kind + tier, per status (the KPI
    //                         tiles); absent before 20261224_50 runs
    const base = { role: null, kind: null, tier: filters.tier, status: filters.status } as const;
    const headCount = (kind: Parameters<typeof userCountSelect>[0]) =>
      adminClient.from("profiles").select(userCountSelect(kind), { count: "exact", head: true });
    // search, and «المجمَّدون» when asked — the same predicates as the list
    const narrow = <Q extends { or(c: string): Q; eq(c: string, v: boolean): Q }>(q: Q): Q => {
      const searched = orClause ? q.or(orClause) : q;
      return frozenOnly ? searched.eq(FROZEN_KEY_FIELD, true) : searched;
    };

    const countsPromise = includeCounts
      ? Promise.all([
          Promise.all(DB_USER_TYPES.map((t) => narrow(applyUserListFilters(headCount(null), base).eq("user_type", t)))),
          Promise.all(
            (["advocate", "consultant"] as const).map((k) => narrow(applyUserListFilters(headCount(k), { ...base, kind: k }))),
          ),
          Promise.all(
            LIST_STATUSES.map((st) =>
              narrow(applyUserListFilters(headCount(filters.kind), { ...filters, status: st })),
            ),
          ),
        ])
      : null;

    // ── Paginate ─────────────────────────────────────────────────────────────
    query = query.range(offset, offset + limit - 1);

    const { data, error, count } = await query;

    if (error) {
      // «المجمَّدون» before 20270107_40: said, never "everyone".
      if (frozenOnly && typeof error.message === "string" && error.message.includes(FROZEN_KEY_FIELD)) {
        return NextResponse.json({ error: FROZEN_FILTER_NOT_INSTALLED_AR, code: "filters_not_installed" }, { status: 503 });
      }
      // The plan / status filters before 20261224_50: said, never "everyone".
      if (isFilterFieldMissing(error)) {
        return NextResponse.json({ error: FILTERS_NOT_INSTALLED_AR, code: "filters_not_installed" }, { status: 503 });
      }
      return dbErrorJson("admin/users GET", error);
    }

    // A count that failed is not a zero: the whole group is left out, and the
    // filter bar then shows chips without numbers rather than a wrong one.
    type CountResult = { count: number | null; error: unknown };
    const okCounts = (rs: CountResult[]) => (rs.every((r) => !r.error && typeof r.count === "number") ? rs.map((r) => r.count as number) : null);
    const countGroups = countsPromise ? await countsPromise : null;
    const typeCounts = countGroups ? okCounts(countGroups[0] as CountResult[]) : null;
    const counts = typeCounts
      ? (Object.fromEntries(DB_USER_TYPES.map((t, i) => [t, typeCounts[i]])) as Record<DbUserType, number>)
      : null;
    const kindCounts = countGroups ? okCounts(countGroups[1] as CountResult[]) : null;
    const lawyerKindCounts =
      counts && kindCounts && counts.lawyer - kindCounts[0] - kindCounts[1] >= 0
        ? { advocate: kindCounts[0], consultant: kindCounts[1], unclassified: counts.lawyer - kindCounts[0] - kindCounts[1] }
        : null;
    const statusNums = countGroups ? okCounts(countGroups[2] as CountResult[]) : null;
    const statusCounts = statusNums
      ? (Object.fromEntries(LIST_STATUSES.map((st, i) => [st, statusNums[i]])) as Record<ListStatus, number>)
      : null;

    // The select is built at run time (userListSelect), so supabase-js cannot
    // type the rows: read them as plain records.
    const rows = (data ?? []) as unknown as Array<Record<string, unknown>>;
    const rowIds = rows.map((row) => row.id as string);

    // A failed balance read shows «—» (null) on each row; it never fails the page.
    const byUser = await readAdminBalances(adminClient, rowIds);
    // TODO 3.5: which rows are banned now (20261124_60). Unknown (null: the
    // migration not run, a failed read) shows no suspension, never a guess.
    const suspendedIds = await readSuspendedIds(adminClient, rowIds);
    // Owner س٢١٥: which rows have an appeal waiting (empty when unreadable).
    const appealIds = await readPendingAppealIds(adminClient, rowIds);
    // LIVE-29-01/02 (batch l20): confirmed mobile, last sign-in, the library
    // grant, other accounts on the same number, the balance breakdown —
    // admin_account_facts (20261215_71). null (not run yet, a failed read) → «—».
    const factsByUser = await readAccountFacts(adminClient, rowIds);
    // ── Transform results ────────────────────────────────────────────────────
    const users = rows.map((row) => {
      // The CURRENT subscription — the same order as admin_user_plan_key /
      // admin_user_status_key (20261224_50), so a row's badge is the value its
      // filter tested: active, else trialing, else the newest.
      const current = pickCurrentSubscription(row.subscriptions as Record<string, unknown>[] | Record<string, unknown> | null);
      // owner item ١٤: the practice kind / provider sub-type. A one-to-one
      // embed comes back as an object; no row → null («غير مصنّف»).
      const lawyer = embeddedOne(row.lawyer_profiles);
      const provider = embeddedOne(row.provider_profiles);
      const practiceKind = typeof lawyer?.practice_kind === "string" ? lawyer.practice_kind : null;
      const providerType = typeof provider?.sub_role === "string" ? provider.sub_role : null;
      const kind: AccountKindInput =
        row.user_type === "lawyer" ? practiceKind : row.user_type === "provider" ? providerType : undefined;

      return {
        id: row.id,
        display_name: row.display_name,
        display_name_en: row.display_name_en,
        // release 18: an address or null, never the no-email placeholder (the page shows the label)
        email: realEmailOrNull(row.email),
        phone: row.phone,
        user_type: row.user_type,
        practice_kind: row.user_type === "lawyer" ? practiceKind : null,
        provider_type: row.user_type === "provider" ? providerType : null,
        ...(kind === undefined ? {} : { account_kind: kind }),
        account_type_label: accountTypeLabelAr(row.user_type, kind),
        avatar_url: row.avatar_url,
        verified_at: row.verified_at,
        created_at: row.created_at,
        subscription: current
          ? {
              id: current.id,
              tier: current.tier,
              plan_id: current.plan_id,
              status: current.status,
              billing_cycle: current.billing_cycle,
              current_period_end: current.current_period_end,
              created_at: current.created_at,
            }
          : null,
        credit_balance: byUser ? byUser.get(row.id as string) ?? 0 : null,
        suspended: suspendedIds ? suspendedIds.has(row.id as string) : null,
        appeal_pending: appealIds.has(row.id as string),
        facts: factsByUser ? factsByUser.get(row.id as string) ?? null : null,
      };
    });

    return NextResponse.json({
      data: users,
      total: count ?? 0,
      page,
      limit,
      // Absent — not a zeroed object — when the caller did not ask for counts.
      // Nine zeros would read on the filter bar as "no users of any type",
      // which is a claim this response has not made.
      ...(counts ? { counts } : {}),
      // l24 (owner item ١٤): the lawyer chips — advocate / consultant / no row.
      ...(lawyerKindCounts ? { lawyer_kind_counts: lawyerKindCounts } : {}),
      // l24: the KPI tiles over the whole matching set, not the loaded page.
      ...(statusCounts ? { status_counts: statusCounts } : {}),
    });
  } catch (err) {
    console.error("[admin/users] GET error:", err);
    return NextResponse.json(
      { error: "حدث خطأ أثناء جلب المستخدمين" },
      { status: 500 },
    );
  }
}
