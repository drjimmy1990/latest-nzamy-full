/**
 * serviceOrders.ts — client-side wrapper for creating/reading AI service
 * orders (service_requests rows with receiver='ai_workspace').
 *
 * Thin wrapper over the existing generic POST /api/v1/service-requests route
 * (see src/app/api/v1/service-requests/route.ts) — no new API route.
 *
 * The two reads below are NOT thin, and that is why this module has a test:
 * each one decides whether a 200 is an answer or a failure in disguise, and
 * every one of those decisions is invisible on screen when it goes wrong.
 */

"use client";

// Relative, with the explicit `.ts` extension, so `node --test` can load this
// module — the runner does no tsconfig path resolution. Neither import pulls in
// React or the Supabase client; `api.ts` is `fetch` plus two constants and
// `orderIntake.ts` is already covered by its own test. Same pattern as
// intakeGuard.ts and routeAccess.ts.
import { apiMutate } from "./api.ts";
import {
  SERVICE_TYPE_BY_KEY, SERVICE_TITLE_AR,
  type ServiceKey, type OrderAttachment,
} from "./orderIntake.ts";

export interface ServiceOrderDeliverable {
  documentId: string;
  fileName: string;
  notes?: string;
  deliveredAt: string;
  deliveredBy: string;
}

export interface ServiceOrder {
  id: string;
  type: string;
  title: string;
  description: string;
  /** l21: pending_manual_fulfillment — a LAWYER30 free memo the team writes (20261220_20). */
  status: "pending_assignment" | "pending_manual_fulfillment" | "assigned" | "in_review" | "completed" | "cancelled";
  created_at: string;
  updated_at: string;
  /**
   * The team member the order was routed to, or null. Already present in the
   * GET response (that handler selects `*`); declared here so the client's
   * edit gate can ask the SAME question the server's does — «توجيه» (owner
   * item ١٣) leaves `status` at `pending_assignment`, so a UI that gated on
   * status alone would offer «تعديل الطلب» on work already on someone's desk
   * and then be refused by the server. Optional because older cached shapes
   * and the demo backend omit it.
   */
  assigned_to?: string | null;
  /**
   * The order's live attachment rows, as GET /api/v1/service-requests/[id]
   * sends them beside `data` (the deleted_at-filtered list). Read only for the
   * «تحميل الكل (ZIP)» count (owner ٢٥٦), which must count what the ZIP route
   * will carry — not `metadata.attachments`, the client's intake list.
   */
  attachments?: Array<{ file_size?: number | null }>;
  metadata: {
    service?: ServiceKey;
    serviceTitleAr?: string;
    schemaVersion?: number;
    intake?: Record<string, unknown>;
    attachments?: OrderAttachment[];
    deliverable?: ServiceOrderDeliverable;
    cancelReason?: string;
    /**
     * Revision requests the client made after delivery, oldest first. Written by
     * PATCH /api/v1/service-requests/[id] (action "request_revision"), read by the
     * client's RevisionPanel and by the admin queue's revision marker.
     *
     * Top-level under `metadata`, deliberately NOT nested inside `deliverable`:
     * stripInternalNotes() only sanitises the top level, and a nested shape is
     * exactly how a private field ends up shipped to the client. Keeping the two
     * siblings keeps that boundary readable.
     */
    revisions?: { requestedAt: string; notes: string; index: number }[];
  };
}

export async function createServiceOrder(args: {
  service: ServiceKey;
  title: string;
  description: string;
  intake: Record<string, unknown>;
  attachments: OrderAttachment[];
  requester: { name?: string; phone?: string; email?: string };
}): Promise<ServiceOrder> {
  const res = await apiMutate<{ data: ServiceOrder }>("/api/v1/service-requests", "POST", {
    title: args.title,
    description: args.description,
    type: SERVICE_TYPE_BY_KEY[args.service],
    receiver: "ai_workspace",
    status: "pending_assignment",
    sourcePath: `/ai/${args.service === "legal_opinion" ? "legal-opinion" : args.service}`,
    payment: { amount: 0, status: "not_required" },
    requester: args.requester,
    metadata: {
      service: args.service,
      serviceTitleAr: SERVICE_TITLE_AR[args.service],
      schemaVersion: 1,
      intake: args.intake,
      attachments: args.attachments,
    },
  });
  return res.data;
}

/**
 * Thrown by getServiceOrder specifically when the server says 404 — i.e. the
 * order genuinely doesn't exist (or isn't visible to this caller). Any other
 * failure (network drop, 401, 500, ...) throws a plain Error instead, so
 * callers can tell "this order isn't there" apart from "we couldn't check."
 */
export class ServiceOrderNotFoundError extends Error {
  constructor() {
    super("الطلب غير موجود");
    this.name = "ServiceOrderNotFoundError";
  }
}

// listMyServiceOrders/getServiceOrder intentionally bypass the shared
// apiGet() helper (src/lib/services/api.ts) and fetch directly: apiGet()
// discards the HTTP status code when it throws, which is exactly the signal
// the detail page needs to tell "not found" (404) apart from "failed to
// load" (network error, 401, 500, ...). Both functions used to swallow every
// failure into an empty result ([] / null), which made a DB hiccup or an
// expired session indistinguishable from "you have no orders" / "this order
// doesn't exist" — a false statement about the client's data. They now throw
// on failure so the pages can render a real error state instead.
export async function listMyServiceOrders(): Promise<ServiceOrder[]> {
  const res = await fetch("/api/v1/service-requests?receiver=ai_workspace", {
    headers: { "Content-Type": "application/json; charset=utf-8" },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error("تعذّر تحميل الطلبات");
  }
  const body = await res.json();
  // The route answers a Supabase-side failure with `200 { data: [], total: 0,
  // degraded: true }` (kept at 200 on purpose — other, unrelated callers of
  // this same endpoint rely on that graceful empty-list fallback and never
  // look past `data`). Throwing here — instead of returning `[]` — routes a
  // degraded load through the exact same catch/error-state path a non-200
  // failure already takes on the orders list page, so no separate handling
  // is needed there for this case.
  if (body?.degraded) {
    throw new Error("تعذّر تحميل الطلبات");
  }
  // A 200 with no `data` ARRAY is a failure too, and used to be the one hole
  // left in this function: `?? []` turned a body the route never wrote — an
  // error envelope from a proxy, a half-serialised response, a future shape
  // change — into «لم تقم بطلب أي خدمة بعد». That is the same false statement
  // the `degraded` check above exists to prevent, arriving by a different door,
  // and it is the case `listFromApi` in the shared contract already rejects
  // (src/lib/services/listRead.ts:113). Both callers of this function render a
  // real «تعذّرت القراءة» state from their catch (src/app/ai/orders/page.tsx:52,
  // src/app/dashboard/business/page.tsx:227), so throwing costs nothing and
  // makes the two paths agree.
  if (!Array.isArray(body?.data)) {
    throw new Error("تعذّر تحميل الطلبات");
  }
  return body.data as ServiceOrder[];
}

export async function getServiceOrder(id: string): Promise<ServiceOrder> {
  const res = await fetch(`/api/v1/service-requests/${id}`, {
    headers: { "Content-Type": "application/json; charset=utf-8" },
    cache: "no-store",
  });
  if (res.status === 404) {
    throw new ServiceOrderNotFoundError();
  }
  if (!res.ok) {
    throw new Error("تعذّر تحميل الطلب");
  }
  const body = await res.json();
  // A 200 with no `data` is a contract violation, not a legitimate empty
  // result (unlike the list endpoint, a single-resource GET has no "empty"
  // state) — treat it as a failure rather than silently handing the caller
  // `undefined` typed as ServiceOrder.
  if (!body?.data) {
    throw new Error("تعذّر تحميل الطلب");
  }
  return body.data as ServiceOrder;
}

export const ORDER_STATUS_AR: Record<ServiceOrder["status"], { label: string; tone: string }> = {
  pending_assignment: { label: "بانتظار الاستلام", tone: "amber" },
  // l21: the customer never reads «يدوي» (owner v4.5 file 03 §6)
  pending_manual_fulfillment: { label: "قيد الإعداد", tone: "amber" },
  assigned:           { label: "قيد التنفيذ",      tone: "blue"  },
  in_review:          { label: "قيد التنفيذ",      tone: "blue"  },
  completed:          { label: "جاهز",             tone: "emerald" },
  cancelled:          { label: "ملغى",             tone: "zinc"  },
};
