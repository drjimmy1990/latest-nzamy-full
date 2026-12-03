/**
 * pricing.whatsappAssistant.ts — the owner's prices for the WhatsApp smart
 * assistant (owner replies of 1 Dec 2026, file 01 §٧ «س٣٤»; batch l23
 * «reviews»):
 *
 *   «استعلام الرصيد والمواعيد وبيانات الحساب الجاهزة بنقطة واحدة (1 نقطة)،
 *    والسؤال القانوني (quick-answer) بـ 5 نقاط».
 *
 * THE ASSISTANT IS NOT BUILT. There is no inbound WhatsApp route in src/app/api
 * (only the password-reset and sign-up OTP senders), and
 * n8n/workflows/wf-4.1-whatsapp-triage.json is an old export that charges
 * nothing and was never run (production-readiness inventory: «not-built»).
 * These numbers are recorded here so the assistant, when it is built, charges
 * what the owner decided. Nothing imports them yet, and no page shows them —
 * a price for a service that does not exist is not advertised.
 *
 * 1 point = 1 SAR before VAT (owner, 7 Nov 2026). A legal question costs the
 * same as the quick-answer tool everywhere else (AI_TOOLS["quick-answer"],
 * owner P-12; pinned by the test).
 *
 * Pure (no imports), so `node --test` loads it.
 */

export const WHATSAPP_ASSISTANT_POINTS = Object.freeze({
  /** A ready account answer: points balance, appointments, account data (no AI legal answer). */
  accountQuery: 1,
  /** A legal question answered by the quick-answer tool. */
  legalQuestion: 5,
});

export type WhatsAppAssistantRequestKind = keyof typeof WHATSAPP_ASSISTANT_POINTS;
