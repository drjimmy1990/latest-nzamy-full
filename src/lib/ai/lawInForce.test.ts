/** Release 37: a law issued and not yet in force, and the law that governs a private contract. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkCitations } from "./citationCheck.ts";
import { citationVerdictAr, clientReferenceNoticeAr, PENDING_AR } from "./citationLabels.ts";
import { cautionAr, statusPill } from "./citationStatus.ts";
import { hijriToday, startsLater } from "./lawInForce.ts";
import { concepts, isPrivateContract, issueConcepts } from "./questionSearch.ts";
import { inForceFirst, isPrivateCase, retrieveLibrary, withGoverningLaw } from "./retrieval.ts";
import { unverifiedCount } from "./reviewStages.ts";
import { referencesToCheck } from "./sectionDocument.ts";

type Row = Record<string, unknown>;
const TODAY = 14480712;
const SUPPLY =
  "تعاقدت شركة المثال الأول مع مؤسسة المثال الثاني على توريد أثاث مكتبي بقيمة ١٢٠٬٠٠٠ ريال، ودفعت نصف القيمة عند التوقيع. تأخر التسليم ستين يوماً عن الموعد المتفق عليه، وسُلِّمت كمية أقل، وتطالب الشركة بإكمال التوريد أو رد ما دُفع مع التعويض عن التأخير.";

test("startsLater: the recorded day decides, whatever the stored status still says", () => {
  assert.equal(startsLater({ status: "deferred_effective", effective_date_hijri: "1448/12/07" }, TODAY), "1448/12/07هـ");
  // Its day has come; the row was not updated.
  assert.equal(startsLater({ status: "deferred_effective", effective_date_hijri: "1448/06/24" }, TODAY), null);
  assert.equal(startsLater({ status: "deferred_effective", effective_date_hijri: "1448/07/12" }, TODAY), null);
  // Not marked, and its day is ahead.
  assert.equal(startsLater({ status: "active", effective_date_hijri: "1449/01/26" }, TODAY), "1449/01/26هـ");
  assert.equal(startsLater({ status: "deferred_effective", effective_date_hijri: null }, TODAY), "");
  assert.equal(startsLater({ status: "active", effective_date_hijri: null }, TODAY), null);
  assert.equal(startsLater({ status: "repealed", effective_date_hijri: "1449/01/26" }, TODAY), null);
  // A runtime with no Hijri calendar goes by the status.
  assert.equal(startsLater({ status: "deferred_effective", effective_date_hijri: "1448/06/24" }, null), "");
  assert.equal(hijriToday(new Date(2026, 11, 21)), 14480712);
});

test("isPrivateContract: a contract or a debt, not a word about contracts, employment or marriage", () => {
  for (const q of [SUPPLY, "أقرض موكلي صديقه ٨٠ ألف ريال والآن ينكر المقترض الدين", "تعاقد موكلي مع مؤسسة على صيانة", "فسخ عقد الإيجار بعد إيداع شيك الضمان"]) assert.equal(isPrivateContract(q), true, q);
  // The other contracts the civil law names, told with none of the words above.
  for (const q of [
    "كفل موكلي صديقه لدى مكتب، ويطالبه المكتب بالمبلغ كله", "هل يرجع الدائن على الكفيل أولاً؟", "وهب والدي أرضه لأخي، هل له الرجوع في الهبة؟",
    "سلّم موكلي ماله لشخص مقابل نسبة من الربح فخسره", "أعار جاره سيارته فأتلفها، ما حكم الإعارة؟", "أودع موكلي بضاعة لدى مستودع فتلفت", "تجاوز الوكيل حدود الوكالة", "يماطل المدين في السداد", "ترك المستأجر المحل قبل المدة", "توقف المقاول عن البناء",
    "هل ترد القاعة العربون؟", "أنجز التصميم ولم يستلم أتعابه", "حفر جار موكلي أساساته فتشقق الجدار", "من يتحمل أضرار تسرب المياه؟", "حوّل موكلي مبلغاً بالخطأ إلى حساب شخص لا يعرفه",
  ]) assert.equal(isPrivateContract(q), true, q);
  // Every lawyer writes «موكلي»; a worker's sponsor and an investment fund are other laws' subjects.
  for (const q of ["ما حق موكلي في الاطلاع على ملف القضية؟", "رفض الكفيل نقل خدمات العامل", "ترخيص صندوق الاستثمار", "رسوم الحساب الجاري", "العمل جارٍ على إصدار الترخيص", "حماية المستثمر الأجنبي"]) assert.equal(isPrivateContract(q), false, q);
  // A debtor, a guarantor or a harm told of in another law's own business: enforcement, a cheque, a bankruptcy, a decision of the state.
  for (const q of [
    "بيد موكلي سند تنفيذي والمدين يخفي أمواله، ما الذي يملكه قاضي التنفيذ؟", "وقع موكلي كفيلاً على سند لأمر ولم يسدد المدين", "شيك بدون رصيد والمدين مسافر",
    "ترتيب الدائنين في الإفلاس", "أصابه ضرر من القرار الإداري بإغلاق المحل", "أصيب العامل وتضرر ظهره في إصابة عمل",
  ]) assert.equal(isPrivateContract(q), false, q);
  assert.equal(isPrivateContract("أقرض موكلي صديقه مبلغاً بموجب سند لأمر، والقرض لم يسدد"), true, "a loan is a loan, whatever paper it is on");
  for (const q of ["التعاقد", "فصل صاحب العمل موظفاً بعقد محدد المدة، ما التعويض؟", "توثيق عقد الزواج", "عقوبة تزوير محرر رسمي"]) assert.equal(isPrivateContract(q), false, q);
});

test("issueConcepts: a story is searched by its legal terms, a short question by its own words", () => {
  const drawn = issueConcepts(SUPPLY, ["عقد التوريد", "التعويض عن التأخير"]).map((c) => c.words[0]);
  assert.deepEqual(drawn, ["عقد", "التوريد", "التعويض", "التأخير"]);
  assert.deepEqual(issueConcepts("ما مدة الإجازة السنوية؟", ["إجازة العامل"]), concepts("ما مدة الإجازة السنوية؟"));
  assert.deepEqual(issueConcepts(SUPPLY, []), concepts(SUPPLY));
});

const hit = (law_slug: string, n: number, extra: Row = {}) => ({ id: `${law_slug}-${n}`, law_slug, ...extra });
const TITLES: Record<string, string> = {
  "civil-transactions-law": "نظام المعاملات المدنية",
  "gov-1": "نظام المنافسات و المشتريات الحكومية",
  "gov-2": "اللائحة التنفيذية لنظام المنافسات والمشتريات الحكومية",
  "gov-3": "القرار الوزاري واللائحة التنفيذية لنظام المنافسات والمشتريات الحكومية",
  "offplan": "نظام بيع وتأجير مشروعات عقارية على الخارطة",
  "accounts": "الاستفسارات عن مواضيع المحاسبة والمراجعة", "evidence": "نظام الإثبات", "labour": "نظام العمل", "papers": "نظام الأوراق التجارية",
  "guide-1": "الدليل الإرشادي لأمناء الإفلاس - الجزء الأول", "guide-2": "الدليل الإرشادي لمكافحة غسل الأموال",
  a: "لائحة شركات الطيران", b: "نموذج عقد التوريد العسكري", c: "دليل المزادات", d: "سياسة المشاركة الصناعية", e: "نظام الشركات",
};
const LOAN = "أقرض موكلي صديقه ٨٠ ألف ريال بتحويل بنكي دون كتابة، والآن ينكر المقترض الدين ويقول إن المبلغ هبة. كيف يطالب موكلي بالمبلغ؟";
const OFFPLAN = "اشترت موكلتي وحدة عقارية على الخارطة من مطور عقاري، وتأخر التسليم سنتين عن الموعد. ما حقها في استرداد ما دفعته والتعويض؟";
const PROCUREMENT = "تأخر المقاول في تنفيذ مشروع لوزارة بموجب عقد حكومي، وتريد الجهة الحكومية فرض غرامة التأخير. ما الحدود النظامية للغرامة؟";
const opts = { law: "civil-transactions-law", places: 8, question: SUPPLY, title: (s: string) => TITLES[s] ?? "" };
const own = [107, 170, 165, 171, 179, 466].map((n) => hit("civil-transactions-law", n));

test("withGoverningLaw: leads only when the search found no subject", () => {
  const scattered = ["a", "b", "c", "d", "e", "gov-1"].map((s) => hit(s, 1));
  assert.deepEqual(withGoverningLaw(scattered, own, opts).map((h) => h.id), [...own.slice(0, 5).map((h) => h.id), ...scattered.map((h) => h.id)]);
  // Three articles of one law are a subject: a contract of its own law stays with it.
  const offplan = [hit("offplan", 1), hit("a", 1), hit("offplan", 2), hit("b", 1), hit("offplan", 3)];
  assert.deepEqual(withGoverningLaw(offplan, own, { ...opts, question: OFFPLAN }), offplan);
  // So are three texts of one family, whatever each is called.
  const procurement = [hit("gov-1", 4), hit("a", 1), hit("gov-2", 7), hit("gov-3", 9)];
  assert.deepEqual(withGoverningLaw(procurement, own, { ...opts, question: PROCUREMENT }), procurement);
  // The law is already there with other articles of it (a suretyship brought the prize, the public property and
  // the legal person): the nearest to the question still lead, and what was found keeps the places after them.
  const there = [hit(opts.law, 24), hit("a", 1), hit(opts.law, 25), hit(opts.law, 406), hit("b", 1)];
  assert.deepEqual(withGoverningLaw(there, own, opts), [...own.slice(0, 5), ...there]);
  // One of its articles was found: it is not written twice.
  const mixed = withGoverningLaw([hit("a", 1), own[1], hit("b", 1)], own, opts).map((h) => h.id);
  assert.equal(new Set(mixed).size, mixed.length);
  assert.deepEqual(withGoverningLaw(scattered, [], opts), scattered);
  // Articles that already lead count.
  assert.equal(withGoverningLaw(scattered, own, { ...opts, held: 2 }).filter((h) => h.law_slug === opts.law).length, 3);
});

test("withGoverningLaw: three articles of a law the question does not name lead, and the nearest civil articles follow", () => {
  const ids = (rows: ReadonlyArray<{ id: string }>) => rows.slice(0, 8).map((h) => h.id);
  const three = own.slice(0, 3);
  // Nothing tells the search writer's stray wording (accountants' questions over a «تحويل بنكي») from a special law told in
  // other words («سند لأمر»: نظام الأوراق التجارية; «قرار إداري»: ديوان المظالم): neither is put out, and neither is alone.
  const accounts = [hit("a", 1), hit("accounts", 20), hit("b", 1), hit("accounts", 52), hit("c", 1), hit("accounts", 13), hit("d", 1), hit("e", 1)];
  const out = withGoverningLaw(accounts, own, { ...opts, question: LOAN });
  assert.deepEqual(ids(out), ids([...accounts.slice(0, 5), ...three]));
  assert.deepEqual(out.slice(8), accounts.slice(5), "nothing is lost");
  const papers = [118, 87, 88].map((n) => hit("papers", n)).concat([hit("a", 1), hit("b", 1), hit("papers", 6), hit("papers", 11), hit("c", 1)]);
  assert.deepEqual(ids(withGoverningLaw(papers, own, { ...opts, question: "وقع موكلي كفيلاً على سند لأمر ولم يسدد المدين. ما حقوق حامل السند؟" })), ids([...papers.slice(0, 5), ...three]));
  // One law in every place, as the writer asked for «نظام الإثبات» over a suretyship.
  const labour = [77, 84, 85, 87, 80, 109, 74, 75].map((n) => hit("labour", n));
  assert.deepEqual(ids(withGoverningLaw(labour, own, { ...opts, question: "ما التعويض عن إنهاء العقد لسبب غير مشروع؟" })), ids([...labour.slice(0, 5), ...three]));
  // Fewer were found than there are places: the civil law fills them, to its five at most.
  const proof = [1, 2, 3].map((n) => hit("evidence", n));
  assert.deepEqual(ids(withGoverningLaw(proof, own, { ...opts, question: LOAN })), ids([...proof, ...own.slice(0, 5)]));
});

test("inForceFirst: a law not yet in force stands between those in force and the repealed ones, unless it is the one asked about", () => {
  const rows = [hit("new", 1), hit("old", 1), hit("live", 1)];
  const pending = new Map([["new", "1448/12/07هـ"]]);
  assert.deepEqual(inForceFirst(rows, new Set(["old"]), null, pending).map((r) => r.law_slug), ["live", "new", "old"]);
  assert.deepEqual(inForceFirst(rows, new Set(["old"]), "new", pending).map((r) => r.law_slug), ["new", "live", "old"]);
});

// ── the whole retrieval ──

const LAWS: Row[] = [
  { slug: "civil-transactions-law", title: "نظام المعاملات المدنية", status: "active" },
  { slug: "commercial-transactions-law-1448h", title: "نظام المعاملات التجارية", status: "deferred_effective", effective_date_hijri: "1499/12/07" },
  { slug: "old-law", title: "نظام قديم", status: "repealed" },
  ...["a", "b", "c", "d", "e", "f", "g"].map((slug) => ({ slug, title: `لائحة ${slug}`, status: "active" })),
];
const graphHit = (law: string, n: number): Row => ({ kind: "article", id: `${law}__${n}`, law_slug: law, article_number: n, status: "active", title: `${LAWS.find((l) => l.slug === law)!.title} — المادة ${n}`, url: `/laws/${law}#${n}`, text: `المادة ${n} من ${law}` });

function admin(main: Row[], inside: Row[]) {
  const calls: Row[] = [];
  const chain = (table: string) => {
    const ops: Array<[string, unknown, unknown]> = [];
    const c: Record<string, unknown> = {};
    for (const op of ["select", "in", "eq", "ilike", "order", "limit", "range", "textSearch", "or", "neq", "not", "is", "filter", "abortSignal"]) c[op] = (a: unknown, b: unknown) => (ops.push([op, a, b]), c);
    c.then = (ok: (v: unknown) => unknown) => {
      const slugs = ops.find(([op, col]) => op === "in" && col === "slug")?.[2] as string[] | undefined;
      return Promise.resolve({ data: table === "laws" && slugs ? LAWS.filter((l) => slugs.includes(String(l.slug))) : [], error: null }).then(ok);
    };
    return c;
  };
  return {
    calls,
    client: {
      schema: () => ({ from: chain, rpc: () => ({ abortSignal: () => Promise.resolve({ data: { ranked: true, rows: [] }, error: null }) }) }),
      rpc: (_fn: string, args: Row) => {
        calls.push(args);
        return { abortSignal: () => Promise.resolve({ data: { ready: true, articles: args.p_law_slug ? inside : main, principles: [], decrees: [], feqh: [] }, error: null }) };
      },
    },
  };
}
const graph = { useGraph: true, queryEmbedding: "[0.1]", modelId: "m" };

test("a supply dispute: the civil law leads, and the law about to start is last and marked with its day", async () => {
  const main = [graphHit("commercial-transactions-law-1448h", 63), ...["a", "b", "c", "d", "e", "f", "g"].map((l) => graphHit(l, 1))];
  const inside = [107, 170, 165, 171, 179, 466].map((n) => graphHit("civil-transactions-law", n));
  const { client, calls } = admin(main, inside);
  const out = await retrieveLibrary(client as never, ["عقد التوريد"], { laws: 8, principles: 0 }, { question: SUPPLY }, undefined, graph);
  const ids = out.sources.map((s) => out.map[s.sid].id);
  assert.deepEqual(ids.slice(0, 5), inside.slice(0, 5).map((h) => h.id));
  assert.equal(ids.length, 8);
  assert.equal(ids[7], "commercial-transactions-law-1448h__63");
  assert.match(out.sources[7].title, /\(لم يبدأ نفاذه بعد، يُعمل به من 1499\/12\/07هـ، فلا يحكم واقعة قبل ذلك\)$/);
  assert.equal(out.map[out.sources[7].sid].status, "pending");
  assert.equal(out.map[out.sources[7].sid].title, "نظام المعاملات التجارية — المادة 63");
  assert.equal(out.map[out.sources[0].sid].status, "active");
  // By meaning alone: the search writer's words do not reach it.
  const second = calls.find((c) => c.p_law_slug === "civil-transactions-law")!;
  assert.deepEqual([second.p_tsqueries, second.p_limit_principles], [[], 0]);
});

test("v14: a loan's memo that mentions an article and another law still brings the civil law's own articles", async () => {
  LAWS.push({ slug: "evidence-law", title: "نظام الإثبات", status: "active" });
  const memo = "التزام المقترض برد القرض عند حلول الأجل. حجية المحرر العادي من المادة 29 العامة وفق نظام الإثبات. فإن النظام يقرر أنه إذا اتفق الطرفان على أجل السداد";
  const main = [29, 30, 25, 39, 40, 41, 42, 43].map((n) => graphHit("evidence-law", n));
  const inside = [388, 387, 176, 188].map((n) => graphHit("civil-transactions-law", n));
  const lawsOf = async (wholeCase: boolean) => {
    const { client, calls } = admin(main, inside);
    const out = await retrieveLibrary(client as never, ["ثبوت القرض"], { laws: 8, principles: 0 }, { question: memo, ...(wholeCase ? { wholeCase } : {}) }, undefined, graph);
    return { civil: Object.values(out.map).filter((m) => m.id.startsWith("civil-")).length, all: out.sources.length, scoped: calls.map((c) => c.p_law_slug) };
  };
  const asked = await lawsOf(false);
  assert.equal(asked.civil, 0, "a question that names a law and an article is answered as before");
  const memoRun = await lawsOf(true);
  assert.deepEqual([memoRun.civil, memoRun.all], [3, 8]);
  assert.deepEqual(memoRun.scoped.sort(), [null, "civil-transactions-law"].sort(), "the case itself is searched in the whole library");
});

test("v14: an official's dismissal, or a crime in a city, is no private contract, and brings no civil law into its memo", async () => {
  const dismissal = "أُنهيت خدمة موكلي للانقطاع وهو منوّم في مستشفى المدينة، وأيدت المحكمة الإدارية بديوان المظالم القرار، وله ضرر منه";
  assert.equal(isPrivateContract(dismissal), true, "one word of the story says a debtor, another a harm");
  assert.equal(isPrivateCase(dismissal), false);
  assert.equal(isPrivateCase("ضُبط المتهم في المدينة المنورة ومعه المضبوطات"), false);
  assert.equal(isPrivateCase("أقرض موكلي المدعى عليه خمسين ألف ريال ولم يسدد"), true);
  const main = [8, 64, 66, 46, 60, 30, 31, 32].map((n) => graphHit("a", n));
  const { client, calls } = admin(main, [302, 304].map((n) => graphHit("civil-transactions-law", n)));
  const out = await retrieveLibrary(client as never, ["إنهاء الخدمة"], { laws: 8, principles: 0 }, { question: dismissal, wholeCase: true }, undefined, graph);
  assert.equal(calls.length, 1);
  assert.equal(Object.values(out.map).some((m) => m.id.startsWith("civil-")), false);
});

test("no second search for a question about anything else, or with no vector", async () => {
  for (const [question, options] of [["ما مدة الإجازة السنوية للعامل؟", graph], [SUPPLY, { useGraph: true }]] as const) {
    const { client, calls } = admin([graphHit("a", 1)], []);
    await retrieveLibrary(client as never, ["عبارة بحث"], { laws: 8, principles: 0 }, { question }, undefined, options);
    assert.equal(calls.filter((c) => c.p_law_slug === "civil-transactions-law").length, 0, question);
  }
});

test("an article of a repealed law is marked, though its own row reads active", async () => {
  const { client } = admin([graphHit("a", 1), graphHit("old-law", 5)], []);
  const out = await retrieveLibrary(client as never, ["الترخيص"], { laws: 8, principles: 0 }, { question: "ما حكم الترخيص؟" }, undefined, graph);
  assert.match(out.sources[1].title, /\(من نظام ملغى\)$/);
  assert.equal(out.map[out.sources[1].sid].status, "repealed");
});

// ── the check of a finished document, and what the screens say ──

function library(laws: Row[], articles: Row[]) {
  const from = (table: string) => {
    const c: Record<string, unknown> = {};
    for (const op of ["select", "ilike", "in", "eq", "limit", "order"]) c[op] = () => c;
    c.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: table === "laws" ? laws : table === "articles" ? articles : [], error: null }).then(ok);
    return c;
  };
  return { schema: () => ({ from }) };
}
const ref = { law: "نظام المعاملات التجارية", article: 63, as_written: "المادة 63 من نظام المعاملات التجارية" };

test("checkCitations: an article of a law not yet in force is «pending», of a repealed law «repealed»; one in force is preferred", async () => {
  const later = { slug: "new", title: "نظام المعاملات التجارية", status: "deferred_effective", effective_date_hijri: "1499/12/07" };
  const row = (law_slug: string) => ({ id: `${law_slug}-63`, number: 63, status: "active", law_slug });
  assert.equal((await checkCitations(library([later], [row("new")]) as never, [ref]))[0].status, "pending");
  const old = { slug: "old", title: "نظام المعاملات التجارية", status: "repealed" };
  assert.equal((await checkCitations(library([old], [row("old")]) as never, [ref]))[0].status, "repealed");
  const live = { slug: "live", title: "نظام المعاملات التجارية", status: "active" };
  const both = (await checkCitations(library([later, live], [row("new"), row("live")]) as never, [ref]))[0];
  assert.deepEqual([both.status, both.library_id], ["ok", "live-63"]);
});

test("no screen calls a pending article «سارية»", () => {
  const check = { cited: ref.as_written, law: ref.law, article: 63, status: "pending" as const };
  assert.equal(citationVerdictAr(check), PENDING_AR);
  assert.equal(statusPill("pending")?.label, "لم يبدأ نفاذها");
  assert.match(cautionAr("pending")!, /النظام الساري/);
  assert.match(cautionAr("amended")!, /عُدّلت هذه المادة/);
  assert.equal(cautionAr("active"), null);
  assert.equal(unverifiedCount([check, { ...check, status: "ok" }]), 1);
  assert.match(clientReferenceNoticeAr([{ ...check, origin: "document" }])!, /لم يبدأ نفاذ نظامها بعد/);
  assert.deepEqual(referencesToCheck([{ kind: "article", title: "نظام المعاملات التجارية — المادة 63", status: "pending" } as never], []), [`نظام المعاملات التجارية — المادة 63: ${PENDING_AR}`]);
});
