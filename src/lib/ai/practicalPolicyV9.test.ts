/**
 * Release 29, C3 (QA13-06, OWN16-09, OWN16-23; owner v9, 16 Dec 2026): everyone who is not a lawyer or a
 * law firm gets practical guidance with no article text, ending with the invitation to a licensed lawyer.
 * The owner's exception (an entity with a VERIFIED legal department or lawyer) waits for a staff-set signal:
 * today every such mark is the company's own word, and none of them may raise the level.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { answerPresentationFor, FULL_ANSWER_TYPES, presentRunFor, readViewerPresentation } from "./answerPresentation.ts";
import { PRACTICAL_INVITATION_AR, invitationFor } from "./lawyerInvitation.ts";
import { practicalContractText } from "./practicalAnswer.ts";
import { AI_TOOLS, LIB_QUERIES_PATH } from "./tools.ts";
import { startRunWith } from "./runCore.ts";
import { fakeDb } from "../payments/fakeDb.test-helper.ts";
import { isRouteAllowedFor } from "../auth/routeAccess.ts";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const NON_LAWYERS = ["individual", "corporate", "micro", "government", "ngo", "provider"];

test("only a lawyer, a law firm and the staff are professional by their account type", () => {
  assert.deepEqual([...FULL_ANSWER_TYPES], ["lawyer", "firm", "admin"]);
  for (const t of NON_LAWYERS) assert.equal(answerPresentationFor(t), "practical", t);
});

test("what a company says about itself does not raise its level", async () => {
  for (const type of ["corporate", "government", "ngo", "micro", "provider"]) {
    const db = fakeDb((q) => q.table === "profiles"
      ? { data: { user_type: type, has_legal_dept: true, service_model: "internal" } }
      : { data: [{ status: "active", role: "legal_manager", user_id: "law" }] });
    assert.equal(await readViewerPresentation(db.client, "co"), "practical", type);
    assert.deepEqual(db.log.map((q) => q.table), ["profiles"], "the account type alone decides");
  }
});

// ── coverage ─────────────────────────────────────────────────────────────────

test("the tools a non-lawyer may open are these five; a new one must be added to the guard first", () => {
  const open = Object.values(AI_TOOLS).filter((t) => t.roles.some((r) => NON_LAWYERS.includes(r))).map((t) => t.id).sort();
  // library-assistant: its own item (professionals only), outside the practical view.
  // business-letter (owner v9, rule ح١٢): it is sent no library texts, and its reply goes through the same strip.
  assert.deepEqual(open, ["business-letter", "floating", "library-assistant", "quick-answer", "simple-contract"]);
  assert.equal(AI_TOOLS["business-letter"].retrieval, undefined);
  const letter = presentRunFor({ tool: "business-letter", output: { text: "نص الخطاب [S1]" }, citations: ["S1"] }, "business-letter", "practical") as unknown as { output: Record<string, unknown>; citations: unknown[] };
  assert.deepEqual([letter.output.practical, letter.citations.length, String(letter.output.text).includes("S1")], [true, 0, false]);
});

const TEXT = "على صاحب الشأن أن يقدم طلبه كتابة قبل نهاية المهلة";
async function ask(userType: string, answers: string[]) {
  const id = "11111111-2222-4333-8444-555555555555";
  const roles: unknown[] = [];
  let refunds = 0;
  const { client } = fakeDb((q) => {
    if (q.table === "platform_settings") return { data: { value: { "quick-answer": { mode: "live" } } } };
    if (q.table === "ai_start_run") return { data: [{ run_id: id, created: true, status: "running", charged: true, charged_points: 1 }] };
    if (q.table === "ai_fail_run") refunds++;
    if (q.table === "ai_runs" && q.op === "update") return { data: [{ id }] };
    return {};
  });
  const res = await startRunWith(client as never, {
    callbackUrl: "https://example.org/callback",
    libraryAccess: async () => null,
    retrieve: async () => ({ sources: [{ sid: "S1", kind: "article", title: "نظام الاختبار", text: TEXT }], map: { S1: { kind: "article", id: "a", title: "نظام الاختبار", url: "/laws/test#a" } } }),
    n8n: async (call) => {
      if (call.path === LIB_QUERIES_PATH) return { kind: "result", result: { run_id: id, status: "succeeded", output: { queries: ["تقديم طلب"] } } };
      roles.push((call.body as { actor: { role: unknown } }).actor.role);
      return { kind: "result", result: { run_id: id, status: "succeeded", output: { answer: `${answers[Math.min(roles.length, answers.length) - 1]} [S1]` }, citations: ["S1"] } };
    },
  }, { userId: "u", userType, practiceKind: "advocate", displayName: null },
  { tool: "quick-answer", input: { question: "كيف أقدم الطلب؟" }, idempotencyKey: "quick-answer-v9-check" });
  return { res, roles, refunds };
}

test("the copied article is rewritten once and then refunded for every non-lawyer, not for individuals alone", async () => {
  for (const type of NON_LAWYERS) {
    const fixed = await ask(type, [TEXT, "اكتب طلبك قبل الموعد."]);
    assert.equal(fixed.roles.length, 2, `${type}: asked again`);
    assert.doesNotMatch(JSON.stringify(fixed.res.body), /صاحب الشأن/, type);
    const stuck = await ask(type, [TEXT]);
    assert.equal(stuck.refunds, 1, type);
  }
});

test("the model is told the reader is not a professional, in the word the live workflows already know", async () => {
  for (const type of NON_LAWYERS) assert.deepEqual((await ask(type, ["اكتب طلبك."])).roles, ["individual"], type);
  for (const type of ["lawyer", "firm"]) {
    const pro = await ask(type, [TEXT]);
    assert.deepEqual([pro.roles, pro.refunds], [[type], 0], "the text as it is: one answer, no rewrite");
  }
});

// ── the simplified contract ──────────────────────────────────────────────────

test("a contract loses the article's copied text and nothing of its own clauses", () => {
  const quote = "«إذا انقضت مدة العقد وجب على صاحب العمل أن يدفع للعامل مكافأة عن مدة خدمته»";
  assert.equal(practicalContractText(`تنص المادة 84 من نظام العمل على أن: ${quote}، ويلتزم الطرفان بذلك.`), "تسري المادة 84 من نظام العمل، ويلتزم الطرفان بذلك.");
  assert.equal(practicalContractText(`يستحق العامل المكافأة وفق المادة 84 من نظام العمل ${quote}.`), "يستحق العامل المكافأة وفق المادة 84 من نظام العمل.");
  for (const own of [
    "المادة الخامسة: يلتزم الطرف الثاني بسداد الأجرة في أول كل شهر هجري دون تأخير.",
    "المادة 5: «مدة العقد» سنة تبدأ من تاريخ التوقيع وتتجدد تلقائياً ما لم يخطر أحد الطرفين الآخر.",
    "يشار إلى الطرف الأول في هذا العقد بعبارة «المؤجر» وإلى الطرف الثاني بعبارة «المستأجر الذي يلتزم بجميع الشروط الواردة فيه».",
    "يخضع هذا العقد للمادة 84 من نظام العمل.",
    "تُحسب «مكافأة نهاية الخدمة» وفق المادة 84 من نظام العمل.",
    "وفق المادة 84 من نظام العمل «مكافأة نهاية الخدمة» حق للعامل.",
  ]) assert.equal(practicalContractText(own), own);

  const run = { tool: "simple-contract", output: { title: "عقد", preamble: "", sections: [{ heading: "المكافأة", body: `تنص المادة 84 من نظام العمل على أن: ${quote}.` }] } };
  const shown = presentRunFor(run, "simple-contract", "practical").output as unknown as typeof run.output;
  assert.equal(shown.sections[0].body, "تسري المادة 84 من نظام العمل.");
  assert.equal(presentRunFor(run, "simple-contract", "full"), run);
  assert.match(run.output.sections[0].body, /مكافأة/, "the stored run is not changed");
});

// ── the invitation ───────────────────────────────────────────────────────────

test("the practical answer ends with the owner's v9 line, and its button opens for that account", () => {
  assert.equal(PRACTICAL_INVITATION_AR, "للحصول على دقة أفضل تواصل مع محامٍ مرخّص من نظامي");
  for (const userType of [...NON_LAWYERS, null, undefined]) {
    for (const tool of ["quick-answer", "simple-contract"]) {
      const i = invitationFor({ tool, question: "ما حقي؟", userType });
      assert.equal(i.line, PRACTICAL_INVITATION_AR);
      const path = i.href.split("?")[0];
      assert.ok(path === "/contact" || !userType || isRouteAllowedFor(path, userType as never), `${userType}: ${path}`);
    }
  }
  assert.equal(invitationFor({ tool: "quick-answer", userType: "government" }).href, "/contact");
  assert.match(invitationFor({ tool: "quick-answer", userType: "corporate" }).href, /^\/dashboard\/client\/requests\/new\?type=general/);
  assert.match(read("components/ai/PracticalInvitation.tsx"), /invitationFor\(\{ tool, question, runId, userType: user\.userType \}\)/);
});
