/**
 * consultationNew.w3.test.ts — the booking wizard (profile audit 2026-12-10,
 * wave 3: C-18, D-11, C-16).
 *
 *   - C-18: a lawyer is named as the one the request is made «مع» only for a
 *     profile link (?lawyer=…&via=profile) — the one booking the server
 *     assigns to him. A bare ?lawyer= stays an office booking.
 *   - D-11: the wizard is shared with company and micro accounts, so its
 *     "back to dashboard" links and the attachment-recovery link go where
 *     that account may go.
 *   - C-16: no catalogue price while the price list is still loading.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/client/consultation/consultationNew.w3.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isRouteAllowedFor } from "../../../../lib/auth/routeAccess.ts";
import { DASHBOARD_HOME_HREF, intakeDocumentsLink } from "../_intakeLinks.ts";
import { PRICES_FALLBACK_AR, pricesFromFallback } from "../_pricesNote.ts";

const SRC = join(import.meta.dirname, "..", "..", "..", "..");
const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const read = (rel: string) => strip(readFileSync(join(SRC, rel), "utf8"));
const WIZARD = "app/dashboard/client/consultation/new/page.tsx";

test("C-18: only a profile link books «مع» a named lawyer", () => {
  const wizard = read(WIZARD);
  assert.match(wizard, /const bookedLawyer = fromProfileLink \? selectedLawyer : null;/);
  // every place that names the lawyer reads bookedLawyer, never the raw ?lawyer= resolution
  assert.doesNotMatch(wizard, /selectedLawyer\.name|selectedLawyer\?\.(id|name)/);
  assert.match(wizard, /`حجز استشارة مع \$\{bookedLawyer\.name\}`/);
  assert.match(wizard, /`تم تسجيل طلبك مع \$\{bookedLawyer\.name\}\. سيتم تأكيد الموعد من داخل المنصة\.`/);
  assert.match(wizard, /lawyerId: bookedLawyer\?\.id \?\? null,/);
  assert.match(wizard, /\.\.\.\(bookedLawyer\?\.name \? \{ lawyerName: bookedLawyer\.name \} : \{\}\),/);
  assert.match(wizard, /\{bookedLawyer \? bookedLawyer\.name : "يحدد من قبل المنصة"\}/);
  // the server is still named the lawyer only for a profile link (unchanged)
  assert.match(wizard, /\.\.\.\(path === "lawyer" && urlLawyerId && fromProfileLink \? \{ lawyer: urlLawyerId \} : \{\}\),/);
});

test("D-11: the shared intake and wallet link only where the account may go", () => {
  for (const t of ["individual", "corporate", "micro"]) {
    assert.equal(isRouteAllowedFor(DASHBOARD_HOME_HREF, t), true, `/dashboard × ${t}`);
    assert.equal(isRouteAllowedFor("/dashboard/client/consultation/new", t), true, t);
    const docs = intakeDocumentsLink(t);
    if (docs) assert.equal(isRouteAllowedFor(docs.href, t), true, `${docs.href} × ${t}`);
  }
  assert.deepEqual(intakeDocumentsLink("individual"), { href: "/dashboard/client/documents", labelAr: "مستنداتي" });
  assert.deepEqual(intakeDocumentsLink("corporate"), { href: "/dashboard/business/documents", labelAr: "خزنة وثائق الشركة" });
  // micro has no open documents page yet (mockPagesHonesty GATED), and a loading session names none
  assert.equal(intakeDocumentsLink("micro"), null);
  assert.equal(intakeDocumentsLink(undefined), null);
  const wizard = read(WIZARD);
  assert.doesNotMatch(wizard, /href="\/dashboard\/client"/);
  assert.doesNotMatch(wizard, /href="\/dashboard\/client\/documents"/);
  assert.equal((wizard.match(/href=\{DASHBOARD_HOME_HREF\}/g) ?? []).length, 2, "the breadcrumb and «العودة للوحة التحكم»");
  assert.match(wizard, /const docsLink = intakeDocumentsLink\(user\.userType\);/);
  assert.match(wizard, /href=\{docsLink\.href\}/);
  const wallet = read("app/dashboard/client/wallet/page.tsx");
  assert.doesNotMatch(wallet, /href="\/dashboard\/client"/);
  assert.match(wallet, /href=\{DASHBOARD_HOME_HREF\}/);
});

test("C-16: no catalogue price while the admin price list is still loading", () => {
  const wizard = read(WIZARD);
  assert.match(wizard, /const \{ catalog, source: pricingSource, loading: pricesLoading \} = useClientPricingCatalog\(\);/);
  assert.match(wizard, /\{pricesLoading \? PRICE_PENDING_AR : `\$\{cfg\.price\.toLocaleString\("ar-SA"\)\} ر\.س`\}/);
  assert.match(wizard, /pricesLoading\s*\?\s*`استشارة محامٍ معتمد · \$\{PRICE_PENDING_AR\}`/);
  const services = read("app/dashboard/client/services/page.tsx");
  assert.match(services, /loading: catalogLoading \} = useClientPricingCatalog\(\);/);
  assert.match(services, /buildCategories\(catalog, audience, audienceLoading, catalogLoading\)/);
  assert.match(services, /catalogLoading \|\| audienceLoading \? PRICE_PENDING_AR : formatClientServicePrice\(service\)/);
  const form = read("app/dashboard/client/requests/new/page.tsx");
  assert.match(form, /loading: catalogLoading \} = useClientPricingCatalog\(\);/);
  assert.match(form, /const estimateLabel = catalogLoading \|\| audienceLoading \? PRICE_PENDING_AR : formatClientServicePrice\(serviceInfo\);/);
});

test("C-16: when the admin price list was not read, the three screens say the prices are indicative", () => {
  assert.equal(pricesFromFallback(true, "admin-seed"), false, "still loading: the pending mark, no note");
  assert.equal(pricesFromFallback(false, "backend"), false, "the admin list was read");
  assert.equal(pricesFromFallback(false, "admin-seed"), true, "the code catalogue stood in");
  assert.doesNotMatch(PRICES_FALLBACK_AR, /[0-9٠-٩]/);
  const wizard = read(WIZARD);
  assert.match(wizard, /\{pricesFromFallback\(pricesLoading, pricingSource\) && \(/);
  const services = read("app/dashboard/client/services/page.tsx");
  assert.match(services, /source: pricingSource, loading: catalogLoading \} = useClientPricingCatalog\(\);/);
  assert.match(services, /\{pricesFromFallback\(catalogLoading, pricingSource\) && \(/);
  const form = read("app/dashboard/client/requests/new/page.tsx");
  assert.match(form, /\{pricesFromFallback\(catalogLoading, pricingSource\) && \(/);
  for (const src of [wizard, services, form]) assert.match(src, /\{PRICES_FALLBACK_AR\}/);
});
