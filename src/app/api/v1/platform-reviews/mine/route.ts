import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireApiUser } from "@/lib/auth/apiAuth";

/**
 * GET /api/v1/platform-reviews/mine → `{ review: { rating, body,
 * displayName, status, updatedAt } | null }` — the signed-in user's own
 * platform review (owner file 04 §2; batch l21), read with HIS session: the
 * RLS policy "platform_reviews: owner reads own" (20261220_41) returns only
 * his row. The moderator's id and reason are not sent.
 */
export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET() {
  const supabase = await createClient();
  const auth = await requireApiUser(supabase, { error: "Unauthorized" });
  if (auth instanceof NextResponse) return auth;
  const { data, error } = await supabase
    .from("platform_reviews")
    .select("rating, body, display_name, status, updated_at")
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (error) {
    // Before 20261220_41 runs (42P01 / PGRST205) or any failure: no review to show.
    return NextResponse.json({ review: null, unavailable: true }, { headers: NO_STORE });
  }
  return NextResponse.json(
    {
      review: data
        ? {
            rating: data.rating,
            body: data.body,
            displayName: data.display_name ?? null,
            status: data.status,
            updatedAt: data.updated_at,
          }
        : null,
    },
    { headers: NO_STORE },
  );
}
