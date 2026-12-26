/**
 * A regulation the library shows inside its law's articles (library.article_regulations): found by its name, its
 * named and nearest items as sources, and its citations checked (Sayegh v2, 20 Dec 2026).
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/mergedRegulations.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkCitations, cleanCited, documentRefs, regulationByName, sameLawKey } from "./citationCheck.ts";
import { checkDocumentRefs, refNameAr } from "./draftingSources.ts";
import { BYLAW_HEADING } from "./graphRouting.ts";
import { backReference, shortLawName } from "./citationNames.ts";
import { lawNames } from "./questionRefs.ts";
import { BYLAW_TEXT_MAX, dropPastVersions, regulationItems, withBylaws, withRegulations } from "./mergedRegulations.ts";

type Row = Record<string, unknown>;

const HR = "اللائحة التنفيذية للموارد البشرية في الخدمة المدنية";
const item = (reg_num: string, article_id: string, text: string, over: Row = {}): Row => ({
  id: `u-${reg_num}`, reg_num, article_id, law_slug: "civil-service-law", ref: HR, status: "active", is_secondary_display: false, text, ...over,
});
const ROWS: Row[] = [
  item("1", "civil-service-law__art-39", "#### المادة الأولى: التعريفات\nالموظف: من يشغل وظيفة عامة.\n>\n***"),
  item("141", "civil-service-law__art-28", "#### المادة (141): الإجازات المرضية\nتحتسب مدة التنويم داخل المستشفيات ضمن الإجازة المرضية."),
  item("226", "civil-service-law__art-30", "#### المادة (226): حالات إنهاء خدمة الموظف لعدم المباشرة والانقطاع\nيجوز للجهة الحكومية إنهاء خدمة الموظف إذا انقطع عن عمله دون عذر مشروع مدة خمسة عشر يوماً متصلة.\n>\n***"),
  item("227", "civil-service-law__art-30", "#### المادة (227): إبلاغ العذر عند الانقطاع عن العمل\nعلى الموظف الذي ينقطع عن عمله لعذر مشروع أن يبلغ بعذره خلال خمسة عشر يوماً."),
  item("228", "civil-service-law__art-30", "إنهاء خدمة الموظف المنقطع عن العمل: نص ملغى.", { status: "repealed" }),
  item("231", "civil-service-law__art-30", "#### المادة (231): الفصل للمصلحة العامة\nيجوز بأمر ملكي فصل الموظف."),
  ...["اللائحة التنفيذية لنظام التنفيذ", "اللائحة التنفيذية لنظام التنفيذ أمام ديوان المظالم", "اللائحة التنفيذية لنظام العمل البحري", "اللائحة التنفيذية لنظام العمل الخيري"]
    .map((ref, n) => item("5", `x${n}__art-1`, "نص", { id: `x${n}`, ref, law_slug: `x${n}` })),
  item("39", "evidence__art-29", "نص", { id: "proof-39", ref: "الأدلة الإجرائية لنظام الإثبات", law_slug: "evidence" }),
  // Rules numbered under the law's articles: «المادة (1/8)» is the first rule of article 8.
  ...([["1/1", "amended"], ["1/8", "active"], ["2/8", "repealed"], ["1/15", "active"], ["3/2", "repealed"]] as const)
    .map(([n, status]) => item(n, `bog__art-${n.split("/")[1]}`, "نص", { id: `bog-${n}`, ref: "اللائحة التنفيذية لنظام المرافعات أمام ديوان المظالم", law_slug: "bog", status })),
  ...["1/76", "2/76", "1/113"].map((n) => item(n, `plead__art-${n.split("/")[1]}`, "نص", { id: `plead-${n}`, ref: "اللوائح التنفيذية لنظام المرافعات الشرعية", law_slug: "plead" })),
  // A collection: each document in it numbers its own articles, and the library numbers the pieces.
  ...([["17", "الإطار التنظيمي لإثبات الإجازة المرضية، وإثبات الإصابة بسبب العمل"], ["19", "المادة الثالثة: إذا أصيب الموظف أو شعر بالمرض أثناء العمل فعلى جهة عمله إحالته إلى أقرب جهة طبية."],
    ["20", "**أطر العمل التنظيمية للائحة التنفيذية للموارد البشرية:**\n\nالمادة الثامنة: في حال عدم اقتناع الهيئة الطبية العامة بالتقرير الطبيّ المقدم أو بمدة الإجازة المرضية، فعليها أن تخطر جهة عمله بذلك رسمياً.\nالمادة التاسعة: تتولى إدارة الموارد البشرية في الجهة الحكومية التحقق من صحة التقارير الطبية المقدمة."]] as const)
    .map(([n, text]) => item(n, "civil-service-law__art-39", text, { id: `frame-${n}`, ref: "أطر العمل التنظيمية للائحة التنفيذية للموارد البشرية" })),
];

/** laws / articles / article_regulations with the filters the code uses; `reads` counts the queries per table. */
function lib(opts: { fail?: string; laws?: Row[]; articles?: Row[] } = {}) {
  const reads: string[] = [];
  const like = (p: string) => new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*").replace(/_/g, ".")}$`, "s");
  const from = (table: string) => {
    reads.push(table);
    let rows = table === "article_regulations" ? ROWS : table === "laws" ? (opts.laws ?? []) : (opts.articles ?? []);
    const c: Record<string, unknown> = {};
    for (const m of ["select", "order", "abortSignal"]) c[m] = () => c;
    c.limit = (n: number) => ((rows = rows.slice(0, n)), c);
    c.eq = (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] === v)), c);
    c.in = (k: string, v: unknown[]) => ((rows = rows.filter((r) => v.includes(r[k]))), c);
    c.ilike = (k: string, v: string) => ((rows = rows.filter((r) => like(v).test(String(r[k] ?? r.title)))), c);
    c.then = (ok: (x: unknown) => unknown) => Promise.resolve(opts.fail === table ? { data: null, error: { code: "57014", message: "timeout" } } : { data: rows, error: null }).then(ok);
    return c;
  };
  return { admin: { schema: () => ({ from }) } as never, reads };
}
const go = () => new AbortController().signal;
const QUESTION = `استند الحكم إلى نظام المرافعات أمام ديوان المظالم (المادة الثامنة)، و${HR} (المادة 231)، في إنهاء خدمة موظف للانقطاع وهو منوم في المستشفى.`;
const QUERIES = ["إنهاء خدمة الموظف للانقطاع عن العمل", "إبلاغ العذر عند الانقطاع", "الإجازة المرضية للموظف المنوم"];

test("a merged regulation is found by its whole name, by the only one that begins so, and never by a guess", async () => {
  const { admin } = lib();
  assert.deepEqual(await regulationByName(admin, HR), { ref: HR, law_slug: "civil-service-law" });
  assert.equal((await regulationByName(admin, "اللائحة التنفيذية للموارد البشرية"))?.ref, HR, "the name cut short, one regulation begins so");
  assert.equal((await regulationByName(admin, `${HR} أجازت إنهاء الخدمة`))?.ref, HR, "the sentence going on after the name");
  assert.equal((await regulationByName(admin, "اللائحة التنفيذية لنظام التنفيذ"))?.law_slug, "x0", "the exact name before a longer one");
  assert.equal((await regulationByName(admin, "اللائحة التنفيذية لنظام التنفيذ أمام ديوان المظالم"))?.law_slug, "x1");
  assert.equal(await regulationByName(admin, "اللائحة التنفيذية لنظام العمل"), null, "two regulations begin so: neither is it");
  assert.equal(await regulationByName(admin, "اللائحة التنفيذية"), null);
  assert.equal(await regulationByName(admin, "نظام الخدمة المدنية"), null, "a law is not a regulation");
});

test("the items a question needs: the number it names, then the nearest to each search, none repealed, at most the count asked", async () => {
  const { admin } = lib();
  const got = await regulationItems(admin, QUESTION, QUERIES, 4, go());
  assert.deepEqual(got.map((i) => i.number), ["231", "226", "227", "141"]);
  assert.equal(got[1].name, HR);
  assert.equal(got[1].article_id, "civil-service-law__art-30");
  assert.ok(got[1].text.startsWith("المادة (226): حالات إنهاء خدمة الموظف"), got[1].text);
  assert.doesNotMatch(got[1].text, /[#>*]/, "the export's marks never reach the model");
  assert.deepEqual((await regulationItems(admin, QUESTION, QUERIES, 2, go())).map((i) => i.number), ["231", "226"]);
});

test("no regulation named, or a failed read: no items, and the library is not scanned for nothing", async () => {
  const plain = lib();
  assert.deepEqual(await regulationItems(plain.admin, "ما مدة الاعتراض في نظام المرافعات أمام ديوان المظالم؟", QUERIES, 4, go()), []);
  assert.deepEqual(plain.reads, []);
  assert.deepEqual(await regulationItems(lib({ fail: "article_regulations" }).admin, QUESTION, QUERIES, 4, go()), []);
});

test("the items lead the sources under the regulation's own name; the law's article they hang from keeps its place", async () => {
  const items = await regulationItems(lib().admin, QUESTION, QUERIES, 2, go());
  const found = {
    sources: [{ sid: "S1", kind: "article" as const, title: "نظام الخدمة المدنية — المادة 30", text: "تنهى خدمة الموظف…" }],
    map: { S1: { kind: "article" as const, id: "civil-service-law__art-30", title: "نظام الخدمة المدنية — المادة 30", url: "/laws/civil-service-law#civil-service-law__art-30" } },
  };
  const out = withRegulations(found, items);
  assert.deepEqual(out.sources.map((s) => [s.sid, s.title]), [
    ["S1", `${HR} — المادة 231`], ["S2", `${HR} — المادة 226`], ["S3", "نظام الخدمة المدنية — المادة 30"],
  ]);
  assert.deepEqual(out.map.S2, { kind: "article", id: "civil-service-law__art-30", title: `${HR} — المادة 226`, url: "/laws/civil-service-law#civil-service-law__art-30", status: "active" });
  assert.deepEqual(out.map.S3, found.map.S1);
  assert.equal(withRegulations(found, []), found);
});

test("a citation of a merged regulation is checked against its own items, not reported as a law the library lacks", async () => {
  const refs = documentRefs([`وقد نصت المادة (226) من ${HR} على ذلك. والمادة (999) من ${HR}.`]);
  const out = await checkCitations(lib().admin, refs);
  assert.deepEqual(out.map((c) => [c.article, c.status, c.missing, c.law_title]), [[226, "ok", undefined, HR], [999, "not_found", "article", HR]]);
  assert.equal(out[0].url, "/laws/civil-service-law#civil-service-law__art-30");
  // 226 and 227 hang from one article of the law: two citations, so two keys for the list that drops repeats.
  const two = await checkCitations(lib().admin, documentRefs([`المادة (226) من ${HR}. والمادة (227) من ${HR}.`]));
  assert.equal(new Set(two.map((c) => c.library_id)).size, 2);
  const gone = await checkCitations(lib().admin, [{ law: HR, article: 228, as_written: "المادة 228" }]);
  assert.equal(gone[0].status, "repealed");
  const none = await checkCitations(lib().admin, [{ law: "اللائحة التنفيذية لنظام العمل", article: 5, as_written: "المادة 5" }]);
  assert.deepEqual([none[0].status, none[0].missing], ["not_found", "law"], "a name two regulations begin with is neither");
  const cut = await checkCitations(lib().admin, [{ law: "اللائحة التنفيذية للموارد البشرية", article: 226, as_written: "المادة 226" }]);
  assert.equal(cut[0].status, "ok", "cut where the parser stops («في»), and one regulation alone begins so");
  const on = await checkCitations(lib().admin, [{ law: "اللائحة التنفيذية لنظام التنفيذ أمام", article: 5, as_written: "المادة 5" }, { law: `${HR} المعدلة`, article: 226, as_written: "المادة 226" }]);
  assert.deepEqual(on.map((c) => c.status), ["not_found", "not_found"], "cut anywhere else, or longer than the stored name: a doubt is never an «ok»");
  const down = await checkCitations(lib({ fail: "article_regulations" }).admin, refs);
  assert.deepEqual(down.map((c) => c.status), ["unchecked", "unchecked"], "a failed read never says «not found»");
});

// 22 Dec 2026: a study was refused as «invented» for «نظام الإثبات — الأدلة الإجرائية، المادة 39», a true article it was given.
test("a bylaw named after its law («نظام … — اللائحة التنفيذية») is the bylaw, checked against its own articles", async () => {
  const laws = [{ slug: "enforcement", title: "نظام التنفيذ", status: "active" }, { slug: "evidence", title: "نظام الإثبات", status: "active" }];
  const articles = [{ id: "enforcement__art-7", number: "7", status: "active", law_slug: "enforcement" }];
  const check = async (text: string) => (await checkCitations(lib({ laws, articles }).admin, documentRefs([text]))).map((c) => [c.article, c.status, c.law_title]);
  const REG = "اللائحة التنفيذية لنظام التنفيذ", PROOF = "الأدلة الإجرائية لنظام الإثبات";
  assert.deepEqual(await check("نظام الإثبات — الأدلة الإجرائية، المادة 39: «لا يقبل إنكار المحرر»"), [[39, "ok", PROOF]]);
  // A run gets that text under «اللائحة التنفيذية المرتبطة», and an analysis was refused for calling it so.
  assert.deepEqual(await check("المادة 39 من اللائحة التنفيذية لنظام الإثبات"), [[39, "ok", PROOF]]);
  assert.deepEqual(await check("المادة 900 من اللائحة التنفيذية لنظام الإثبات"), [[900, "not_found", PROOF]]);
  // 26 Dec 2026: a loan's analysis was refused on the live site for giving both its names at once, and one in a trial for joining them.
  const listed = async (law: string, article: number) => (await checkCitations(lib({ laws, articles }).admin, [{ law, article, as_written: `المادة ${article}` }])).map((c) => [c.article, c.status, c.law_title]);
  for (const name of ["اللائحة التنفيذية لنظام الإثبات (الأدلة الإجرائية)", "اللائحة التنفيذية لنظام الإثبات — الأدلة الإجرائية", "اللائحة التنفيذية لنظام الإثبات «الأدلة الإجرائية»",
    "اللائحة التنفيذية للأدلة الإجرائية لنظام الإثبات", "اللائحة التنفيذية للأدلة الإجرائية", "لائحة الأدلة الإجرائية لنظام الإثبات"]) {
    assert.deepEqual(await listed(name, 39), [[39, "ok", PROOF]], name);
    assert.deepEqual(await listed(name, 900), [[900, "not_found", PROOF]], `${name}: its number is still looked up`);
  }
  assert.deepEqual(await check("وفق المادة 39 من اللائحة التنفيذية لنظام الإثبات (الأدلة الإجرائية) لا يقبل إنكار المحرر"), [[39, "ok", PROOF]]);
  for (const other of ["اللائحة التنفيذية لنظام الإثبات الإلكتروني", "اللائحة التنفيذية للأدلة الإجرائية لنظام المحاكم التجارية", "اللائحة التنفيذية للأدلة الجنائية"]) {
    assert.deepEqual((await listed(other, 39))[0][1], "not_found", `${other} is not it`);
  }
  assert.deepEqual(await check("المادة 5 من نظام التنفيذ — اللائحة التنفيذية"), [[5, "ok", REG]]);
  assert.deepEqual(await check("نظام التنفيذ (اللائحة التنفيذية)، المادة 5"), [[5, "ok", REG]]);
  // The law's own article 7 is no proof of an article 7 in its bylaw; a bylaw the library lacks stays unknown.
  assert.deepEqual(await check("نظام التنفيذ — اللائحة التنفيذية، المادة 7"), [[7, "not_found", REG]]);
  assert.deepEqual(await check("نظام التنفيذ — القواعد المنظمة، المادة 5"), [[5, "not_found", undefined]]);
});

// 22 Dec 2026: a staged memo was refused on the live site for a rule of this bylaw, read as its «المادة 1». Twelve bylaws
// of the library number their rules so (1,406 of them: «المرافعات الشرعية», «التنفيذ», …).
test("a bylaw's rule numbered under an article («المادة 1/8») is looked up by its whole number, with its own standing", async () => {
  const REG = "اللائحة التنفيذية لنظام المرافعات أمام ديوان المظالم";
  const check = async (text: string) => (await checkCitations(lib().admin, documentRefs([text]))).map((c) => [c.item ?? c.article, c.status, c.library_id]);
  assert.deepEqual(await check(`المادة (1/8) من ${REG}`), [["1/8", "ok", "bog-1/8"]]);
  assert.deepEqual(await check(`وفق المادة ١/١ من ${REG}`), [["1/1", "amended", "bog-1/1"]]);
  assert.deepEqual(await check(`المادتان (1/8) و(1/15) من ${REG}`), [["1/8", "ok", "bog-1/8"], ["1/15", "ok", "bog-1/15"]], "two rules are two references");
  assert.deepEqual(await check(`المادة (2/8) من ${REG}`), [["2/8", "repealed", "bog-2/8"]]);
  // Lawyers write it the other way round too («8/1»); one the bylaw lacks both ways is not there.
  assert.deepEqual(await check(`المادة 8/1 من ${REG}`), [["8/1", "ok", "bog-1/8"]]);
  assert.deepEqual(await check(`المادة (1/99) من ${REG}`), [["1/99", "not_found", undefined]]);
  // The article alone: the rules under it, in force if one is.
  assert.deepEqual(await check(`المادة الثامنة من ${REG}`), [[8, "ok", "bog-1/8"]]);
  assert.deepEqual(await check(`المادة 9 من ${REG}`), [[9, "not_found", undefined]]);
  assert.equal(documentRefs([`المادة (1/8) من ${REG}`])[0].as_written, `المادة 1/8 من ${REG}`);
  // A bylaw with plain numbers, and a law: «المادة 226/2» is a paragraph of article 226.
  assert.deepEqual(await check(`المادة 226/2 من ${HR}`), [["226/2", "ok", "u-226"]]);
  assert.deepEqual(documentRefs(["المادة 5/2 من نظام العمل"]).map((r) => [r.article, r.item]), [[5, undefined]]);
  // The model's own list writes it so as well.
  assert.deepEqual(cleanCited([{ law: REG, article: "1/8" }, { law: REG, article: "1/15" }, { law: "نظام العمل", article: "5/2" }]).map((r) => [r.article, r.item]), [[1, "1/8"], [1, "1/15"], [5, undefined]]);
  // In a finished memo: each rule counts by itself, and one that does not exist is refused by its own number.
  const memo = async (body: string, facts = "") => checkDocumentRefs(lib().admin, {
    tool: "legal-drafter", output: { sections: [{ heading: "الأسانيد", body }] }, raw: {}, input: { facts }, files: [], unreadFile: false, sources: {},
  });
  const good = await memo(`استناداً إلى المادة (1/8) من ${REG}. وإلى المادة (1/15) من ${REG}.`);
  assert.deepEqual(good.ok && good.checks.map((c) => [c.item, c.status]), [["1/8", "ok"], ["1/15", "ok"]]);
  const bad = await memo(`استناداً إلى المادة (1/8) من ${REG}. وإلى المادة (1/99) من ${REG}.`);
  assert.deepEqual(!bad.ok && [bad.code, bad.refs, bad.unconfirmed?.map(refNameAr)], ["citation_invented", `${REG} 1/99 (article)`, [`المادة 1/99 من ${REG}`]]);
  const his = await memo(`استناداً إلى المادة (1/99) من ${REG}.`, `ذكر الحكم المادة (1/99) من ${REG}.`);
  assert.deepEqual(his.ok && his.checks.map((c) => [c.item, c.status, c.origin]), [["1/99", "not_found", "document"]]);
});

// The library keeps this one, the most cited of them, in the plural; memos write it both ways. The singular was refused as
// no law at all, and the plural was read as the law itself: «المادة 1» of it was marked in force for «المادة (1/113)» of the bylaw.
test("«اللائحة التنفيذية لنظام …» and «اللوائح التنفيذية لنظام …» are one bylaw, and never the law itself", async () => {
  const laws = [{ slug: "plead", title: "نظام المرافعات الشرعية", status: "active" }];
  const articles = [{ id: "law-76", number: "76", law_slug: "plead", status: "active" }, { id: "law-1", number: "1", law_slug: "plead", status: "active" }];
  const check = async (text: string) => (await checkCitations(lib({ laws, articles }).admin, documentRefs([text]))).map((c) => [c.item ?? c.article, c.status, c.library_id]);
  for (const name of ["اللوائح التنفيذية لنظام المرافعات الشرعية", "اللائحة التنفيذية لنظام المرافعات الشرعية"]) {
    assert.deepEqual(await check(`المادة (1/113) من ${name}`), [["1/113", "ok", "plead-1/113"]], name);
    assert.deepEqual(await check(`الفقرة (1) من المادة (76) من ${name}`), [[76, "ok", "plead-1/76"]], name);
    assert.deepEqual(await check(`المادة (1/99) من ${name}`), [["1/99", "not_found", undefined]], name);
    assert.deepEqual((await regulationItems(lib().admin, `ما حكم المادة 76 من ${name}؟`, [], 5, go())).map((i) => i.number), ["1/76", "2/76"], name);
  }
  assert.deepEqual(await check("المادة 76 من نظام المرافعات الشرعية"), [[76, "ok", "law-76"]]);
  assert.equal(documentRefs(["المادة (1/113) من اللوائح التنفيذية لنظام المرافعات الشرعية، والمادة (1/113) من اللائحة التنفيذية لنظام المرافعات الشرعية."]).length, 1, "one rule, named twice");
  assert.deepEqual(lawNames("وفقاً للوائح التنفيذية لنظام المرافعات الشرعية"), ["اللوائح التنفيذية لنظام المرافعات الشرعية"]);
  // The word alone names no law.
  assert.deepEqual(lawNames("الأنظمة واللوائح المعمول بها، واللوائح التنفيذية ذات الصلة"), []);
});

// 22 Dec 2026: a rewritten memo listed article 8 of a framework it was given, word for word, by the framework's own name. The
// library keeps the framework inside a collection, under another number, so the true article was refused as invented.
test("a name the library has no title for: its article is confirmed by the very words the run was given, its number and its name", async () => {
  const NAME = "اللائحة التنفيذية للموارد البشرية في الخدمة المدنية - الإطار التنظيمي لإثبات الإجازة المرضية";
  const QUOTE = "في حال عدم اقتناع الهيئة الطبية العامة بالتقرير الطبي المقدم أو بمدة الإجازة المرضية، فعليها أن تخطر جهة عمله بذلك رسمياً";
  const given = [{ id: "civil-service-law__art-39", title: "نظام الخدمة المدنية — المادة 39" }];
  const check = async (over: Row, sources: { id: string; title: string }[] = given) =>
    (await checkCitations(lib().admin, cleanCited([{ law: NAME, article: 8, as_written: QUOTE, ...over }]), sources)).map((c) => [c.status, c.library_id, c.law_title]);
  const held = [["ok", "frame-20", "أطر العمل التنظيمية للائحة التنفيذية للموارد البشرية"]];
  assert.deepEqual(await check({}), held);
  assert.deepEqual(await check({ law: "الإطار التنظيمي لإثبات الإجازة المرضية" }), held);
  const refused = [["not_found", undefined, undefined]];
  // The bylaw its name begins with was given too: neither hides the framework, nor lends it an article.
  const both = [...given, { id: "civil-service-law__art-30", title: `${HR} — المادة 231` }];
  assert.deepEqual(await check({}, both), held);
  assert.deepEqual(await check({ article: 231 }, both), refused, "the bylaw's article 231 is not the framework's");
  assert.deepEqual(await check({ article: 9 }), refused, "the words are article 8's, not 9's");
  assert.deepEqual(await check({ article: 20 }), refused, "the library's number for the piece is not the article's");
  assert.deepEqual(await check({ as_written: QUOTE.replace("رسمياً", "شفوياً") }), refused, "words that are not in it");
  assert.deepEqual(await check({ as_written: "الهيئة الطبية العامة" }), refused, "too few words to tell an article");
  assert.deepEqual(await check({ law: "الإطار التنظيمي لإجازات المعلمين" }), refused, "a name that is not in the collection");
  assert.deepEqual(await check({}, [{ id: "civil-service-law__art-28", title: "نظام الخدمة المدنية — المادة 28" }]), refused, "the run was not given it");
  assert.deepEqual(await check({}, []), refused);
});

test("«للائحة» after another word is «اللائحة», and a rule named in the question is read by its number", async () => {
  assert.deepEqual(lawNames(`أطر العمل التنظيمية للائحة التنفيذية للموارد البشرية`), ["اللائحة التنفيذية للموارد البشرية"]);
  const items = await regulationItems(lib().admin, "ما حكم المادة (1/8) من اللائحة التنفيذية لنظام المرافعات أمام ديوان المظالم؟", [], 3, go());
  assert.deepEqual(items.map((i) => i.number), ["1/8"]);
});

// 23 Dec 2026: principle 42 of a collection, which the run was given, was listed by the collection's name and refused as an article.
test("a listed principle the run was given is no article of law, by the name of its collection and its own number", async () => {
  const sources = { S1: { id: "p-42", title: "أحكام ديوان المظالم — 1444هـ — المجلد الأول — المبدأ رقم 42" } };
  const check = async (law: string, article: number, given: Record<string, { id: string; title: string }> = sources) => {
    const r = await checkDocumentRefs(lib().admin, {
      tool: "legal-drafter", output: { sections: [{ heading: "الوجه الأول", body: "لم تُحِل الجهة المدعي إلى الهيئة الطبية العامة [S1]." }] },
      raw: { cited: [{ law, article, as_written: "عدم الإحالة إلى الهيئة الطبية العامة" }] }, input: {}, files: [], unreadFile: false, sources: given,
    });
    return r.ok ? r.checks.length : r.code;
  };
  assert.equal(await check("أحكام ديوان المظالم - 1444هـ - المجلد الأول", 42), 0);
  assert.equal(await check("أحكام ديوان المظالم", 42), 0);
  assert.equal(await check("أحكام ديوان المظالم - 1444هـ - المجلد الأول", 43), "citation_invented", "another number was not given");
  assert.equal(await check("أحكام ديوان المظالم - 1445هـ - المجلد الأول", 42), "citation_invented", "nor another collection");
  assert.equal(await check("أحكام ديوان المظالم - 1444هـ - المجلد الأول", 42, {}), "citation_invented");
  assert.equal(await check("نظام ديوان المظالم", 42), "citation_invented", "a law's article stays one");
});

// «تبيّن المادة 227 من اللائحة … في الخدمة المدنية الإبلاغ عن العذر»: a law the run was given was read so already, a bylaw kept inside its law was not.
test("a given article of a bylaw kept inside its law is read when the sentence goes on after the name, and nothing else is", async () => {
  const given = [{ id: "civil-service-law__art-30", title: `${HR} — المادة 227` }];
  const check = async (text: string, sent = given) => (await checkCitations(lib().admin, documentRefs([text]), sent)).map((c) => [c.article, c.status, c.library_id, c.law]);
  assert.deepEqual(await check(`تبيّن المادة 227 من ${HR} الإبلاغ عن العذر`), [[227, "ok", "u-227", HR]]);
  const refused = async (text: string, sent = given) => assert.deepEqual((await check(text, sent)).map((c) => c[1]), ["not_found"], text);
  await refused(`تبيّن المادة 227 من ${HR} الإبلاغ عن العذر`, []);
  await refused(`تبيّن المادة 231 من ${HR} الإبلاغ عن العذر`); // in the bylaw, never given to this run
  await refused(`تبيّن المادة 987 من ${HR} الإبلاغ عن العذر`);
  await refused(`تبيّن المادة 227 من ${HR} العسكرية`);
});

// The parser stops some names early («نظام إدارة | المواد الكيميائية»); the title of a given article still stands whole in the sentence.
test("a given article is read by its law's whole title in the sentence, wherever the parser stopped", async () => {
  const laws = [{ slug: "chem", title: "نظام إدارة المواد الكيميائية", status: "active" }, { slug: "eq", title: "لائحة مكاتب تأجير المعدات في المناطق النائية", status: "active" }];
  const articles = laws.map((l) => ({ id: `${l.slug}__art-9`, number: "9", law_slug: l.slug, status: "active" }));
  for (const l of laws) {
    const check = async (text: string, given = [{ id: `${l.slug}__art-9`, title: `${l.title} — المادة 9` }]) => (await checkCitations(lib({ laws, articles }).admin, documentRefs([text]), given)).map((c) => [c.status, c.library_id]);
    for (const on of ["الإبلاغ عن العذر", "التزامات الطرفين", "الواقعة محل النزاع"]) assert.deepEqual(await check(`وبيّنت المادة 9 من ${l.title} ${on}`), [["ok", `${l.slug}__art-9`]], `${l.title} | ${on}`);
    assert.deepEqual((await check(`وبيّنت المادة 9 من ${l.title} الإبلاغ عن العذر`, [])).map((c) => c[0]), ["not_found"], "not given");
    assert.deepEqual((await check(`وبيّنت المادة 987 من ${l.title} الإبلاغ عن العذر`)).map((c) => c[0]), ["not_found"]);
  }
  // Two laws the parser cuts to one name keep apart: the one that was not given borrows nothing from the other.
  const two = [laws[0], { slug: "waste", title: "نظام إدارة النفايات الخطرة", status: "active" }];
  const theirs = two.map((l) => ({ id: `${l.slug}__art-9`, number: "9", law_slug: l.slug, status: "active" })).concat({ id: "waste__art-8", number: "8", law_slug: "waste", status: "active" });
  const both = "وبيّنت المادة 9 من نظام إدارة المواد الكيميائية الإبلاغ. وبيّنت المادة 8 من نظام إدارة النفايات الخطرة الإبلاغ.";
  const run = async (ids: string[]) => (await checkCitations(lib({ laws: two, articles: theirs }).admin, documentRefs([both]),
    ids.map((id) => ({ id, title: `${two.find((l) => id.startsWith(l.slug))!.title} — المادة ${id.split("-")[1]}` })))).map((c) => [c.article, c.library_id]);
  assert.deepEqual(await run(["chem__art-9", "waste__art-8"]), [[9, "chem__art-9"], [8, "waste__art-8"]]);
  assert.deepEqual(await run(["chem__art-9"]), [[9, "chem__art-9"], [8, undefined]]);
});

// Half the bylaws kept inside a law also have a title of their own; and some laws' names begin with «النظام».
test("a given article is read the same way when the bylaw also has its own title, and for a law named «النظام …»", async () => {
  const FORGERY = "النظام الجزائي لجرائم التزوير";
  const laws = [{ slug: "hr", title: `${HR} لعام 1440هـ`, status: "active" }, { slug: "forgery", title: FORGERY, status: "active" }];
  const articles = [{ id: "forgery__art-3", number: "3", law_slug: "forgery", status: "active" }];
  const check = async (text: string, given: { id: string; title: string }[]) => (await checkCitations(lib({ laws, articles }).admin, documentRefs([text]), given)).map((c) => [c.status, c.library_id]);
  const item227 = [{ id: "civil-service-law__art-30", title: `${HR} — المادة 227` }];
  assert.deepEqual(await check(`وبيّنت المادة 227 من ${HR} الإبلاغ عن العذر`, item227), [["ok", "u-227"]]);
  assert.deepEqual(await check(`وبيّنت المادة 231 من ${HR} الإبلاغ عن العذر`, item227), [["not_found", undefined]]);
  const item228 = [{ id: "civil-service-law__art-30", title: `${HR} — المادة 228 (مادة ملغاة)` }];
  assert.deepEqual(await check(`وبيّنت المادة 228 من ${HR} الإبلاغ عن العذر`, item228), [["repealed", "u-228"]]);
  assert.deepEqual(await check(`وبيّنت المادة 22 من ${HR} الإبلاغ عن العذر`, item227), [["not_found", undefined]]);
  const article3 = [{ id: "forgery__art-3", title: `${FORGERY} — المادة 3` }];
  assert.deepEqual(await check(`وعاقبت المادة 3 من ${FORGERY} الواقعة محل النزاع`, article3), [["ok", "forgery__art-3"]]);
  assert.deepEqual(await check(`وعاقبت المادة 987 من ${FORGERY} الواقعة محل النزاع`, article3), [["not_found", undefined]]);
});

// 23 Dec 2026, live: a draft was refused for a law named «اللائحة لحالة الانقطاع». The other sentences are from the library's judgments.
test("«اللائحة» or «النظام» with a joined word after it points at a law the document names, and is no law's name", async () => {
  const articles = [{ id: "civil-law__art-21", number: "21", law_slug: "civil-law", status: "active" }];
  const laws = [{ slug: "civil-law", title: "نظام الخدمة المدنية", status: "active" }];
  const check = async (text: string) => (await checkCitations(lib({ laws, articles }).admin, documentRefs([text]))).slice(1).map((c) => [c.article, c.status]);
  for (const on of ["لحالة الانقطاع حكماً خاصاً", "والحكم بعدم القبول", "وللفقرة الأولى منها", "كذلك"]) {
    assert.deepEqual(await check(`وفقاً للمادة 227 من ${HR}. وأفردت المادة 231 من اللائحة ${on}.`), [[231, "ok"]], on);
  }
  for (const on of ["لارتكابه مخالفة", "لدواعٍ معتبرة", "والفقرة الثانية منه", "والحكم بإنهاء خدمته"]) {
    assert.deepEqual(await check(`وفقاً للمادة 20 من نظام الخدمة المدنية. وعوقب بموجب المادة 21 من النظام ${on}.`), [[21, "ok"]], on);
  }
  // «اللائحة التنفيذية للنظام»: the bylaw of the law named.
  assert.deepEqual(await check(`وفقاً للمادة 227 من ${HR}. وتقضي المادة 231 من اللائحة التنفيذية للنظام بذلك.`), [[231, "ok"]]);
  // A number no named law has is still an invention, and a real name stays one.
  assert.deepEqual(await check(`وفقاً للمادة 227 من ${HR}. وأفردت المادة 987 من اللائحة لحالة الانقطاع حكماً.`), [[987, "not_found"]]);
  for (const name of ["النظام الأساسي للحكم", "اللائحة التنفيذية للموارد البشرية", "اللائحة التنفيذية للنظام الموحد للجمارك", "اللائحة الداخلية والمالية لجمعية الكشافة", "اللائحة التنفيذية لنظام العمل", "النظام الموحد للجمارك"]) {
    assert.equal(backReference(name), null, name);
  }
});

// 22 Dec 2026: one true article of each of the library's 4,429 laws was cited by the law's own name. Three kinds were refused.
test("a law is found by its own name whatever its title begins with, however many titles look like it, and in the plural too", async () => {
  const check = async (text: string, laws: Array<{ slug: string; title: string; status: string }>, given: Array<{ id: string; title: string }> = []) => {
    const articles = laws.map((l) => ({ id: `${l.slug}__art-14`, number: "14", law_slug: l.slug, status: "active" }));
    return (await checkCitations(lib({ laws, articles }).admin, documentRefs([text]), given)).map((c) => [c.status, c.library_id]);
  };
  const law = (slug: string, title: string) => ({ slug, title, status: "active" });
  // «قرار … — لائحة …»: some 370 titles are the decree's, then the name everyone cites.
  const users = [law("staff", "قرار مجلس الخدمة المدنية رقم (3) وتاريخ 20/09/1397ه — لائحة المستخدمين وسلم رواتب المستخدمين"), law("users", "لائحة المستخدمين")];
  const STAFF = "لائحة المستخدمين وسلم رواتب المستخدمين";
  assert.deepEqual(await check(`تنص المادة 14 من ${STAFF} على أن`, users), [["ok", "staff__art-14"]]);
  assert.deepEqual(await check("تنص المادة 14 من لائحة المستخدمين على أن", users), [["ok", "users__art-14"]], "the shorter name is still the other law's");
  assert.deepEqual(await check("تنص المادة 14 من لائحة الموانئ على أن", [law("ports", "أمر سامٍ رقم (5) وتاريخ 1/1/1420هـ — الموافقة على لائحة الموانئ")]), [["not_found", undefined]], "nor is the decision that approves it");
  // Last of all: a law by that very title, then a bylaw kept inside its law, stay what the name means.
  const twin = law("decree-hr", `قرار وزاري رقم (1) وتاريخ 1/1/1440هـ — ${HR}`);
  const [inside] = await check(`تنص المادة 231 من ${HR} على أن`, [{ ...twin, slug: "decree-hr" }]);
  assert.equal(inside[0], "ok");
  assert.ok(!String(inside[1]).startsWith("decree-hr"), "the bylaw inside its law, as before");
  const repealed = [{ slug: "old", title: "لائحة الموانئ", status: "repealed" }, law("decree-ports", "قرار وزاري رقم (1) وتاريخ 1/1/1440هـ — لائحة الموانئ")];
  assert.deepEqual(await check("تنص المادة 14 من لائحة الموانئ على أن", repealed), [["repealed", "old__art-14"]], "never the decree's copy in place of the law's own standing");
  assert.deepEqual(await check("تنص المادة 14 من نظام البريد على أن", [law("amend", "مرسوم ملكي رقم م/1 — تعديل نظام البريد")]), [["not_found", undefined]], "an amendment is not the law");
  // As a list of references names it: the whole title, with a hyphen for its dash, or the decree alone.
  for (const name of [users[0].title, users[0].title.replace("—", "-"), "قرار مجلس الخدمة المدنية رقم (3)"]) {
    const { admin } = lib({ laws: users, articles: [{ id: "staff__art-14", number: "14", law_slug: "staff", status: "active" }] });
    assert.deepEqual((await checkCitations(admin, cleanCited([{ law: name, article: 14, as_written: "نص" }]), [])).map((c) => [c.status, c.library_id]), [["ok", "staff__art-14"]], name);
  }
  assert.equal(sameLawKey("قرار مجلس الهيئة رقم (02 / 45 - 2) وتاريخ 1445/03/19ه باعتماد ضوابط العبث"), "قرار مجلس الهيئه", "a hyphen inside a number ends no name");
  // The name goes on past the word the reader stops at.
  assert.deepEqual(await check("تنص المادة 14 من لائحة التعليم عن بُعد على أن", [law("remote", "أمر سامي رقم (5643/م ب) — لائحة التعليم عن بُعد")]), [["ok", "remote__art-14"]]);
  assert.deepEqual(await check(`نظمت المادة 14 من ${STAFF} أوضاعاً لم تنظمها`, users, [{ id: "staff__art-14", title: `${users[0].title} — المادة 14 (مبدأ قضائي يستند لمادة)` }]), [["ok", "staff__art-14"]]);
  // «نظام المياه» stood past the first 200 of the 400 titles its letters bring.
  const many = Array.from({ length: 400 }, (_, i) => law(`w${i}`, `نظام المدينة رقم ${i}`));
  assert.deepEqual(await check("تنص المادة 14 من نظام المياه على أن", [...many, law("water", "نظام المياه")]), [["ok", "water__art-14"]]);
  // «اللوائح التنفيذية» kept as a law of its own.
  const civil = [law("civil-regs", "اللوائح التنفيذية لنظام الخدمة المدنية لعام 1397ه (الوظائف المستثناة)")];
  for (const word of ["اللوائح", "اللائحة"]) assert.deepEqual(await check(`تنص المادة 14 من ${word} التنفيذية لنظام الخدمة المدنية على أن`, civil), [["ok", "civil-regs__art-14"]], word);
});

// 22 Dec 2026: «وقررت المادة 10 من لائحة انتهاء الخدمة الحكم ذاته بعبارة …» was read as a law named «لائحة انتهاء الخدمة الحكم».
// The reader over 5,000 principles of the library did so some two hundred times, with these words among others.
test("a noun or a connecting word after a whole name begins the rest of the sentence; a title that holds one stays whole", async () => {
  const names = (text: string) => documentRefs([text]).map((c) => c.long ?? c.law);
  for (const law of ["لائحة انتهاء الخدمة", "نظام المرافعات الشرعية", "اللائحة التنفيذية للموارد البشرية في الخدمة المدنية"]) {
    for (const on of ["الحكم ذاته بعبارة", "القرار المطعون فيه", "الفقرة الثانية", "المدة المحددة", "المهلة ذاتها", "العذر المشروع", "الإجراء الواجب", "الجزاء المقرر", "السالف بيانها", "الموما إليها", "المتضمن وجوب الإبلاغ",
      "والتي تنص على", "والذي قرر", "ولعدم وجود عذر", "وليس فيها ما يمنع", "وبما لا يتعارض", "وقررت الدائرة", "ومفادها أن", "ولأن الغياب", "لكون الغياب بعذر", "لمخالفته الإجراءات", "بخصوص الإبلاغ", "ذاتها"]) {
      assert.deepEqual(names(`وقررت المادة 10 من ${law} ${on} في الواقعة`), [law], `${law} | ${on}`);
    }
  }
  for (const law of ["نظام حماية المستهلك", "لائحة الاعتراض على الأحكام", "نظام الإجراءات الجزائية"]) assert.equal(shortLawName(law), law);
  assert.deepEqual(names("المادة 5 من نظام حماية المستهلك يلزم المورد بالضمان"), ["نظام حماية المستهلك"], "a name may end with one of these words");
  // A word on no list, after a bylaw: only for an article the run was given, and only where no title goes on so.
  const laws = [{ slug: "end", title: "لائحة انتهاء الخدمة لعام 1423هـ", status: "active" }, { slug: "end-mil", title: "لائحة انتهاء الخدمة المؤقتة", status: "active" }];
  const articles = [{ id: "end__art-10", number: "10", law_slug: "end", status: "active" }];
  const check = async (on: string, given = [{ id: "end__art-10", title: "لائحة انتهاء الخدمة لعام 1423هـ — المادة 10" }]) =>
    (await checkCitations(lib({ laws, articles }).admin, documentRefs([`نظمت المادة 10 من لائحة انتهاء الخدمة ${on}`]), given)).map((c) => c.status);
  assert.deepEqual(await check("الأوضاع المتصلة بالانقطاع"), ["ok"]);
  assert.deepEqual(await check("الأوضاع المتصلة بالانقطاع", []), ["not_found"], "not given");
  for (const other of ["العسكرية", "الموحدة", "المؤقتة", "لدول مجلس التعاون", "والمعاشات"]) assert.deepEqual(await check(other), ["not_found"], other);
});

// 22 Dec 2026: studies were refused as «invented» for true articles, the law's name read together with the words of the
// sentence after it («… المعاملات المدنية لزوم الوفاء», «… المدنية بثبوت», «… المدنية الحد الفاصل»).
test("words of the sentence after a law's name do not hide an article the run was given, and never make one law pass for another", async () => {
  const laws = [
    { slug: "civil", title: "نظام المعاملات المدنية", status: "active" }, { slug: "marks", title: "نظام العلامات التجارية", status: "active" },
    { slug: "customs", title: "نظام الجمارك الموحد لدول مجلس التعاون", status: "active" }, { slug: "labor", title: "نظام العمل", status: "active" },
    { slug: "work-reg", title: "لائحة العمل الموحدة", status: "active" }, { slug: "papers", title: "دليل المعاملات التجارية الإلكترونية", status: "active" },
    // Titles that hold everyday words of a sentence, and a law kept under its name and its bylaw's.
    { slug: "hours", title: "ضوابط ساعات الدوام وتحديد أوقاته دون إخلال", status: "active" }, { slug: "sharia", title: "نظام المرافعات الشرعية ولائحته التنفيذية", status: "active" },
  ];
  const articles = [["387", "civil"], ["388", "civil"], ["494", "civil"], ["495", "civil"], ["5", "marks"], ["5", "labor"], ["5", "work-reg"], ["76", "sharia"]].map(([number, law_slug]) => ({ id: `${law_slug}__art-${number}`, number, status: "active", law_slug }));
  const given = [["civil", 387], ["civil", 388], ["civil", 494], ["marks", 5], ["labor", 5], ["work-reg", 5], ["sharia", 76]]
    .map(([slug, n]) => ({ id: `${slug}__art-${n}`, title: `${laws.find((l) => l.slug === slug)!.title} — المادة ${n}` }));
  const check = async (text: string, opts = {}, sent: typeof given = given) => checkCitations(lib({ laws, articles, ...opts }).admin, documentRefs([text]), sent);
  const short = async (text: string) => (await check(text)).map((c) => [c.article, c.status, c.law_title]);
  const CIVIL = "نظام المعاملات المدنية";
  assert.deepEqual(await short("تقرر المادة 387 والمادة 388 من نظام المعاملات المدنية لزوم الوفاء بالقرض عند طلب المقرض"), [[387, "ok", CIVIL], [388, "ok", CIVIL]]);
  const [one] = await check("بدونها لا تقوم مخالفة المادة 494 من نظام المعاملات المدنية بثبوت، وقد يتحول التقييم");
  assert.deepEqual(await short("تضع المادة 387 من نظام المعاملات المدنية الحد الفاصل بين القرض والهبة"), [[387, "ok", CIVIL]]);
  assert.deepEqual([one.status, one.law, one.cited], ["ok", CIVIL, `المادة 494 من ${CIVIL}`], "the list shows the law's name, not the sentence");
  // As the studies of 22 Dec went on after a name: a live run was refused for the first.
  for (const on of [
    "وتحديد بداية كل مدة", "وحدها", "ولا يثبت انطباقه", "وكان العقد بعد نفاذه", "دون بيان نصها", "أن الحكم في العربون", "عاماً بالنسبة إليه",
    "لا تنطبق", "لأنه غير نافذ", "يمنع الدائن من الرجوع", "قبل معرفة تاريخ العقد", "التي تنظم الوفاء", "الذي يسري على العقد",
  ]) assert.deepEqual(await short(`تقرر المادة 387 من نظام المعاملات المدنية ${on}`), [[387, "ok", CIVIL]], on);
  assert.deepEqual(await short("تنص المادة 76 من نظام المرافعات الشرعية ولائحته التنفيذية لزوم التبليغ"), [[76, "ok", "نظام المرافعات الشرعية ولائحته التنفيذية"]]);
  // Still refused: a number the law lacks, a true article the run was not given, and a law the library lacks.
  assert.deepEqual(await short("تقرر المادة 9000 من نظام المعاملات المدنية لزوم الوفاء بالقرض"), [[9000, "not_found", undefined]]);
  assert.deepEqual(await short("المادة 495 من نظام المعاملات المدنية لزوم الوفاء"), [[495, "not_found", undefined]]);
  assert.deepEqual((await check("المادة 387 من نظام المعاملات المدنية لزوم الوفاء", {}, [])).map((c) => c.status), ["not_found"]);
  assert.deepEqual(await short("المادة 387 من نظام المعاملات التجارية لزوم الوفاء بالقرض"), [[387, "not_found", undefined]]);
  // «لدول» makes it another law's name: no «ok».
  assert.deepEqual(await short("المادة 5 من نظام العلامات التجارية لدول مجلس التعاون"), [[5, "not_found", undefined]]);
  // A bylaw with a title of its own is read so too, never by a feminine word that may be more of its name.
  assert.deepEqual(await short("توجب المادة 5 من لائحة العمل الموحدة لزوم الإشعار"), [[5, "ok", "لائحة العمل الموحدة"]]);
  assert.deepEqual(await short("توجب المادة 5 من لائحة العمل الموحدة الخليجية لزوم الإشعار"), [[5, "not_found", undefined]]);
  // Nor is another country's law the Saudi one, though it has that number too.
  for (const theirs of [
    "قانون العمل لدولة الكويت", "قانون العمل بسلطنة عمان", "نظام العمل لمملكة البحرين", "قانون العمل بجمهورية مصر العربية", "قانون العمل الكويتي",
    // And a longer name that may be another law's: one more branch, a common law, a pair of words from another title.
    "نظام العمل الموحد", "نظام العمل والتأمينات", "نظام العمل والعمال",
     "نظام العلامات التجارية الإلكترونية",
  ]) {
    assert.deepEqual(await short(`المادة 5 من ${theirs}`), [[5, "not_found", undefined]], theirs);
  }
  assert.deepEqual((await check("المادة 387 من نظام المعاملات المدنية لزوم الوفاء", { fail: "laws" })).map((c) => c.status), ["unchecked"]);
});

// Owner v11 (20 Dec 2026), GRAPH-03: «نظام الأحداث ولائحته التنفيذية» gave ten of the law's articles and none of
// the bylaw's. The library keeps a bylaw's article beside the law's article, so whatever brings the one brings the other.
const found = (...ids: string[]) => ({
  sources: ids.map((id, n) => ({ sid: `S${n + 1}`, kind: "article" as const, title: `نظام الخدمة المدنية — ${id}`, text: "نص النظام" })),
  map: Object.fromEntries(ids.map((id, n) => [`S${n + 1}`, { kind: "article" as const, id, title: id, url: `/laws/x#${id}` }])),
});

test("a law's article comes with the bylaw's articles the library keeps under it", async () => {
  const { admin, reads } = lib();
  const before = found("civil-service-law__art-30", "other__art-1");
  const out = await withBylaws(admin, before, "إنهاء خدمة الموظف", go());
  assert.deepEqual(reads, ["article_regulations"], "one read for all the sources");
  const [first, second] = out.sources;
  assert.ok(first.text.startsWith(`نص النظام\n\n${BYLAW_HEADING}\n`));
  assert.match(first.text, /المادة \(226\)[\s\S]*المادة \(227\)[\s\S]*المادة \(231\)/, "in the bylaw's own order");
  assert.ok(!first.text.includes("نص ملغى"), "a repealed item is not sent as the rule in force");
  assert.ok(!first.text.includes("####"));
  assert.equal(second.text, "نص النظام", "an article with no bylaw is as it was");
  assert.deepEqual(out.map, before.map);
});

test("the bylaw's part is bounded, and what answers the question goes first into it", async () => {
  const long = "حشو ".repeat(BYLAW_TEXT_MAX);
  const extra = [item("300", "big__art-1", `المادة (300)\n${long}`), item("301", "big__art-1", "المادة (301)\nضوابط العمل عن بعد.")];
  ROWS.push(...extra);
  try {
    const out = await withBylaws(lib().admin, found("big__art-1"), "ضوابط العمل عن بعد", go());
    assert.match(out.sources[0].text, /ضوابط العمل عن بعد/);
    assert.ok(out.sources[0].text.length <= "نص النظام".length + BYLAW_HEADING.length + BYLAW_TEXT_MAX + HR.length + 20);
  } finally {
    ROWS.splice(-extra.length);
  }
});

test("the graph's own bylaw part gives way to the library's, its amendment summary stays; an item sent as its own source is not repeated", async () => {
  const fused = found("civil-service-law__art-30", "other__art-1");
  for (const x of fused.sources) x.text = `نص النظام\n\n${BYLAW_HEADING}\nالمادة (226) من الجراف\n\n«ملخص التعديل»:\nعُدلت المدة.`;
  const [read, unread] = (await withBylaws(lib().admin, fused, "", go())).sources;
  assert.ok(!read.text.includes("من الجراف") && read.text.includes("المادة (231)"), read.text);
  assert.ok(read.text.endsWith("«ملخص التعديل»:\nعُدلت المدة."));
  assert.equal(unread.text, fused.sources[1].text, "no rows of its own in the library: as the graph wrote it");
  const cut = found("civil-service-law__art-30");
  cut.sources[0].text = `نص النظام\n\n${BYLAW_HEADING}\nالمادة (226) مقطوع…`;
  const done = (await withBylaws(lib().admin, cut, "", go())).sources[0].text;
  assert.ok(!done.includes("مقطوع") && done.includes("المادة (231)") && done.split(BYLAW_HEADING).length === 2);
  const own = await regulationItems(lib().admin, `المادة 226 من ${HR}`, [], 3, go());
  const text = (await withBylaws(lib().admin, found("civil-service-law__art-30"), "", go(), own)).sources[0].text;
  assert.ok(!text.includes("المادة (226)") && text.includes("المادة (227)"));
});

test("each bylaw part is under its regulation's name, said once for items that follow each other", async () => {
  const text = (await withBylaws(lib().admin, found("civil-service-law__art-30"), "", go())).sources[0].text;
  assert.ok(text.includes(`${BYLAW_HEADING}\nمن ${HR}:\nالمادة (226)`), text);
  assert.equal(text.split(HR).length, 2);
  const extra = [
    item("5", "two__art-1", "**اللائحة التنفيذية:**\n#### المادة الخامسة:\nحكم أول."),
    item("9", "two__art-1", "#### المادة التاسعة:\nحكم ثان.", { id: "t2", ref: "اللائحة التنفيذية لطرق الاعتراض على الأحكام" }),
  ];
  ROWS.push(...extra);
  try {
    const two = (await withBylaws(lib().admin, found("two__art-1"), "", go())).sources[0].text;
    assert.ok(two.endsWith(`من ${HR}:\nالمادة الخامسة:\nحكم أول.\nمن اللائحة التنفيذية لطرق الاعتراض على الأحكام:\nالمادة التاسعة:\nحكم ثان.`), two);
  } finally {
    ROWS.splice(-extra.length);
  }
});

test("an earlier version folded under an item is not sent as the rule in force; a folded guide is", async () => {
  const past = "<details>\n<summary>📜 الإصدارات السابقة (يشمل نص اللائحة التنفيذية التاريخي)</summary>\n\nالمادة (1/115): نص تاريخي لم يعد سارياً.\n</details>";
  const extra = [
    item("1", "past__art-1", past),
    item("2", "past__art-1", `المادة (2/115): الحكم الساري.\n</details>\n\n${past}\n\n<details><summary>📊 جدول المستندات المطلوبة</summary>صورة الرخصة.</details>\n<details>\n<summary>📜 النص السابق</summary>\nمقطوع بلا نهاية`, { id: "p2" }),
    item("7", "gone__art-1", past, { id: "p3" }),
  ];
  ROWS.push(...extra);
  try {
    const before = found("past__art-1", "gone__art-1");
    before.sources[1].text = `نص النظام\n\n${BYLAW_HEADING}\n${past}`;
    const [live, gone] = (await withBylaws(lib().admin, before, "", go())).sources;
    assert.match(live.text, /المادة \(2\/115\): الحكم الساري\.[\s\S]*صورة الرخصة/);
    assert.doesNotMatch(live.text, /تاريخي|مقطوع|details|summary/);
    assert.equal(gone.text, "نص النظام", "nothing in force under it: the graph's old text goes too");
    const named = await regulationItems(lib().admin, `المادة 2 من ${HR}`, [], 3, go());
    assert.ok(named.length > 0 && named.every((i) => !/تاريخي/.test(i.text)));
  } finally {
    ROWS.splice(-extra.length);
  }
  assert.equal(dropPastVersions("نص بلا طيّات"), "نص بلا طيّات");
});

test("an unreadable table, or no article at all, leaves the answer as it was", async () => {
  const before = found("civil-service-law__art-30");
  assert.equal(await withBylaws(lib({ fail: "article_regulations" }).admin, before, "", go()), before);
  assert.equal(await withBylaws({ schema: () => { throw new Error("no"); } } as never, before, "", go()), before);
  const none = { sources: [], map: {} };
  const b = lib();
  assert.equal(await withBylaws(b.admin, none, "", go()), none);
  assert.deepEqual(b.reads, []);
});
