import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { currentPlanRow, type ActivePlanRow } from "@/lib/entitlementGrantRules";
import { TIER_RANK } from "@/lib/access-control";
import { stripInternalNotes } from "@/lib/services/internalNotes";
import { isAuthUnavailable, authUnavailableResponse } from "@/lib/auth/apiAuth";

/**
 * GET /api/v1/dashboard/summary — Aggregated dashboard data
 * Auth required.
 * Runs 7 queries in parallel. A query that fails keeps its empty default AND
 * puts its section name in `unavailable` (C-03, audit 2026-12-10): supabase-js
 * answers `{ error }` rather than throwing, so the default alone would reach
 * the client's home as "nothing" — no orders, no appointment, no plan — when
 * the truth is "not read". The page reads the list (`_summarySections.ts`).
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (isAuthUnavailable(user, authError)) return authUnavailableResponse();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const uid = user.id;

  // The sections whose read failed. Each arm keeps its default and names
  // itself here; the reply carries the list beside the values.
  const unavailable: string[] = [];
  const markUnavailable = (section: string, cause: unknown) => {
    unavailable.push(section);
    const message = cause && typeof cause === "object" && "message" in cause ? String((cause as { message: unknown }).message) : String(cause);
    console.error(`[dashboard/summary] ${section} read failed:`, message);
  };

  // Run all queries in parallel — a failed one returns its default and is named in `unavailable`
  const [
    activeCasesResult,
    nextAppointment,
    recentMessages,
    subscription,
    communityPreview,
    walletBalance,
    unreadNotifications,
  ] = await Promise.all([
    // 1. Active cases — the three most recent, PLUS how many there really are.
    //
    // WHY THE COUNT — the row list is capped at 3 for the dashboard's preview
    // grid, and the landing page prints the number of open orders in
    // its welcome line and in the section badge. Printing the length of a
    // capped list tells a client with seven open orders that they have three,
    // which is a false statement about their own file. `count: "exact"`
    // counts every row matching the filters and ignores the limit.
    //
    // NAMED COLUMNS, not `select("*")` — the client dashboard is the only
    // consumer of this field and needs exactly these five. The wider select
    // also shipped the `requester` and `payment` blobs to the browser for no
    // reader at all.
    Promise.resolve(
      supabase
        .from("service_requests")
        .select("id, title, status, metadata, created_at", { count: "exact" })
        .eq("requester_user_id", uid)
        .in("status", ["pending_assignment", "assigned", "in_review"])
        .order("created_at", { ascending: false })
        .limit(3),
    )
      .then(({ data, count, error }) => {
        if (error) {
          markUnavailable("activeCases", error);
          return { rows: [], total: 0 };
        }
        return {
          // This is the client's OWN dashboard (rows are scoped to
          // requester_user_id = uid above) — the same "reading my own order"
          // case service-requests/[id]/route.ts hardcodes `isAdmin: false` for,
          // never a staff queue. metadata.internalNotes is a private note the
          // team writes about the client, and every other read path
          // (service-requests list/[id], the n8n payload) strips it via this
          // same helper before a non-admin caller ever sees the row — this was
          // the one path that shipped it raw. See src/lib/services/internalNotes.ts.
          rows: (data ?? []).map((row) => ({
            ...row,
            metadata: stripInternalNotes(
              row.metadata as Record<string, unknown> | null | undefined,
              false,
            ),
          })),
          // A null count (PostgREST omitted the range header) must not become a
          // zero that contradicts the rows we are about to return.
          total: count ?? (data?.length ?? 0),
        };
      })
      .catch((e) => {
        markUnavailable("activeCases", e);
        return { rows: [], total: 0 };
      }),

    // 2. Next appointment — the soonest OPEN consultation (C-10). The status
    //    CHECK is requested/scheduled/completed/cancelled/no_show; the last
    //    three are not an appointment the client still has. maybeSingle(), not
    //    single(): no booking is zero rows, which single() reports as an error.
    Promise.resolve(
      supabase
        .from("consultations")
        .select("*")
        .eq("requester_user_id", uid)
        .gt("scheduled_at", new Date().toISOString())
        .not("status", "in", "(cancelled,completed,no_show)")
        .order("scheduled_at", { ascending: true })
        .limit(1)
        .maybeSingle(),
    )
      .then(({ data, error }) => {
        if (error) {
          markUnavailable("nextAppointment", error);
          return null;
        }
        return data ?? null;
      })
      .catch((e) => {
        markUnavailable("nextAppointment", e);
        return null;
      }),

    // 3. Recent messages (rooms the user participates in)
    (async () => {
      const { data: parts, error: partsError } = await supabase
        .from("chat_participants")
        .select("room_id")
        .eq("user_id", uid);
      if (partsError) throw partsError;
      const roomIds = (parts ?? []).map((p) => p.room_id);
      if (roomIds.length === 0) return [];
      const { data, error } = await supabase
        .from("chat_messages")
        .select("*")
        .in("room_id", roomIds)
        .order("created_at", { ascending: false })
        .limit(3);
      if (error) throw error;
      return data ?? [];
    })()
      .catch((e) => {
        markUnavailable("recentMessages", e);
        return [];
      }),

    // 4. Active subscription + plan info
    Promise.resolve(
      supabase
        .from("subscriptions")
        .select("*, subscription_plans(*)")
        .eq("user_id", uid)
        .eq("status", "active"),
    )
      // The plan getUserTier() grants: an ended period is not current.
      .then(({ data, error }) => {
        if (error) {
          markUnavailable("subscription", error);
          return null;
        }
        return currentPlanRow((data as ActivePlanRow[] | null) ?? [], Date.now(), TIER_RANK);
      })
      .catch((e) => {
        markUnavailable("subscription", e);
        return null;
      }),

    // 5. Community preview (latest posts)
    Promise.resolve(
      supabase
        .from("community_posts")
        .select("id, title, category, created_at")
        // Owner ٤٢: published questions only (RLS also returns the reader's own under review).
        .in("status", ["active", "closed"])
        .order("created_at", { ascending: false })
        .limit(3),
    )
      .then(({ data, error }) => {
        if (error) {
          markUnavailable("communityPreview", error);
          return [];
        }
        return data ?? [];
      })
      .catch((e) => {
        markUnavailable("communityPreview", e);
        return [];
      }),

    // 6. Wallet balance (sum of transaction amounts)
    Promise.resolve(
      supabase
        .from("wallet_transactions")
        .select("amount")
        .eq("user_id", uid),
    )
      .then(({ data, error }) => {
        if (error) {
          markUnavailable("walletBalance", error);
          return 0;
        }
        if (!data || data.length === 0) return 0;
        return data.reduce(
          (sum: number, t: { amount: number }) => sum + (t.amount ?? 0),
          0,
        );
      })
      .catch((e) => {
        markUnavailable("walletBalance", e);
        return 0;
      }),

    // 7. Unread notifications count
    Promise.resolve(
      supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("user_id", uid)
        .is("read_at", null),
    )
      .then(({ count, error }) => {
        if (error) {
          markUnavailable("unreadNotifications", error);
          return 0;
        }
        return count ?? 0;
      })
      .catch((e) => {
        markUnavailable("unreadNotifications", e);
        return 0;
      }),
  ]);

  return NextResponse.json({
    activeCases: activeCasesResult.rows,
    // The real number of open orders, which `activeCases.length` is not: that
    // array is capped at 3 above.
    activeCasesTotal: activeCasesResult.total,
    nextAppointment,
    recentMessages,
    subscription,
    communityPreview,
    walletBalance,
    unreadNotifications,
    // The sections above that hold a default because their read failed.
    unavailable,
  });
}
