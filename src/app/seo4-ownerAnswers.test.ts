/**
 * Batch seo4 — the owner's answers ٢٥٤ and ٢٦٣–٢٦٨ (29 Nov 2026).
 *
 *   ٢٥٤  payment text = how payment works today: plans, points and the library
 *        online through a licensed gateway; consultation / service fees
 *        collected through the platform, first by it, then paid to the lawyer
 *        (٢٣٤) — never «paid directly outside the platform».
 *   ٢٦٣  /refund-policy: services the platform gives itself, and services
 *        contracted directly with the law office; rules and numbers unchanged.
 *   ٢٦٤  the terms text is updated, the terms version is not.
 *   ٢٦٥  the market notice: no «وسيط»; how a request works; no guaranteed outcome.
 *   ٢٦٦  company formation: the hero names both prices; the Offers name the service.
 *   ٢٦٧  founded in 2026: /about and the Organization's foundingDate.
 *   ٢٦٨  no «Top Listing» / search-ranking promise on the provider plans.
 *
 * Source-level where the file is .tsx (house style). Negative control: the
 * pages and modules restored to the base commit 2ace6d79 (keeping only the
 * new constants files, without which this file does not load): 8 of the 10
 * tests fail — all but the ٢٦٤ version pin and the constants' own wording.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/seo4-ownerAnswers.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { faqData } from "./faq/faqData.ts";
import {
  CARD_DATA_AR,
  ONLINE_PAYMENT_AR,
  SERVICE_FEE_COLLECTION_AR,
  SERVICE_FEE_COLLECTION_EN,
  FEES_VIA_PLATFORM_AR,
} from "../constants/feeCollection.ts";
import { CONTRACT_PARTIES_AR, CONTRACT_PARTIES_EN, FOUNDING_YEAR, LEGAL_NAME_AR } from "../constants/legalIdentity.ts";
import { PRICE_BOOK, isOnSale } from "../lib/pricing/priceBook.ts";
import { paidServiceRequestAllowed } from "../lib/payments/serviceRequestPaymentGate.ts";
import { CURRENT_TERMS_VERSION } from "../lib/legal/termsVersion.ts";
import { COMPANY_FORMATION_PRICES, companyFormationHeroAr, companyFormationHeroEn } from "../constants/servicePagePrices.ts";
import { servicePriceOffers } from "../lib/publicSeo/servicePriceOffers.ts";
import { buildOrganizationJsonLd } from "../lib/publicSeo/structuredData.ts";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
/** The code without its comments (the notes that record what was removed may quote it). */
const code = (rel: string) =>
  read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/^\s*\/\/.*$/gm, "");

/* ── ٢٥٤ ─────────────────────────────────────────────────────────────────── */

/**
 * "Paid directly / outside the platform / payment is off / the platform holds
 * nothing". The owner's own prohibition («ولا يُدفع أي مبلغ مباشرة خارج منصة
 * نظامي», "nothing is paid directly outside the Nezamy platform") is allowed.
 */
const OLD_PAYMENT =
  /خارج المنصة|تُسدَّد (?:له |للمحامي |لمقدم الخدمة )?مباشرةً|لمكتب المحاماة المرخّص مباشرة|لا تحتجز|لا تحتفظ (?:المنصة|بها المنصة|به المنصة)|الدفع الإلكتروني غير (?:مفعّل|متاح)|لم يُفعَّل الدفع الإلكتروني|لا تُستقبل أي مدفوعات|لا نستقبل أي مدفوعات|لم تُفعَّل بوابة الدفع|outside the platform|(?<!nothing is )paid (?:to (?:the lawyer|the provider|them) )?directly|holds no (?:money|funds)|does not hold them|(?:electronic|online) payment is not (?:enabled|available)|do not accept any payments|No electronic payments/i;

const PAYMENT_SURFACES = [
  "./faq/faqData.ts",
  "./services/legal-representation/page.tsx",
  "./services/individuals/page.tsx",
  "./services/consultations/page.tsx",
  "./services/business/page.tsx",
  "../constants/pricing/pricing.common.ts",
  "../components/floating/wa-steps/StepPayment.tsx",
  "./marketplace/post/page.tsx",
  "./marketplace/order/[id]/page.tsx",
  "./marketplace/[id]/page.tsx",
  "./pro/page.tsx",
];

test("٢٥٤: no public payment text says fees are paid directly / outside the platform, or that online payment is off", () => {
  for (const rel of PAYMENT_SURFACES) assert.doesNotMatch(code(rel), OLD_PAYMENT, rel);
  // /refund-policy keeps «لجهات خارج المنصة» — government and court fees, a different thing.
  const refund = code("./refund-policy/page.tsx");
  assert.doesNotMatch(refund, /لمكتب المحاماة المرخّص مباشرة|لا تحتفظ (?:المنصة|بها المنصة)|holds no funds|paid directly to the licensed law office|does not hold them/);
  assert.match(refund, /الرسوم الحكومية أو القضائية أو رسوم التوثيق المدفوعة لجهات خارج المنصة/);
});

test("٢٥٤: the four FAQ payment answers say how payment works (and the FAQPage JSON-LD prints the same items)", () => {
  const byId = new Map(faqData.map((f) => [f.id, f]));
  for (const id of [12, 14, 17, 20]) {
    const f = byId.get(id)!;
    assert.doesNotMatch(`${f.answerAr} ${f.answerEn}`, OLD_PAYMENT, `faq ${id}`);
  }
  assert.equal(byId.get(14)!.answerAr, `${ONLINE_PAYMENT_AR} ${SERVICE_FEE_COLLECTION_AR}`);
  assert.ok(byId.get(17)!.answerAr.startsWith(CARD_DATA_AR));
  assert.match(byId.get(12)!.answerAr, /للمنصة أولاً ثم تُحوَّل إليك، ولا يُدفع أي مبلغ مباشرة خارج منصة نظامي/);
  assert.doesNotMatch(byId.get(20)!.answerAr, /مدفوعات/);
  // The FAQ page and its JSON-LD both print faqData (faqWithLicence): one source.
  assert.match(read("./faq/page.tsx"), /faqWithLicence\(faqData,/);
});

test("٢٥٤ + ٢٣٤: the fee lines carry the owner's rule, and the online line is what checkout sells", () => {
  for (const s of [SERVICE_FEE_COLLECTION_AR, FEES_VIA_PLATFORM_AR]) {
    assert.match(s, /للمنصة أولاً ثم تُحوَّل للمحامي/);
    assert.match(s, /ولا يُدفع أي مبلغ مباشرة خارج منصة نظامي\.$/);
  }
  assert.match(SERVICE_FEE_COLLECTION_EN, /nothing is paid directly outside the Nezamy platform\.$/);
  // What checkout sells: plans, the library, top-ups and the founder membership — the line's three words.
  const kinds = new Set(Object.values(PRICE_BOOK).filter(isOnSale).map((e) => e.kind));
  for (const k of kinds) assert.ok(["plan", "library", "topup", "membership"].includes(k), k);
  assert.match(ONLINE_PAYMENT_AR, /الباقات وحزم النقاط واشتراكات المكتبة القانونية إلكترونياً داخل المنصة عبر بوابة دفع مرخّصة/);
  // A paid service request is not sold online while the gateway is on — hence the team line.
  assert.equal(paidServiceRequestAllowed({ status: "live", provider: "moyasar", disabled: false }), false);
  // The card networks named are the ones the payment form is given.
  assert.match(read("../lib/payments/checkoutView.ts"), /supported_networks: \["mada", "visa", "mastercard"\]/);
  assert.match(ONLINE_PAYMENT_AR, /مدى وفيزا وماستركارد/);
  // A saved card keeps the gateway's token and the last four digits — so the text never says "nothing is stored".
  assert.match(read("../lib/payments/billingCore.ts"), /last_four/);
  assert.match(CARD_DATA_AR, /رمزٌ تصدره البوابة مع نوع البطاقة وآخر أربعة أرقام/);
});

test("٢٥٤: the legal-representation page — fees collected through the platform at every mention", () => {
  const rep = code("./services/legal-representation/page.tsx");
  assert.equal((rep.match(/\$\{FEES_VIA_PLATFORM_AR\}/g) ?? []).length, 3, "the step, the FAQ answer and the trust tile");
  assert.equal((rep.match(/\$\{FEES_VIA_PLATFORM_EN\}/g) ?? []).length, 3);
  assert.match(rep, /FEE_VIA_PLATFORM_AR/, "the hero tile");
});

/* ── ٢٦٣ ─────────────────────────────────────────────────────────────────── */

test("٢٦٣: the refund policy names both kinds of service and who each is contracted with; its rules stay", () => {
  assert.ok(CONTRACT_PARTIES_AR.includes(LEGAL_NAME_AR));
  assert.match(CONTRACT_PARTIES_AR, /خدمات تقدّمها المنصة بنفسها بصفتها شركة محاماة مهنية مرخّصة/);
  assert.match(CONTRACT_PARTIES_AR, /يتعاقد عليها العميل مباشرة مع مكتب المحاماة المستقل أو المحامي المرخّص المنضم إلى المنصة/);
  assert.match(CONTRACT_PARTIES_EN, /contracts for directly with the independent law office or the licensed lawyer/);
  const refund = code("./refund-policy/page.tsx");
  assert.match(refund, /\$\{CONTRACT_PARTIES_AR\} \$\{FEES_VIA_PLATFORM_AR\} وتخضع لسياسة الإلغاء الكامل قبل ٢٤ ساعة من موعد الجلسة الاستشارية\./);
  assert.match(refund, /\$\{CONTRACT_PARTIES_EN\} \$\{FEES_VIA_PLATFORM_EN\} They follow a full-cancellation policy up to 24 hours before the consultation session\./);
  assert.match(refund, /لاتفاق العميل مع الجهة التي تعاقد معها \(المنصة أو مكتب المحاماة\)/);
  assert.doesNotMatch(refund, /علاقة تعاقدية مباشرة بين العميل ومكتب المحاماة المستقل المرخص/);
  // The rules and numbers around it, unchanged.
  for (const kept of [
    "**الإلغاء قبل ٢٤ ساعة** من موعد الجلسة الاستشارية: إلغاء كامل.",
    "**الإقرار باستلام الطلب**: خلال ٢٤ ساعة عمل من تقديمه.",
    "**قرار الموافقة أو الرفض**: خلال ٣ أيام عمل من اكتمال المستندات المطلوبة.",
    "**إرجاع المبلغ**: خلال ٥–١٠ أيام عمل من الموافقة",
  ]) assert.ok(refund.includes(kept), kept);
});

/* ── ٢٦٤ ─────────────────────────────────────────────────────────────────── */

test("٢٦٤: the terms text changed, the terms version did not (no re-acceptance)", () => {
  assert.equal(CURRENT_TERMS_VERSION, "2026-11-22");
});

/* ── ٢٦٥ ─────────────────────────────────────────────────────────────────── */

test("٢٦٥: no «وسيط» on the market screens, the market notices or the re-accept summary", () => {
  for (const rel of [
    "../lib/marketplace/marketSettings.ts",
    "../components/marketplace/IntermediaryNotice.tsx",
    "../components/marketplace/OpenRequestsList.tsx",
    "./marketplace/post/page.tsx",
    "./marketplace/[id]/page.tsx",
    "./marketplace/order/[id]/page.tsx",
    "../components/legal/TermsReacceptGate.tsx",
    "./terms/page.tsx",
  ]) {
    assert.doesNotMatch(code(rel), /وسيط|أمين على الأتعاب|an intermediary|trustee of fees/, rel);
  }
});

/* ── ٢٦٦ ─────────────────────────────────────────────────────────────────── */

test("٢٦٦: company formation — the hero names both services' prices from the one module; the Offers name the service", () => {
  assert.equal(companyFormationHeroAr(), "تأسيس الشركات يبدأ من 1,999 ر.س — وتسجيل المؤسسة الفردية 999 ر.س");
  assert.equal(companyFormationHeroEn(), "Company formation from SAR 1,999 — sole establishment registration SAR 999");
  // No price changed.
  assert.deepEqual(
    [COMPANY_FORMATION_PRICES.heroFrom, ...Object.values(COMPANY_FORMATION_PRICES.entities).map((e) => e.sar)],
    [1999, 1999, 4999, 7999, 999],
  );
  const page = code("./services/business/company-formation/page.tsx");
  assert.match(page, /price: companyFormationHeroAr\(\),/);
  assert.match(page, /price: companyFormationHeroEn\(\),/);
  assert.doesNotMatch(code("./services/business/_components.tsx"), /1,999/, "the hub card reads the module");
  const offers = servicePriceOffers("/services/business/company-formation") as Array<{ name: string; price?: string }>;
  assert.deepEqual(offers.map((o) => [o.name, o.price]), [
    ["تأسيس شركة ذات مسؤولية محدودة (LLC)", "1999"],
    ["تأسيس شركة مساهمة مقفلة", "4999"],
    ["تسجيل فرع شركة أجنبية", "7999"],
    ["تسجيل مؤسسة فردية", "999"],
  ]);
});

/* ── ٢٦٧ ─────────────────────────────────────────────────────────────────── */

test("٢٦٧: founded in 2026 — the Organization's foundingDate and /about, and no stage is dated", () => {
  assert.equal(FOUNDING_YEAR, 2026);
  assert.equal((buildOrganizationJsonLd() as Record<string, unknown>).foundingDate, "2026");
  const about = code("./about/page.tsx");
  assert.match(about, /تأسست نظامي عام \$\{String\(FOUNDING_YEAR\)/);
  assert.match(about, /Nezamy was founded in \$\{FOUNDING_YEAR\}\./);
  assert.match(about, /year: "المرحلة الأولى"/);
  assert.doesNotMatch(about, /year: "(?:٢٠|20)\d\d"/);
});

/* ── ٢٦٨ ─────────────────────────────────────────────────────────────────── */

test("٢٦٨: no plan promises a top place in search results; no listing orders providers by plan", () => {
  const providers = code("../constants/pricing/pricing.providers.ts");
  assert.doesNotMatch(providers, /Top Listing|تصدر نتائج البحث|تصدّر نتائج البحث|1st in search|top search ranking|ترتيب في البحث|Search ranking/i);
  // Prices unchanged.
  assert.match(providers, /id: "provider-elite", name: "نخبة", badge: "~٤٩٩ ر.س \/ شهر",\n\s+priceMonthly: "٥,٩٨٨", priceYearly: "٥,٩٨٨"/);
  assert.match(providers, /"provider-pro": "٢,٩٨٨ ر.س", "provider-elite": "٥,٩٨٨ ر.س"/);
  // The directory sorts by experience or by a shown rate — never by a plan or tier.
  const lawyers = code("./api/v1/lawyers/route.ts");
  assert.doesNotMatch(lawyers, /\.order\("(?:plan|tier|subscription|featured|priority|boost)/);
});

test("٢٦٨ + fairness: provider plans promise no request priority or exclusive referrals", () => {
  const src = readFileSync(new URL("../constants/pricing/pricing.providers.ts", import.meta.url), "utf8");
  for (const s of ["أولوية في توزيع الطلبات", "أولوية في تلقي الطلبات", "إحالات حصرية", "إحالات تلقائية وحصرية", "إحالات مباشرة", "Priority in new requests", "priority requests", "Exclusive direct referrals", "direct referrals", "Request distribution"]) {
    assert.ok(!src.includes(s), s);
  }
});

test("٢٥٤: the consultations FAQ does not say consultations are paid online right away", () => {
  const src = readFileSync(new URL("./services/consultations/page.tsx", import.meta.url), "utf8");
  assert.ok(!src.includes("بعد الدفع مباشرةً"));
});
