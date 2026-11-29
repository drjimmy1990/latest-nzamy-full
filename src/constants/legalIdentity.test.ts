/**
 * Owner decision ٢٥٧ (29 Nov 2026, batch seo2), which reverses Q27
 * (2026-10-06): the platform is operated by «شركة نيزامي للمحاماة والاستشارات
 * القانونية» — the literal name on its commercial registration and ZATCA
 * certificate — and it gives legal consultations and services itself or
 * through the licensed lawyers who join it. These guards read the page
 * sources (the pages are .tsx and cannot be loaded by `node --test`).
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import {
  COMMERCIAL_REGISTRATION_NUMBER,
  CONSULTATION_PROVISION_AR,
  CONSULTATION_PROVISION_EN,
  LEGAL_IDENTITY_AR,
  LEGAL_IDENTITY_EN,
  LEGAL_NAME_AR,
  LEGAL_NAME_EN,
  VAT_NUMBER,
} from "./legalIdentity.ts";

function src(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
}

const IDENTITY_PAGES = [
  "components/Footer.tsx",
  "app/terms/page.tsx",
  "app/refund-policy/page.tsx",
  "app/contact/page.tsx",
  "app/faq/page.tsx",
  "app/faq/FaqView.tsx",
  "app/faq/faqData.ts",
];

/** Every source that prints who operates the platform or who gives the consultations. */
const IDENTITY_SOURCES = [
  ...IDENTITY_PAGES,
  "constants/legalIdentity.ts",
  "components/BetaReviewGate.tsx",
  "app/about/layout.tsx",
  "lib/publicSeo/llmsTxt.ts",
  "lib/publicSeo/structuredData.ts",
  "lib/publicSeo/siteSchema.ts",
  "lib/publicSeo/serviceSchema.ts",
  "lib/siteAssistant/answer.ts",
];

test("٢٥٧: the literal legal name, commercial registration and VAT number", () => {
  assert.equal(LEGAL_NAME_AR, "شركة نيزامي للمحاماة والاستشارات القانونية");
  assert.equal(LEGAL_NAME_EN, "NEZAMY Company For Lawyership and Legal Consultations");
  assert.equal(COMMERCIAL_REGISTRATION_NUMBER, "7049168854");
  assert.equal(VAT_NUMBER, "312890255700003");
});

test("٢٥٧: the owner's consultation sentence, verbatim", () => {
  assert.equal(
    CONSULTATION_PROVISION_AR,
    "تقدّم المنصة الاستشارات والخدمات القانونية بنفسها (بصفتها شركة محاماة مهنية مرخّصة) أو بواسطة المحامين المرخّصين المنضمين إليها.",
  );
  assert.match(CONSULTATION_PROVISION_EN, /^The platform provides legal consultations and services itself \(as a licensed professional law firm\) or through the licensed lawyers who have joined it\.$/);
});

test("٢٥٧: the identity sentence names the company and its commercial registration", () => {
  assert.ok(LEGAL_IDENTITY_AR.includes(LEGAL_NAME_AR));
  assert.ok(LEGAL_IDENTITY_AR.includes(COMMERCIAL_REGISTRATION_NUMBER));
  assert.ok(LEGAL_IDENTITY_AR.includes(VAT_NUMBER));
  assert.ok(LEGAL_IDENTITY_EN.includes(LEGAL_NAME_EN));
  assert.ok(LEGAL_IDENTITY_EN.includes(COMMERCIAL_REGISTRATION_NUMBER));
  assert.ok(LEGAL_IDENTITY_EN.includes(VAT_NUMBER));
});

test("٢٥٧: nothing still says the platform gives no consultations itself, or that it is not a law firm", () => {
  const OLD = [
    /استشارات قانونية مباشرة/,
    /بصفتها شخصية اعتبارية/,
    /شركة تقنية قانونية/,
    /LegalTech/,
    /not a law firm/i,
    /does not give legal consultations/i,
    /NO_DIRECT_CONSULTATION/,
  ];
  for (const path of IDENTITY_SOURCES) {
    const text = src(path);
    for (const re of OLD) assert.doesNotMatch(text, re, `${path}: ${re}`);
  }
});

test("no page names the platform «شركة نظامي للمحاماة» (the registered name is «نيزامي») or a «Law Firm»", () => {
  for (const path of IDENTITY_PAGES) {
    const text = src(path);
    assert.doesNotMatch(text, /نظامي للمحاماة/, `${path}: «شركة نظامي للمحاماة»`);
    assert.doesNotMatch(text, /N[e]?zamy Law Firm/, `${path}: "Nezamy Law Firm"`);
  }
});

test("٢٥٧: the footer, terms, contact page and FAQ show the identity and the sentence from the shared constant", () => {
  for (const path of ["components/Footer.tsx", "app/terms/page.tsx", "app/contact/page.tsx"]) {
    const text = src(path);
    assert.match(text, /@\/constants\/legalIdentity/, `${path}: does not use the shared identity`);
    assert.match(text, /LEGAL_IDENTITY_AR/, path);
    assert.match(text, /CONSULTATION_PROVISION_AR/, path);
  }
  // The FAQ's answers moved to a pure module (owner 18 Nov, item 4.4): a relative import.
  assert.match(src("app/faq/faqData.ts"), /from "\.\.\/\.\.\/constants\/legalIdentity\.ts"/);
  assert.match(src("app/faq/faqData.ts"), /\$\{LEGAL_IDENTITY_AR\} \$\{CONSULTATION_PROVISION_AR\}/);
  assert.match(src("lib/siteAssistant/answer.ts"), /lines: \[LEGAL_IDENTITY_AR, CONSULTATION_PROVISION_AR,/);
});

test("Q27 (kept): client screens call the platform «فريق نظامي», not «مكتب نظامي»", () => {
  for (const path of [
    "app/dashboard/client/cases/page.tsx",
    "app/dashboard/business/cases/page.tsx",
    "app/dashboard/business/page.tsx",
    "app/dashboard/client/find-lawyer/page.tsx",
    "components/floating/WhatsAppWidget.tsx",
    "app/settings/components/tabs/InvoiceTab.tsx",
  ]) {
    assert.doesNotMatch(src(path), /مكتب نظامي/, `${path}: «مكتب نظامي»`);
  }
});

test("the home page's structured data stays an Organization; its legal name and numbers come from the shared constant", () => {
  // Built in src/lib/publicSeo/structuredData.ts since 18 Nov (owner item 4.5).
  // seo1: the Organization is printed site-wide (SiteJsonLd, siteSchema.ts, built on
  // buildOrganizationJsonLd); the home page adds the licence under its @id.
  assert.match(src("app/page.tsx"), /buildOrganizationRegistryJsonLd\(registry\)/);
  assert.match(src("lib/publicSeo/siteSchema.ts"), /buildOrganizationJsonLd\(ORGANIZATION_REGISTRY\)/);
  const text = src("lib/publicSeo/structuredData.ts");
  assert.doesNotMatch(text, /"@type":\s*"LegalService"/);
  assert.match(text, /"@type":\s*"Organization"/);
  assert.match(text, /description:\s*LEGAL_IDENTITY_AR/);
  assert.match(text, /legalName:\s*LEGAL_NAME_AR/);
  assert.match(text, /vatID:\s*VAT_NUMBER/);
});
