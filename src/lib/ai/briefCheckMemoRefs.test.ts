/**
 * Release 29, C2 (QA13-15): the model lists nothing, and the memo review still lists every article the
 * lawyer wrote, from the memo itself, each with its state. (Release 22 read the named ones.)
 */
import test from "node:test";
import assert from "node:assert/strict";
import { callbackWith } from "./runCore.ts";
import { verifyEvent } from "./progressEvents.ts";
import { fakeRun, RUN } from "./citationGate.test-helper.ts";

interface Check { cited: string; law: string; article: number; status: string; missing?: string }
async function review(memo: string, opts: Parameters<typeof fakeRun>[2] = {}, output: Record<string, unknown> = {}) {
  const run = fakeRun("brief-check", memo ? { memo_text: memo } : {}, opts);
  const r = await callbackWith(run.admin, { run_id: RUN, status: "succeeded", output: { summary: "مراجعة", findings: [], cited: [], ...output }, citations: [] });
  assert.equal(r.body.final, "succeeded", JSON.stringify(run.failed));
  return (run.saved[0].output as { citation_check: Check[]; summary: string });
}
const brief = (o: { citation_check: Check[] }) => o.citation_check.map((c) => [c.law, c.article, c.status]);

test("found, not found and repealed articles are listed from the memo's own text", async () => {
  const memo = "نطالب بالتعويض وفق المادة 77 من نظام العمل السعودي.\nوتخالف اللائحة المادة 39 من نظام العمل.\nونستند إلى المادة 999 من نظام الإثبات يثبت الحق بها.";
  assert.deepEqual(brief(await review(memo)), [["نظام العمل", 77, "ok"], ["نظام العمل", 39, "repealed"], ["نظام الإثبات", 999, "not_found"]]);
});

test("an article written without its law is listed, as one the platform could not check", async () => {
  const out = await review("أبرم الطرفان العقد، والمادة ٧٧ تعطي الحق في التعويض.\nثم إن المادتين 74 و80 لا تنطبقان.");
  assert.deepEqual(brief(out), [["", 77, "unchecked"], ["", 74, "unchecked"], ["", 80, "unchecked"]]);
  assert.ok(out.citation_check.every((c) => c.missing === "law_name"));
  assert.equal(out.citation_check[0].cited, "المادة 77");
  assert.equal(verifyEvent(out as never), null, "nothing was checked in the library, so nothing says it was");
});

test("the second mention of an article already named with its law adds no row", async () => {
  const out = await review("وفق المادة 77 من نظام العمل.\nوالمادة 77 تعطي الحق في التعويض.\nولنا في المادة 77 من نظام العمل في النص سند.");
  assert.deepEqual(brief(out), [["نظام العمل", 77, "ok"]]);
});

test("a law whose name goes on past «من» is found under its whole name", async () => {
  const laws = [{ slug: "abuse", title: "نظام الحماية من الإيذاء" }];
  const articles = [{ law_slug: "abuse", number: 13 }];
  assert.deepEqual((await review("تعاقب المادة 13 من نظام الحماية من الإيذاء كل من يرتكبه.", { laws, articles })).citation_check.map((c) => c.status), ["ok"]);
});

test("the memo's talk of the contract's own clauses is not a citation", async () => {
  assert.deepEqual(brief(await review("خالف المدعى عليه المادة الخامسة من العقد.\nوالمادة 12 من هذه الاتفاقية.\nالقانون الواجب التطبيق هو الأنظمة السعودية.")), []);
});

test("an attached Word or text memo is read the same way", async () => {
  const files = { "file-1": { name: "مذكرة.txt", mime: "text/plain", body: "المادة 77 من نظام العمل تعطي الحق.\nوالمادة 12 سند آخر." } };
  assert.deepEqual(brief(await review("", { files })), [["نظام العمل", 77, "ok"], ["", 12, "unchecked"]]);
});

test("the rows without a law are few: a long memo does not become a list of numbers", async () => {
  const out = await review(Array.from({ length: 25 }, (_, i) => `والمادة ${i + 100} سند.`).join("\n"));
  assert.equal(out.citation_check.length, 10);
});
