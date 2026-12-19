import { officePlanRefusal, storedRowRefusal } from "@/lib/auth/assertOfficePlan";
import { NextResponse, type NextRequest } from "next/server";
import { assertCaseWorker } from "@/lib/auth/assertCaseWorker";
import { parseExpensePatch, riyadhDay, toExpenseDto, type ExpenseRow } from "@/lib/financeLedger/financeLedgerRules";
import { UUID_RE, errorResponse, labelRows, withExpenseKind } from "../../_financeLedger/server";
import { refuseEntryWrite } from "@/lib/firm/consultationGuard";

/**
 * PATCH /api/v1/lawyer/expenses/[id]
 *   { void: true, reason }  — the writer or a firm finance role.
 *   { spentOn?, category?, description?, amountHalalas?, billable? } — the
 *                             writer, while neither voided nor billed.
 *   { rechargeKind }        — owner v9, rule ح٢: the solo writer, or the firm's
 *                             finance roles, until billed (the database's rule).
 * A category changed to court fees while nobody has classified the expense makes
 * it «مدفوع باسم الموكّل» (R30 Q18; the database's rule too, 20270121_32).
 * No DELETE (void with a reason instead).
 */
export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    // Owner ق٢٦-٤ / ق٢٦-٥: «finance» is «إدارة المكتب» — refused on the free side.
    const officeLocked = await officePlanRefusal(auth.supabase, "finance", auth.userType);
    if (officeLocked) return officeLocked;
    const { user, supabase } = auth;
    const { id } = await context.params;
    if (!UUID_RE.test(id)) return NextResponse.json({ error: "المصروف غير موجود." }, { status: 404 });
    const readOnly = await refuseEntryWrite(supabase, user.id, "lawyer_expenses", id);
    if (readOnly) return readOnly;
    // R30 Q17 (owner v10, 19 Dec 2026): an old private row follows his own plan too.
    const closed = await storedRowRefusal(supabase, { id: user.id, userType: auth.userType }, "finance", "lawyer_expenses", id);
    if (closed) return closed;

    const parsed = parseExpensePatch(await request.json().catch(() => null), riyadhDay(Date.now()));
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const patch = parsed.value.kind === "void"
      ? { voided_at: new Date().toISOString(), void_reason: parsed.value.reason }
      : parsed.value.row;

    const { data, error } = await withExpenseKind((columns) => supabase
      .from("lawyer_expenses")
      .update(patch)
      .eq("id", id)
      .select(columns)
      .maybeSingle());
    if (error) return errorResponse(error, "lawyer/expenses PATCH");
    if (!data) return NextResponse.json({ error: "المصروف غير موجود أو لا تملك تعديله." }, { status: 404 });
    const row = data as unknown as ExpenseRow;
    const names = await labelRows(supabase, [row]);
    return NextResponse.json({ data: toExpenseDto(row, user.id, names(row)) });
  } catch (err) {
    console.error("[lawyer/expenses PATCH] unexpected:", err);
    return NextResponse.json({ error: "تعذّر تعديل المصروف." }, { status: 500 });
  }
}
