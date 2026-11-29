/**
 * paymentLinksServer.ts — the real dependencies of paymentLinksCore.ts
 * (batch l20, L20-08). SERVER-ONLY: it builds the Moyasar client from the
 * configured keys (getMoyasarConfig) and writes notices with the service role.
 *
 *   paymentLinkDeps(admin)  → CoreDeps: the gateway (null while online payment
 *       is off) and onPaid — an in-app notice to the link's creator and every
 *       super admin, an in-app notice to a linked account, and an e-mail
 *       confirmation to the customer's address (sendEmail, the one sender).
 *       onPaid runs once per link: only on the call whose
 *       admin_payment_link_apply answered newly_paid. A paid link never
 *       touches subscriptions, points or orders.
 */
import { createServiceClient } from "@/lib/supabase/server";
import { getMoyasarConfig } from "@/lib/access-control";
import { createMoyasarClient } from "@/lib/payments/moyasarClient";
import { recordNotification } from "@/lib/notify";
import { renderEmailAr, sendEmail } from "@/lib/email/sendEmail";
import { paidAdminNotice, paidCustomerNotice } from "@/lib/payments/paymentLinks";
import type { CoreDeps, PaymentLinkGateway, PaymentLinkRow } from "@/lib/payments/paymentLinksCore";

type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;

export async function paymentLinkGateway(): Promise<PaymentLinkGateway | null> {
  try {
    const cfg = await getMoyasarConfig();
    return cfg.enabled ? createMoyasarClient(cfg) : null;
  } catch {
    console.error("[payment-links] the Moyasar client could not be created");
    return null;
  }
}

/** The super admins (platform_staff) — at most 20 — for the paid notice. */
async function superAdminIds(admin: ServiceClient): Promise<string[]> {
  try {
    const { data, error } = await admin.from("platform_staff").select("user_id").eq("staff_role", "super_admin").limit(20);
    if (error) return [];
    return ((data ?? []) as Array<{ user_id?: unknown }>)
      .map((r) => r.user_id)
      .filter((id): id is string => typeof id === "string");
  } catch {
    return [];
  }
}

export async function notifyLinkPaid(admin: ServiceClient, link: PaymentLinkRow): Promise<void> {
  const notice = paidAdminNotice(link);
  const staff = new Set<string>(await superAdminIds(admin));
  if (link.created_by) staff.add(link.created_by);
  await Promise.all([...staff].map((userId) => recordNotification({ userId, ...notice })));

  const customer = paidCustomerNotice(link);
  if (link.user_id) {
    await recordNotification({ userId: link.user_id, title: customer.heading, body: `${link.reference_code} — ${customer.details[2][1]}` });
  }
  if (link.customer_email) {
    const { html, text } = renderEmailAr({ heading: customer.heading, paragraphs: customer.paragraphs, details: customer.details });
    const sent = await sendEmail({
      to: link.customer_email,
      subject: customer.subject,
      text,
      html,
      tag: "payment_link_paid",
      idempotencyKey: `payment-link-paid:${link.id}`,
      userIds: [link.user_id],
    });
    if (sent !== "sent" && sent !== "sunk") console.warn("[payment-links] the customer confirmation was not sent:", link.id, sent);
  }
}

export function paymentLinkDeps(admin: ServiceClient): CoreDeps {
  return {
    admin,
    gateway: paymentLinkGateway,
    onPaid: (link) => notifyLinkPaid(admin, link),
  };
}
