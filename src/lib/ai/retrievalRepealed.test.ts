/**
 * Owner package 1–2 Dec, item ١٥: in the library assistant and /laws/research,
 * repealed laws and articles never crowd out the ones in force — in the
 * keyword search, in the graph's article hits, and when a question names a law
 * that has a repealed namesake. Nothing is dropped: with only repealed hits,
 * they are still the answer's texts (marked «مادة ملغاة»).
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/retrievalRepealed.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { inForceFirst, questionRefLookups, retrieveLibrary } from "./retrieval.ts";

type Row = Record<string, unknown>;
type Op = [string, ...unknown[]];

/** The library schema: laws by name (ilike) / by slug (in), articles by id / number / inside one law, the relevance functions, the graph. */
function libAdmin(lib: { laws: Row[]; articles?: Row[]; ranked?: Row[]; graph?: unknown }) {
  const lawQueries: Op[][] = [];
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
    if (table === "laws") lawQueries.push(ops);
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
        abortSignal: () => Promise.resolve({ data: { ranked: true, rows: fn === "search_law_articles_relevance" ? (lib.ranked ?? []) : [] }, error: null }),
      }),
    }),
  };
  if (lib.graph) admin.rpc = () => ({ abortSignal: () => Promise.resolve({ data: lib.graph, error: null }) });
  return { admin, lawQueries };
}

const art = (id: string, law_slug: string, status = "active", extra: Row = {}): Row => ({
  id,
  law_slug,
  number: Number(id.split("-").pop()) || 1,
  status,
  text: `نص ${id}`,
  ...extra,
});

const LAWS: Row[] = [
  { slug: "tourism-1436", title: "نظام السياحة", status: "repealed" },
  { slug: "tourism-1444", title: "نظام السياحة", status: "partially_active" },
  { slug: "labor-law", title: "نظام العمل", status: "active" },
];

test("inForceFirst: in force first, each group in its order; nothing dropped; the reader's own repealed law is not moved", () => {
  const rows = [art("old-1", "tourism-1436"), art("lab-9", "labor-law", "repealed"), art("new-1", "tourism-1444"), art("lab-2", "labor-law")];
  const repealed = new Set(["tourism-1436"]);
  assert.deepEqual(inForceFirst(rows, repealed, null).map((r) => r.id), ["new-1", "lab-2", "old-1", "lab-9"]);
  // Only repealed: all of them, in their order.
  assert.deepEqual(inForceFirst([rows[0], rows[1]], repealed, null).map((r) => r.id), ["old-1", "lab-9"]);
  // On the repealed law's own page (or naming it): its rows are what was asked about.
  assert.deepEqual(inForceFirst(rows, repealed, "tourism-1436").map((r) => r.id), ["old-1", "new-1", "lab-2", "lab-9"]);
  // A law in force keeps no exemption for its own repealed articles.
  assert.deepEqual(inForceFirst(rows, repealed, "labor-law").map((r) => r.id), ["new-1", "lab-2", "old-1", "lab-9"]);
  assert.deepEqual(inForceFirst([], repealed, null), []);
});

test("keyword search: in-force hits further down take the places of repealed ones at the top", async () => {
  const { admin } = libAdmin({
    laws: LAWS,
    ranked: [
      art("tourism-1436__art-1", "tourism-1436", "active"), // its law is repealed
      art("labor-law__art-9", "labor-law", "repealed"), // the article is repealed
      art("tourism-1436__art-2", "tourism-1436", "repealed"),
      art("tourism-1444__art-1", "tourism-1444"),
      art("labor-law__art-2", "labor-law", "amended"),
    ],
  });
  const out = await retrieveLibrary(admin as never, ["الترخيص السياحي"], { laws: 2, principles: 0 });
  assert.deepEqual(Object.values(out.map).map((m) => m.id), ["tourism-1444__art-1", "labor-law__art-2"]);
  assert.equal(out.sources[1].title, "نظام العمل — المادة 2 (مادة معدّلة)");

  // Room for more: the repealed ones follow, marked for the model.
  const wide = await retrieveLibrary(admin as never, ["الترخيص السياحي"], { laws: 4, principles: 0 });
  assert.deepEqual(Object.values(wide.map).map((m) => m.id), ["tourism-1444__art-1", "labor-law__art-2", "tourism-1436__art-1", "labor-law__art-9"]);
  assert.match(wide.sources[3].title, /\(مادة ملغاة\)$/);
});

test("keyword search: only repealed hits are still the answer's texts; with none repealed, the cut is unchanged", async () => {
  const onlyOld = libAdmin({ laws: LAWS, ranked: [art("tourism-1436__art-1", "tourism-1436"), art("tourism-1436__art-2", "tourism-1436", "repealed")] });
  const out = await retrieveLibrary(onlyOld.admin as never, ["الترخيص"], { laws: 6, principles: 0 });
  assert.deepEqual(Object.values(out.map).map((m) => m.id), ["tourism-1436__art-1", "tourism-1436__art-2"]);

  const ranked = [1, 2, 3, 4, 5, 6].map((n) => art(`labor-law__art-${n}`, "labor-law"));
  const plain = libAdmin({ laws: LAWS, ranked });
  const cut = await retrieveLibrary(plain.admin as never, ["العامل"], { laws: 3, principles: 0 });
  assert.deepEqual(Object.values(cut.map).map((m) => m.id), ["labor-law__art-1", "labor-law__art-2", "labor-law__art-3"]);
  // The titles and the statuses come from one query on the laws.
  assert.equal(plain.lawQueries.filter((ops) => ops.some(([op]) => op === "in")).length, 1);
  assert.ok(plain.lawQueries.some((ops) => ops.some(([op, cols]) => op === "select" && cols === "slug, title, status, effective_date_hijri")));
});

test("keyword search: the open article leads even when repealed; on a repealed law's page its own hits stay first", async () => {
  const { admin } = libAdmin({
    laws: LAWS,
    articles: [
      art("tourism-1436__art-5", "tourism-1436", "repealed", { words: "الترخيص" }),
      art("tourism-1436__art-7", "tourism-1436", "active", { words: "الترخيص" }),
    ],
    ranked: [art("tourism-1444__art-3", "tourism-1444")],
  });
  const onPage = await retrieveLibrary(
    admin as never,
    ["الترخيص"],
    { laws: 3, principles: 0 },
    { lawSlug: "tourism-1436", articleId: "tourism-1436__art-5", question: "ما حكم الترخيص؟" },
  );
  assert.deepEqual(Object.values(onPage.map).map((m) => m.id), ["tourism-1436__art-5", "tourism-1436__art-7", "tourism-1444__art-3"]);
  assert.equal(onPage.sources[0].pinned, true);
});

test("a named law with a repealed namesake: the one in force is the law searched first", async () => {
  const { admin } = libAdmin({ laws: LAWS });
  const signal = new AbortController().signal;
  const named = questionRefLookups(admin as never, "ما شروط الترخيص في نظام السياحة؟", undefined, true, signal);
  assert.equal(await named.scopeSlug(), "tourism-1444");
  // Alone, the repealed one is still found (never «no law»).
  const onlyOld = libAdmin({ laws: [LAWS[0], LAWS[2]] });
  assert.equal(await questionRefLookups(onlyOld.admin as never, "ما شروط الترخيص في نظام السياحة؟", undefined, true, signal).scopeSlug(), "tourism-1436");
  // A better name match still wins over status: «نظام العمل» is not «نظام العمل البحري».
  const sea = libAdmin({ laws: [{ slug: "sea", title: "نظام العمل البحري", status: "active" }, { slug: "labor-old", title: "نظام العمل", status: "repealed" }] });
  assert.equal(await questionRefLookups(sea.admin as never, "ما مدة التجربة في نظام العمل؟", undefined, true, signal).scopeSlug(), "labor-old");
});

test("20 Dec: a regulation the library does not hold by that name is not answered with another law's regulation", async () => {
  const { admin } = libAdmin({
    laws: [
      { slug: "white-land-reg", title: "اللائحة التنفيذية لنظام رسوم الأراضي البيضاء", status: "active" },
      { slug: "labor-reg", title: "اللائحة التنفيذية لنظام العمل", status: "active" },
    ],
    articles: [art("white-land-reg__art-8", "white-land-reg"), art("labor-reg__art-8", "labor-reg")],
  });
  const signal = new AbortController().signal;
  const of = (q: string) => questionRefLookups(admin as never, q, undefined, true, signal);
  // The name used to be shortened to «اللائحة التنفيذية», then «اللائحة التنفيذية لنظام»: any regulation.
  for (const q of ["المادة 8 من اللائحة التنفيذية للموارد البشرية في الخدمة المدنية", "المادة 8 من اللائحة التنفيذية لنظام الخدمات البريدية", "المادة 8 من اللائحة التنفيذية"]) {
    const named = of(q);
    assert.equal(await named.scopeSlug(), null, q);
    assert.deepEqual(await named.direct, [null], q);
  }
  // Its own name still finds it, and a longer wording still shortens to it.
  assert.equal(await of("المادة 8 من اللائحة التنفيذية لنظام العمل").scopeSlug(), "labor-reg");
  assert.equal(await of("المادة 8 من اللائحة التنفيذية لنظام العمل الصادرة حديثاً").scopeSlug(), "labor-reg");
});

test("21 Dec: «النظام السعودي», «النظام العام» and a company's «النظام الأساسي» name no law to search in", async () => {
  const { admin } = libAdmin({
    laws: [
      { slug: "arbitration-center", title: "النظام الأساسي لمركز التحكيم الهندسي السعودي", status: "active" },
      { slug: "environment", title: "النظام العام للبيئة", status: "active" },
      { slug: "waste", title: "النظام الموحد لإدارة نفايات الرعاية الصحية", status: "active" },
      { slug: "basic-law", title: "النظام الأساسي للحكم", status: "active" },
      { slug: "labor-law", title: "نظام العمل", status: "active" },
    ],
    articles: [art("arbitration-center__art-15", "arbitration-center"), art("environment__art-15", "environment")],
  });
  const signal = new AbortController().signal;
  const of = (q: string) => questionRefLookups(admin as never, q, undefined, true, signal);
  // Nearly every contract says one of these; the review of it was then searched in one centre's statute only.
  for (const q of [
    "يخضع هذا العقد للنظام السعودي وتختص محاكم الرياض", "النظام والاختصاص: خضوع العقد للنظام السعودي واختصاص محاكم الرياض",
    "بما لا يخالف النظام العام والآداب", "وفق النظام الأساسي للشركة وقرارات الشركاء", "المادة 15: من النظام السعودي واختصاص المحاكم", "يخضع لنظام المملكة العربية السعودية ويفسر وفقه",
  ]) {
    const named = of(q);
    assert.equal(await named.scopeSlug(), null, q);
    assert.deepEqual((await named.direct).filter(Boolean), [], q);
  }
  for (const [q, slug] of [["ما حكم النظام الأساسي للحكم في الشورى؟", "basic-law"], ["العقوبات في النظام العام للبيئة", "environment"], ["المادة 15 من النظام الأساسي لمركز التحكيم الهندسي السعودي", "arbitration-center"], ["يخضع العقد لنظام العمل السعودي وتختص محاكم الرياض", "labor-law"]]) {
    assert.equal(await of(q).scopeSlug(), slug, q);
  }
});

test("25 Dec: a memo's «النظام يقرر أنه» is no law's name, and is never found inside another word", async () => {
  const { admin } = libAdmin({
    laws: [
      { slug: "arms", title: "تنظيم تطبيق العقوبات المقررة في نظام الجمارك الموحد من قبل المحكمة المختصة", status: "active" },
      { slug: "cosmetics", title: "جدول تصنيف مخالفات نظام منتجات التجميل والعقوبات المقررة عليها", status: "active" },
      { slug: "cyber", title: "نظام مكافحة جرائم المعلوماتية", status: "active" },
      { slug: "cyber-reg", title: "اللائحة التنفيذية لنظام مكافحة جرائم المعلوماتية", status: "active" },
    ],
    articles: [art("arms__art-29", "arms")],
  });
  const signal = new AbortController().signal;
  const of = (q: string) => questionRefLookups(admin as never, q, undefined, true, signal);
  // «نظ_م … _قرر» stood in «تنظيم … المقررة»: a loan's memo was written from the arms-smuggling rules alone.
  for (const q of ["إنكار المحرر العادي من المادة 29 العامة. فإن النظام يقرر أنه إذا اتفق الطرفان", "النظام يقرر أن توجه المحكمة اليمين المتممة"]) {
    const named = of(q);
    assert.equal(await named.scopeSlug(), null, q);
    assert.deepEqual((await named.direct).filter(Boolean), [], q);
  }
  // The looser spelling still finds a name written another way, a bylaw's with its joined particle too.
  assert.equal(await of("المادة 3 من اللائحة التنفيذية لنظام مكافحة الجرائم المعلوماتيه").scopeSlug(), "cyber-reg");
  assert.equal(await of("العقوبات في نظام مكافحة الجرائم المعلوماتيه").scopeSlug(), "cyber");
});

test("25 Dec: a whole case's text that mentions a law is not searched in that law alone", async () => {
  const { admin } = libAdmin({ laws: [{ slug: "users", title: "لائحة المستخدمين", status: "active" }], articles: [art("users__art-13", "users")] });
  const signal = new AbortController().signal;
  const q = "لا تنطبق المادة 13 من لائحة المستخدمين على موظف المرتبة السابعة";
  assert.equal(await questionRefLookups(admin as never, q, undefined, true, signal).scopeSlug(), "users", "a question is still searched in the law it names");
  const memo = questionRefLookups(admin as never, q, undefined, true, signal, true);
  assert.equal(await memo.scopeSlug(), null);
  assert.deepEqual((await memo.direct).map((r) => r?.id), ["users__art-13"], "the article it names is still read");
  assert.equal(await questionRefLookups(admin as never, q, "labor-law", true, signal, true).scopeSlug(), "labor-law", "an open law's page keeps its law");
});

test("graph path: a repealed article hit never takes an in-force one's place", async () => {
  const hit = (id: string, law_slug: string, status = "active") => ({
    kind: "article",
    id,
    law_slug,
    status,
    title: id,
    url: `/laws/${law_slug}#${id}`,
    text: `نص ${id}`,
  });
  const { admin } = libAdmin({
    laws: LAWS,
    graph: {
      ready: true,
      articles: [hit("tourism-1436__art-1", "tourism-1436"), hit("labor-law__art-9", "labor-law", "repealed"), hit("tourism-1444__art-1", "tourism-1444")],
      principles: [],
    },
  });
  const out = await retrieveLibrary(admin as never, ["الترخيص"], { laws: 1, principles: 0 }, {}, 6000, { useGraph: true });
  assert.deepEqual(Object.values(out.map).map((m) => m.id), ["tourism-1444__art-1"]);
  const wide = await retrieveLibrary(admin as never, ["الترخيص"], { laws: 3, principles: 0 }, {}, 6000, { useGraph: true });
  assert.deepEqual(Object.values(wide.map).map((m) => m.id), ["tourism-1444__art-1", "tourism-1436__art-1", "labor-law__art-9"]);
});

// ── 20 Dec 2026: a regulation kept inside its law's articles ────────────────

test("a tool that asks for them gets the named regulation's articles first, by the graph and by the keyword search; another tool gets them under the law's article", async () => {
  const REG = "اللائحة التنفيذية للموارد البشرية في الخدمة المدنية";
  const regs: Row[] = [["226", "إنهاء خدمة الموظف للانقطاع عن العمل"], ["9", "لائحة الملابس"]].map(([reg_num, text], n) => ({
    id: `r${n}`, article_id: "cs-30", law_slug: "cs", ref: REG, reg_num, status: "active", is_secondary_display: false, text,
  }));
  const lib = (graph?: unknown) => {
    const base = libAdmin({ laws: [{ slug: "cs", title: "نظام الخدمة المدنية", status: "active" }], articles: [art("cs-30", "cs")], ranked: [art("cs-30", "cs")], graph });
    const inner = (base.admin as { schema: () => { from: (t: string) => unknown; rpc: unknown } }).schema();
    let reads = 0;
    const from = (table: string) => {
      if (table !== "article_regulations") return inner.from(table);
      reads++;
      let rows = regs;
      const c: Record<string, unknown> = { then: (ok: (x: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok) };
      for (const m of ["select", "order", "abortSignal", "limit", "ilike"]) c[m] = () => c;
      c.eq = (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] === v)), c);
      c.in = (k: string, v: unknown[]) => ((rows = rows.filter((r) => v.includes(r[k]))), c);
      return c;
    };
    return { admin: { ...base.admin, schema: () => ({ ...inner, from }) } as never, reads: () => reads };
  };
  const question = `أنهت الجهة خدمة الموظف للانقطاع استناداً إلى ${REG}`;
  const graph = { ready: true, articles: [{ kind: "article", id: "cs-30", law_slug: "cs", title: "نظام الخدمة المدنية — المادة 30", text: "تنهى خدمة الموظف", url: "/laws/cs#cs-30" }] };
  for (const g of [undefined, graph]) {
    const asked = lib(g);
    const got = await retrieveLibrary(asked.admin, ["إنهاء الخدمة للانقطاع"], { laws: 5, principles: 0, regulations: 4 }, { question }, 6000, g ? { useGraph: true } : undefined);
    assert.equal(got.sources[0].title, `${REG} — المادة 226`);
    assert.deepEqual(got.sources.map((s) => s.sid), got.sources.map((_, i) => `S${i + 1}`));
    assert.equal(got.sources.filter((s) => s.title.startsWith(REG)).length, 1, "the one about clothes is not about this");
    assert.ok(got.sources.some((s) => s.title.startsWith("نظام الخدمة المدنية")), "the law's own article stays, though both open it");
    const other = lib(g);
    const plain = await retrieveLibrary(other.admin, ["إنهاء الخدمة للانقطاع"], { laws: 5, principles: 0 }, { question }, 6000, g ? { useGraph: true } : undefined);
    assert.equal(other.reads(), 1, "one read, by the law's article and not by the regulation's name");
    assert.ok(!plain.sources.some((s) => s.title.startsWith(REG)));
    // Owner v11, GRAPH-03: the law's article brings what the bylaw says under it.
    assert.match(plain.sources[0].text, /«اللائحة التنفيذية المرتبطة»:\n[\s\S]*إنهاء خدمة الموظف للانقطاع عن العمل/);
    const law = got.sources.find((s) => s.title.startsWith("نظام الخدمة المدنية"));
    assert.ok(!law!.text.includes("إنهاء خدمة الموظف للانقطاع عن العمل"), "not a second time under the article");
  }
});
