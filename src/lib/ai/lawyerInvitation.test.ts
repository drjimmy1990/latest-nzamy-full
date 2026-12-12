/**
 * lawyerInvitation.test.ts — owner v3 (09 item 3): the individual's practical
 * answer ends with an invitation that fits his case and a «اطلب الخدمة»
 * button to the EXISTING client request form, the service pre-selected. The
 * link carries the run id only — never the question or the answer.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/lawyerInvitation.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CONTRACT_INVITATION_AR,
  GENERAL_INVITATION_AR,
  INVITATION_BUTTON_AR,
  invitationFor,
  invitationHref,
  isContractCase,
} from "./lawyerInvitation.ts";
import { CLIENT_SERVICE_CATALOG } from "../../constants/clientServiceCatalog.ts";

const RUN = "11111111-2222-4333-8444-555555555555";

test("the owner's line for a contract case, the general line otherwise", () => {
  assert.equal(CONTRACT_INVITATION_AR, "استعن بمحامٍ من نظامي لمراجعة عقدك وتحديد التعديلات المناسبة");
  assert.match(GENERAL_INVITATION_AR, /^استعن بمحامٍ من نظامي/);
  assert.equal(INVITATION_BUTTON_AR, "اطلب الخدمة");

  const contract = invitationFor({ tool: "simple-contract", runId: RUN });
  assert.equal(contract.line, CONTRACT_INVITATION_AR);
  assert.equal(contract.serviceType, "contract-review");

  const asked = invitationFor({ tool: "quick-answer", question: "أريد مراجعة عقد الإيجار قبل توقيعه", runId: RUN });
  assert.equal(asked.line, CONTRACT_INVITATION_AR, "his contract, to review before signing");
  assert.equal(asked.serviceType, "contract-review");

  const general = invitationFor({ tool: "floating", question: "ما مدة الإجازة السنوية للعامل؟", runId: RUN });
  assert.equal(general.line, GENERAL_INVITATION_AR);
  assert.equal(general.serviceType, "written-opinion");
  assert.equal(invitationFor({}).line, GENERAL_INVITATION_AR, "nothing known: the general line");
});

// G3 (fix pass): «عقد» alone is not a contract-review case — a dismissal "before the
// contract ended" or a marriage contract is a case to study, not a contract to amend.
test("G3: «عقد» without a review or drafting cue gets the general line and a consultation", () => {
  for (const q of [
    "فصلني صاحب العمل قبل انتهاء العقد",
    "هل يحق للزوجة فسخ عقد الزواج؟",
    "ما شروط صحة عقد النكاح؟",
    "هل يحق لي فسخ عقد الإيجار قبل نهايته؟",
    "انتهى عقدي ولم يدفع لي مستحقاتي",
  ]) {
    assert.equal(isContractCase("quick-answer", q), false, q);
    const inv = invitationFor({ tool: "quick-answer", question: q, runId: RUN });
    assert.equal(inv.line, GENERAL_INVITATION_AR, q);
    assert.equal(inv.serviceType, "written-opinion", q);
    assert.equal(inv.href, "/dashboard/client/consultation/new?type=written-opinion", q);
  }
});

test("G3: «عقد» with a cue (مراجعة / صياغة / بنود / توقيع / تعديل), in any of its forms, is a contract case", () => {
  for (const q of [
    "أريد مراجعة عقد الإيجار قبل توقيعه",
    "ساعدني في صياغة عقد عمل",
    "هل هذا البند في العقد نظامي؟",
    "كيف أطلب تعديل بنود عقدي؟",
    "بعد التوقيع على العقد اكتشفت شرطاً",
    "تعديلات على عقد الشراكة",
    "مراجعته قبل إبرام العقد",
    "مُراجَعة عَقْدِي مع المؤجِّر",
    "مراجعـــة العقد",
  ]) {
    assert.equal(isContractCase("quick-answer", q), true, q);
  }
  // The word forms of «عقد» still count, the words that only contain it still do not.
  for (const q of ["عقدي مع المؤجر", "بالعقد", "للعقد", "وبالعقد", "العقود التجارية", "عقد عمل", "فسخ عقدها"]) {
    assert.equal(isContractCase(null, `مراجعة ${q}`), true, q);
  }
  for (const q of ["مراجعة: الأمر معقد", "تعديل موعد انعقاد الجلسة", "متى تنعقد المحكمة", "صياغة خطاب", "", null, 5]) {
    assert.equal(isContractCase(null, q), false, String(q));
  }
  // A cue only counts as its own word.
  assert.equal(isContractCase(null, "عقد مع مراجعين كثيرين"), false);
  // The simplified contract tool is always a contract case.
  assert.equal(isContractCase("simple-contract", "عقد"), true);
  assert.equal(isContractCase("simple-contract", undefined), true);
});

test("the button goes to the existing client request form with the service pre-selected and the run id only", () => {
  const href = invitationFor({ tool: "quick-answer", question: "مراجعة عقد الإيجار", runId: RUN }).href;
  assert.equal(href, `/dashboard/client/requests/new?type=contract-review&fromRun=${RUN}`);
  assert.equal(invitationHref("contract-review", "not-a-run"), "/dashboard/client/requests/new?type=contract-review", "a bad id is dropped");
  assert.equal(invitationHref("contract-review", null), "/dashboard/client/requests/new?type=contract-review");
  assert.doesNotMatch(href, /%D8|عقد|question|answer/, "no text of his in the URL");
  // G3: the consultation form does not read fromRun, so its link carries none.
  assert.equal(invitationHref("written-opinion", RUN), "/dashboard/client/consultation/new?type=written-opinion");
  // Both services exist in the catalog the forms read.
  for (const id of ["contract-review", "written-opinion"] as const) {
    const entry = CLIENT_SERVICE_CATALOG.find((s) => (s as { serviceId?: string }).serviceId === id) as { route?: string; categoryId?: string } | undefined;
    assert.ok(entry, id);
    // The catalogue's own route for the service: the button bypasses no flow.
    assert.equal(entry!.route, invitationHref(id, null), id);
  }
  assert.equal(
    (CLIENT_SERVICE_CATALOG.find((s) => (s as { serviceId?: string }).serviceId === "written-opinion") as { categoryId?: string }).categoryId,
    "consultation",
  );
  // The form is the existing wizard reading ?type=.
  const form = readFileSync(join(import.meta.dirname, "../../app/dashboard/client/requests/new/page.tsx"), "utf8");
  assert.match(form, /searchParams\?\.get\("type"\)/);
});
