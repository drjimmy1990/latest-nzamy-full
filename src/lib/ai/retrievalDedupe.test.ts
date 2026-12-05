/**
 * l26 (owner package 4 Dec, AI tools): the library holds some laws twice
 * («نظام العمل لعام 1426ه» and «نظام العمل»; a «qadha» edition and the
 * original), so one search sent the same article text twice and the copies
 * burned the tool's article places. Two hits with the same article number and
 * the same body (no diacritics or tatweel, one space, the first 400
 * characters) take one place: the copy in force, then the higher-ranked one.
 * A graph hit's body is read back out of the node's text (graphBuilder's
 * layout: heading, body, attached regulation, amendment summary). It runs
 * before the cut, so a freed place goes to the next text. The open and named
 * articles are never dropped; a search hit that repeats one of them is, unless
 * the open copy is repealed and the hit is in force.
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/retrievalDedupe.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildArticleGraphNodes } from "./graphBuilder.ts";
import { dedupeSourcesByText, graphArticleDedupeKey, graphArticleFetch, retrieveLibrary, rowDedupeKey } from "./retrieval.ts";

type Row = Record<string, unknown>;
type Op = [string, ...unknown[]];

const src = (r: Row): Row => r;

test("retrieval drops a second copy of the same article text and keeps the in-force one", () => {
  const a = src({ id: "x1", title: "نظام العمل — المادة 78", text: "نص المادة", status: "in_force" });
  const b = src({ id: "x2", title: "نظام العمل لعام 1426ه — المادة 78", text: "نص  المادة", status: "repealed" });
  assert.deepEqual(dedupeSourcesByText([b, a]).map((s) => s.id), ["x1"]);
});

test("dedupeSourcesByText: the key ignores diacritics, tatweel and spacing, and reads the first 400 characters", () => {
  const plain = src({ id: "p", text: "لا يجوز لصاحب العمل فسخ العقد" });
  const marked = src({ id: "m", text: "  لا يَجُوزُ لِصاحـــبِ العمل\nفسخ   العقد " });
  assert.deepEqual(dedupeSourcesByText([plain, marked]).map((s) => s.id), ["p"]);

  const head = "ن".repeat(400);
  const longA = src({ id: "a", text: `${head}أ` });
  const longB = src({ id: "b", text: `${head}ب` });
  const other = src({ id: "c", text: `م${head.slice(1)}` });
  assert.deepEqual(dedupeSourcesByText([longA, longB, other]).map((s) => s.id), ["a", "c"], "the same first 400 characters: one text");
});

test("dedupeSourcesByText: in force first, then the higher rank; a text read from original_text; an empty text never collapses", () => {
  const rows = [
    src({ id: "r1", text: "نص واحد", status: "repealed" }),
    src({ id: "k1", text: "نص آخر", status: "active" }),
    src({ id: "a1", text: "نص واحد", status: "amended" }),
    src({ id: "a2", text: "نص واحد", status: "active" }),
    src({ id: "k2", text: "نص آخر", status: "active" }),
    src({ id: "o1", text: "", original_text: "نص ملغى قديم", status: "repealed" }),
    src({ id: "o2", text: "", original_text: "نص ملغى قديم", status: "repealed" }),
    src({ id: "e1", text: "" }),
    src({ id: "e2", text: "   " }),
  ];
  assert.deepEqual(dedupeSourcesByText(rows).map((s) => s.id), ["k1", "a1", "o1", "e1", "e2"]);
  assert.deepEqual(dedupeSourcesByText([]), []);
});

test("dedupeSourcesByText: a hit that repeats a text already sent (the open or named article) is dropped; the sent rows are not returned", () => {
  const sent = [src({ id: "pinned", text: "نص المادة المفتوحة", status: "active" })];
  const hits = [src({ id: "copy", text: "نص المادة المفتوحة", status: "active" }), src({ id: "next", text: "نص آخر" })];
  assert.deepEqual(dedupeSourcesByText(hits, sent).map((s) => s.id), ["next"]);
});

test("dedupeSourcesByText: a repealed sent copy keeps its in-force twin (one of them), and still drops a repealed one", () => {
  const sent = [src({ id: "pinned", text: "نص المادة المفتوحة", status: "repealed" })];
  const hits = [
    src({ id: "old", text: "نص المادة المفتوحة", status: "repealed" }),
    src({ id: "twin", text: "نص المادة  المفتوحة", status: "active" }),
    src({ id: "twin2", text: "نص المادة المفتوحة", status: "active" }),
    src({ id: "next", text: "نص آخر" }),
  ];
  assert.deepEqual(dedupeSourcesByText(hits, sent).map((s) => s.id), ["twin", "next"]);

  // Repealed by its law, not its own status: the same.
  const lawSent = [src({ id: "pinned", law_slug: "old-law", text: "نص المادة المفتوحة", status: "active" })];
  const lawHits = [src({ id: "twin", law_slug: "new-law", text: "نص المادة المفتوحة", status: "active" })];
  assert.deepEqual(dedupeSourcesByText(lawHits, lawSent, { repealedLaws: new Set(["old-law"]) }).map((s) => s.id), ["twin"]);
  assert.deepEqual(dedupeSourcesByText(lawHits, lawSent).map((s) => s.id), [], "with no law repealed, the sent copy is in force");

  // A twin is in force by its article and its law: a copy in another repealed law is no twin.
  const oldTwin = [src({ id: "old-twin", law_slug: "older-law", text: "نص المادة المفتوحة", status: "active" })];
  assert.deepEqual(dedupeSourcesByText(oldTwin, lawSent, { repealedLaws: new Set(["old-law", "older-law"]) }).map((s) => s.id), []);

  // Among the hits only the article's status counts: inForceFirst has already ordered them by law (and kept the reader's law in place).
  const ordered = [
    src({ id: "scope-copy", law_slug: "old-law", text: "نص واحد", status: "active" }),
    src({ id: "other-copy", law_slug: "new-law", text: "نص واحد", status: "active" }),
  ];
  assert.deepEqual(dedupeSourcesByText(ordered, [], { repealedLaws: new Set(["old-law"]) }).map((s) => s.id), ["scope-copy"]);
});

test("dedupe key: the article number when known + the body — different numbers with one text are both kept, never the number alone", () => {
  const body = "يجوز لأي من الطرفين إنهاء العقد";
  // The brief's case, with its numbers: one number, one body, another law title, one copy repealed.
  const inForce = src({ id: "x1", law_slug: "labor-law", number: 78, title: "نظام العمل — المادة 78", text: body, status: "in_force" });
  const repealed = src({ id: "x2", law_slug: "labor-1426", number_text: "٧٨", title: "نظام العمل لعام 1426ه — المادة 78", text: ` ${body} `, status: "repealed" });
  assert.equal(rowDedupeKey(inForce), rowDedupeKey(repealed));
  assert.deepEqual(dedupeSourcesByText([repealed, inForce]).map((s) => s.id), ["x1"]);

  const n5 = src({ id: "n5", number: 5, text: body });
  const n6 = src({ id: "n6", number: "6", text: body });
  assert.notEqual(rowDedupeKey(n5), rowDedupeKey(n6));
  assert.deepEqual(dedupeSourcesByText([n5, n6]).map((s) => s.id), ["n5", "n6"], "two articles that say the same thing");

  const empty = [src({ id: "e1", number: 7, text: "" }), src({ id: "e2", number: 7, text: " " })];
  assert.equal(rowDedupeKey(empty[0]), "");
  assert.deepEqual(dedupeSourcesByText(empty).map((s) => s.id), ["e1", "e2"], "no body, no key");
  assert.equal(graphArticleDedupeKey({ article_number: 7, title: "x — المادة 7", text: "" }), "");
});

/** The library schema: laws by name / slug, articles by id / number / inside one law, the relevance functions (with principles), the graph (its arguments kept). */
function libAdmin(lib: { laws: Row[]; articles?: Row[]; ranked?: Row[]; principles?: Row[]; graph?: unknown }) {
  const graphCalls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const likeToRegex = (p: string) =>
    new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".")}$`, "s");
  const resolve = (table: string, ops: Op[]) => {
    let rows = table === "laws" ? lib.laws : (lib.articles ?? []);
    for (const [op, col, val] of ops) {
      if (op === "eq") rows = rows.filter((r) => r[col as string] === val);
      if (op === "in") rows = rows.filter((r) => (val as unknown[]).includes(r[col as string]));
      if (op === "ilike") rows = rows.filter((r) => likeToRegex(val as string).test(String(r[col as string])));
      if (op === "textSearch") rows = rows.filter((r) => typeof r.words === "string" && String(val).includes(r.words));
    }
    return { data: rows, error: null };
  };
  const chain = (table: string) => {
    const ops: Op[] = [];
    const c: Record<string, unknown> = {};
    for (const m of ["select", "eq", "ilike", "textSearch", "order", "abortSignal"]) c[m] = (...a: unknown[]) => (ops.push([m, ...a]), c);
    c.limit = (n: number) => Promise.resolve({ ...resolve(table, ops), data: resolve(table, ops).data.slice(0, n) });
    c.in = (...a: unknown[]) => (ops.push(["in", ...a]), Promise.resolve(resolve(table, ops)));
    c.maybeSingle = () => Promise.resolve({ data: resolve(table, ops).data[0] ?? null, error: null });
    return c;
  };
  const admin: Record<string, unknown> = {
    schema: () => ({
      from: chain,
      rpc: (fn: string) => ({
        abortSignal: () =>
          Promise.resolve({
            data: { ranked: true, rows: fn === "search_law_articles_relevance" ? (lib.ranked ?? []) : fn === "search_principles_relevance" ? (lib.principles ?? []) : [] },
            error: null,
          }),
      }),
    }),
  };
  if (lib.graph) {
    admin.rpc = (fn: string, args: Record<string, unknown>) => {
      graphCalls.push({ fn, args });
      return { abortSignal: () => Promise.resolve({ data: lib.graph, error: null }) };
    };
  }
  return { admin, graphCalls };
}

const LAWS: Row[] = [
  { slug: "labor-1426", title: "نظام العمل لعام 1426ه", status: "active" },
  { slug: "labor-law", title: "نظام العمل", status: "active" },
  { slug: "social-insurance", title: "نظام التأمينات الاجتماعية", status: "active" },
];

const TEXT: Record<string, string> = {
  78: "إذا أنهي العقد لسبب غير مشروع كان للطرف الذي أصابه ضرر من هذا الإنهاء الحق في تعويض",
  182: "يجوز للعامل أن يترك العمل دون إشعار في الحالات الآتية",
  69: "يستحق المشترك معاش العجز غير المهني",
  75: "إذا كان العقد غير محدد المدة جاز لأي من طرفيه إنهاؤه بناء على سبب مشروع",
  80: "لا يجوز لصاحب العمل فسخ العقد دون مكافأة أو إشعار العامل أو تعويضه",
};

const art = (law: string, n: number, extra: Row = {}): Row => ({
  id: `${law}__art-${n}${extra.suffix ?? ""}`,
  law_slug: law,
  number: n,
  status: "active",
  text: TEXT[n],
  ...extra,
});

// The live case (4 Dec): both labour-law copies sent 78 and 182, the social-insurance law sent 69 twice.
const RANKED = [
  art("labor-1426", 78),
  art("labor-law", 78, { text: `  ${TEXT[78].replace("العقد", "العَقْد")}` }),
  art("labor-1426", 182),
  art("labor-law", 182),
  art("social-insurance", 69),
  art("social-insurance", 69, { suffix: "-b" }),
  art("labor-law", 75),
  art("labor-law", 80),
];

test("keyword search: copies of one text take one place, and the freed places go to the next texts (article 75 included)", async () => {
  const { admin } = libAdmin({ laws: LAWS, ranked: RANKED });
  const out = await retrieveLibrary(admin as never, ["إنهاء العقد"], { laws: 5, principles: 0 });
  assert.deepEqual(Object.values(out.map).map((m) => m.id), [
    "labor-1426__art-78",
    "labor-1426__art-182",
    "social-insurance__art-69",
    "labor-law__art-75",
    "labor-law__art-80",
  ]);
  assert.equal(new Set(out.sources.map((s) => s.text)).size, out.sources.length, "no text twice");

  // The measurement's «before» pass (scripts/ai-eval-l26.mjs): every copy, as before l26.
  const before = await retrieveLibrary(admin as never, ["إنهاء العقد"], { laws: 5, principles: 0 }, {}, 6000, { textDedupe: false });
  assert.deepEqual(Object.values(before.map).map((m) => m.id), RANKED.slice(0, 5).map((r) => r.id));
});

test("keyword search: an in-force copy is kept over a copy whose law is repealed, wherever each ranks", async () => {
  const laws = [{ slug: "labor-old", title: "نظام العمل والعمال", status: "repealed" }, ...LAWS];
  const { admin } = libAdmin({ laws, ranked: [art("labor-old", 78), art("labor-law", 80), art("labor-law", 78)] });
  const out = await retrieveLibrary(admin as never, ["إنهاء العقد"], { laws: 3, principles: 0 });
  assert.deepEqual(Object.values(out.map).map((m) => m.id), ["labor-law__art-80", "labor-law__art-78"]);
});

test("keyword search: the open article stays S1 even when repealed, and its in-force twin is kept", async () => {
  const { admin } = libAdmin({
    laws: LAWS,
    articles: [art("labor-1426", 78, { status: "repealed" })],
    ranked: [art("labor-law", 78), art("labor-law", 75), art("labor-law", 80)],
  });
  const out = await retrieveLibrary(admin as never, ["إنهاء العقد"], { laws: 2, principles: 0 }, { articleId: "labor-1426__art-78" });
  assert.deepEqual(Object.values(out.map).map((m) => m.id), ["labor-1426__art-78", "labor-law__art-78", "labor-law__art-75"]);
  assert.equal(out.sources[0].pinned, true);
});

test("keyword search: an open article in force drops a search hit with its number and text; one whose law is repealed keeps the twin", async () => {
  const ranked = [art("labor-law", 78), art("labor-law", 75), art("labor-law", 80)];
  const live = libAdmin({ laws: LAWS, articles: [art("labor-1426", 78)], ranked });
  const out = await retrieveLibrary(live.admin as never, ["إنهاء العقد"], { laws: 2, principles: 0 }, { articleId: "labor-1426__art-78" });
  assert.deepEqual(Object.values(out.map).map((m) => m.id), ["labor-1426__art-78", "labor-law__art-75", "labor-law__art-80"]);

  const laws = LAWS.map((l) => (l.slug === "labor-1426" ? { ...l, status: "repealed" } : l));
  const old = libAdmin({ laws, articles: [art("labor-1426", 78)], ranked });
  const kept = await retrieveLibrary(old.admin as never, ["إنهاء العقد"], { laws: 2, principles: 0 }, { articleId: "labor-1426__art-78" });
  assert.deepEqual(Object.values(kept.map).map((m) => m.id), ["labor-1426__art-78", "labor-law__art-78", "labor-law__art-75"]);
});

test("keyword search: on a repealed law the reader is on, its copy keeps its place over an in-force twin elsewhere (item ١٥)", async () => {
  const laws = LAWS.map((l) => (l.slug === "labor-1426" ? { ...l, status: "repealed" } : l));
  const { admin } = libAdmin({ laws, ranked: [art("labor-1426", 78), art("labor-law", 78), art("labor-law", 75)] });
  const out = await retrieveLibrary(admin as never, ["إنهاء العقد"], { laws: 2, principles: 0 }, { lawSlug: "labor-1426" });
  assert.deepEqual(Object.values(out.map).map((m) => m.id), ["labor-1426__art-78", "labor-law__art-75"]);
});

test("keyword search: two articles with one text but different numbers both keep their places", async () => {
  const { admin } = libAdmin({ laws: LAWS, ranked: [art("labor-law", 75), art("labor-law", 76, { text: TEXT[75] }), art("labor-law", 80)] });
  const out = await retrieveLibrary(admin as never, ["إنهاء العقد"], { laws: 3, principles: 0 });
  assert.deepEqual(Object.values(out.map).map((m) => m.id), ["labor-law__art-75", "labor-law__art-76", "labor-law__art-80"]);
});

test("keyword search: principles with the same text take one place too", async () => {
  const pr = (id: string, text: string): Row => ({ id, text, principle_number: 1, judicial_collections: { id: "col" } });
  const { admin } = libAdmin({ laws: LAWS, principles: [pr("p1", "المبدأ الأول"), pr("p2", "المبدأ  الأول"), pr("p3", "مبدأ ثان")] });
  const out = await retrieveLibrary(admin as never, ["فسخ العقد"], { laws: 0, principles: 2 });
  assert.deepEqual(Object.values(out.map).map((m) => m.id), ["p1", "p3"]);
});

/** A graph hit as the RPC returns it: the node graphBuilder writes (heading, body, attached regulation, amendment summary in display_text). */
const hit = (row: Row, fused: { heading?: string; reg?: string; amendment?: string } = {}): Row => {
  const law = LAWS.find((l) => l.slug === row.law_slug) as { slug: string; title: string; status: string };
  const id = String(row.id);
  const [node] = buildArticleGraphNodes({
    law,
    chaptersById: new Map(),
    articles: [{ id, law_slug: law.slug, number: row.number as number, heading: fused.heading ?? null, text: String(row.text), status: String(row.status) }],
    regulationsByArticleId: new Map(fused.reg ? [[id, [{ article_id: id, text: fused.reg, status: "active" }]]] : []),
    amendmentsByArticleId: new Map(fused.amendment ? [[id, [{ article_id: id, summary: fused.amendment }]]] : []),
  });
  return {
    kind: "article",
    id,
    law_slug: node.law_slug,
    article_number: node.article_number,
    status: node.item_status,
    title: node.title,
    url: node.url,
    text: node.display_text,
  };
};

/** Each copy carries other fused sections, as in the library: the node texts differ, the article's own body does not. */
const FUSED: Record<string, { heading?: string; reg?: string; amendment?: string }> = {
  "labor-1426__art-78": { heading: "التعويض عن الإنهاء", reg: "يقدر التعويض وفق ما تحدده اللائحة." },
  "labor-law__art-78": { amendment: "عدلت المادة بالمرسوم الملكي." },
  "labor-1426__art-182": { reg: "تحدد اللائحة حالات ترك العمل." },
  "social-insurance__art-69": { heading: "معاش العجز" },
};
const GRAPH = RANKED.map((r) => hit(r, FUSED[String(r.id)]));

test("graph: copies of one text take one place, and the graph is asked for enough articles to refill them", async () => {
  assert.equal(graphArticleFetch(8), 16);
  assert.equal(graphArticleFetch(1), 3, "never less headroom than before (+2)");
  assert.equal(graphArticleFetch(0), 2);

  assert.notEqual(GRAPH[0].text, GRAPH[1].text, "the two copies' node texts differ (heading, regulation, amendment)");
  assert.notEqual(GRAPH[4].text, GRAPH[5].text);
  assert.equal(graphArticleDedupeKey(GRAPH[0] as never), rowDedupeKey(RANKED[1]), "a node's key is its row's key, even across copies");

  const { admin, graphCalls } = libAdmin({ laws: LAWS, graph: { ready: true, articles: GRAPH, principles: [] } });
  const out = await retrieveLibrary(admin as never, ["إنهاء العقد"], { laws: 4, principles: 0 }, {}, 6000, { useGraph: true });
  assert.deepEqual(Object.values(out.map).map((m) => m.id), ["labor-1426__art-78", "labor-1426__art-182", "social-insurance__art-69", "labor-law__art-75"]);
  assert.equal(graphCalls[0].args.p_limit_laws, 8);

  // «before»: every copy, and the graph's old headroom (+2).
  const off = libAdmin({ laws: LAWS, graph: { ready: true, articles: GRAPH, principles: [] } });
  const before = await retrieveLibrary(off.admin as never, ["إنهاء العقد"], { laws: 4, principles: 0 }, {}, 6000, { useGraph: true, textDedupe: false });
  assert.deepEqual(Object.values(before.map).map((m) => m.id), RANKED.slice(0, 4).map((r) => r.id));
  assert.equal(off.graphCalls[0].args.p_limit_laws, 6);
});

test("graph: the open article leads; a repealed open article keeps its in-force twin from the graph", async () => {
  const graph = { ready: true, articles: [hit(art("labor-law", 78)), hit(art("labor-law", 75)), hit(art("labor-law", 80))], principles: [] };
  const { admin } = libAdmin({ laws: LAWS, articles: [art("labor-1426", 78, { status: "repealed" })], graph });
  const out = await retrieveLibrary(admin as never, ["إنهاء العقد"], { laws: 2, principles: 0 }, { articleId: "labor-1426__art-78" }, 6000, { useGraph: true });
  assert.deepEqual(Object.values(out.map).map((m) => m.id), ["labor-1426__art-78", "labor-law__art-78", "labor-law__art-75"]);
  assert.equal(out.sources[0].pinned, true);
});

test("graph: an open article in force drops a graph copy of it (heading and regulation in the node text) and the next text takes the place", async () => {
  const graph = { ready: true, articles: [hit(art("labor-law", 78), { heading: "التعويض", reg: "لائحة مرتبطة." }), hit(art("labor-law", 75)), hit(art("labor-law", 80))], principles: [] };
  const { admin } = libAdmin({ laws: LAWS, articles: [art("labor-1426", 78)], graph });
  const out = await retrieveLibrary(admin as never, ["إنهاء العقد"], { laws: 2, principles: 0 }, { articleId: "labor-1426__art-78" }, 6000, { useGraph: true });
  assert.deepEqual(Object.values(out.map).map((m) => m.id), ["labor-1426__art-78", "labor-law__art-75", "labor-law__art-80"]);
});

test("graph: the brief's case (one number, one body, another law title, one repealed) collapses; another number with the same text does not", async () => {
  const graph = {
    ready: true,
    articles: [
      hit(art("labor-1426", 78, { status: "repealed" }), { heading: "التعويض", reg: "لائحة مرتبطة." }),
      hit(art("labor-law", 78)),
      hit(art("labor-law", 79, { text: TEXT[78] })),
      hit(art("labor-law", 75)),
    ],
    principles: [],
  };
  const { admin } = libAdmin({ laws: LAWS, graph });
  const out = await retrieveLibrary(admin as never, ["إنهاء العقد"], { laws: 3, principles: 0 }, {}, 6000, { useGraph: true });
  assert.deepEqual(Object.values(out.map).map((m) => m.id), ["labor-law__art-78", "labor-law__art-79", "labor-law__art-75"]);
});
