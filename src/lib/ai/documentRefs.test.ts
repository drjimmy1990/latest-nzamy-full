import assert from "node:assert/strict";
import test from "node:test";
import { documentRefs, enrichBriefCheck } from "./citationCheck.ts";
import { callbackWith } from "./runCore.ts";
import { fakeDb } from "../payments/fakeDb.test-helper.ts";

const memo = "استناداً إلى المادة (٧٧) من نظام العمل، نطلب التعويض.\nالمواد ٣ و٤ من نظام الإثبات.";
test("read the original memo in order and keep separate laws apart", () => {
  const refs = documentRefs([memo, memo, "المادة ٢٠ من هذا العقد.\nنظام العمل."]);
  assert.deepEqual(refs.map(r => [r.law, r.article]), [["نظام العمل", 77], ["نظام الإثبات", 3], ["نظام الإثبات", 4]]);
});
const library = { schema: () => ({
  from: () => ({ select: () => ({ ilike: () => ({ limit: async () => ({ data: [], error: null }) }) }) }),
}) };
test("a missing citation in a submitted brief is a finding, not a rejected review", async () => {
  const out = await enrichBriefCheck(library as never, { cited: [{ law: "نظام العمل", article: 77 }] }, [memo]);
  assert.deepEqual((out.citation_check as {status:string}[]).map(c => c.status), ["not_found", "not_found", "not_found"]);
});
test("callback uses the stored memo even with an empty model list", async () => {
  const id = "11111111-2222-4333-8444-555555555555";
  const saved: Record<string, unknown>[] = [];
  const { client } = fakeDb(q => {
    if (q.table === "ai_runs" && q.op === "select") return { data: { id, user_id: "u", tool: "brief-check", class: "job", status: "running", input: { memo_text: memo } } };
    if (q.table === "ai_runs" && q.op === "update") {
      saved.push(q.payload as Record<string, unknown>);
      return { data: [{ id }] };
    }
    return {};
  });
  const r = await callbackWith(Object.assign(client, library) as never, { run_id: id, status: "succeeded", output: { summary: "مراجعة", findings: [], cited: [] }, citations: [] });
  assert.equal(r.body.final, "succeeded");
  assert.equal((saved[0].output as {citation_check:unknown[]}).citation_check.length, 3);
  assert.doesNotMatch(JSON.stringify(saved), /نطلب التعويض/);
});

test("memo scan accepts diacritics and lawyer shorthand alongside a named law", () => {
  for (const text of ["المَادَّةُ ٨١ مِنْ نِظَامِ العَمَلِ", "نظام العمل، م ٨١", "م/81 من نظام العمل"]) {
    assert.deepEqual(documentRefs([text]).map(r => [r.law, r.article]), [["نظام العمل", 81]], text);
  }
});
