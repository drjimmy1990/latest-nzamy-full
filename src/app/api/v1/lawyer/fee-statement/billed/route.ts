import { officePlanRefusal } from "@/lib/auth/assertOfficePlan";
import { NextResponse, type NextRequest } from "next/server";
import { assertCaseWorker } from "@/lib/auth/assertCaseWorker";
import { requireVerifiedProvider } from "@/lib/auth/verifiedProviderServer";
import { parseMarkBilled } from "@/lib/financeLedger/financeLedgerRules";
import { statementReference } from "@/lib/finance/invoiceMessage";
import { errorResponse } from "../../_financeLedger/server";

/**
 * Owner v9 (16 Dec 2026), rule ح٢: a statement's expenses are stamped by the
 * invoice call itself. A request that still brings them comes from a page loaded
 * before that rule, whose statement was issued with tax on every expense: its
 * hours are stamped (so they are not billed again) and the answer names the
 * statement to void; voiding it releases the hours.
 */
const staleStatementBilledAr = (ref: string) =>
  `صدر بيان الأتعاب ${ref} من صفحة فُتحت قبل تحديث المنصة، وفيه مصروفات احتُسبت عليها الضريبة كاملة. رُبطت به قيود الوقت. ألغِ هذا البيان من «إدارة بيانات الأتعاب»، ثم حدّث الصفحة وأعد إصداره.`;

/**
 * POST /api/v1/lawyer/fee-statement/billed  { paymentId, timeIds?, expenseIds? }
 *
 * After «تحويل إلى فاتورة» issued the invoice through the EXISTING invoice
 * call (POST /api/v1/lawyer/finance — this batch does not touch it), the rows
 * of the statement are stamped with that invoice: they leave every later
 * statement and freeze (the guard trigger refuses edits to a billed row).
 *
 * The invoice must be one the caller can read as its issuer (payments RLS
 * "invoice owner reads own invoices", 20261124_40). Only live, unbilled rows
 * the caller may update (writer / firm finance) are stamped; the answer says
 * how many, so a partial stamp is visible.
 *
 * Owner v9, rule ح٢ (20270119_25): expenses are no longer stamped here. The
 * invoice call reads them, keeps what was paid in the client's name out of the
 * tax and stamps them in the same transaction; an expense stamped onto another
 * invoice would carry a tax it must not.
 */
export async function POST(request: NextRequest) {
  try {
    const auth = await assertCaseWorker();
    if (!auth.ok) return auth.response;
    // Owner ق٢٦-٤ / ق٢٦-٥: «reports» is «إدارة المكتب» — refused on the free side.
    const officeLocked = await officePlanRefusal(auth.supabase, "reports", auth.userType);
    if (officeLocked) return officeLocked;
    const { user, supabase } = auth;
    // R9b (l11): an unverified account creates no fee statement (403, Arabic).
    const unverified = await requireVerifiedProvider(user.id, auth.userType);
    if (unverified) return unverified;

    const parsed = parseMarkBilled(await request.json().catch(() => null));
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const { paymentId, timeIds, expenseIds } = parsed.value;

    const { data: pay, error: payError } = await supabase
      .from("payments")
      .select("id, owner_user_id")
      .eq("id", paymentId)
      .maybeSingle();
    if (payError) return errorResponse(payError, "lawyer/fee-statement/billed payment");
    if (!pay || (pay as { owner_user_id: string | null }).owner_user_id !== user.id) {
      return NextResponse.json({ error: "الفاتورة غير موجودة أو ليست من إصدارك." }, { status: 404 });
    }

    let time = 0;
    if (timeIds.length) {
      const { data, error } = await supabase
        .from("time_entries")
        .update({ billed_payment_id: paymentId })
        .in("id", timeIds)
        .is("billed_payment_id", null)
        .is("voided_at", null)
        .select("id");
      if (error) return errorResponse(error, "lawyer/fee-statement/billed time");
      time = (data ?? []).length;
    }
    if (expenseIds.length) {
      return NextResponse.json(
        { error: staleStatementBilledAr(statementReference(paymentId)), data: { time, expenses: 0, requested: timeIds.length + expenseIds.length } },
        { status: 409 },
      );
    }
    return NextResponse.json({
      data: { time, expenses: 0, requested: timeIds.length },
    });
  } catch (err) {
    console.error("[lawyer/fee-statement/billed POST] unexpected:", err);
    return NextResponse.json({ error: "تعذّر ربط القيود بالفاتورة." }, { status: 500 });
  }
}
