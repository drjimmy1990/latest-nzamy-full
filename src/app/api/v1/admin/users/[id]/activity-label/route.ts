import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { readActivityLabels } from "@/lib/admin/activityLabelServer";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * GET /api/v1/admin/users/[id]/activity-label → ActivityLabel — «طبيعي» /
 * «مشبوه» with its reasons for one account (owner v9 OWN15-02), the same label
 * as «نشاط المكتبة». It reads the library monitor's records, so it asks for
 * what that screen asks for: a staff role that may read the library area.
 */

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireStaff("read", { area: "library" });
  if (!gate.ok) return gate.response;
  const id = (await params).id.toLowerCase();
  if (!UUID.test(id)) return NextResponse.json({ error: "معرّف المستخدم غير صالح" }, { status: 400 });
  const labels = await readActivityLabels(await createServiceClient(), [id], new Date());
  return NextResponse.json(labels.get(id), { headers: { "Cache-Control": "private, no-store" } });
}
