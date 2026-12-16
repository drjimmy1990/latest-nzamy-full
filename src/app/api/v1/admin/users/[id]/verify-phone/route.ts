import { NextRequest, NextResponse } from "next/server";
import { requireStaff } from "@/lib/access-control";
import { createServiceClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/admin/viewAsCore";
import { readManualPhone } from "@/lib/admin/manualPhone";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireStaff("staff.manage");
  if (!gate.ok) return gate.response;
  const { id } = await params;
  if (gate.role !== "super_admin" || id.toLowerCase() === gate.userId.toLowerCase()) {
    return NextResponse.json({ error: "لا يمكنك توثيق هذا الجوال." }, { status: 403 });
  }
  if (!isUuid(id) || request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return NextResponse.json({ error: "طلب غير صالح." }, { status: 400 });
  }
  const input = readManualPhone(await request.json().catch(() => null));
  if (!input) return NextResponse.json({ error: "راجع الرقم وأكّد ملكيته واكتب سبب التوثيق." }, { status: 400 });
  const admin = await createServiceClient();
  const { data, error } = await admin.rpc("admin_verify_phone_manually", {
    p_actor: gate.userId, p_user: id, p_phone: input.phone, p_reason: input.reason,
  });
  if (error && error.code !== "23505") {
    console.error("[admin/verify-phone]", error.code);
    return NextResponse.json({ error: "تعذّر توثيق الجوال الآن. حدّث الصفحة للتحقق من الحالة." }, { status: 503 });
  }
  if (data !== true) return NextResponse.json({
    error: "تعذّر التوثيق. راجع حالة الحساب وتأكد أن الرقم لم يتغيّر ولا يخص حسابًا آخر.",
  }, { status: 409 });
  return NextResponse.json({ ok: true });
}
