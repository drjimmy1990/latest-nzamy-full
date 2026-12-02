import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * GET /api/v1/admin/platform-reviews → `{ reviews: [...] }` — every platform
 * review, newest first (at most 200), for the moderation page
 * /dashboard/admin/reviews (owner file 04 §2; batch l21). The moderators
 * only — super_admin and partner_ops (requireStaff("reviews.moderate"), l21
 * fixer); approving / rejecting is the PATCH in [id].
 * Each row carries the reviewer's account name and type and whether it is a
 * test account (a test account's review is never published).
 * l23 (owner س٢٦م): + moderationSource ('auto' | 'manual' | null),
 * autoVerdict ('approved' | 'held' | null) and autoReason (reason codes,
 * named in Arabic by the page) — from 20261223_40; before it runs the list
 * is read without them (null).
 */
export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "private, no-store" };
const COLUMNS = "id, user_id, rating, body, display_name, status, reject_reason, moderated_at, created_at, updated_at";
const AUTO_COLUMNS = "moderation_source, auto_verdict, auto_reason";

export async function GET() {
  const gate = await requireStaff("reviews.moderate");
  if (!gate.ok) return gate.response;
  try {
    const admin = await createServiceClient();
    const list = (columns: string) =>
      admin.from("platform_reviews").select(columns).order("updated_at", { ascending: false }).limit(200);
    let { data, error } = await list(`${COLUMNS}, ${AUTO_COLUMNS}`);
    // 42703 / PGRST204: 20261223_40 not run yet — the list without the automatic check
    if (error && (error.code === "42703" || error.code === "PGRST204")) ({ data, error } = await list(COLUMNS));
    if (error) {
      console.error("[admin/platform-reviews GET] failed:", error.code, error.message);
      return NextResponse.json({ error: "تعذّر تحميل التقييمات." }, { status: 500, headers: NO_STORE });
    }
    const rows = (data ?? []) as unknown as Array<Record<string, unknown>>;
    const ids = [...new Set(rows.map((r) => r.user_id as string))];
    const names = new Map<string, { name: string; type: string }>();
    const tests = new Set<string>();
    if (ids.length) {
      const [{ data: profiles }, { data: testRows }] = await Promise.all([
        admin.from("profiles").select("id, display_name, user_type").in("id", ids),
        admin.from("test_accounts").select("user_id").in("user_id", ids),
      ]);
      for (const p of profiles ?? []) names.set(p.id as string, { name: (p.display_name as string) || "", type: (p.user_type as string) || "" });
      for (const t of testRows ?? []) tests.add(t.user_id as string);
    }
    return NextResponse.json(
      {
        reviews: rows.map((r) => ({
          id: r.id,
          rating: r.rating,
          body: r.body,
          displayName: r.display_name,
          status: r.status,
          rejectReason: r.reject_reason,
          moderatedAt: r.moderated_at,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
          accountName: names.get(r.user_id as string)?.name ?? "",
          accountType: names.get(r.user_id as string)?.type ?? "",
          testAccount: tests.has(r.user_id as string),
          moderationSource: r.moderation_source ?? null,
          autoVerdict: r.auto_verdict ?? null,
          autoReason: r.auto_reason ?? null,
        })),
      },
      { headers: NO_STORE },
    );
  } catch (err) {
    console.error("[admin/platform-reviews GET] failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "تعذّر تحميل التقييمات." }, { status: 500, headers: NO_STORE });
  }
}
