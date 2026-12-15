import test from "node:test";
import assert from "node:assert/strict";
import { libraryScopeLimits } from "./tools.ts";
import { libraryIntent, orderLibrarySources } from "./libraryIntent.ts";
import { retrieveLibrary } from "./retrieval.ts";
import { searchLegalGraphWith } from "./graphService.ts";

test("statutory language, explicit case requests, and chips", () => {
  for (const message of ["ما حكم الفصل؟", "ما أحكام نظام العمل؟", "هات أحكام نظام الإثبات", "نص المادة ٨٠ وما يدعمها من أحكام"]) {
    assert.equal(libraryScopeLimits({ message }), null, message);
  }
  for (const message of ["أحكام قضائية عن الفصل", "سوابق قضائية في الإيجار", "أحكام المحاكم", "هات المبادئ القضائية",
    "عايز الأحكام القضائية اللي تخص الفصل", "حكم المحكمة العليا", "سوابق"]) {
    assert.deepEqual(libraryScopeLimits({ message }), { laws: 0, principles: 6 });
    assert.deepEqual(libraryScopeLimits({ message, scope: "laws" }), { laws: 8, principles: 0 });
  }
  assert.equal(libraryScopeLimits({ message: "تعاميم وزارة العدل" })?.decrees, 6);
  assert.equal(libraryIntent("الفقه الشرعي والوضعي").bookType, null);
  assert.deepEqual(libraryScopeLimits({ message: "التعاميم والفقه الشرعي والوضعي" }),
    { laws: 0, principles: 0, decrees: 3, feqh: 3 });
  assert.equal(libraryIntent("رأي الفقه الشرعي").bookType, "sharia");
  assert.equal(libraryIntent("رأي الفقه الوضعي").bookType, "wadi");
});

for (const message of [
  "ما الأحكام التي تنظم إجازة الوضع؟",
  "ما هي الأحكام التي تخص فسخ عقد الإيجار؟",
  "ما الأحكام في نظام العمل بشأن الفصل؟",
  "ما المبادئ التي يقوم عليها نظام الحكم؟",
  "عايز الأحكام اللي تخص الفصل",
]) test("ambiguous wording keeps both source types, legislation first: " + message, () => {
  assert.equal(libraryScopeLimits({ message }), null);
  assert.equal(libraryScopeLimits({ message, scope: "all" }), null);
  assert.deepEqual(orderLibrarySources([{ kind: "principle" }, { kind: "article" }], message)
    .map(s => s.kind), ["article", "principle"]);
  assert.deepEqual(libraryScopeLimits({ message, scope: "principles" }), { laws: 0, principles: 6 });
});

test("reranking preserves the requested type and citation identity", async () => {
  for (const [question, first] of [["الفصل التعسفي", "a"], ["أحكام قضائية عن الفصل", "p"]]) {
    const data = await searchLegalGraphWith({} as never, { question, limits: { laws: 2, principles: 2 } }, {
      enabled: false,
      retrieve: async () => ({
        sources: [{ sid: "S1", kind: "article", title: "نظام", text: "نص" }, { sid: "S2", kind: "principle", title: "حكم", text: "حكم" }],
        map: { S1: { kind: "article", id: "a", title: "نظام", url: "/laws/a" }, S2: { kind: "principle", id: "p", title: "حكم", url: "/precedents/p" } },
      }),
      rerank: async () => [1, 0],
    });
    assert.equal(data.map.S1.id, first);
    assert.equal(data.sources[0].kind, data.map.S1.kind);
  }
});

test("typed keyword fallback keeps only the requested books and circulars, even from an open law", async () => {
  const books = ["sharia", "wadi"].map(type => ({
    id: type, matn: "نص", feqh_sections: { feqh_chapters: { feqh_books: { id: "b", title: "كتاب", type } } },
  }));
  const orders = [{ id: "m", type: "مرسوم", title: "مرسوم" }, { id: "t", type: "تعميم", title: "تعميم" }];
  const admin = { schema: () => ({ rpc: (fn: string) => ({ abortSignal: async () => ({
    data: { ranked: true, rows: fn === "search_feqh_relevance" ? books : orders }, error: null,
  }) }) }) };
  for (const [question, id] of [["الفقه الشرعي", "sharia"], ["الفقه الوضعي", "wadi"], ["التعاميم", "t"]]) {
    const out = await retrieveLibrary(admin as never, ["الإيجار"], libraryScopeLimits({ message: question })!, { question, articleId: "open" });
    assert.equal(out.sources.length, 1);
    assert.equal(out.map.S1.id, id);
  }
});

test("a graph response with only a book or decree is usable without cases or statutes", async () => {
  for (const [section, kind] of [["feqh", "feqh"], ["decrees", "decree"]]) {
    const admin = {
      rpc: () => ({ abortSignal: async () => ({
        data: { ready: true, [section]: [{ id: "one", kind, title: "عنوان", text: "نص", url: "/book/b#one" }] },
        error: null,
      }) }),
    };
    const out = await retrieveLibrary(admin as never, ["الإيجار"], { laws: 0, principles: 0, [section]: 2 },
      { question: "الإيجار" }, 6000, { useGraph: true });
    assert.equal(out.sources.length, 1);
    assert.equal(out.map.S1.kind, kind);
  }
});
