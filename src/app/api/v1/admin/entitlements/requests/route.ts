import { NextRequest, NextResponse } from "next/server";
import { dbErrorJson } from "@/lib/api/dbError";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { accountKindFields, readAccountKinds } from "@/lib/admin/accountKindServer";

/**
 * GET /api/v1/admin/entitlements/requests — the admin review queue.
 * Query: ?status=pending|approved|rejected (default: all). Enriched with the
 * requester's profile (display_name / email / user_type).
 * l24 (owner item ١٤): the profile also carries account_kind /
 * account_type_label, so a consultant is never shown as «محامي».
 */
export async function GET(request: NextRequest) {
  // l16 (C35): the staff-role gate (least privilege, staffRoles.ts), not admin-only.
  const gate = await requireStaff("read");
  if (!gate.ok) return gate.response;

  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status");

  const admin = await createServiceClient();
  let query = admin
    .from("entitlement_requests")
    .select("*")
    .order("created_at", { ascending: false });
  if (status) query = query.eq("status", status);

  const { data: rows, error } = await query;
  if (error) return dbErrorJson("admin/entitlements/requests GET", error);

  // entitlement_requests.user_id → auth.users(id); profiles.id === auth.users.id
  // but there is no PostgREST FK to profiles, so enrich in a second query.
  const requests = rows ?? [];
  const userIds = [...new Set(requests.map((r) => r.user_id as string))];
  type ProfileOut = { id: string; display_name: string | null; email: string | null; user_type: string | null; account_kind?: string | null; account_type_label: string };
  let profileMap = new Map<string, ProfileOut>();
  if (userIds.length > 0) {
    const { data: profs } = await admin
      .from("profiles")
      .select("id, display_name, email, user_type")
      .in("id", userIds);
    const kinds = await readAccountKinds(admin, profs ?? []);
    profileMap = new Map(
      (profs ?? []).map((p) => [p.id as string, { ...p, ...accountKindFields(kinds, p.id, p.user_type) } as ProfileOut]),
    );
  }

  const enriched = requests.map((r) => ({
    ...r,
    profile: profileMap.get(r.user_id as string) ?? null,
  }));

  return NextResponse.json({ success: true, data: enriched });
}
