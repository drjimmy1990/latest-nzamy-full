import { NextResponse } from "next/server";
import { createClient, createServiceClient } from "@/lib/supabase/server";
import { authUnavailableResponse, isAuthUnavailable } from "@/lib/auth/apiAuth";
import { readCompanyCasesAccess } from "@/lib/business/companyCasesAccess";

/**
 * GET /api/v1/business/case-access — owner v9 (16 Dec 2026), rule ح١٥: does the
 * company's plan and this member's role open «القضايا والنزاعات»? The answer is
 * about the signed-in caller only and names no plan, date or person.
 *
 *   200 { data: { access: "open" | "company_plan" | "role" | "none" } }
 *   503 when a read failed (the page stays shut and offers a retry)
 */
const HEADERS = { "Cache-Control": "private, no-store" };

export async function GET() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (isAuthUnavailable(user, authError)) return authUnavailableResponse();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  try {
    const { access } = await readCompanyCasesAccess(await createServiceClient(), user.id);
    if (access !== "unreadable") return NextResponse.json({ data: { access } }, { headers: HEADERS });
  } catch (err) {
    console.error("[business/case-access] failed:", err instanceof Error ? err.name : "error");
  }
  return NextResponse.json({ error: "تعذّر التحقق من باقة الشركة. حاول مرة أخرى." }, { status: 503, headers: HEADERS });
}
