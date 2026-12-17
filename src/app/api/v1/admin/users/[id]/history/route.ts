import { NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { readAccountHistory } from "@/lib/admin/accountHistoryServer";
import { staffCan } from "@/lib/auth/staffRoles";
import { createServiceClient } from "@/lib/supabase/server";

/**
 * GET /api/v1/admin/users/[id]/history → AccountHistory — «سجل الحساب» (owner
 * v9 OWN15-02, L-32): everything given to or taken from one account, with who,
 * when and why. Read-only. Any staff role that reads the account page; the
 * orders, refunds and discounts only for a role that reads payments; the
 * codes' names only for a role that manages codes (settings.write, as the
 * coupon pages; after review, 17 Dec 2026).
 */

export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireStaff("read");
  if (!gate.ok) return gate.response;
  const id = (await params).id.toLowerCase();
  if (!UUID.test(id)) return NextResponse.json({ error: "معرّف المستخدم غير صالح" }, { status: 400 });
  try {
    const history = await readAccountHistory(
      await createServiceClient(),
      id,
      staffCan(gate.access, "payments.read"),
      new Date(),
      staffCan(gate.access, "settings.write"),
    );
    return NextResponse.json(history, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error("[admin/users/history GET] failed:", err instanceof Error ? err.message : "error");
    return NextResponse.json({ error: "تعذّر تحميل سجل الحساب الآن." }, { status: 503 });
  }
}
