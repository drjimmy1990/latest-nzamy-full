import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as briefReviewModule from "./briefReviewOrder.ts";
import {
  BRIEF_REVIEW_AI_ONLY_AR,
  BRIEF_REVIEW_AI_ONLY_CODE,
  BRIEF_REVIEW_SERVICE,
  BRIEF_REVIEW_SCOPES,
  briefReviewOrderRefusal,
  isBriefReviewOrder,
  memoFileRejection,
} from "./briefReviewOrder.ts";
// The two server-side checks POST /api/v1/service-requests runs before it
// inserts. Running an old order's body through them here is the proof that,
// without the refusal, such a body would still be stored.
import { validateServiceRequestCreate } from "./serviceRequestIntake.ts";
import { checkOrderIntake } from "./intakeGuard.ts";
import { DRAFT_TAB_LABELS_AR } from "../../app/ai/draft/_tab.ts";

const MEMO = { documentId: "4521", name: "مذكرة الرد.docx", size: 48_000 };

/**
 * A memo-review order as the old team form (registry Q77, removed by owner
 * package v3) stored it: the rows that exist keep this shape, and the readers
 * — /ai/orders/<id>, the admin queue, the request lists, the case pages — read it.
 */
const OLD_ORDER = {
  title: "تقرير بثغرات المذكرة — عمالي",
  description: `المطلوب: ${BRIEF_REVIEW_SCOPES[0].label}\nصفة الموكل: مستأنِف\nنوع القضية: عمالي`,
  type: "ai_draft",
  receiver: "ai_workspace",
  status: "pending_assignment",
  sourcePath: "/ai/draft?tab=review",
  payment: { amount: 0, status: "not_required" },
  requester: { name: "أ. سارة" },
  metadata: {
    service: BRIEF_REVIEW_SERVICE,
    serviceTitleAr: "مراجعة وتدقيق مذكرة",
    schemaVersion: 1,
    intake: { schemaVersion: 1, service: BRIEF_REVIEW_SERVICE, clientRole: "مستأنِف", reviewScope: BRIEF_REVIEW_SCOPES[0].label, caseType: "عمالي" },
    attachments: [MEMO],
  },
};

// ─── Owner package v3 (memo review): no new team order ───────────────────────

test("a new memo-review order is refused: 410, an Arabic message pointing to the AI review", () => {
  const refusal = briefReviewOrderRefusal(OLD_ORDER.metadata);
  assert.ok(refusal);
  assert.equal(refusal.status, 410);
  assert.equal(refusal.body.code, BRIEF_REVIEW_AI_ONLY_CODE);
  assert.equal(BRIEF_REVIEW_AI_ONLY_CODE, "brief_review_ai_only");
  assert.equal(refusal.body.error, BRIEF_REVIEW_AI_ONLY_AR);
  assert.equal(
    BRIEF_REVIEW_AI_ONLY_AR,
    "تتم مراجعة المذكرات الآن بالذكاء الاصطناعي، ولا تُرسل إلى فريق نظامي — راجع مذكرتك من «الصائغ القانوني»، تبويب «مراجعة وفحص ثغرات مذكرة PDF».",
  );
  assert.ok(BRIEF_REVIEW_AI_ONLY_AR.includes(`«${DRAFT_TAB_LABELS_AR.review}»`), "names the tab by its own label");
});

test("the refusal reads every place a memo review is named: checkOrderIntake's two and the services wizard's", () => {
  for (const metadata of [
    { service: "brief_review" },
    { intake: { service: "brief_review" } },
    { service: "something_else", intake: { service: "brief_review" } },
    { service: "brief_review", intake: { service: "something_else" } },
    { ...OLD_ORDER.metadata, attachments: [] },
    // fix pass H3: ServiceRequestWizard's key (servicesWizardRequest.ts metadata.serviceType); its «مراجعة مذكرة» option is gone
    { serviceType: "brief_review" },
    { serviceId: "x", userRole: "lawyer", serviceType: "brief_review", intake: { description: "d" } },
  ]) {
    assert.equal(briefReviewOrderRefusal(metadata)?.status, 410, JSON.stringify(metadata));
  }
});

test("every other order passes the refusal untouched", () => {
  // the wizard's service types today (ServiceRequestWizardData.ts LAWYER_SERVICE_TYPES); the file loads the icons, so read it
  const wizard = readFileSync(new URL("../../components/services/ServiceRequestWizardData.ts", import.meta.url), "utf8");
  const typesBlock = wizard.slice(wizard.indexOf("export const LAWYER_SERVICE_TYPES"), wizard.indexOf("];", wizard.indexOf("export const LAWYER_SERVICE_TYPES")));
  const wizardTypes = [...typesBlock.matchAll(/value: "([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(wizardTypes, ["session_attendance", "specialist_consult"]);
  for (const metadata of [
    undefined, null, "brief_review", [], {}, { service: "draft" }, { service: "contracts", intake: { service: "contracts" } },
    { service: "something_else", intake: { service: "something_else" } },
    ...wizardTypes.map((serviceType) => ({ serviceType })),
    { serviceType: "" }, { serviceType: null }, { serviceType: "brief_review_x" }, { serviceType: ["brief_review"] },
    { intake: { serviceType: "brief_review" } },
    { court: "المحكمة العامة بالرياض", caseNumber: "1" },
  ]) {
    assert.equal(briefReviewOrderRefusal(metadata), null, JSON.stringify(metadata));
  }
});

test("without the refusal the old body would still be stored: the shape check and the intake guard accept it", () => {
  const shape = validateServiceRequestCreate(OLD_ORDER);
  assert.equal(shape.ok, true, shape.ok ? "" : shape.error);
  assert.deepEqual(checkOrderIntake(OLD_ORDER.metadata), { kind: "ok", service: BRIEF_REVIEW_SERVICE });
});

test("POST /api/v1/service-requests refuses it right after the shape check — one call, before anything is read, charged or written", () => {
  const src = readFileSync(new URL("../../app/api/v1/service-requests/route.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const call = "const briefReviewRefused = briefReviewOrderRefusal(requestData.metadata);";
  assert.equal(src.split("briefReviewOrderRefusal(").length - 1, 1, "exactly one call");
  const at = src.indexOf(call);
  const shape = src.indexOf("const shape = validateServiceRequestCreate(requestData);");
  assert.ok(shape > 0 && at > shape, "after the shape check");
  assert.ok(src.includes(`${call}\n    if (briefReviewRefused) return NextResponse.json(briefReviewRefused.body, { status: briefReviewRefused.status });`));
  for (const later of [
    "const intakeCheck = checkOrderIntake(requestData.metadata);",
    "briefReviewOrderAllowed(",
  ]) {
    assert.ok(src.indexOf(later) > at, later);
  }
  assert.ok(src.search(/\.from\("service_requests"\)\s*\.insert\(/) > at, "before the insert");
  // Nothing between the shape check and the refusal reads the database or the payment state.
  assert.doesNotMatch(src.slice(shape, at), /await |\.from\(/);
});

test("the client-side creation code is gone; what the old orders' readers use stays", () => {
  for (const gone of [
    "validateBriefReviewForm", "buildBriefReviewOrderBody", "briefReviewDescription", "briefReviewSubmitErrorAr",
    "BRIEF_REVIEW_ORDER_TYPE", "BRIEF_REVIEW_SOURCE_PATH",
  ]) {
    assert.ok(!(gone in briefReviewModule), gone);
  }
  for (const kept of [
    "BRIEF_REVIEW_SERVICE", "BRIEF_REVIEW_TITLE_AR", "BRIEF_REVIEW_SHORT_LABEL_AR", "BRIEF_CLIENT_ROLES", "BRIEF_REVIEW_SCOPES",
    "MEMO_FILE_ACCEPT", "memoFileRejection", "isBriefReviewOrder", "validateBriefReviewMetadata", "briefReviewOrderAllowed",
  ]) {
    assert.ok(kept in briefReviewModule, kept);
  }
});

// ─── the memo picker (the AI review's own) ───────────────────────────────────

test("only PDF and Word files count as a memo", () => {
  assert.equal(memoFileRejection("مذكرة.PDF"), null);
  assert.equal(memoFileRejection("x.docx"), null);
  assert.equal(memoFileRejection("x.doc"), null);
  assert.notEqual(memoFileRejection("صورة.jpg"), null);
  assert.notEqual(memoFileRejection("noext"), null);
});

// ─── reading orders back ─────────────────────────────────────────────────────

test("isBriefReviewOrder reads metadata.service and nothing else", () => {
  assert.equal(isBriefReviewOrder({ service: "brief_review" }), true);
  assert.equal(isBriefReviewOrder(OLD_ORDER.metadata), true);
  assert.equal(isBriefReviewOrder({ service: "draft" }), false);
  assert.equal(isBriefReviewOrder(undefined), false);
  assert.equal(isBriefReviewOrder(null), false);
  assert.equal(isBriefReviewOrder("brief_review"), false);
});

// ─── server-side check (intakeGuard → validateBriefReviewMetadata) ─────────

test("the guard still knows an old order's shape, and refuses one without a memo, a scope or an intake", () => {
  const noMemo = { ...OLD_ORDER.metadata, attachments: [] };
  const r1 = checkOrderIntake(noMemo);
  assert.equal(r1.kind, "invalid");
  assert.ok(r1.kind === "invalid" && r1.errors.includes("ارفع المذكرة المراد مراجعتها"));

  const badScope = { ...OLD_ORDER.metadata, intake: { ...OLD_ORDER.metadata.intake, reviewScope: "أي شيء" } };
  assert.equal(checkOrderIntake(badScope).kind, "invalid");

  const noRole = { ...OLD_ORDER.metadata, intake: { ...OLD_ORDER.metadata.intake, clientRole: "  " } };
  assert.equal(checkOrderIntake(noRole).kind, "invalid");

  // Naming the service without any intake is not a pass-through for this order.
  assert.equal(checkOrderIntake({ service: "brief_review" }).kind, "invalid");
  // Orders that are not memo reviews still pass untouched.
  assert.deepEqual(checkOrderIntake({ service: "something_else", intake: { service: "something_else" } }), { kind: "pass" });
});
