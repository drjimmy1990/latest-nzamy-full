/**
 * paymentLinksCore.ts — what the payment-link routes, the webhook and the
 * public result page do (batch l20, L20-08), with the database client and the
 * Moyasar gateway injected so `node --test` drives it with fakes. Never calls
 * the live API by itself: the route hands it a client built from the
 * configured keys.
 *
 *   createPaymentLinkWith  insert the row (reference from the sequence) →
 *       POST /v1/invoices → store invoice id + url → metadata best-effort.
 *       A refused invoice marks the row 'failed' (kept for the record).
 *   syncPaymentLinkWith    GET /v1/invoices/{id} → admin_payment_link_apply.
 *   cancelPaymentLinkWith  re-fetch first (paid → apply paid, 409), then
 *       PUT /v1/invoices/{id}/cancel; 'canceled' only when Moyasar says so.
 *   handleInvoiceEventWith the webhook's branch: a `payment_*` event whose
 *       payment carries an invoice_id that is one of our links → sync. Not
 *       one of ours, or the table not there yet → not handled (the order path
 *       runs exactly as before).
 *
 * The webhook body, the redirect's query and the admin's click are only
 * triggers: every status a link takes comes from the invoice fetched with the
 * secret key, and 'paid' is applied by the SQL function under a row lock only
 * when the amount, currency and mode match (receipt number once).
 *
 * Relative imports only (type-only for Supabase), so `node --test` loads it.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { MoyasarError, MoyasarInvoice, MoyasarResult } from "./moyasarClient.ts";
import {
  MONEY_RECEIVED_STATUSES,
  OPEN_STATUSES,
  decideFromInvoice,
  invoiceDescription,
  invoiceMatchesLink,
  linkAmounts,
  linkResultUrl,
  type CreateLinkValue,
  type PaymentLinkStatus,
} from "./paymentLinks.ts";

export interface PaymentLinkGateway {
  mode: "test" | "live";
  createInvoice(input: {
    amountHalalas: number;
    description: string;
    successUrl: string;
    backUrl?: string;
    expiresAt?: string | null;
  }): Promise<MoyasarResult<MoyasarInvoice>>;
  fetchInvoice(id: string): Promise<MoyasarResult<MoyasarInvoice>>;
  cancelInvoice(id: string): Promise<MoyasarResult<MoyasarInvoice>>;
  setInvoiceMetadata(id: string, metadata: Record<string, unknown>): Promise<MoyasarResult<MoyasarInvoice>>;
}

export interface PaymentLinkRow {
  id: string;
  reference_code: string;
  public_token?: string;
  purpose: string;
  title: string;
  description: string;
  internal_notes?: string | null;
  customer_name: string;
  customer_phone: string | null;
  customer_email: string | null;
  user_id: string | null;
  service_request_id: string | null;
  subtotal_halalas: number;
  vat_mode: string;
  vat_rate: number | string;
  vat_halalas: number;
  total_halalas: number;
  currency: string;
  moyasar_invoice_id: string | null;
  moyasar_payment_id: string | null;
  payment_url: string | null;
  mode: "test" | "live";
  status: PaymentLinkStatus;
  failure_message: string | null;
  review_note: string | null;
  expires_at: string | null;
  paid_at: string | null;
  receipt_number: string | null;
  created_by: string | null;
  canceled_at: string | null;
  last_synced_at: string | null;
  created_at: string;
}

/** Every column the server reads back (the admin screen gets them without public_token). */
export const LINK_COLUMNS =
  "id,reference_code,purpose,title,description,internal_notes,customer_name,customer_phone,customer_email,user_id,service_request_id,subtotal_halalas,vat_mode,vat_rate,vat_halalas,total_halalas,currency,moyasar_invoice_id,moyasar_payment_id,payment_url,mode,status,failure_message,review_note,expires_at,paid_at,receipt_number,created_by,canceled_at,last_synced_at,created_at";

export interface CoreDeps {
  admin: SupabaseClient;
  /** A Moyasar client for the configured keys, or null when online payment is off. */
  gateway: () => Promise<PaymentLinkGateway | null>;
  /** Called once, on the call that turned a link paid (notices, the customer's receipt). Never throws into the caller. */
  onPaid?: (link: PaymentLinkRow) => Promise<void>;
  now?: () => Date;
}

export interface CoreReply {
  status: 200 | 201 | 400 | 404 | 409 | 502 | 503;
  body: Record<string, unknown>;
}

export const LINKS_UNAVAILABLE_AR = "روابط السداد غير متاحة حالياً";
export const GATEWAY_OFF_AR = "الدفع الإلكتروني غير متاح حالياً — فعّل بوابة ميسّر من الإعدادات أولاً";
export const PAID_CANNOT_CANCEL_AR = "لا يمكن إلغاء رابط مدفوع";
export const GATEWAY_REFUSED_AR = "رفضت بوابة ميسّر الطلب أو تعذّر الوصول إليها — أعد المحاولة بعد قليل";

/** Postgres / PostgREST codes meaning "20261215_20 is not applied here yet". */
export function isMissingLinksObject(code: string | undefined): boolean {
  return code === "42P01" || code === "PGRST205" || code === "PGRST202" || code === "42883" || code === "42703";
}

function modeMismatchAr(linkMode: string, gatewayMode: string): string {
  const ar = (m: string) => (m === "live" ? "الحي" : "التجريبي");
  return `أُنشئ هذا الرابط في الوضع ${ar(linkMode)} والبوابة الآن في الوضع ${ar(gatewayMode)} — لا يمكن متابعته بمفاتيح الوضع الحالي`;
}

/** A gateway error as the admin sees it: Arabic, plus Moyasar's own short message (never a key — the client redacts). */
function gatewayErrorBody(err: MoyasarError): Record<string, unknown> {
  return { error: GATEWAY_REFUSED_AR, gateway: { status: err.status, type: err.type, message: err.message.slice(0, 200) } };
}

async function readLink(admin: SupabaseClient, id: string): Promise<{ ok: true; link: PaymentLinkRow | null } | { ok: false; missing: boolean }> {
  const { data, error } = await admin.from("admin_payment_links").select(LINK_COLUMNS).eq("id", id).maybeSingle();
  if (error) return { ok: false, missing: isMissingLinksObject(error.code) };
  return { ok: true, link: (data as PaymentLinkRow | null) ?? null };
}

type ApplyAnswer = { result?: string; status?: string; newly_paid?: boolean; receipt_number?: string | null };

async function apply(
  deps: CoreDeps,
  link: PaymentLinkRow,
  invoice: MoyasarInvoice,
  gatewayMode: "test" | "live",
  actor: string | null,
): Promise<{ ok: true; answer: ApplyAnswer; link: PaymentLinkRow } | { ok: false }> {
  const decision = decideFromInvoice(invoice, gatewayMode);
  const args =
    decision.kind === "paid"
      ? { p_link: link.id, p_status: "paid", p_payment_id: decision.paymentId, p_paid_at: decision.paidAt,
          p_amount: decision.amount, p_currency: decision.currency, p_mode: decision.mode, p_actor: actor }
      : { p_link: link.id, p_status: decision.status, p_payment_id: null, p_paid_at: null,
          p_amount: null, p_currency: null, p_mode: null, p_actor: actor };
  const { data, error } = await deps.admin.rpc("admin_payment_link_apply", args);
  if (error) {
    console.error("[payment-links] apply failed:", link.id, error.code);
    return { ok: false };
  }
  const answer = (data ?? {}) as ApplyAnswer;
  const fresh = await readLink(deps.admin, link.id);
  const after = fresh.ok && fresh.link ? fresh.link : link;
  if (answer.newly_paid === true && deps.onPaid) {
    try {
      await deps.onPaid(after);
    } catch {
      console.error("[payment-links] the paid notice threw:", link.id);
    }
  }
  return { ok: true, answer, link: after };
}

// ─── create ──────────────────────────────────────────────────────────────────

export interface CreateInput {
  value: CreateLinkValue;
  actorId: string;
  /** resolveCallbackOrigin(NEXT_PUBLIC_SITE_URL, mode).origin — never the Host header. */
  origin: string;
  /** checkoutVatRegistered(admin, mode): false → no VAT in any mode. */
  vatRegistered: boolean;
}

export async function createPaymentLinkWith(deps: CoreDeps, input: CreateInput): Promise<CoreReply> {
  const gateway = await deps.gateway();
  if (!gateway) return { status: 503, body: { error: GATEWAY_OFF_AR } };

  const amounts = linkAmounts(input.value.amountHalalas, input.value.vatMode, input.vatRegistered);
  if (!amounts || amounts.totalHalalas < 100) return { status: 400, body: { error: "أقل مبلغ لرابط السداد ١ ر.س" } };
  if (amounts.totalHalalas > 100_000_000) return { status: 400, body: { error: "المبلغ أكبر من الحد المسموح لرابط واحد" } };

  const now = (deps.now ?? (() => new Date()))();
  const expiresAt = new Date(now.getTime() + input.value.expiresInHours * 3_600_000).toISOString();
  const v = input.value;
  const { data: inserted, error: insertErr } = await deps.admin
    .from("admin_payment_links")
    .insert({
      purpose: v.purpose,
      title: v.title,
      description: v.description,
      internal_notes: v.internalNotes,
      customer_name: v.customerName,
      customer_phone: v.customerPhone,
      customer_email: v.customerEmail,
      user_id: v.userId,
      service_request_id: v.serviceRequestId,
      subtotal_halalas: amounts.subtotalHalalas,
      vat_mode: v.vatMode,
      vat_rate: v.vatMode === "agency_pass_through_234" ? 0 : amounts.vatRate,
      vat_halalas: amounts.vatHalalas,
      total_halalas: amounts.totalHalalas,
      currency: "SAR",
      mode: gateway.mode,
      status: "initiated",
      expires_at: expiresAt,
      created_by: input.actorId,
    })
    .select("id,reference_code,public_token")
    .single();
  if (insertErr || !inserted) {
    if (insertErr?.code === "23503") return { status: 400, body: { error: "الحساب أو الطلب المرتبط غير موجود" } };
    if (isMissingLinksObject(insertErr?.code)) {
      console.warn("[payment-links] 20261215_20 is not applied yet:", insertErr?.code);
    } else {
      console.error("[payment-links] insert failed:", insertErr?.code);
    }
    return { status: 503, body: { error: LINKS_UNAVAILABLE_AR } };
  }
  const row = inserted as { id: string; reference_code: string; public_token: string };
  const resultUrl = linkResultUrl(input.origin, row.reference_code, row.public_token);

  const created = await gateway.createInvoice({
    amountHalalas: amounts.totalHalalas,
    description: invoiceDescription(v.description, row.reference_code),
    successUrl: resultUrl,
    backUrl: resultUrl,
    expiresAt,
  });
  if (!created.ok) {
    await deps.admin
      .from("admin_payment_links")
      .update({ status: "failed", failure_message: `${created.type}: ${created.message}`.slice(0, 300) })
      .eq("id", row.id);
    return { status: 502, body: { ...gatewayErrorBody(created), id: row.id, reference_code: row.reference_code } };
  }
  const invoice = created.data;
  if (!invoiceMatchesLink(invoice, amounts.totalHalalas)) {
    // Not the invoice we asked for: never hand it out.
    await gateway.cancelInvoice(invoice.id);
    await deps.admin
      .from("admin_payment_links")
      .update({ status: "failed", failure_message: "the invoice Moyasar created does not match the amount", moyasar_invoice_id: invoice.id })
      .eq("id", row.id);
    return { status: 502, body: { error: GATEWAY_REFUSED_AR, id: row.id } };
  }

  const { error: updateErr } = await deps.admin
    .from("admin_payment_links")
    .update({ moyasar_invoice_id: invoice.id, payment_url: invoice.url })
    .eq("id", row.id);
  if (updateErr) {
    // The invoice exists but is not on our row: cancel it so no unrecorded link circulates.
    console.error("[payment-links] storing the invoice failed:", row.id, updateErr.code);
    await gateway.cancelInvoice(invoice.id);
    return { status: 503, body: { error: LINKS_UNAVAILABLE_AR } };
  }

  // Best-effort: Moyasar's dashboard then shows where the invoice came from. Nothing matches on it.
  const meta = await gateway.setInvoiceMetadata(invoice.id, {
    source: "admin_payment_link",
    link_id: row.id,
    reference_code: row.reference_code,
    purpose: v.purpose,
    customer_name: v.customerName,
    user_id: v.userId,
    service_request_id: v.serviceRequestId,
  });
  if (!meta.ok) console.warn("[payment-links] setting the invoice metadata failed (harmless):", row.id, meta.type);

  const fresh = await readLink(deps.admin, row.id);
  return {
    status: 201,
    body: {
      link: fresh.ok && fresh.link ? fresh.link : { id: row.id, reference_code: row.reference_code },
      payment_url: invoice.url,
      reference_code: row.reference_code,
    },
  };
}

// ─── sync ────────────────────────────────────────────────────────────────────

/**
 * l20 fixer (review L-5): stamp last_synced_at after an ask that did not reach
 * admin_payment_link_apply (which stamps it itself). Only that column; best
 * effort — a failed stamp is logged and never changes the reply.
 */
async function stampSyncAttempt(deps: CoreDeps, linkId: string): Promise<void> {
  try {
    const at = (deps.now?.() ?? new Date()).toISOString();
    const { error } = await deps.admin.from("admin_payment_links").update({ last_synced_at: at }).eq("id", linkId);
    if (error) console.warn("[payment-links] stamping the failed sync failed:", linkId, error.code);
  } catch {
    console.warn("[payment-links] stamping the failed sync threw:", linkId);
  }
}

export async function syncPaymentLinkWith(deps: CoreDeps, linkId: string, actorId: string | null): Promise<CoreReply & { changed?: boolean }> {
  const read = await readLink(deps.admin, linkId);
  if (!read.ok) return { status: 503, body: { error: LINKS_UNAVAILABLE_AR } };
  const link = read.link;
  if (!link) return { status: 404, body: { error: "الرابط غير موجود" } };
  if (!link.moyasar_invoice_id) return { status: 409, body: { error: "لم يُنشأ هذا الرابط لدى ميسّر", link } };
  const gateway = await deps.gateway();
  if (!gateway) return { status: 503, body: { error: GATEWAY_OFF_AR } };
  if (gateway.mode !== link.mode) return { status: 409, body: { error: modeMismatchAr(link.mode, gateway.mode), link } };

  const fetched = await gateway.fetchInvoice(link.moyasar_invoice_id);
  // l20 fixer (review L-5): a failed ask counts toward the result page's 15 s
  // limit too (resultPageShouldSync reads last_synced_at), so reloads while
  // Moyasar errors or times out cannot hammer it
  if (!fetched.ok) {
    await stampSyncAttempt(deps, link.id);
    return { status: 502, body: gatewayErrorBody(fetched) };
  }
  if (fetched.data.id !== link.moyasar_invoice_id) {
    await stampSyncAttempt(deps, link.id);
    return { status: 502, body: { error: GATEWAY_REFUSED_AR } };
  }
  const applied = await apply(deps, link, fetched.data, gateway.mode, actorId);
  if (!applied.ok) return { status: 503, body: { error: LINKS_UNAVAILABLE_AR } };
  const result = applied.answer.result ?? "";
  if (result === "mismatch") {
    return { status: 409, body: { error: "أبلغت ميسّر بسداد لا يطابق مبلغ الرابط أو عملته — راجع العملية في لوحة ميسّر", link: applied.link } };
  }
  return { status: 200, body: { link: applied.link, result }, changed: result === "paid" || result === "changed" };
}

// ─── cancel ──────────────────────────────────────────────────────────────────

export async function cancelPaymentLinkWith(deps: CoreDeps, linkId: string, actorId: string): Promise<CoreReply & { canceled?: boolean }> {
  const read = await readLink(deps.admin, linkId);
  if (!read.ok) return { status: 503, body: { error: LINKS_UNAVAILABLE_AR } };
  const link = read.link;
  if (!link) return { status: 404, body: { error: "الرابط غير موجود" } };
  if (MONEY_RECEIVED_STATUSES.has(link.status)) return { status: 409, body: { error: PAID_CANNOT_CANCEL_AR, link } };
  if (link.status === "canceled") return { status: 200, body: { link, result: "kept" } };

  if (!link.moyasar_invoice_id) {
    // Never reached Moyasar (a refused create): nothing can be paid; close it here.
    const { data, error } = await deps.admin.rpc("admin_payment_link_apply", {
      p_link: link.id, p_status: "canceled", p_payment_id: null, p_paid_at: null,
      p_amount: null, p_currency: null, p_mode: null, p_actor: actorId,
    });
    if (error) return { status: 503, body: { error: LINKS_UNAVAILABLE_AR } };
    const fresh = await readLink(deps.admin, link.id);
    return { status: 200, body: { link: fresh.ok ? fresh.link : link, result: (data as ApplyAnswer | null)?.result ?? "" }, canceled: true };
  }

  const gateway = await deps.gateway();
  if (!gateway) return { status: 503, body: { error: GATEWAY_OFF_AR } };
  if (gateway.mode !== link.mode) return { status: 409, body: { error: modeMismatchAr(link.mode, gateway.mode), link } };

  // Re-fetch first: a payer may have paid a moment ago.
  const before = await gateway.fetchInvoice(link.moyasar_invoice_id);
  if (!before.ok) return { status: 502, body: gatewayErrorBody(before) };
  if (!OPEN_STATUSES.has(before.data.status)) {
    const applied = await apply(deps, link, before.data, gateway.mode, actorId);
    if (!applied.ok) return { status: 503, body: { error: LINKS_UNAVAILABLE_AR } };
    if (MONEY_RECEIVED_STATUSES.has(applied.link.status)) return { status: 409, body: { error: PAID_CANNOT_CANCEL_AR, link: applied.link } };
    return { status: 200, body: { link: applied.link, result: applied.answer.result ?? "" }, canceled: applied.link.status === "canceled" };
  }

  const canceled = await gateway.cancelInvoice(link.moyasar_invoice_id);
  if (!canceled.ok) {
    // It may have been paid in between: take whatever Moyasar now says.
    const after = await gateway.fetchInvoice(link.moyasar_invoice_id);
    if (after.ok) {
      const applied = await apply(deps, link, after.data, gateway.mode, actorId);
      if (applied.ok && MONEY_RECEIVED_STATUSES.has(applied.link.status)) {
        return { status: 409, body: { error: PAID_CANNOT_CANCEL_AR, link: applied.link } };
      }
    }
    return { status: 502, body: gatewayErrorBody(canceled) };
  }
  if (canceled.data.status !== "canceled") {
    const applied = await apply(deps, link, canceled.data, gateway.mode, actorId);
    if (applied.ok && MONEY_RECEIVED_STATUSES.has(applied.link.status)) {
      return { status: 409, body: { error: PAID_CANNOT_CANCEL_AR, link: applied.link } };
    }
    return { status: 502, body: { error: "لم تؤكد ميسّر إلغاء الرابط — حدّث حالته ثم أعد المحاولة" } };
  }
  const applied = await apply(deps, link, canceled.data, gateway.mode, actorId);
  if (!applied.ok) return { status: 503, body: { error: LINKS_UNAVAILABLE_AR } };
  return { status: 200, body: { link: applied.link, result: applied.answer.result ?? "" }, canceled: applied.link.status === "canceled" };
}

// ─── the webhook's branch ─────────────────────────────────────────────────────

export type InvoiceEventResult =
  | { handled: false }
  | { handled: true; label: string; status: 200 | 503 };

/**
 * One `payment_*` event whose payment names an invoice (already past the
 * secret check, the event row and the mode check in webhookCore). Not ours —
 * or 20261215_20 not applied — is `handled: false`: the order path runs as
 * before. A failure that a retry can fix answers 503.
 */
export async function handleInvoiceEventWith(deps: CoreDeps, invoiceId: string): Promise<InvoiceEventResult> {
  const { data, error } = await deps.admin
    .from("admin_payment_links")
    .select(LINK_COLUMNS)
    .eq("moyasar_invoice_id", invoiceId)
    .maybeSingle();
  if (error) {
    if (isMissingLinksObject(error.code)) return { handled: false };
    console.error("[payment-links/webhook] link lookup failed:", error.code);
    return { handled: true, label: "pending:link_lookup_failed", status: 503 };
  }
  const link = data as PaymentLinkRow | null;
  if (!link) return { handled: false };

  const gateway = await deps.gateway();
  if (!gateway) return { handled: true, label: "pending:link_gateway_off", status: 503 };
  if (gateway.mode !== link.mode) return { handled: true, label: "link:mode_mismatch", status: 200 };
  const fetched = await gateway.fetchInvoice(invoiceId);
  if (!fetched.ok) return { handled: true, label: "pending:link_fetch_failed", status: 503 };
  const applied = await apply(deps, link, fetched.data, gateway.mode, null);
  if (!applied.ok) return { handled: true, label: "pending:link_apply_failed", status: 503 };
  return { handled: true, label: `link:${applied.answer.result ?? "unknown"}`.slice(0, 100), status: 200 };
}

// ─── the public result page ──────────────────────────────────────────────────

/** The page re-asks Moyasar at most this often per link (a reload loop cannot hammer the API). */
export const RESULT_SYNC_MIN_INTERVAL_MS = 15_000;

export function resultPageShouldSync(link: Pick<PaymentLinkRow, "status" | "moyasar_invoice_id" | "last_synced_at">, now: Date): boolean {
  if (!link.moyasar_invoice_id || !OPEN_STATUSES.has(link.status)) return false;
  if (!link.last_synced_at) return true;
  const at = new Date(link.last_synced_at).getTime();
  return !Number.isFinite(at) || now.getTime() - at >= RESULT_SYNC_MIN_INTERVAL_MS;
}

/** The result page's token check: SHA-256 both sides, then timingSafeEqual (equal lengths always). */
export function publicTokenMatches(given: unknown, stored: unknown): boolean {
  if (typeof given !== "string" || typeof stored !== "string" || !given || !stored) return false;
  const a = createHash("sha256").update(given, "utf8").digest();
  const b = createHash("sha256").update(stored, "utf8").digest();
  return timingSafeEqual(a, b);
}
