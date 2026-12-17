/**
 * retrieval.test.ts — the library texts a wave-2 tool answers from: the
 * model's searches cleaned, the hits interleaved by rank, the S-ids and the
 * source map, and the relevance functions' unranked windows dropped.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/retrieval.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { buildSources, cleanQueries, GRAPH_BUDGET_MS, GRAPH_SEEDS_MAX, graphSeedKeys, interleave, retrieveLibrary, SEED_LOOKUP_MS, SOURCE_TEXT_MAX, withinMs, type RetrieveTrace } from "./retrieval.ts";

test("cleanQueries keeps 1–4 distinct short searches and strips the search operators", () => {
  assert.deepEqual(cleanQueries(["مكافأة نهاية الخدمة", "  استقالة   العامل ", "مكافأة نهاية الخدمة"]), [
    "مكافأة نهاية الخدمة",
    "استقالة العامل",
  ]);
  assert.deepEqual(cleanQueries(['"فسخ" / عقد (الإيجار)']), ["فسخ عقد الإيجار"]);
  assert.equal(cleanQueries(["أ", "ب".repeat(81), 7, null, "", "x y", "a b", "c d", "e f", "g h"]).length, 4);
  assert.deepEqual(cleanQueries("not an array"), []);
});

test("an unrelated graph result cannot hide the statute behind a colloquial hours question", async () => {
  const admin = {
    rpc() {
      return { abortSignal: async () => ({ error: null, data: {
        ready: true, articles: [{ id: "other", kind: "article", title: "دليل", text: "نماذج", law_slug: "guide", url: "/laws/guide#other" }],
      } }) };
    },
    schema() {
      return {
        from(table: string) {
          return {
            select() { return this; }, order() { return this; }, abortSignal() { return this; },
            textSearch() { return this; }, eq() { return this; },
            async in() { return { data: [{ slug: "labor-law", title: "نظام العمل", status: "active" }], error: null }; },
            async range() {
              assert.equal(table, "articles");
              return { data: [
                { id: "wrong", law_slug: "labor-law", number: 3, text: "مواعيد", status: "active" },
                { id: "hours", law_slug: "labor-law", number: 98, text: "تشغيل العامل ثماني ساعات في اليوم", status: "active" },
              ], error: null };
            },
          };
        },
      };
    },
  };
  const out = await retrieveLibrary(admin as never, [], { laws: 2, principles: 0 },
    { question: "المفروض اشتغل كام ساعة في اليوم؟" }, 6000, { useGraph: true });
  assert.deepEqual(Object.values(out.map).map((s) => s.id), ["hours", "other"]);
});

test("wide law search ranks late matches and stops after four stable pages", async () => {
  for (const [count, firstMatch] of [[225, 201], [460, 301]]) {
    const rows = Array.from({ length: count }, (_, i) => ({
      id: `a${i + 1}`, law_slug: "labor-law", number: i + 1, status: "active",
      text: i + 1 >= firstMatch ? "مدة الإجازة السنوية للعامل" : "الإجازة",
    }));
    const ranges: number[][] = [];
    const orders: string[] = [];
    const admin = {
      schema() {
        return {
          from(table: string) {
            if (table === "laws") return {
              select() { return this; },
              async in() { return { data: [{ slug: "labor-law", title: "نظام العمل", status: "active" }], error: null }; },
            };
            return {
              select() { return this; },
              eq() { return this; },
              textSearch() { return this; },
              order(key: string) { orders.push(key); return this; },
              abortSignal() { return this; },
              async range(start: number, end: number) {
                ranges.push([start, end]);
                return { data: rows.slice(start, end + 1), error: null };
              },
            };
          },
          rpc() { throw new Error("unexpected library fallback"); },
        };
      },
    };
    const out = await retrieveLibrary(admin as never, [], { laws: 3, principles: 0 }, {
      lawSlug: "labor-law", question: "ما مدة الإجازة السنوية للعامل؟",
    });
    const pages = count === 225 ? 3 : 4;
    assert.deepEqual(ranges, Array.from({ length: pages }, (_, i) => [i * 100, i * 100 + 99]));
    assert.deepEqual(orders, ranges.flatMap(() => ["number", "id"]));
    assert.equal(out.map.S1.id, `a${firstMatch}`);
  }
});

test("interleave takes every search's first hit before any second hit, without repeats", () => {
  const a = [{ id: "a1" }, { id: "a2" }, { id: "a3" }];
  const b = [{ id: "b1" }, { id: "a1" }, { id: "b2" }];
  assert.deepEqual(interleave([a, b], 4).map((r) => r.id), ["a1", "b1", "a2", "a3"]);
  assert.deepEqual(interleave([], 5), []);
});

test("buildSources numbers articles then principles, titles them, links them and marks a repealed text", () => {
  const long = "ن".repeat(SOURCE_TEXT_MAX + 50);
  const out = buildSources(
    [
      { id: "labor-law__art-80", law_slug: "labor-law", number: 80, number_text: "الثمانون", text: "لا يجوز لصاحب العمل فسخ العقد…", status: "active" },
      { id: "old__art-1", law_slug: "old law", number: 1, number_text: null, text: "", original_text: long, status: "repealed" },
      { id: "empty__art-2", law_slug: "labor-law", number: 2, text: "  " },
    ],
    [{ id: "LAW-98-1253__pr-35", principle_number: 35, issuing_body: "الهيئة العليا لتسوية الخلافات العمالية", text: "مبدأ", year_hijri: 1415, judicial_collections: { id: "LAW-98-1253" } }],
    new Map([["labor-law", "نظام العمل"], ["old law", "نظام ملغى"]]),
  );
  assert.deepEqual(out.sources.map((s) => s.sid), ["S1", "S2", "S3"], "the empty article is skipped");
  assert.equal(out.sources[0].title, "نظام العمل — الثمانون");
  assert.match(out.sources[1].title, /\(مادة ملغاة\)$/, "the model is told the text is repealed");
  assert.doesNotMatch(out.map.S2.title, /ملغاة/, "the chip shows the plain title");
  assert.equal(out.sources[1].text.length, SOURCE_TEXT_MAX + 1, "clipped, with an ellipsis");
  assert.equal(out.map.S1.url, "/laws/labor-law#labor-law__art-80");
  assert.equal(out.map.S2.url, "/laws/old%20law#old__art-1");
  assert.equal(out.map.S1.status, "active", "the citation pill comes from the library row");
  assert.equal(out.map.S2.status, "repealed");
  assert.deepEqual(out.map.S3, {
    kind: "principle",
    id: "LAW-98-1253__pr-35",
    title: "مبدأ رقم 35 — الهيئة العليا لتسوية الخلافات العمالية — 1415هـ",
    url: "/precedents/LAW-98-1253#LAW-98-1253__pr-35",
  });
});

test("owner v9 OWN15-07 ب: «اشرح لي» on a regulation block — its own text is first in S1, read under that article only", async () => {
  const reads: Array<[string, string]>[] = [];
  const base = fakeAdmin({
    pinned: { id: "x__art-9", law_slug: "x", number: 9, text: "نص المادة النظامية" },
    search_law_articles_relevance: { ranked: true, rows: [] },
    search_principles_relevance: { ranked: true, rows: [] },
  });
  const admin = {
    schema(name: string) {
      const lib = base.admin.schema(name);
      return {
        ...lib,
        from(table: string) {
          if (table !== "article_regulations") return lib.from(table);
          const eqs: Array<[string, string]> = [];
          const q = {
            select: () => q,
            eq: (c: string, v: string) => (eqs.push([c, v]), q),
            abortSignal: () => q,
            maybeSingle: () => {
              reads.push(eqs);
              const mine = eqs.some(([c, v]) => c === "id" && v === "r-1") && eqs.some(([c, v]) => c === "article_id" && v === "x__art-9");
              return Promise.resolve({ data: mine ? { ref: "اللائحة التنفيذية لنظام العمل", reg_num: "4", text: "**نص** البند الفرعي", status: "active" } : null, error: null });
            },
          };
          return q;
        },
      };
    },
  };
  const limits = { laws: 6, principles: 3 };
  const out = await retrieveLibrary(admin as never, [], limits, { articleId: "x__art-9", regulationId: "r-1" });
  assert.equal(out.sources.length, 1);
  assert.equal(out.sources[0].pinned, true);
  assert.match(out.sources[0].text, /رقم 4 من «اللائحة التنفيذية لنظام العمل»/);
  assert.ok(out.sources[0].text.indexOf("البند الفرعي") < out.sources[0].text.indexOf("نص المادة النظامية"), "the block first: a source is cut at SOURCE_TEXT_MAX");
  assert.deepEqual(reads[0].map(([c]) => c).sort(), ["article_id", "id"]);
  // An id under another article gives the article alone; no article, no read (a locked article drops the pin).
  const other = await retrieveLibrary(admin as never, [], limits, { articleId: "x__art-9", regulationId: "r-2" });
  assert.equal(other.sources[0].text, "نص المادة النظامية");
  const before = reads.length;
  await retrieveLibrary(admin as never, ["شرح"], limits, { regulationId: "r-1" });
  assert.equal(reads.length, before);
});

/** The service client's library schema: the two relevance functions and the laws table. */
function fakeAdmin(pages: Record<string, unknown>) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const admin = {
    schema(name: string) {
      assert.equal(name, "library");
      return {
        rpc(fn: string, args: Record<string, unknown>) {
          calls.push({ fn, args });
          const res = pages[fn] instanceof Error ? { data: null, error: { code: "57014", message: "canceled" } } : { data: pages[fn], error: null };
          return { abortSignal: () => Promise.resolve(res) };
        },
        from(table: string) {
          if (table === "articles") {
            // The open article, read by id (L5 «اشرح لي»).
            return {
              select: () => ({
                eq: (_c: string, id: string) => ({
                  abortSignal: () => ({
                    maybeSingle: () => Promise.resolve({ data: pages.pinned && (pages.pinned as { id: string }).id === id ? pages.pinned : null, error: null }),
                  }),
                }),
              }),
            };
          }
          assert.equal(table, "laws");
          return { select: () => ({ in: (_c: string, slugs: string[]) => Promise.resolve({ data: slugs.map((s) => ({ slug: s, title: `نظام ${s}` })), error: null }) }) };
        },
      };
    },
  };
  return { admin, calls };
}

test("retrieveLibrary runs every search on both sections and drops an unranked window", async () => {
  const { admin, calls } = fakeAdmin({
    search_law_articles_relevance: { ranked: true, count: 2, rows: [{ id: "x__art-1", law_slug: "x", number: 1, text: "نص" }] },
    // Over 5,000 matches: ordered by id, so not answers.
    search_principles_relevance: { ranked: false, count: 9000, rows: [{ id: "p1", text: "مبدأ" }] },
  });
  const out = await retrieveLibrary(admin as never, ["مكافأة نهاية الخدمة", "استقالة"], { laws: 8, principles: 4 });
  assert.equal(calls.length, 4, "two searches × two sections");
  assert.ok(calls.every((c) => typeof c.args.p_tsquery === "string" && c.args.p_offset === 0));
  assert.deepEqual(out.sources.map((s) => s.kind), ["article"]);
  assert.equal(out.sources[0].title, "نظام x — المادة 1");
});

test("an open article is S1 and marked, the searches fill the rest without repeating it", async () => {
  const { admin } = fakeAdmin({
    pinned: { id: "x__art-9", law_slug: "x", number: 9, text: "المادة المفتوحة" },
    search_law_articles_relevance: { ranked: true, rows: [{ id: "x__art-9", law_slug: "x", number: 9, text: "المادة المفتوحة" }, { id: "y__art-1", law_slug: "y", number: 1, text: "أخرى" }] },
    search_principles_relevance: { ranked: true, rows: [] },
  });
  const out = await retrieveLibrary(admin as never, ["شرح"], { laws: 6, principles: 3 }, { articleId: "x__art-9" });
  assert.deepEqual(out.sources.map((s) => [s.sid, s.pinned ?? false]), [["S1", true], ["S2", false]]);
  assert.equal(out.map.S1.id, "x__art-9");

  // With no searches at all, the open article alone is still something to answer from.
  const alone = await retrieveLibrary(admin as never, [], { laws: 6, principles: 3 }, { articleId: "x__art-9" });
  assert.equal(alone.sources.length, 1);
  // An id that does not exist pins nothing.
  const missing = await retrieveLibrary(admin as never, [], { laws: 6, principles: 3 }, { articleId: "nope" });
  assert.equal(missing.sources.length, 0);
});

test("a failed search costs only its own hits; nothing found is an empty result", async () => {
  const { admin } = fakeAdmin({ search_law_articles_relevance: new Error("timeout"), search_principles_relevance: { ranked: true, rows: [] } });
  const out = await retrieveLibrary(admin as never, ["غياب العامل"], { laws: 8, principles: 4 });
  assert.deepEqual(out, { sources: [], map: {} });
});

/**
 * The service client with every chain retrieval builds (owner's live test,
 * 29 Oct): laws by name (ilike), articles by law and number, articles inside
 * one law (textSearch), the open article, the relevance functions and titles.
 */
type Op = [string, ...unknown[]];
function chainAdmin(lib: {
  laws: Array<{ slug: string; title: string; status?: string }>;
  articles: Array<Record<string, unknown> & { id: string; law_slug: string; number: number; words?: string }>;
  ranked?: Array<Record<string, unknown>>;
}) {
  const log: Array<{ table: string; ops: Op[] }> = [];
  const likeToRegex = (p: string) =>
    new RegExp(`^${p.replace(/\\([\\%_])/g, "\u0001$1").replace(/[.*+?^${}()|[\]]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".").replace(/\u0001(.)/g, (_m, c) => `\\${c}`)}$`, "s");
  const resolve = (table: string, ops: Op[]) => {
    let rows: Array<Record<string, unknown>> = table === "laws" ? lib.laws : lib.articles;
    for (const [op, col, val] of ops) {
      if (op === "eq") rows = rows.filter((r) => r[col as string] === val);
      if (op === "in") rows = rows.filter((r) => (val as unknown[]).includes(r[col as string]));
      if (op === "ilike") rows = rows.filter((r) => likeToRegex(val as string).test(String(r[col as string])));
      // A search inside one law: every word of the tsquery in the article's words.
      if (op === "textSearch") {
        const groups = String(val).split("&").map((g) => [...g.matchAll(/'([^']+)'/g)].map((m) => m[1]));
        rows = rows.filter((r) => groups.every((alts) => alts.some((w) => String(r.words ?? "").split(" ").includes(w))));
      }
    }
    return { data: rows, error: null };
  };
  const chain = (table: string) => {
    const ops: Op[] = [];
    log.push({ table, ops });
    const c: Record<string, unknown> = {};
    for (const m of ["select", "eq", "ilike", "textSearch", "order", "abortSignal"]) {
      c[m] = (...a: unknown[]) => (ops.push([m, ...a]), c);
    }
    c.limit = (n: number) => {
      const r = resolve(table, ops);
      return Promise.resolve({ ...r, data: r.data.slice(0, n) });
    };
    c.in = (...a: unknown[]) => (ops.push(["in", ...a]), Promise.resolve(resolve(table, ops)));
    c.maybeSingle = () => Promise.resolve({ data: resolve(table, ops).data[0] ?? null, error: null });
    return c;
  };
  const admin = {
    schema: () => ({
      from: chain,
      rpc: (fn: string) => ({
        abortSignal: () =>
          Promise.resolve({ data: { ranked: true, rows: fn === "search_law_articles_relevance" ? (lib.ranked ?? []) : [] }, error: null }),
      }),
    }),
  };
  return { admin, log };
}

const LIB = {
  laws: [
    { slug: "labor-law", title: "نظام العمل", status: "active" },
    { slug: "labor-rules", title: "اللائحة التنفيذية لنظام العمل", status: "active" },
    { slug: "social-security-law", title: "نظام الضمان الاجتماعي", status: "active" },
    { slug: "civil-transactions-law", title: "نظام المعاملات المدنية", status: "active" },
  ],
  articles: [
    { id: "labor-law__art-1", law_slug: "labor-law", number: 1, status: "active", text: "يسمى هذا النظام نظام العمل" },
    { id: "labor-rules__art-1", law_slug: "labor-rules", number: 1, status: "active", text: "أولى اللائحة" },
    { id: "social-security-law__art-1-old", law_slug: "social-security-law", number: 1, status: "repealed", text: "القديمة" },
    { id: "social-security-law__art-1", law_slug: "social-security-law", number: 1, status: "active", text: "يقصد بالمستفيد", words: "المستفيد الاسرة" },
    { id: "civil-transactions-law__art-307", law_slug: "civil-transactions-law", number: 307, status: "active", text: "البيع عقد يلتزم", words: "عقد البيع" },
  ],
  // What the whole library ranks first for the same words: another law.
  ranked: [{ id: "labor-law__art-50", law_slug: "labor-law", number: 50, text: "عقد العمل" }],
};

test("«ما هي المادة الأولى من نظام العمل» reads that article first, from that law, not its executive regulation", async () => {
  const { admin } = chainAdmin(LIB);
  const out = await retrieveLibrary(admin as never, ["نظام العمل"], { laws: 6, principles: 3 }, { question: "ما هي المادة الأولى من نظام العمل؟" });
  assert.equal(out.map.S1.id, "labor-law__art-1");
  assert.ok(!Object.values(out.map).some((s) => s.id === "labor-rules__art-1"));
});

test("an article named by number reads the version in force, and stands even with no searches", async () => {
  const { admin } = chainAdmin(LIB);
  const out = await retrieveLibrary(admin as never, [], { laws: 6, principles: 3 }, { question: "اشرح المادة 1 من نظام الضمان الاجتماعي" });
  assert.deepEqual(Object.values(out.map).map((s) => s.id), ["social-security-law__art-1"]);
});

test("on a law page the page's law is searched first, and «المادة الأولى» alone means its article", async () => {
  const { admin, log } = chainAdmin(LIB);
  const out = await retrieveLibrary(admin as never, ["المستفيد"], { laws: 6, principles: 3 }, { lawSlug: "social-security-law", question: "من هو المستفيد؟" });
  assert.equal(out.map.S1.id, "social-security-law__art-1", "the page's own hit before the library's");
  assert.ok(log.some((l) => l.ops.some(([op, col, val]) => op === "eq" && col === "law_slug" && val === "social-security-law")));
  assert.ok(!log.some((l) => l.table === "laws" && l.ops.some(([op]) => op === "ilike")), "the page names the law; no lookup by name");

  const first = await retrieveLibrary(admin as never, [], { laws: 6, principles: 3 }, { lawSlug: "labor-law", question: "ما هي المادة الأولى؟" });
  assert.deepEqual(Object.values(first.map).map((s) => s.id), ["labor-law__art-1"]);
});

test("a law named in the question scopes the search; the library's hits follow", async () => {
  const { admin } = chainAdmin(LIB);
  const out = await retrieveLibrary(admin as never, ["عقد البيع"], { laws: 6, principles: 3 }, { question: "تعريف عقد البيع في نظام المعاملات المدنية" });
  assert.deepEqual(Object.values(out.map).map((s) => s.id), ["civil-transactions-law__art-307", "labor-law__art-50"]);
});

test("a law the library does not have pins nothing, and the plain search still answers", async () => {
  const { admin } = chainAdmin(LIB);
  const out = await retrieveLibrary(admin as never, ["عقد"], { laws: 6, principles: 3 }, { question: "المادة 3 من نظام الطيران المدني" });
  assert.deepEqual(Object.values(out.map).map((s) => s.id), ["labor-law__art-50"]);
});

test("the tsquery every retrieval search sends stays non-empty and bounded under the S1 search grammar", async () => {
  for (const q of ["قرار", "لا يكون", "عدم نفاذ + قرار"]) {
    for (const queries of [[q], cleanQueries([q])]) {
      const { admin, calls } = fakeAdmin({
        search_law_articles_relevance: { ranked: true, rows: [] },
        search_principles_relevance: { ranked: true, rows: [] },
      });
      await retrieveLibrary(admin as never, queries, { laws: 6, principles: 3 });
      assert.equal(calls.length, 2, `${q}: one search × two sections`);
      for (const c of calls) {
        const tsquery = c.args.p_tsquery as string;
        assert.ok(typeof tsquery === "string" && tsquery.length > 0, `${q}: empty tsquery`);
        assert.ok(tsquery.length <= 4000, `${q}: ${tsquery.length} characters`);
      }
      if (q === "لا يكون") assert.ok((calls[0].args.p_tsquery as string).includes("'لايكون'"));
      if (q === "قرار") assert.ok((calls[0].args.p_tsquery as string).includes("'القرار'"));
    }
  }
});

test("cleanQueries drops the framing the answering text never says («تعريف عقد البيع» → «عقد البيع»)", () => {
  assert.deepEqual(cleanQueries(["تعريف عقد البيع", "ما هو التعريف", "المادة الأولى نظام العمل"]), ["عقد البيع", "نظام العمل"]);
});


// ── Legal GraphRAG Hybrid + 1-Hop + 4-Corpus Tests ───────────────────────────

test("GraphRAG: retrieveLibrary uses the graph across all 4 corpora, preserves pinned S1, and annotates 1-hop legal edges", async () => {
  const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const graphAdmin = {
    rpc(fn: string, args: Record<string, unknown>) {
      rpcCalls.push({ fn, args });
      return Promise.resolve({
        data: {
          ready: true,
          model_id: "gemini-embedding-2-768",
          vector_used: true,
          articles: [
            {
              kind: "article",
              id: "labor-law__art-77",
              law_slug: "labor-law",
              status: "active",
              title: "نظام العمل — المادة 77",
              url: "/laws/labor-law#labor-law__art-77",
              text: "التعويض عن الإنهاء لسبب غير مشروع",
              score: 0.035,
              via_edge_type: null,
              via_from_title: null,
            },
            {
              kind: "article",
              id: "labor-law__art-80",
              law_slug: "labor-law",
              status: "active",
              title: "نظام العمل — المادة 80",
              url: "/laws/labor-law#labor-law__art-80",
              text: "فسخ العقد دون مكافأة استثناء من المادة 77",
              score: 0.021,
              via_edge_type: "EXEMPTS_FROM",
              via_from_title: "نظام العمل — المادة 77",
            },
          ],
          principles: [
            {
              kind: "principle",
              id: "sup__p1",
              collection_id: "sup",
              status: "active",
              title: "مجموعة المبادئ — المبدأ رقم 1",
              url: "/precedents/sup#sup__p1",
              text: "مبدأ قضائي عمالي",
              score: 0.019,
            },
          ],
          decrees: [
            {
              kind: "decree",
              id: "m-46",
              status: "active",
              title: "المرسوم الملكي م/46",
              url: "/laws/orders/m-46",
              text: "تعديل نظام العمل",
              score: 0.018,
            },
          ],
          feqh: [
            {
              kind: "feqh",
              id: "mugni__b1",
              status: "active",
              title: "المغني — الإجارة",
              url: "/book/mugni#mugni__b1",
              text: "الأجير الخاص",
              score: 0.016,
            },
          ],
        },
        error: null,
      });
    },
    schema(name: string) {
      assert.equal(name, "library");
      return {
        from(table: string) {
          if (table === "articles") {
            return {
              select: () => ({
                eq: (_c: string, id: string) => ({
                  abortSignal: () => ({
                    maybeSingle: () =>
                      Promise.resolve({
                        data: id === "labor-law__art-74"
                          ? { id: "labor-law__art-74", law_slug: "labor-law", number: 74, text: "ينتهي عقد العمل", status: "active" }
                          : null,
                        error: null,
                      }),
                  }),
                }),
              }),
            };
          }
          return {
            select: () => ({
              in: () => Promise.resolve({ data: [{ slug: "labor-law", title: "نظام العمل" }], error: null }),
            }),
          };
        },
        rpc: () => ({ abortSignal: () => Promise.resolve({ data: { ranked: true, rows: [] }, error: null }) }),
      };
    },
  };

  const out = await retrieveLibrary(
    graphAdmin as never,
    ["فصل تعسفي"],
    { laws: 6, principles: 3, decrees: 1, feqh: 1 },
    { articleId: "labor-law__art-74", question: "طردوني من الشركة بدون سبب" },
    6000,
    { useGraph: true, queryEmbedding: "[1,0,0,0]", modelId: "gemini-embedding-2-768" },
  );

  assert.equal(rpcCalls.length, 1);
  // The open article seeds the graph (20261117_10).
  assert.equal(rpcCalls[0].fn, "graph_rag_retrieve_scoped");
  assert.deepEqual(rpcCalls[0].args.p_seed_keys, ["article:labor-law__art-74"]);
  assert.equal(out.sources[0].sid, "S1");
  assert.equal(out.sources[0].pinned, true);
  assert.equal(out.map.S1.id, "labor-law__art-74");

  const kinds = out.sources.map((s) => s.kind);
  assert.deepEqual(kinds, ["article", "article", "article", "principle", "decree", "feqh"]);
  assert.match(out.sources[2].title, /استثناء نظامي مرتبط/, "1-hop EXEMPTS_FROM edge informs the LLM");
  assert.equal(out.map.S3.title, "نظام العمل — المادة 80", "citation chip keeps clean statutory title");
  assert.equal(out.map.S5.url, "/laws/orders/m-46");
  assert.equal(out.map.S6.url, "/book/mugni#mugni__b1");
});

test("GraphRAG: retrieveLibrary falls back seamlessly to FTS relevance RPCs when graph_rag_retrieve is not ready", async () => {
  const { admin: base } = fakeAdmin({
    search_law_articles_relevance: { ranked: true, rows: [{ id: "labor__art-77", law_slug: "labor", number: 77, text: "تعويض" }] },
    search_principles_relevance: { ranked: true, rows: [] },
  });
  const hybridUnreadyAdmin = {
    ...base,
    rpc: () => Promise.resolve({ data: { ready: false, articles: [], principles: [], decrees: [], feqh: [] }, error: null }),
  };

  const out = await retrieveLibrary(
    hybridUnreadyAdmin as never,
    ["فصل العامل"],
    { laws: 4, principles: 2 },
    {},
    6000,
    { useGraph: true, queryEmbedding: "[1,0,0,0]" },
  );
  assert.equal(out.sources.length, 1);
  assert.equal(out.map.S1.id, "labor__art-77");
});

// ── GraphRAG fallbacks (2026-11-14 review): the graph never makes an answer worse than the keyword search ──

function graphOverFts(graphRpc: () => unknown) {
  const { admin: base, calls } = fakeAdmin({
    search_law_articles_relevance: { ranked: true, rows: [{ id: "labor__art-77", law_slug: "labor", number: 77, text: "تعويض" }] },
    search_principles_relevance: { ranked: true, rows: [] },
  });
  let graphCalls = 0;
  const admin = {
    ...base,
    rpc: () => {
      graphCalls++;
      return graphRpc();
    },
  };
  return { admin, calls, graphCalls: () => graphCalls };
}

test("dirty graph uses live article rows only, removes deletions and supplements them with keywords", async () => {
  const { admin } = graphOverFts(() => ({
    abortSignal: async () => ({ data: { ready: true, dirty: true,
      articles: [{ id: "gone", text: "deleted" }, { id: "kept", text: "obsolete" }],
      principles: [{ kind: "principle", id: "old", text: "old" }] }, error: null }),
  }));
  const client = { ...admin, schema(name: string) {
    const db = admin.schema(name);
    return { ...db, from: (table: string) => table !== "articles" ? db.from(table) : {
      select: () => ({ in: (_column: string, ids: string[]) => ({
        abortSignal: async () => {
          assert.deepEqual(ids, ["gone", "kept"]);
          return { data: [{ id: "kept", number: 8, text: "current", law_slug: "labor", status: "amended" }], error: null };
        },
      }) }),
    } };
  } };
  const out = await retrieveLibrary(client as never, ["تعويض"], { laws: 3, principles: 1 }, {}, 6000, { useGraph: true });
  assert.deepEqual(Object.values(out.map).map((s) => s.id), ["kept", "labor__art-77"]);
  assert.equal(out.sources[0].text, "current");
  assert.equal(out.map.S1.status, "amended");
});

test("numbered principles share the graph cap and never repeat an ID", async () => {
  const { admin } = graphOverFts(() => ({
    abortSignal: async () => ({ data: { ready: true,
      principles: ["p1", "p2", "p3"].map((id) => ({ kind: "principle", id, text: id, title: id })) }, error: null }),
  }));
  const client = { ...admin, schema(name: string) {
    const db = admin.schema(name);
    return { ...db, from: (table: string) => table !== "principles" ? db.from(table) : {
      select: () => ({ eq: () => ({ abortSignal: () => ({
        limit: async () => ({ data: [{ id: "p1", principle_number: 13, text: "direct" }], error: null }),
      }) }) }),
    } };
  } };
  const out = await retrieveLibrary(client as never, ["مبدأ رقم 13"], { laws: 0, principles: 2 }, {}, 6000, { useGraph: true });
  assert.deepEqual(Object.values(out.map).map((s) => s.id), ["p1", "p2"]);
  assert.equal(out.sources[0].text, "direct");
});

test("GraphRAG: a ready graph that finds nothing falls back to the keyword search", async () => {
  const { admin, graphCalls } = graphOverFts(() => ({
    abortSignal: () => Promise.resolve({ data: { ready: true, articles: [], principles: [], decrees: [], feqh: [] }, error: null }),
  }));
  const out = await retrieveLibrary(admin as never, ["فصل العامل"], { laws: 4, principles: 2 }, {}, 6000, { useGraph: true });
  assert.equal(graphCalls(), 1);
  assert.equal(out.map.S1.id, "labor__art-77");
});

test("GraphRAG: a graph call that hangs is cut at its deadline and the keyword search still answers", async () => {
  let aborted = false;
  const { admin } = graphOverFts(() => ({
    abortSignal: (s: AbortSignal) => {
      s.addEventListener("abort", () => (aborted = true));
      return new Promise(() => {});
    },
  }));
  const started = Date.now();
  const out = await retrieveLibrary(admin as never, ["فصل العامل"], { laws: 4, principles: 2 }, {}, 6000, { useGraph: true });
  assert.ok(Date.now() - started < GRAPH_BUDGET_MS + 1500, "the graph's own deadline, not the whole budget");
  assert.equal(aborted, true, "the graph request itself is cancelled");
  assert.equal(out.map.S1.id, "labor__art-77");
});

test("GraphRAG: a graph error falls back, and no options means the graph is never called", async () => {
  const failing = graphOverFts(() => ({ abortSignal: () => Promise.resolve({ data: null, error: { code: "XX000", message: "boom" } }) }));
  const out = await retrieveLibrary(failing.admin as never, ["فصل العامل"], { laws: 4, principles: 2 }, {}, 6000, { useGraph: true });
  assert.equal(out.map.S1.id, "labor__art-77");

  const off = graphOverFts(() => {
    throw new Error("the graph must not be called");
  });
  const plain = await retrieveLibrary(off.admin as never, ["فصل العامل"], { laws: 4, principles: 2 });
  assert.equal(off.graphCalls(), 0);
  assert.equal(plain.map.S1.id, "labor__art-77");
});

test("GraphRAG: decrees and fiqh blocks stay out unless the caller asks for them", async () => {
  const { admin } = graphOverFts(() => ({
    abortSignal: () =>
      Promise.resolve({
        data: {
          ready: true,
          articles: [{ kind: "article", id: "labor__art-80", law_slug: "labor", status: "active", title: "نظام العمل — المادة 80", url: "/laws/labor#labor__art-80", text: "نص" }],
          principles: [],
          decrees: [{ kind: "decree", id: "m-46", status: "active", title: "م/46", url: "/laws/orders/m-46", text: "تعديل" }],
          feqh: [{ kind: "feqh", id: "b1", status: "active", title: "المغني", url: "/book/x#b1", text: "نص" }],
        },
        error: null,
      }),
  }));
  const out = await retrieveLibrary(admin as never, ["فصل العامل"], { laws: 4, principles: 2 }, {}, 6000, { useGraph: true });
  assert.deepEqual(out.sources.map((s) => s.kind), ["article"]);
  assert.equal(out.map.S1.id, "labor__art-80");
  assert.equal(out.map.S1.status, "active", "a graph hit keeps its library status for the pill");
});

// ── Seeds (20261117_10): the articles a question names lead the graph answer ──

function seededGraph(lib: Parameters<typeof chainAdmin>[0], answer: (fn: string, args: Record<string, unknown>) => { data: unknown; error: unknown }) {
  const { admin: base } = chainAdmin(lib);
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const admin = {
    ...base,
    rpc: (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      return { abortSignal: () => Promise.resolve(answer(fn, args)) };
    },
  };
  return { admin, calls };
}

const GRAPH_HIT = {
  ready: true,
  routing: { scope: "auto", seeds: 1 },
  articles: [
    { kind: "article", id: "labor-law__art-1", law_slug: "labor-law", status: "active", title: "نظام العمل — المادة 1", url: "/laws/labor-law#labor-law__art-1", text: "يسمى هذا النظام نظام العمل" },
    { kind: "article", id: "labor-law__art-9", law_slug: "labor-law", status: "active", title: "نظام العمل — المادة 9", url: "/laws/labor-law#labor-law__art-9", text: "استثناء", via_edge_type: "EXEMPTS_FROM" },
  ],
  principles: [],
};

test("graphSeedKeys: article node keys in order, once each, four at most", () => {
  assert.deepEqual(graphSeedKeys([null, { id: "a" }, { id: "a" }, { id: "" }, { id: "b" }, undefined]), ["article:a", "article:b"]);
  assert.equal(graphSeedKeys(["1", "2", "3", "4", "5"].map((id) => ({ id }))).length, GRAPH_SEEDS_MAX);
});

test("GraphRAG seeds: a named article is sent as a seed to graph_rag_retrieve_scoped and leads the answer", async () => {
  const { admin, calls } = seededGraph(LIB, () => ({ data: GRAPH_HIT, error: null }));
  const traces: RetrieveTrace[] = [];
  const out = await retrieveLibrary(admin as never, ["نظام العمل"], { laws: 6, principles: 3 }, { question: "ما هي المادة الأولى من نظام العمل؟" }, 6000, {
    useGraph: true,
    onTrace: (t) => traces.push(t),
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].fn, "graph_rag_retrieve_scoped");
  assert.deepEqual(calls[0].args.p_seed_keys, ["article:labor-law__art-1"]);
  assert.equal(calls[0].args.p_scope, "auto");
  assert.equal(calls[0].args.p_law_slug, "labor-law");
  assert.deepEqual(Object.values(out.map).map((s) => s.id), ["labor-law__art-1", "labor-law__art-9"], "the seed once, then its link");
  assert.equal(traces.length, 1);
  assert.equal(traces[0].path, "graph");
  assert.equal(traces[0].graphFn, "graph_rag_retrieve_scoped");
  assert.deepEqual(traces[0].seeds, ["article:labor-law__art-1"]);
  assert.equal(traces[0].graphMiss, null);
});

test("GraphRAG seeds: before 20261117_10 (PGRST202) the nine-argument function answers, without seeds", async () => {
  const { admin, calls } = seededGraph(LIB, (fn) =>
    fn === "graph_rag_retrieve_scoped" ? { data: null, error: { code: "PGRST202", message: "not found" } } : { data: GRAPH_HIT, error: null },
  );
  const traces: RetrieveTrace[] = [];
  const out = await retrieveLibrary(admin as never, ["نظام العمل"], { laws: 6, principles: 3 }, { question: "ما هي المادة الأولى من نظام العمل؟" }, 6000, {
    useGraph: true,
    onTrace: (t) => traces.push(t),
  });
  assert.deepEqual(calls.map((c) => c.fn), ["graph_rag_retrieve_scoped", "graph_rag_retrieve"]);
  assert.equal("p_seed_keys" in calls[1].args, false);
  assert.equal("p_scope" in calls[1].args, false);
  assert.equal(out.map.S1.id, "labor-law__art-1");
  assert.equal(traces[0].graphFn, "graph_rag_retrieve");
});

test("GraphRAG seeds: no named article means the nine-argument call, as before; a miss is traced as keyword", async () => {
  const { admin, calls } = seededGraph(LIB, () => ({ data: { ready: false }, error: null }));
  const traces: RetrieveTrace[] = [];
  await retrieveLibrary(admin as never, ["عقد"], { laws: 6, principles: 3 }, { question: "ما حكم عقد العمل؟" }, 6000, {
    useGraph: true,
    onTrace: (t) => traces.push(t),
  });
  assert.deepEqual(calls.map((c) => c.fn), ["graph_rag_retrieve"]);
  assert.equal("p_seed_keys" in calls[0].args, false);
  assert.equal(traces[0].path, "keyword");
  assert.equal(traces[0].graphMiss, "not_ready");

  // A thrown onTrace never breaks the answer.
  const out = await retrieveLibrary(admin as never, ["عقد"], { laws: 6, principles: 3 }, {}, 6000, {
    useGraph: true,
    onTrace: () => {
      throw new Error("boom");
    },
  });
  assert.ok(Array.isArray(out.sources));
});

test("GraphRAG seeds: the open article is a seed too", async () => {
  const { admin, calls } = seededGraph(LIB, () => ({ data: GRAPH_HIT, error: null }));
  await retrieveLibrary(admin as never, ["الضمان"], { laws: 6, principles: 3 }, { articleId: "social-security-law__art-1", lawSlug: "social-security-law", question: "اشرح لي" }, 6000, {
    useGraph: true,
  });
  assert.equal(calls[0].fn, "graph_rag_retrieve_scoped");
  assert.deepEqual(calls[0].args.p_seed_keys, ["article:social-security-law__art-1"]);
});

test("withinMs: the value in time, else the fallback (late or rejected); the seed lookup is capped below the graph window", async () => {
  assert.deepEqual(await withinMs(Promise.resolve(["a"]), 50, []), ["a"]);
  assert.deepEqual(await withinMs(new Promise<string[]>((r) => setTimeout(() => r(["late"]), 80)), 10, []), []);
  assert.deepEqual(await withinMs(Promise.reject(new Error("db")), 50, ["fb"]), ["fb"]);
  assert.ok(SEED_LOOKUP_MS < GRAPH_BUDGET_MS);
});

test("H8 (owner decision 17): a principle reached over INTERPRETS_ARTICLE is titled «مبدأ قضائي يستند لمادة» for the model", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("./retrieval.ts", import.meta.url), "utf8");
  assert.match(src, /INTERPRETS_ARTICLE: "مبدأ قضائي يستند لمادة",/);
  assert.doesNotMatch(src, /تفسير قضائي|يفسّر/);
});
