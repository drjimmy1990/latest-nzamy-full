/**
 * Owner v10 (R29 Q5, 19 Dec 2026): seven documents named in their law's list
 * are files of their own in the library. Their name opens that file, from the
 * card, from the law's «التشريعات الفرعية» tab and from a search hit; with no
 * such file in the library now, the name is plain text as before.
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/library/separateDocuments.test.ts
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { SEPARATE_DOCUMENT_SLUGS, readSeparateDocuments, separateDocumentNamed, separateDocumentsOf } from "./separateDocuments.ts";
import { subLegislationDocument } from "../../app/laws/catalogueCardLabels.ts";
import { hasAllOption, regulationOptions, visibleRegulationOptions } from "../../app/laws/[slug]/_regulation-options.ts";
import { subLegislationBarOptions } from "../../app/laws/[slug]/_regulation-items.ts";
import { rankLawTitleCandidates } from "../../app/api/library/search/searchPlan.ts";
import { callRoute, calledWith, fakeSupabase, loadRoute, type FakeAnswer } from "../ai/routeHarness.test-helper.ts";

const BROKERAGE = "real-estate-brokerage-law";
const AUCTIONS = { name: "اللائحة التنظيمية للمزادات العقارية", slug: "real-estate-auctions-regulation" };
const CONSULTANCY = { name: "اللائحة التنظيمية للاستشارات والتحليلات العقارية", slug: "real-estate-consultancy-analysis-regulation" };
const all = new Set(SEPARATE_DOCUMENT_SLUGS);

test("the seven names and their own files, only those that are in the library now", () => {
  assert.equal(SEPARATE_DOCUMENT_SLUGS.length, 7);
  assert.equal(all.size, 7);
  assert.deepEqual(separateDocumentsOf(BROKERAGE, all), [AUCTIONS, CONSULTANCY]);
  assert.deepEqual(separateDocumentsOf(BROKERAGE, new Set([CONSULTANCY.slug])), [CONSULTANCY]);
  assert.deepEqual(separateDocumentsOf(BROKERAGE, new Set()), []);
  assert.equal(separateDocumentsOf("real-estate-contributions-law", all).length, 3);
  assert.deepEqual(separateDocumentsOf("personal-data-protection-law", all).map((d) => d.slug), ["regulation-1517-1445-08-19"]);
  assert.deepEqual(separateDocumentsOf("nazaha-anti-corruption-commission-law", all).map((d) => d.slug), ["financial-administrative-corruption-control-restructuring-1441"]);
  assert.deepEqual(separateDocumentsOf("labor-law", all), []);
});

test("a name is matched whole: a year or a decree bracket may differ, a sibling never matches", () => {
  const docs = [AUCTIONS, CONSULTANCY];
  assert.equal(separateDocumentNamed(docs, "اللائحة التنظيمية للمزادات العقارية لعام 1445هـ"), AUCTIONS);
  assert.equal(separateDocumentNamed(docs, "اللائحة التنظيمية للمزادات العقاريه (قرار رقم 2 وتاريخ 1445/1/1هـ)"), AUCTIONS);
  assert.equal(separateDocumentNamed(docs, "اللائحة التنظيمية"), null);
  assert.equal(separateDocumentNamed(docs, "اللائحة التنفيذية لنظام الوساطة العقارية"), null);
  assert.equal(separateDocumentNamed(docs, ""), null);
});

test("the card: the name as it is shown, short or full, finds its file", () => {
  const base = "نظام المزادات";
  const doc = { name: "لائحة المعارض لنظام المزادات", slug: "expo" };
  assert.equal(subLegislationDocument(base, doc.name, [doc])?.slug, "expo");
  assert.equal(subLegislationDocument(base, "لائحة المعارض", [doc])?.slug, "expo");
  assert.equal(subLegislationDocument(base, "لائحة أخرى", [doc]), null);
  assert.equal(subLegislationDocument(base, doc.name, undefined), null);
});

test("only {name, slug} pairs are read from an answer; a slug that is no plain slug is no link", () => {
  assert.deepEqual(readSeparateDocuments([AUCTIONS, { name: "x" }, { slug: "y" }, null, { name: "ز", slug: "//evil.example" }, { name: " ", slug: "a" }]), [AUCTIONS]);
  assert.deepEqual(readSeparateDocuments(undefined), []);
});

test("the tab: the files come after the regulations stored in the law, as links, never as «الكل»", () => {
  const stored = { instruments: [{ ref: "A", label: "اللائحة التنفيذية" }], index: [{ name: "اللائحة التنفيذية", entries: [{ card: [0, 0] as [number, number] }] }] };
  const options = regulationOptions(stored, [AUCTIONS, CONSULTANCY]);
  assert.deepEqual(options.map((o) => [o.kind, o.label]), [["merged", "اللائحة التنفيذية"], ["separate", AUCTIONS.name], ["separate", CONSULTANCY.name]]);
  assert.deepEqual(subLegislationBarOptions("regulation", options)?.length, 3);
  assert.equal(subLegislationBarOptions("all", options), null);
  // One stored regulation and one file: the row shows, so the file can be opened.
  assert.equal(subLegislationBarOptions("regulation", regulationOptions(stored, [AUCTIONS]))?.length, 2);
  // Files only: no «الكل», and one is enough for the row.
  const only = regulationOptions({}, [AUCTIONS]);
  assert.equal(hasAllOption(only), false);
  assert.equal(subLegislationBarOptions("regulation", only)?.length, 1);
  // The day its text is stored in the law under that name, the stored one stands alone.
  assert.deepEqual(regulationOptions({ instruments: [{ ref: "B", label: AUCTIONS.name }] }, [AUCTIONS]).map((o) => o.kind), ["merged"]);
  // «عرض المزيد» never hides a file behind three others without counting it.
  assert.equal(visibleRegulationOptions(regulationOptions({ legacyNames: ["1", "2", "3"] }, [AUCTIONS]), false, null).length, 3);
});

// ── The server's answers ────────────────────────────────────────────────────

const PARENT = { slug: BROKERAGE, title: "نظام الوساطة العقارية", type: "نظام", status: "active", section_code: "07", has_merged_regulation: true,
  merged_regulations: [{ name: "اللائحة التنفيذية لنظام الوساطة العقارية" }, { name: AUCTIONS.name }, { name: CONSULTANCY.name }], merged_regulation_names: [] };
const FILE = { slug: AUCTIONS.slug, title: "لائحة المزادات العقارية الصادرة عن الهيئة", type: "لائحة", description: "وصف", section_code: "07", status: "active" };

type Mode = "present" | "absent" | "failed";
function library(mode: Mode, isFiles = (q: Parameters<FakeAnswer>[0]) => q.table === "laws" && q.calls.some(([m, c, v]) => m === "in" && c === "slug" && Array.isArray(v) && v.includes(AUCTIONS.slug))) {
  const { log } = fakeSupabase(null, (q) => {
    if (isFiles(q)) return mode === "failed" ? { error: { message: "down" } } : { data: mode === "present" ? [FILE] : [] };
    if (q.table === "laws" && calledWith(q, "eq", "has_merged_regulation", true)) return { data: [PARENT] };
    if (q.op === "rpc") return { error: { code: "PGRST202", message: "no function" } };
    return { data: [] };
  });
  const harness = globalThis.__nzRouteHarness as unknown as Record<"session" | "service", Record<string, unknown>>;
  for (const c of [harness.session, harness.service]) c.schema = () => c;
  return { log, files: () => log.filter(isFiles), client: harness.service };
}

/** Both catalogues are kept for a minute: each case starts two minutes after the last. */
let minutes = 0;
const later = (t: test.TestContext) => {
  minutes += 2;
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 19) + minutes * 60_000 });
};

test("one read a minute for all seven; a failed read is an empty answer, logged, and read again", async (t) => {
  later(t);
  const warn = t.mock.method(console, "warn", () => {});
  const { separateDocumentsInLibrary } = (await loadRoute("lib/library/separateDocumentsServer.ts")) as Record<string, (client: never) => Promise<unknown>>;
  const down = library("failed");
  assert.equal((await separateDocumentsInLibrary(down.client as never) as Map<string, unknown>).size, 0);
  assert.equal(warn.mock.callCount(), 1);
  const up = library("present");
  const [a, b] = await Promise.all([separateDocumentsInLibrary(up.client as never), separateDocumentsInLibrary(up.client as never)]) as Map<string, unknown>[];
  assert.deepEqual([[...a.keys()], [...b.keys()]], [[AUCTIONS.slug], [AUCTIONS.slug]]);
  assert.equal(up.files().length, 1);
  // Public catalogue columns only: no text leaves with the link.
  assert.equal(up.files()[0].columns, "slug,title,type,description,section_code,status");
});

for (const mode of ["present", "absent", "failed"] as const) {
  test(`a search for the name (${mode}): ${mode === "present" ? "one hit, the file itself" : "the law's tab, as before"}`, async (t) => {
    t.mock.method(console, "warn", () => {});
    later(t);
    const { client } = library(mode);
    const mod = (await loadRoute("app/api/library/search/lawTitleHits.ts")) as typeof import("../../app/api/library/search/lawTitleHits.ts");
    const hits = await mod.fetchLawTitleHits(client as never, {
      ftsQuery: AUCTIONS.name, ftsType: "plain", rawQuery: AUCTIONS.name, terms: AUCTIONS.name.split(" "), max: 4, mergedClient: client as never, hasFullAccess: false,
    });
    assert.deepEqual(
      hits.map((h) => [h.slug, h.title, h.parentTitle ?? null]),
      mode === "present" ? [[AUCTIONS.slug, AUCTIONS.name, null]] : [[BROKERAGE, AUCTIONS.name, PARENT.title]],
    );
    if (mode === "present") assert.equal(hits[0].type, FILE.type, "the file's own kind and status, not the law's");
  });
}

test("a file found by its own title and by the law's name for it is one hit", () => {
  const own = { ...FILE };
  const listed = { ...FILE, title: AUCTIONS.name, listedName: true as const };
  const other = { slug: "x", title: "لائحة المزادات العقارية في الأوقاف", type: "لائحة" };
  const find = (typed: string) => rankLawTitleCandidates([own, listed, other], typed, typed.split(" "), 5).map((h) => `${h.slug}|${h.title}`);
  // Words only the list's name holds, words both hold, words only its own title holds.
  assert.deepEqual(find(AUCTIONS.name), [`${FILE.slug}|${AUCTIONS.name}`]);
  assert.deepEqual(find("المزادات العقارية").filter((h) => h.startsWith(FILE.slug)).length, 1);
  assert.deepEqual(find(FILE.title), [`${FILE.slug}|${FILE.title}`]);
});

test("the catalogue sends the links of the files that exist, and nothing for another law", async (t) => {
  t.mock.method(console, "warn", () => {});
  t.mock.method(console, "error", () => {});
  const rows = [{ slug: BROKERAGE, title: PARENT.title, type: "نظام", merged_regulations: PARENT.merged_regulations }, { slug: "labor-law", title: "نظام العمل", type: "نظام" }];
  for (const mode of ["present", "absent", "failed"] as const) {
    t.mock.timers.reset();
    later(t);
    fakeSupabase(null, (q) => {
      const files = q.calls.some(([m, c, v]) => m === "in" && c === "slug" && Array.isArray(v) && v.includes(AUCTIONS.slug));
      if (q.table === "laws" && files) return mode === "failed" ? { error: { message: "down" } } : { data: mode === "present" ? [FILE] : [] };
      if (q.table === "laws" && q.columns?.includes("total_articles")) return { data: structuredClone(rows) };
      return { data: [] };
    });
    const harness = globalThis.__nzRouteHarness as unknown as Record<"session" | "service", Record<string, unknown>>;
    for (const c of [harness.session, harness.service]) c.schema = () => c;
    const reply = await callRoute(await loadRoute("app/api/library/init/route.ts"), "GET", "http://localhost/api/library/init?section=laws");
    assert.equal(reply.status, 200);
    const sent = (reply.body.laws as { data: Record<string, unknown>[] }).data;
    assert.deepEqual(sent.map((r) => r.separate_documents), [mode === "present" ? [AUCTIONS] : undefined, undefined], mode);
  }
});

test("the law route and the pages use the one mapping", () => {
  const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const route = read("app/api/library/laws/[slug]/route.ts");
  assert.match(route, /separateDocumentsFor\(serverOnly, law\.slug\)/);
  assert.match(route, /\.\.\.\(separateDocuments\.length \? \{ separateDocuments \} : \{\}\)/);
  const page = read("app/laws/[slug]/page.tsx");
  assert.match(page, /separateDocuments: readSeparateDocuments\(data\.separateDocuments\)/);
  assert.match(page, /\(hasGeneralRegulations \|\| hasSeparateDocuments \|\|/, "the tab opens for a law whose only names are files of their own");
  const tab = read("app/laws/[slug]/_sub-legislation.tsx");
  assert.match(tab, /if \(o\.kind === "separate"\)[\s\S]{0,200}<Link[\s\S]{0,120}href=\{`\/laws\/\$\{apiSlug\(o\.slug\)\}`\}/);
  const index = read("app/laws/(index)/page.tsx");
  assert.match(index, /separateDocuments: readSeparateDocuments\(law\.separate_documents\)/);
  const card = read("app/laws/components/LawsTabContent.tsx");
  // A name inside the card opens its own file, not the card's law.
  assert.match(card, /<Link\s+href=\{`\/laws\/\$\{apiSlug\(doc\.slug\)\}`\}\s+onClick=\{stop\}\s+onKeyDown=\{stop\}/);
});
