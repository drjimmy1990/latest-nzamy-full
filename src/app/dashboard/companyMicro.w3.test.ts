/**
 * companyMicro.w3.test.ts — company and micro screens say what is true, in
 * Arabic (profile audit 2026-12-10, Wave 3: D-10, D-12, D-13, D-15, D-17,
 * D-18).
 *
 *   - D-10: the company case header names the request type in Arabic, from
 *     the shared `requestTypeLabelAr` (never the raw database value).
 *   - D-12: «المواعيد» refuses with an error when the caller's company could
 *     not be read, instead of listing only the caller's own requests.
 *   - D-13: the team page calls adding a member what it is — an invitation.
 *   - D-15: micro specialty chips come from the lawyers actually listed, so
 *     every chip has at least one result behind it.
 *   - D-17: the micro home pill that opens the wallet is called the wallet.
 *   - D-18: no Latin «(HR)» in the Arabic department list.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/app/dashboard/companyMicro.w3.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { requestTypeLabelAr } from "../../lib/services/requestTypeLabels.ts";
import { directoryFacet, type DirectoryLawyer } from "../../lib/services/lawyerDirectory.ts";

const SRC = join(import.meta.dirname, "..", "..");
const strip = (s: string) =>
  s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const raw = (rel: string) => readFileSync(join(SRC, rel), "utf8");
const read = (rel: string) => strip(raw(rel));

test("D-10: the company case header shows the Arabic type, never the raw value", () => {
  const page = read("app/dashboard/business/cases/[id]/page.tsx");
  assert.doesNotMatch(page, /<span>\{data\.type\}<\/span>/);
  assert.match(page, /import \{ requestTypeLabelAr \} from "@\/lib\/services\/requestTypeLabels";/);
  assert.match(page, /isBriefReviewOrder\(data\.metadata\)/);
  assert.match(page, /requestTypeLabelAr\(data\.type\)/);
  // the words the header will print
  assert.equal(requestTypeLabelAr("business_case"), "قضية");
  assert.equal(requestTypeLabelAr("consultation"), "استشارة");
  assert.equal(requestTypeLabelAr("some_future_type"), null, "an unknown type prints nothing");
});

test("D-12: «المواعيد» answers an error when the company could not be read", () => {
  const route = read("app/api/v1/client/appointments/route.ts");
  assert.match(route, /import \{ resolveCallerBusinessScope \} from "@\/lib\/auth\/businessCallerScope";/);
  assert.match(route, /import \{ companyScopeUnread \} from "@\/lib\/auth\/businessProfileScope";/);
  const guard = route.indexOf("if (companyScopeUnread(scope))");
  const casesRead = route.indexOf('.from("service_requests")');
  assert.ok(guard > 0, "the route checks the scope read");
  assert.ok(guard < casesRead, "before it narrows the case list");
  assert.match(
    route.slice(guard, casesRead),
    /return NextResponse\.json\(\{ error: AR\.readFailed \}, \{ status: 500 \}\);/,
  );
});

test("D-13: adding a company member is called an invitation everywhere on the team page", () => {
  const source = raw("app/dashboard/business/team/page.tsx");
  assert.doesNotMatch(source, /nothing to accept/, "the stale «not an invitation» note is gone");
  const page = strip(source);
  assert.doesNotMatch(page, /إضافة عضو|إضافة العضو|جارٍ الإضافة|أضِف زملاءك/);
  assert.match(page, /دعوة عضو/);
  assert.match(page, /تمّ إرسال الدعوة/);
  assert.match(page, /"جارٍ الإرسال…" : "إرسال الدعوة"/);
});

test("D-15: micro specialty chips come from the listed lawyers", () => {
  const finder = read("app/dashboard/micro/find-lawyer/page.tsx");
  assert.doesNotMatch(finder, /SPECIALTIES/);
  assert.doesNotMatch(finder, /key: "labor"|key: "administrative"/);
  assert.doesNotMatch(finder, /s === specialty/);
  assert.match(finder, /directoryFacet\(lawyers, "specialties"\)/);
  assert.match(finder, /l\.specialties\.includes\(specialty\)/);
  // every chip the facet offers matches at least one listed lawyer
  const lawyers: DirectoryLawyer[] = [
    { id: "1", specialties: ["قانون العمل", "تجاري"] },
    { id: "2", specialties: ["تجاري"] },
    { id: "3", specialties: [] },
  ];
  const chips = directoryFacet(lawyers, "specialties");
  assert.deepEqual(chips, ["تجاري", "قانون العمل"]);
  for (const chip of chips) {
    assert.ok(lawyers.some((l) => l.specialties.includes(chip)), chip);
  }
});

test("D-15 (leftovers): the micro list asks with an explicit limit and shows chips only over the whole directory", () => {
  const finder = read("app/dashboard/micro/find-lawyer/page.tsx");
  assert.doesNotMatch(finder, /getLawyers\(\)/, "getLawyers() sends no limit (route default: 20)");
  assert.match(finder, /const FETCH_LIMIT = 200;/);
  assert.match(finder, /apiGet<LawyerListResponse>\("\/api\/v1\/lawyers", \{ limit: FETCH_LIMIT \}\)/);
  assert.match(finder, /setComplete\(typeof response\?\.total === "number" && rows\.length >= response\.total\);/);
  assert.match(finder, /\{complete && specialtyOptions\.length > 1 && \(/);
});

test("D-17: the micro home pill that opens the wallet is named the wallet", () => {
  const page = read("app/dashboard/micro/page.tsx");
  assert.doesNotMatch(page, /المنشأة الذكية|Smart Business/);
  const pill = page.slice(page.indexOf('<Link href="/dashboard/micro/wallet"'));
  assert.match(pill.slice(0, 600), /محفظتي/);
});

test("D-18: the department list is Arabic only; Wave 1's company notice stays", () => {
  const modal = read("app/dashboard/business/_components/AddCaseModal.tsx");
  assert.doesNotMatch(modal, /\(HR\)/);
  assert.match(modal, /"الموارد البشرية",/);
  assert.match(modal, /filesForCompany\(user\) \? \{ entityScope: "business" as const \}/);
  assert.match(modal, /personalIntakeNoticeAr/);
});
