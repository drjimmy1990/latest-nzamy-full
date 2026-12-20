import { NextRequest, NextResponse } from "next/server";
import { dbErrorJson, DB_ERROR_AR } from "@/lib/api/dbError";
import { createServiceClient } from "@/lib/supabase/server";
import { requireStaff } from "@/lib/access-control";
import { logAdminAction } from "@/lib/auth/adminAudit";
import { isReceiptMethod } from "@/lib/services/receiptSerial";
import { tafqit } from "@/lib/services/tafqit";
import { classifyReceiptWith, isMissingShareColumn, parseProviderShare, sarToHalalas, RECEIPT_SHARE_UNAVAILABLE_AR } from "@/lib/services/receiptShare";

/**
 * سندات القبض — owner item ١٥.
 *
 * The only door. `public.receipts` has a SELECT policy and nothing else (see
 * 20260826_receipts.sql), so RLS cannot write a row at all and this route,
 * behind requireAdmin() with the service-role client, is the sole way a
 * receipt comes into existence. A permissive insert policy would have let any
 * signed-in client mint a receipt against their own order.
 *
 * The serial is NOT sent, computed, or accepted here. It is a stored generated
 * column over the table's bigserial, so two admins issuing at the same instant
 * get different numbers by construction rather than by a read-then-write this
 * route would have to get right.
 *
 * What this route does NOT do: render a PDF. The owner's ruling on س٧ was a
 * dual path — a generated document plus a manual upload — and only the manual
 * half is buildable today. Rendering Arabic to PDF on the server needs text
 * shaping and an embedded Arabic font, which the installed jsPDF does not do
 * (its bundled fonts are Latin-only and it performs no bidi or joining), and
 * the ZATCA QR needs a package that is not installed either. Adding both is a
 * dependency decision, not something to slip in behind a feature. The record
 * this route writes is complete enough that the document can be generated from
 * it whenever that decision is made — including `amount_words`, stored rather
 * than recomputed so an issued receipt keeps saying what it said.
 *
 * Owner ٢١٠: issuing a receipt needs a staff role with orders.manage, and each
 * one is audited.
 *
 * Owner v10 (19 Dec 2026, R30 Q19): only the platform's commission and fees are its
 * revenue, so a receipt says how much of it is the service provider's
 * (`providerShare`, 0 when none) and is refused without it. Before 20270122_12 the
 * receipt is issued as before and `shareSaved` is false: it waits to be classified.
 */
export async function POST(request: NextRequest) {
  const gate = await requireStaff("orders.manage");
  if (!gate.ok) return gate.response;

  let body: {
    requestId?: string;
    amount?: number | string;
    providerShare?: number | string;
    payerName?: string;
    method?: string;
    reference?: string;
    notes?: string;
    attachmentId?: string | number;
  };
  try { body = await request.json(); }
  catch { return NextResponse.json({ error: "بيانات غير صالحة" }, { status: 400 }); }

  const amount = typeof body.amount === "string" ? Number(body.amount) : body.amount;
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ error: "المبلغ مطلوب ويجب أن يكون أكبر من صفر." }, { status: 400 });
  }
  if (!isReceiptMethod(body.method)) {
    return NextResponse.json({ error: "طريقة السداد غير معروفة." }, { status: 400 });
  }

  // Refused rather than stored blank. `amount_words` is NOT NULL in the table
  // and a receipt with no words line is not a receipt — tafqit() returns ""
  // for anything it cannot express, and that has to surface here rather than
  // become an empty column nobody notices until a client is holding it.
  const amountWords = tafqit(amount);
  if (!amountWords) {
    return NextResponse.json({ error: "تعذّر تفقيط هذا المبلغ. راجع القيمة." }, { status: 400 });
  }

  // measured against the amount as it is stored: to the halala
  const share = parseProviderShare(body.providerShare, sarToHalalas(amount));
  if (!share.ok) return NextResponse.json({ error: share.error }, { status: 400 });

  const admin = await createServiceClient();

  // The order must exist before a receipt points at it: `request_id` is
  // nullable (a receipt outlives its order on purpose) so the FK alone would
  // accept null and silently orphan a receipt whose id was mistyped.
  if (body.requestId) {
    const { data: order } = await admin
      .from("service_requests").select("id").eq("id", body.requestId).maybeSingle();
    if (!order) {
      return NextResponse.json({ error: "الطلب غير موجود" }, { status: 404 });
    }
  }

  // The scanned paper receipt, when one was uploaded — bound to THIS order
  // before it is recorded, the same check the deliverable path makes. Without
  // it a receipt could point at another order's attachment.
  let attachmentId: number | null = null;
  if (body.attachmentId !== undefined && body.attachmentId !== null && body.attachmentId !== "") {
    const raw = String(body.attachmentId);
    if (!/^\d+$/.test(raw)) {
      return NextResponse.json({ error: "معرف المرفق غير صالح" }, { status: 400 });
    }
    const { data: attachment } = await admin
      .from("attachments").select("request_id").eq("id", raw).maybeSingle();
    if (!attachment || (body.requestId && attachment.request_id !== body.requestId)) {
      return NextResponse.json({ error: "المرفق غير مرتبط بهذا الطلب" }, { status: 400 });
    }
    attachmentId = Number(raw);
  }

  const row = {
    request_id: body.requestId ?? null,
    // Rounded to the halala here as well as inside tafqit(), so the figure
    // stored and the words stored can never describe different amounts.
    amount: Math.round(amount * 100) / 100,
    amount_words: amountWords,
    payer_name: body.payerName?.trim() || null,
    method: body.method,
    reference: body.reference?.trim() || null,
    notes: body.notes?.trim() || null,
    attachment_id: attachmentId,
    issued_by: gate.userId,
  };
  let shareSaved = true;
  let { data: receipt, error } = await admin.from("receipts").insert({ ...row, provider_share: share.halalas / 100 }).select().single();
  if (error && isMissingShareColumn(error.code)) {
    shareSaved = false;
    ({ data: receipt, error } = await admin.from("receipts").insert(row).select().single());
  }

  if (error) {
    console.error("[admin receipts] insert failed:", error.message);
    return NextResponse.json({ error: DB_ERROR_AR }, { status: 500 });
  }

  await logAdminAction({
    actorId: gate.userId,
    action: "receipt_issued",
    targetType: "receipt",
    targetId: receipt?.id != null ? String(receipt.id) : null,
    after: {
      request_id: body.requestId ?? null,
      amount: receipt?.amount ?? null,
      provider_share: shareSaved ? share.halalas / 100 : null,
      method: body.method,
      serial: receipt?.serial ?? null,
    },
  });

  return NextResponse.json({ success: true, data: receipt, shareSaved });
}

/**
 * PATCH /api/v1/admin/receipts { id, providerShare, previous } — release 33 (owner v10,
 * R30 Q19): a person says what part of an older receipt is the service provider's, or
 * corrects it. Nothing else of an issued receipt changes; each change is audited.
 */
export async function PATCH(request: NextRequest) {
  const gate = await requireStaff("orders.manage");
  if (!gate.ok) return gate.response;
  const body = (await request.json().catch(() => null)) as { id?: unknown; providerShare?: unknown; previous?: unknown } | null;
  const result = await classifyReceiptWith(await createServiceClient(), { id: body?.id, providerShare: body?.providerShare, previous: body?.previous });
  if (result.audit) {
    await logAdminAction({
      actorId: gate.userId,
      action: "receipt_share_classified",
      targetType: "receipt",
      targetId: String(body?.id),
      before: { provider_share: result.audit.before },
      after: { provider_share: result.audit.after, serial: result.audit.serial },
    });
  }
  return NextResponse.json(result.body, { status: result.status });
}

/**
 * How many receipts one read returns.
 *
 * 100 because that is what this route has always returned, not because 100 is
 * a meaningful number of receipts — it was picked as "more than anyone will
 * ever scroll". Left where it is: ReceiptPanel passes `?requestId=`, and an
 * order carries one receipt, or two when a fee is collected in instalments;
 * the revenue page passes `?unclassified=1` and says how many are not shown
 * (release 33). The unfiltered branch has no caller at all.
 *
 * What changes is that the cap is no longer silent. Before this, a hundredth
 * receipt was the last one that existed as far as any reader was concerned.
 */
const RECEIPTS_PAGE = 100;

/**
 * GET /api/v1/admin/receipts?requestId=… — the receipts issued against one
 * order, or the latest 100 when no order is named; ?unclassified=1 — those
 * whose provider share nobody has written yet (the revenue page, R30 Q19).
 *
 * `total` is the count of receipts matching the SAME filter this read applied
 * — `request_id` is a query predicate, not something derived afterwards, so
 * the number is comparable to `data.length` and a caller can tell a full list
 * from a capped one. `null` when PostgREST returned no count: an unknown total
 * is withheld, never reported as `data.length`, which would make every capped
 * read look complete.
 */
export async function GET(request: NextRequest) {
  // l16 (C35): the staff-role gate (least privilege, staffRoles.ts), not admin-only.
  const gate = await requireStaff("payments.read");
  if (!gate.ok) return gate.response;

  const params = new URL(request.url).searchParams;
  const requestId = params.get("requestId");
  const admin = await createServiceClient();
  let query = admin
    .from("receipts")
    .select("*", { count: "exact" })
    .order("id", { ascending: false })
    .limit(RECEIPTS_PAGE);
  if (requestId) query = query.eq("request_id", requestId);
  if (params.get("unclassified") === "1") query = query.is("provider_share", null);

  const { data, count, error } = await query;
  if (isMissingShareColumn(error?.code)) return NextResponse.json({ error: RECEIPT_SHARE_UNAVAILABLE_AR }, { status: 503 });
  if (error) return dbErrorJson("admin/receipts GET", error);
  return NextResponse.json({
    success: true,
    data: data ?? [],
    total: typeof count === "number" ? count : null,
  });
}
