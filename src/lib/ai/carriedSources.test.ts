import { test } from "node:test";
import assert from "node:assert/strict";
import { keptTexts, readCarried, withCarried } from "./carriedSources.ts";
import { consultedSources, mapCitations } from "./runCore.ts";
import type { Retrieved } from "./retrieval.ts";

const RUN = "00000000-0000-4000-8000-000000000003";
const found: Retrieved = {
  sources: [
    { sid: "S1", kind: "article", title: "نظام العمل — المادة ٧٧ (مادة ملغاة)", text: "نص ٧٧" },
    { sid: "S2", kind: "principle", title: "مبدأ رقم ٥", text: "نص المبدأ" },
    { sid: "S3", kind: "article", title: "نظام العمل — المادة ٨٤", text: "نص ٨٤" },
  ],
  map: {
    S1: { kind: "article", id: "labor__art-77", title: "نظام العمل — المادة ٧٧", url: "/laws/labor#77", status: "repealed" },
    S2: { kind: "principle", id: "p5", title: "مبدأ رقم ٥", url: "/precedents/x#p5" },
    S3: { kind: "article", id: "labor__art-84", title: "نظام العمل — المادة ٨٤", url: "/laws/labor#84" },
  },
};
function admin(row: unknown, error: unknown = null) {
  const asked: Array<[string, unknown]> = [];
  const q = { select: () => q, eq: (k: string, v: unknown) => (asked.push([k, v]), q), maybeSingle: async () => ({ data: row, error }) };
  return { asked, client: { from: () => q } as never };
}
const plan = (more: object) => ({ runId: RUN, sids: null, drop: [], added: [], search: false, ...more });

test("the texts a run was sent come back as they were, for that user only", async () => {
  const db = admin({ source_ids: keptTexts(found) });
  const got = await readCarried(db.client, "user-1", plan({ drop: ["S2"] }));
  assert.deepEqual(got!.sources, [found.sources[0], found.sources[2]], "the number of the removed one stays empty");
  assert.deepEqual(got!.map, { S1: found.map.S1, S3: found.map.S3 });
  assert.deepEqual(db.asked, [["id", RUN], ["user_id", "user-1"]]);
});

test("the texts under the approved defences lead the next search, in his order, and are not found twice", async () => {
  const got = await readCarried(admin({ source_ids: keptTexts(found) }).client, "u", plan({ sids: ["S3", "S1"], search: true }));
  assert.deepEqual(got!.sources.map((s) => [s.sid, s.text]), [["S1", "نص ٨٤"], ["S2", "نص ٧٧"]]);
  const all = withCarried(got!, found);
  assert.deepEqual(all.sources.map((s) => [s.sid, s.text]), [["S1", "نص ٨٤"], ["S2", "نص ٧٧"], ["S3", "نص المبدأ"]]);
  assert.equal(all.map.S3.id, "p5");
});

test("two parts of one article are two texts", () => {
  const item: Retrieved = { sources: [{ sid: "S1", kind: "article", title: "لائحة العمل — المادة ٣", text: "بند" }], map: { S1: { kind: "article", id: "labor__art-77", title: "لائحة العمل — المادة ٣", url: "/laws/labor#77" } } };
  assert.equal(withCarried(found, item).sources.length, 4);
});

test("a text he added is sent with the stored ones", async () => {
  const own = { sid: "S101", kind: "own" as const, id: "own-101", title: "تعميم", url: "", text: "نص التعميم" };
  const got = await readCarried(admin({ source_ids: keptTexts(found) }).client, "u", plan({ added: [own] }));
  assert.deepEqual(got!.sources.at(-1), { sid: "S101", kind: "own", title: "تعميم", text: "نص التعميم" });
  assert.deepEqual(got!.map.S101, { kind: "own", id: "own-101", title: "تعميم", url: "" });
});

test("texts that cannot be read are said to be, never sent as none", async () => {
  assert.equal(await readCarried(admin(null).client, "u", plan({})), null);
  assert.equal(await readCarried(admin(null, { code: "x" }).client, "u", plan({})), null);
  assert.equal(await readCarried(admin({ source_ids: found.map }).client, "u", plan({})), null, "a run whose texts were not kept");
  assert.equal(await readCarried(admin({ source_ids: keptTexts(found) }).client, "u", plan({ sids: ["S9"] })), null);
});

test("the kept text stays on the server: a citation is its title and link", () => {
  const kept = keptTexts(found);
  assert.deepEqual(mapCitations(["S1"], kept), [{ sid: "S1", ...found.map.S1 }]);
  assert.deepEqual(consultedSources(kept, []), [{ sid: "S2", ...found.map.S2 }]);
});
