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

  const asked = invitationFor({ tool: "quick-answer", question: "هل يحق لي فسخ عقد الإيجار قبل نهايته؟", runId: RUN });
  assert.equal(asked.line, CONTRACT_INVITATION_AR, "a question about his contract");
  assert.equal(asked.serviceType, "contract-review");

  const general = invitationFor({ tool: "floating", question: "ما مدة الإجازة السنوية للعامل؟", runId: RUN });
  assert.equal(general.line, GENERAL_INVITATION_AR);
  assert.equal(general.serviceType, "general");
  assert.equal(invitationFor({}).line, GENERAL_INVITATION_AR, "nothing known: the general line");
});

test("a contract question is told by the word, with its prefixes and pronouns, not by a word that only contains it", () => {
  for (const q of ["عقدي مع المؤجر", "بالعقد", "للعقد", "وبالعقد", "العقود التجارية", "عقد عمل", "فسخ عقدها"]) {
    assert.equal(isContractCase(null, q), true, q);
  }
  for (const q of ["الأمر معقد", "انعقاد الجلسة", "متى تنعقد المحكمة", "", null, 5]) {
    assert.equal(isContractCase(null, q), false, String(q));
  }
});

test("the button goes to the existing client request form with the service pre-selected and the run id only", () => {
  const href = invitationFor({ tool: "quick-answer", question: "عقد الإيجار", runId: RUN }).href;
  assert.equal(href, `/dashboard/client/requests/new?type=contract-review&fromRun=${RUN}`);
  assert.equal(invitationHref("general", RUN), `/dashboard/client/requests/new?type=general&fromRun=${RUN}`);
  assert.equal(invitationHref("general", "not-a-run"), "/dashboard/client/requests/new?type=general", "a bad id is dropped");
  assert.equal(invitationHref("general", null), "/dashboard/client/requests/new?type=general");
  assert.doesNotMatch(href, /%D8|عقد|question|answer/, "no text of his in the URL");
  // Both services exist in the catalog the form reads (resolveClientService falls back to «طلب عام» otherwise).
  for (const id of ["contract-review", "general"]) {
    const entry = CLIENT_SERVICE_CATALOG.find((s) => (s as { serviceId?: string }).serviceId === id) as { route?: string } | undefined;
    assert.ok(entry, id);
    // The catalogue's own route for the service is this same form: the button bypasses no flow.
    assert.equal(entry!.route, invitationHref(id as "general", null), id);
  }
  // The form is the existing wizard reading ?type=.
  const form = readFileSync(join(import.meta.dirname, "../../app/dashboard/client/requests/new/page.tsx"), "utf8");
  assert.match(form, /searchParams\?\.get\("type"\)/);
});
