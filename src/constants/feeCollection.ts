/**
 * feeCollection.ts — how money is paid on Nezamy, in ONE place (owner ٢٥٤ of
 * 29 Nov 2026, «اضبطها لآخر تحديث», with his ٢٣٤ of 27 Nov; batch seo4).
 *
 * Two different things, said separately:
 *   1. What checkout sells (src/lib/payments/catalog.ts — plans, the library,
 *      point top-ups, the founder membership) is paid online inside the
 *      platform through a licensed payment gateway. The card is typed into
 *      the gateway's own form (MoyasarCheckout, Moyasar.init); the networks
 *      are the ones checkoutView.ts configures (mada, Visa, Mastercard). What
 *      the platform keeps for a saved card is the gateway's token, the brand,
 *      the last four digits and the expiry (billingCore.ts) — never the full
 *      number or the security code.
 *   2. Consultation and other legal-service fees are not sold by checkout
 *      (serviceRequestPaymentGate.ts): the Nezamy team arranges them and they
 *      are collected through the Nezamy platform — collected by the platform
 *      first, then paid to the lawyer, and nothing is paid directly outside
 *      the platform (٢٣٤, the owner's words).
 *
 * The lines describe how payment works, not whether a sale is open at this
 * minute: a pause of the gateway is said on the buy buttons themselves
 * («البيع متوقف مؤقتاً», checkoutView.ts).
 *
 * Pure: no imports, so `node --test` loads it.
 */

/** 1 — what is paid online. The gateway is named (owner ٢٥٤ «عبر ميسّر», batch l20). */
export const ONLINE_PAYMENT_AR =
  "تُدفع الباقات وحزم النقاط واشتراكات المكتبة القانونية إلكترونياً داخل المنصة عبر بوابة دفع مرخّصة هي «ميسّر»، ببطاقات مدى وفيزا وماستركارد.";
export const ONLINE_PAYMENT_EN =
  "Plans, point top-ups and Legal Library subscriptions are paid online inside the platform through a licensed payment gateway, Moyasar, by mada, Visa or Mastercard card.";

/**
 * 1 — the gateway's licence, for the refund policy's fees clause (owner ٢٦٣,
 * decisions file of 29 Nov 2026: «وتبقى … ذكر بوابة الدفع المرخّصة من البنك
 * المركزي (SAMA)»).
 */
export const SAMA_GATEWAY_AR =
  "ويكون الدفع الإلكتروني عبر بوابة الدفع «ميسّر» المرخّصة من البنك المركزي السعودي (SAMA).";
export const SAMA_GATEWAY_EN =
  "Online payment goes through the Moyasar payment gateway, licensed by the Saudi Central Bank (SAMA).";

/** 1 — the card data. */
export const CARD_DATA_AR =
  "تُدخَل بيانات البطاقة في نموذج بوابة الدفع المرخّصة نفسها، فلا تتلقى نظامي رقم البطاقة الكامل ولا رمز التحقق ولا تخزّنهما؛ وما يُحفظ لدى نظامي عند حفظ البطاقة رمزٌ تصدره البوابة مع نوع البطاقة وآخر أربعة أرقام منها وتاريخ انتهائها.";
export const CARD_DATA_EN =
  "Card details are typed into the licensed payment gateway's own form, so Nezamy never receives or stores the full card number or the security code; when a card is saved, Nezamy keeps only a token issued by the gateway with the card's brand, last four digits and expiry date.";

/** 2 — consultation and legal-service fees (٢٣٤). */
export const SERVICE_FEE_COLLECTION_AR =
  "تُرتَّب أتعاب الاستشارات والخدمات القانونية مع فريق نظامي وتُحصَّل عبر منصة نظامي: تُحصَّل للمنصة أولاً ثم تُحوَّل للمحامي، ولا يُدفع أي مبلغ مباشرة خارج منصة نظامي.";
export const SERVICE_FEE_COLLECTION_EN =
  "Consultation and legal-service fees are arranged with the Nezamy team and collected through the Nezamy platform: the platform collects them first, then pays the lawyer, and nothing is paid directly outside the Nezamy platform.";

/** 2 — the same rule for a page that already names the fees (a step, an answer). */
export const FEES_VIA_PLATFORM_AR =
  "تُحصَّل الأتعاب عبر منصة نظامي: للمنصة أولاً ثم تُحوَّل للمحامي، ولا يُدفع أي مبلغ مباشرة خارج منصة نظامي.";
export const FEES_VIA_PLATFORM_EN =
  "Fees are collected through the Nezamy platform: by the platform first, then paid to the lawyer; nothing is paid directly outside the Nezamy platform.";

/** 2 — the short form, for a card or a tile (٢٣٤). */
export const FEE_VIA_PLATFORM_AR = "تُحصَّل عبر منصة نظامي ثم تُحوَّل للمحامي";
export const FEE_VIA_PLATFORM_EN = "Collected through the Nezamy platform, then paid to the lawyer";
