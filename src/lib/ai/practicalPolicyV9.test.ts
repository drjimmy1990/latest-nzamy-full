/**
 * Release 29, C3 (QA13-06, OWN16-09, OWN16-23; owner v9, 16 Dec 2026): everyone who is not a lawyer or a
 * law firm gets practical guidance with no article text, ending with the invitation to a licensed lawyer.
 * Release 30, the owner's exception (OWN16-23): an entity whose legal department or lawyer the TEAM verified
 * gets the professional level for its people, in every tool. The entity's own word never raises it, and a
 * mark that is missing or cannot be read is the practical level.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { answerPresentationFor, FULL_ANSWER_TYPES, presentationForViewer, presentRunFor, progressBodyFor, readViewerPresentation, workflowRoleFor, type AnswerPresentation } from "./answerPresentation.ts";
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

test("the team's mark gives the full level to a client account, member or owner; anything but a clear yes does not", async () => {
  const typed = (user_type: string | null) => fakeDb(() => ({ data: user_type === null ? null : { user_type } })).client;
  const asked: string[] = [];
  const yes = async (id: string) => { asked.push(id); return true; };
  for (const type of ["corporate", "government", "ngo", "individual"]) {
    assert.equal(await readViewerPresentation(typed(type), "u", yes), "full", type);
    assert.equal(await presentationForViewer(type, "u", yes), "full", type);
  }
  for (const answer of [false, null, undefined, "true", 1]) {
    assert.equal(await presentationForViewer("corporate", "u", async () => answer as never), "practical", String(answer));
  }
  assert.equal(await presentationForViewer("corporate", "u", async () => { throw new Error("down"); }), "practical", "a failed read");
  asked.length = 0;
  // an unread account type is practical whatever the mark says, and a professional's own type is enough
  for (const type of [null, undefined, "", 7]) assert.equal(await presentationForViewer(type, "u", yes), "practical", String(type));
  assert.equal(await readViewerPresentation(typed(null), "u", yes), "practical");
  assert.equal(await presentationForViewer("lawyer", "u", yes), "full");
  assert.deepEqual(asked, [], "no needless read");
});

test("the waiting screen follows the same mark", async () => {
  const db = fakeDb((q) => (q.table === "profiles" ? { data: { user_type: "corporate" } } : { data: { tool: "quick-answer" } }));
  const body = { events: [{ kind: "law", label: "نظام العمل" }, { kind: "step", label: "جارٍ" }] };
  assert.equal(await progressBodyFor(db.client, "u", "r", body, async () => true), body);
  assert.equal(((await progressBodyFor(db.client, "u", "r", body)).events as unknown[]).length, 1);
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
async function ask(userType: string, answers: string[], presentation?: AnswerPresentation) {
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
  }, { userId: "u", userType, practiceKind: "advocate", displayName: null, ...(presentation ? { presentation } : {}) },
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

test("OWN16-23: a verified entity's member gets the professional's run: no rewrite, no refund, and a word the workflows answer in full", async () => {
  for (const type of ["corporate", "government", "ngo", "individual"]) {
    const run = await ask(type, [TEXT], "full");
    assert.deepEqual([run.roles, run.refunds], [[type === "individual" ? "corporate" : type], 0], type);
    assert.match(JSON.stringify(run.res.body), /صاحب الشأن/, type);
  }
  // the presentation may also lower: the server's word wins over the type
  assert.deepEqual((await ask("corporate", ["اكتب طلبك."], "practical")).roles, ["individual"]);
  // the live workflows write for a professional on each of these words (n8n/ai/workflows.mjs)
  const list = /const practical = !\[([^\]]+)\]/.exec(readFileSync(new URL("../../../n8n/ai/workflows.mjs", import.meta.url), "utf8"))![1];
  for (const type of [...NON_LAWYERS, "lawyer", "firm"]) assert.ok(list.includes(`'${workflowRoleFor(type, "full")}'`), type);
});

test("OWN16-23: every route that shows or starts a run asks for the mark", () => {
  const route = (p: string) => read(`app/api/v1/${p}/route.ts`);
  for (const p of ["ai/runs", "ext/ai/runs"]) {
    assert.match(route(p), /const presentation = await presentationForViewer\(userType, (?:user\.id|caller\.userId), entityFullAnswersOf\);/, p);
    assert.match(route(p), /^ {6}presentation,\r?$/m, `${p}: the run is started with it`);
  }
  assert.match(route("ai/runs"), /presentRunFor\(reply\.body, requestedTool\(body\), presentation\)/);
  for (const p of ["ai/runs", "ai/runs/[id]", "ai/history", "ai/source-preview", "ext/ai/runs/[id]"]) {
    assert.match(route(p), /await readViewerPresentation\(\w+, [\w.]+, entityFullAnswersOf\);/, p);
  }
  for (const p of ["ai/runs/progress", "ai/runs/[id]/events"]) assert.match(route(p), /progressBodyFor\([^)]*reply\.body, entityFullAnswersOf\)/, p);
  // one reader, with the server's key, for the id the route verified; only a clear yes counts
  const reader = read("lib/ai/entityFullAnswersServer.ts");
  assert.match(reader, /^import "server-only";$/m);
  assert.match(reader, /rpc\("entity_full_answers_of", \{ p_user: userId \}\)/);
  // nothing in runCore decides from the type alone any more
  assert.equal((read("lib/ai/runCore.ts").match(/answerPresentationFor\(/g) ?? []).length, 1);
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
