/**
 * sayeghGaps.test.ts — R9 «سدّ الفجوات», library only (owner 20 Dec 2026): a
 * targeted search for one gap an integrated-drafter run recorded.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/sayeghGaps.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { answersGap, gapQueries, gapQuestion, gapsPostWith, GAPS_COPY, missingNamed, type GapSearch } from "./sayeghGaps.ts";
import { articleRefs } from "./questionRefs.ts";
import { buildSources, type Retrieved } from "./retrieval.ts";

const RUN = "11111111-2222-4333-8444-555555555555";
const ME = "u-me";
const GAPS = ["لا نص على مدة الإشعار عند إنهاء العقد", "المادة 50 من نظام المحاكم التجارية التي استندت إليها المحكمة"];
const output = {
  title: "مذكرة", sections: [], requests: [], pipeline: "v2",
  lawyer_notes: { extraction: { items: [], gaps: GAPS, conflicts: [] }, skipped: [] },
};

type Row = Record<string, unknown>;
function fake(w: { run?: Row; sourceIds?: unknown; probeError?: boolean; tables?: string[] } = {}) {
  const chainOf = (table: string) => {
    const filters: Array<[string, unknown]> = [];
    let columns = "";
    const chain = {
      select: (c: string) => { columns = c; return chain; },
      eq: (c: string, v: unknown) => { filters.push([c, v]); return chain; },
      limit: () => chain,
      maybeSingle: () => chain,
      then: <A>(resolve: (v: { data: unknown; error: unknown }) => A) => {
        w.tables?.push(table);
        let data: unknown = null;
        let error: unknown = null;
        if (table === "ai_runs" && filters.some(([c, v]) => c === "user_id" && v === ME)) {
          data = columns.includes("source_ids") ? { source_ids: w.sourceIds ?? {} } : (w.run ?? { id: RUN, tool: "sayegh-v2", status: "succeeded", output });
        }
        if (table === "ai_run_stages" || table === "ai_prompts") data = [];
        if (table === "laws") { data = w.probeError ? null : [{ slug: "x" }]; error = w.probeError ? { code: "57014" } : null; }
        return Promise.resolve({ data, error }).then(resolve);
      },
    };
    return chain;
  };
  return { from: chainOf, schema: () => ({ from: chainOf }) } as never;
}

const found = (...list: Array<{ id: string; title: string; text: string; status?: "active" | "amended" | "repealed"; kind?: "article" | "principle" }>): Retrieved => ({
  sources: list.map((s, i) => ({ sid: `S${i + 1}`, kind: s.kind ?? "article", title: s.status === "repealed" ? `${s.title} (مادة ملغاة)` : s.title, text: s.text })),
  map: Object.fromEntries(list.map((s, i) => [`S${i + 1}`, { kind: s.kind ?? "article", id: s.id, title: s.title, url: `/laws/x#${s.id}`, ...(s.status ? { status: s.status } : {}) }])),
});
const NOTICE = { id: "a75", title: "نظام العمل — المادة 75", text: "إذا أراد أحد الطرفين إنهاء العقد وجب عليه إشعار الطرف الآخر كتابة قبل مدة لا تقل عن ستين يوماً", status: "amended" as const };
const NOISE = { id: "p9", title: "لائحة المواقف — المادة 4", text: "تحدد رسوم المواقف وأوقات العمل بها" };
const searching = (r: Retrieved, log: string[] = []): GapSearch => async (gap) => { log.push(gap); return r; };

test("G1 only the run's owner, and only a gap the run recorded", async () => {
  const log: string[] = [];
  const ok = await gapsPostWith(fake(), ME, RUN, 0, searching(found(NOTICE), log));
  assert.equal(ok.status, 200);
  assert.deepEqual(log, [GAPS[0]], "the words searched are the run's own");
  assert.equal((await gapsPostWith(fake(), "u-other", RUN, 0, searching(found(NOTICE), log))).status, 404);
  for (const i of [2, -1, 1.5, "0", null, undefined, { gap: 0 }]) {
    assert.equal((await gapsPostWith(fake(), ME, RUN, i, searching(found(NOTICE), log))).status, 404, String(i));
  }
  assert.equal(log.length, 1, "nothing else reached the library");
});

test("G2 a held, hidden or other tool's run searches nothing", async () => {
  const log: string[] = [];
  for (const run of [
    { id: RUN, tool: "sayegh-v2", status: "review", output },
    { id: RUN, tool: "sayegh-v2", status: "succeeded", output, user_hidden_at: "2026-12-20" },
    { id: RUN, tool: "contracts-pro", status: "succeeded", output },
  ]) assert.equal((await gapsPostWith(fake({ run }), ME, RUN, 0, searching(found(NOTICE), log))).status, 404);
  assert.deepEqual(log, []);
});

test("G3 a text is shown with its link, status and whether the drafter had it; noise is not", async () => {
  const r = await gapsPostWith(fake({ sourceIds: { S3: { id: "a75" } } }), ME, RUN, 0, searching(found(NOTICE, NOISE)));
  assert.deepEqual(r.body, {
    gap: GAPS[0],
    results: [{ kind: "article", title: NOTICE.title, text: NOTICE.text, url: "/laws/x#a75", status: "amended", match: "near", seen: true }],
    missing: [],
  });
});

test("G4 nothing that covers it: an empty list; a library that did not answer: an error, never «لا يوجد»", async () => {
  const none = await gapsPostWith(fake(), ME, RUN, 0, searching(found(NOISE)));
  assert.equal(none.status, 200);
  assert.deepEqual((none.body as { results: unknown[] }).results, []);
  const empty = await gapsPostWith(fake(), ME, RUN, 0, searching(found()));
  assert.equal(empty.status, 200);
  const down = await gapsPostWith(fake({ probeError: true }), ME, RUN, 0, searching(found()));
  assert.deepEqual(down, { status: 503, body: { error: GAPS_COPY.searchFailed } });
  const threw = await gapsPostWith(fake(), ME, RUN, 0, async () => { throw new Error("x"); });
  assert.equal(threw.status, 503);
  const slow = await gapsPostWith(fake(), ME, RUN, 0, searching(found()), (() => { let t = 0; return () => (t += 7900); })());
  assert.equal(slow.status, 503, "an empty answer that used the whole time is not «لا يوجد»");
});

test("G5 an article the gap names is told from the nearest text, and told when it is not there", () => {
  const named = { title: "نظام المحاكم التجارية — المادة 50", text: "نص المادة" };
  assert.equal(answersGap(GAPS[1], named), "named");
  assert.equal(answersGap(GAPS[1], { title: "نظام المحاكم التجارية — المادة الخمسون", text: "نص المادة" }), "named");
  assert.equal(answersGap(GAPS[1], { title: "نظام العمل — المادة 50", text: "أحكام الإجازات السنوية" }), null, "the same number of another law");
  assert.deepEqual(missingNamed(GAPS[1], [named]), []);
  // The law itself, not its bylaw or an older law whose name goes on: each has an article 77 of its own.
  const g77 = "المادة 77 من نظام العمل ونصها غير مرسل";
  for (const [title, want] of [
    ["نظام العمل — المادة 77", "named"],
    ["نظام العمل ولائحته التنفيذية — المادة 77", "named"],
    ["اللائحة التنفيذية لنظام العمل وملحقاتها لعام 1440ه — المادة 77", null],
    ["نظام العمل والعمال لعام 1389هـ — المادة 77", null],
  ] as const) {
    assert.equal(answersGap(g77, { title, text: "" }), want, title);
    assert.deepEqual(missingNamed(g77, [{ title, text: "" }]), want ? [] : ["المادة ٧٧ من نظام العمل"], title);
  }
  assert.deepEqual(missingNamed(GAPS[1], [{ title: "نظام المحاكم التجارية — المادة 16", text: "" }]), ["المادة ٥٠ من نظام المحاكم التجارية"]);
  assert.equal(answersGap(GAPS[0], NOTICE), "near");
  assert.equal(answersGap(GAPS[0], NOISE), null);
  assert.equal(answersGap("لم يُعثر على نص", NOISE), null, "a gap of no subject matches nothing");
});

test("G10 the library's own rows: their titles say «السابعة والسبعون», not «المادة 77»", async () => {
  const titles = new Map([
    ["labor-law", "نظام العمل"],
    ["labor-old", "نظام العمل والعمال لعام 1389هـ"],
    ["commercial-courts-law", "نظام المحاكم التجارية ولوائحه التنفيذية"],
    ["labor-bylaw", "قرار وزاري رقم (115921) وتاريخ 1446/08/19ه باعتماد اللائحة التنفيذية لنظام العمل"],
  ]);
  const row = (law_slug: string, n: number, number_text: string, status = "active") => ({ id: `${law_slug}__art-${n}`, number: String(n), number_text, status, text: "نص المادة", law_slug });
  const rows = [row("labor-law", 77, "السابعة والسبعون", "amended"), row("labor-law", 234, "الرابعة والثلاثون بعد المائتين"), row("labor-old", 77, "المادة السابعة والسبعون", "repealed"), row("commercial-courts-law", 16, "السادسة عشرة"), row("labor-bylaw", 5, "المادة (5)")];
  const library = buildSources(rows, [], titles);
  const ask = async (gap: string) => {
    const run = { id: RUN, tool: "sayegh-v2", status: "succeeded", output: { ...output, lawyer_notes: { ...output.lawyer_notes, extraction: { items: [], gaps: [gap], conflicts: [] } } } };
    const b = (await gapsPostWith(fake({ run }), ME, RUN, 0, searching(library))).body as { results: Array<{ url: string; match: string }>; missing: string[] };
    return { named: b.results.filter((r) => r.match === "named").map((r) => r.url.split("#")[1]), missing: b.missing };
  };
  for (const [gap, id] of [
    ["المادة 77 من نظام العمل ونصها غير مرسل", "labor-law__art-77"],
    ["نص المادة الرابعة والثلاثين بعد المائتين من نظام العمل", "labor-law__art-234"],
    ["المادة 16 من نظام المحاكم التجارية", "commercial-courts-law__art-16"],
    ["المادة 16 من نظام المحاكم التجارية ولوائحه التنفيذية", "commercial-courts-law__art-16"],
    ["المادة 5 من اللائحة التنفيذية لنظام العمل", "labor-bylaw__art-5"],
  ]) assert.deepEqual(await ask(gap), { named: [id], missing: [] }, gap);
  assert.deepEqual(await ask("المادة 78 من نظام العمل"), { named: [], missing: ["المادة ٧٨ من نظام العمل"] });
});

test("G9 the best text first, a repealed one last, five at most; two scattered words are no answer", async () => {
  const near = (id: string, text: string, status: "active" | "repealed" = "active") => ({ id, title: `نظام — ${id}`, text, status });
  const list = [
    near("weak", "الإشعار كتابي. ".padEnd(200, "س ") + "إنهاء العلاقة"),
    near("old", NOTICE.text, "repealed"),
    ...Array.from({ length: 6 }, (_, i) => near(`mid${i}`, "إشعار الطرف قبل إنهاء العقد")),
    near("best", NOTICE.text),
  ];
  const r = (await gapsPostWith(fake(), ME, RUN, 0, searching(found(...list)))).body as { results: Array<{ url: string }> };
  const ids = r.results.map((x) => x.url.split("#")[1]);
  assert.equal(ids.length, 5);
  assert.equal(ids[0], "best");
  assert.ok(!ids.includes("weak") && !ids.includes("old"), ids.join());
  // The live library's own case: the gap says «ميعاد», the law says «مدة»; two of three words, side by side.
  assert.equal(answersGap("لم يُعثر على نص بشأن ميعاد الاعتراض بالاستئناف", { title: "نظام المرافعات الشرعية — المادة 187", text: "مدة الاعتراض بطلب الاستئناف أو التدقيق ثلاثون يومًا" }), "near");
  // A gap that names one article and nothing else is answered by that article only.
  assert.equal(answersGap("المادة 77 من نظام العمل ونصها غير مرسل", { title: "جدول المخالفات لنظام العمل — المادة 5", text: "ساعات العمل" }), null);
});

test("G6 the searches are the gap's subject, not its framing", () => {
  const q = gapQueries("لم يُعثر في المصادر على نص بشأن ميعاد الاستئناف");
  assert.ok(q.length > 0 && q.length <= 4);
  assert.ok(q.join(" ").includes("الاستئناف"));
  assert.doesNotMatch(q.join(" "), /يعثر|المصادر|بشأن/);
  // The law's name ends where the law's name ends, whatever the drafter wrote after it.
  for (const [g, want] of [
    ["لم يُعثر على نص المادة الخامسة والسبعين من نظام العمل بشأن الإشعار", ["نظام العمل", 75]],
    ["المادة 77 من نظام العمل ونصها غير مرسل", ["نظام العمل", 77]],
    ["نص المادة 77 من نظام العمل المشار إليها في الحكم", ["نظام العمل", 77]],
    ["المادة 16 من نظام المحاكم التجارية غير مرفقة", ["نظام المحاكم التجارية", 16]],
    ["المادة 77 من نظام العمل (لم تُرسل)", ["نظام العمل", 77]],
  ] as const) {
    assert.deepEqual(articleRefs(gapQuestion(g), 8).map((r) => [r.law, r.article]), [want], g);
  }
  assert.doesNotMatch(gapQuestion("لم يُعثر في المصادر على نص بشأن ميعاد الاستئناف"), /يُعثر|المصادر/);
});

test("G9 each text found is signed as the library holds it, so the memo's next stage can take it back; without a key no text is", async () => {
  const signed: unknown[] = [];
  const reply = await gapsPostWith(fake(), ME, RUN, 0, searching(found({ ...NOTICE, status: "repealed" })), undefined, (t) => (signed.push(t), "sealed"));
  assert.deepEqual(signed, [{ kind: "article", id: NOTICE.id, title: NOTICE.title, url: "/laws/x#a75", text: NOTICE.text, sent: `${NOTICE.title} (مادة ملغاة)`, status: "repealed" }]);
  assert.equal("results" in reply.body && reply.body.results[0].token, "sealed");
  const plain = await gapsPostWith(fake(), ME, RUN, 0, searching(found(NOTICE)));
  assert.ok("results" in plain.body && !("token" in plain.body.results[0]));
});

const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");

test("G7 the route: signed in, the device rule, the library's switch, the drafter's own rule and a limit, all before the search; it charges nothing", () => {
  const route = read("app/api/v1/ai/runs/[id]/gaps/route.ts");
  const at = ["requireApiUser(", "enforceLibraryDevice(auth.user.id", "libraryGate({ accountLock: false })", "libraryAiAccess(SAYEGH_V2_TOOL)", "rateLimit(`ai-gaps:", "gapsPostWith("].map((s) => route.lastIndexOf(s));
  assert.ok(at.every((i) => i > 0), String(at));
  assert.deepEqual([...at].sort((a, b) => a - b), at);
  assert.doesNotMatch(route + read("lib/ai/sayeghGaps.ts"), /\.insert\(|\.update\(|\.rpc\(|ai_start_run|startRunWith/);
  assert.match(route, /"Cache-Control": "private, no-store"/);
});

test("G8 the screen: a button for each gap, approval by hand, and it never says the memo changed", () => {
  const panel = read("components/ai/sayegh/SayeghV2StagesPanel.tsx");
  assert.match(panel, /<SayeghGapsSearch runId=\{runId\} gaps=\{b\.gaps\}/);
  assert.match(panel, /s\.body\?\.kind === "extraction" && s\.body\.gaps\.length > 0 && <span/, "the folded stage says how many gaps it holds");
  const ui = read("components/ai/sayegh/SayeghGapsSearch.tsx");
  assert.match(ui, /t\.status === "repealed" \? " \(ملغاة\)" : ""/, "a repealed text is copied as repealed");
  assert.equal((ui.match(/isExcerpt\(t\)/g) ?? []).length, 2, "a long text is cut by the search: said on the card and in the copy");
  assert.match(ui, /\/api\/v1\/ai\/runs\/\$\{encodeURIComponent\(runId\)\}\/gaps/);
  assert.match(ui, /JSON\.stringify\(\{ gap: index \}\)/);
  assert.match(ui, /لم يجد البحث نصاً يغطي هذه النقطة/);
  assert.doesNotMatch(ui, /لا يوجد في المكتبة/, "a search says what it found, not what the library holds");
  assert.match(ui, /لم تتغيّر المذكرة/);
  assert.doesNotMatch(ui, /أُضيف(?:ت)? إلى المذكرة|عُدّلت المذكرة/);
});
