import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/admin/viewAsCore";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireStaff("read");
  if (!gate.ok) return gate.response;
  if (gate.role !== "super_admin") return NextResponse.json({ error: "غير مصرح" }, { status: 403 });
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "معرّف غير صالح" }, { status: 400 });
  const db = await createServiceClient();
  const { data, error } = await db.from("phone_otp_challenges")
    .select("created_at,delivery,signup_delivery_receipts(state,error_code)")
    .eq("user_id", id).order("created_at", { ascending: false }).limit(5);
  if (error) return NextResponse.json({ error: "تعذّر تحميل السجل" }, { status: 503 });
  const attempts = (data ?? []).map(row => {
    const nested = row.signup_delivery_receipts;
    const receipt = Array.isArray(nested) ? nested[0] : nested;
    return { at: row.created_at, state: receipt?.state ?? (row.delivery === "failed" ? "rejected" : "unknown"),
      code: receipt?.error_code ?? null };
  });
  return NextResponse.json({ attempts }, { headers: { "Cache-Control": "private, no-store" } });
}
