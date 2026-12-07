/**
 * l28-history-research.test.ts — batch l28 Track H item 6: the research studio
 * (/laws/research) lists the user's earlier research conversations and brings
 * one back. A question asked there carries input.origin = "research" (a law
 * page carries its law_slug), and GET /api/v1/ai/library-history with no ?law=
 * reads those. No browser storage, the same 12-month retention.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/l28-history-research.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AI_TOOLS } from "./tools.ts";
import { groupLibraryConversations, LIBRARY_RESEARCH_ORIGIN } from "./libraryHistory.ts";
import { askLibrary, loadResearchHistory, researchOriginFromPath } from "../../app/laws/[slug]/_library-assistant.ts";
import { conversationLabelAr, restoredTurns } from "../../app/laws/research/_components/researchHistory.ts";

const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

function reply(status: number, body: unknown) {
  const sent: Array<Record<string, unknown>> = [];
  const urls: string[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    urls.push(url);
    if (init?.body) sent.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
  return { fetchImpl, sent, urls };
}

test("the marker: the studio's path only, query and hash ignored", () => {
  assert.equal(LIBRARY_RESEARCH_ORIGIN, "research");
  for (const p of ["/laws/research", "/laws/research/", "/laws/research?q=1", "/laws/research#t-1"]) assert.equal(researchOriginFromPath(p), "research", p);
  for (const p of ["/laws", "/laws/labor-law", "/laws/researchx", "/laws/research/x", "/ai/research", "/", ""]) assert.equal(researchOriginFromPath(p), null, p);
});

test("askLibrary: a studio question carries origin «research»; a law page's and the /laws tab's do not", async () => {
  const ok = { output: { reply: "ج" }, citations: [] };
  const studio = reply(200, ok);
  await askLibrary({ message: "س" }, "/laws/research", studio.fetchImpl);
  assert.deepEqual(studio.sent[0].input, { message: "س", article_id: null, law_slug: null, origin: "research" });
  const law = reply(200, ok);
  await askLibrary({ message: "س", articleId: "labor-law__art-80" }, "/laws/labor-law", law.fetchImpl);
  assert.deepEqual(law.sent[0].input, { message: "س", article_id: "labor-law__art-80", law_slug: "labor-law" });
  const tab = reply(200, ok);
  await askLibrary({ message: "س" }, "/laws?tab=ai", tab.fetchImpl);
  assert.ok(!("origin" in (tab.sent[0].input as Record<string, unknown>)), "the /laws tab is not the studio");
});

test("the server's input: origin «research» is kept only when sent, anything else is refused", () => {
  const v = AI_TOOLS["library-assistant"].validateInput;
  assert.deepEqual(v({ message: "سؤال", origin: "research" }), { ok: true, input: { message: "سؤال", article_id: null, law_slug: null, origin: "research" } });
  assert.deepEqual(v({ message: "سؤال", origin: "research", scope: "laws" }), { ok: true, input: { message: "سؤال", article_id: null, law_slug: null, scope: "laws", origin: "research" } });
  // Unchanged for every caller that sends no marker.
  assert.deepEqual(v({ message: "سؤال" }), { ok: true, input: { message: "سؤال", article_id: null, law_slug: null } });
  assert.deepEqual(v({ message: "سؤال", origin: "" }), { ok: true, input: { message: "سؤال", article_id: null, law_slug: null } });
  for (const bad of ["law", "Research", 1, true, {}, ["research"]]) assert.equal(v({ message: "سؤال", origin: bad }).ok, false, String(bad));
});

test("loadResearchHistory: GET library-history with no law; a malformed entry is dropped; nothing on a refusal or offline", async () => {
  const good = { conversationId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", turns: [{ question: "س", answer: "ج", citations: [], createdAt: "2026-12-01T10:00:00Z" }], updatedAt: "2026-12-01T10:00:00Z" };
  const r = reply(200, { conversations: [good, { turns: "x" }, { turns: [{ question: 1 }] }] });
  const list = await loadResearchHistory(r.fetchImpl);
  assert.equal(r.urls[0], "/api/v1/ai/library-history");
  assert.deepEqual(list, [good]);
  assert.equal(await loadResearchHistory(reply(401, { error: "x" }).fetchImpl), null);
  assert.equal(await loadResearchHistory(reply(200, { nope: 1 }).fetchImpl), null);
  const down = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
  assert.equal(await loadResearchHistory(down), null);
});

test("the route: no ?law= reads the studio's conversations; a law is still checked; own rows only, never cached", () => {
  const src = read("app/api/v1/ai/library-history/route.ts");
  // The law page's branch is unchanged (libraryHistory.test.ts pins these too).
  assert.match(src, /if \(!LIBRARY_HISTORY_SLUG\.test\(law\)\)/);
  assert.match(src, /\.eq\("input->>law_slug", law\)/);
  // The studio's branch: only when the parameter is absent, on the marker.
  assert.match(src, /const research = !params\.has\("law"\);/);
  assert.match(src, /research \? base\.eq\("input->>origin", LIBRARY_RESEARCH_ORIGIN\) : base\.eq\("input->>law_slug", law\)/);
  // One read, one user filter, for both branches.
  assert.equal((src.match(/\.eq\("user_id", auth\.user\.id\)/g) ?? []).length, 1);
  assert.match(src, /\.eq\("status", "succeeded"\)/);
  assert.match(src, /"Cache-Control": "private, no-store"/);
  // 12-month retention: the cleared input of an old (or deleted) run carries no marker and no question.
  assert.doesNotMatch(src, /created_at", \{ ascending: true|\.gte\("created_at"/);
});

test("restoredTurns: a saved conversation becomes answered turns (no stage card, no refusal), in order, with unique ids", () => {
  const toCites = (raw: unknown) => (Array.isArray(raw) ? raw.map((c) => ({ ...(c as object), seen: true })) : []);
  const c = {
    conversationId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
    turns: [
      { question: "الأول", answer: "ج١", citations: [{ sid: "S1" }], createdAt: "2026-12-01T10:00:00Z" },
      { question: "الثاني", answer: "ج٢", citations: [], createdAt: "bad" },
    ],
    updatedAt: "2026-12-01T10:05:00Z",
  };
  const turns = restoredTurns(c, toCites, "h7");
  assert.equal(turns.length, 2);
  assert.deepEqual(turns.map((t) => t.id), ["h7-0", "h7-1"]);
  assert.deepEqual(turns[0], {
    id: "h7-0",
    question: "الأول",
    scope: "all",
    answer: { text: "ج١", cites: [{ sid: "S1", seen: true }], refused: false },
    events: [],
    startedAt: Date.parse("2026-12-01T10:00:00Z"),
  });
  assert.equal(turns[1].startedAt, 0);
  assert.ok(turns.every((t) => t.answer !== null), "an answered turn never draws the live stage card");
});

test("conversationLabelAr: the first question, the count in Arabic digits, the day; an unreadable time shows no day", () => {
  const one = conversationLabelAr({ conversationId: null, turns: [{ question: "ما حكم…؟", answer: "ج", citations: [], createdAt: "x" }], updatedAt: "x" });
  assert.deepEqual(one, { title: "ما حكم…؟", meta: "" });
  const many = conversationLabelAr({
    conversationId: "c",
    turns: [{ question: "أ", answer: "ج", citations: [], createdAt: "" }, { question: "ب", answer: "ج", citations: [], createdAt: "" }, { question: "ج", answer: "ج", citations: [], createdAt: "" }],
    updatedAt: "2026-12-01T10:05:00Z",
  });
  assert.equal(many.title, "أ");
  assert.match(many.meta, /^٣ أسئلة · /);
});

test("the hook lists and restores on the studio only; no browser storage; the /laws tab is unchanged", () => {
  const hook = read("app/laws/research/_components/useLibraryResearch.ts");
  assert.ok(hook.includes("export function useLibraryResearch(options: { history?: boolean } = {})"));
  assert.ok(hook.includes("const list = await loadResearchHistory();"));
  assert.ok(hook.includes("restoredTurns(c, asCitations, `h${Date.now()}`)"));
  assert.ok(hook.includes("conversationRef.current = c.conversationId;"), "a follow-up continues the restored conversation");
  assert.match(hook, /const restore = useCallback\(\(c: LibraryHistoryConversation\): boolean => \{\s*if \(watchRef\.current\) return false;/, "never while a question runs");
  assert.doesNotMatch(hook, /localStorage|sessionStorage/);
  const studio = read("app/laws/research/_components/ResearchStudio.tsx");
  assert.ok(studio.includes('useLibraryResearch({ history: access === "open" })'));
  assert.ok(studio.includes("محادثاتك السابقة"));
  assert.ok(studio.includes("saved.map((c, i) => {"));
  assert.doesNotMatch(studio, /localStorage|sessionStorage/);
  const tab = read("app/laws/components/AiTabContent.tsx");
  assert.ok(tab.includes("const { turns, running, send, reset } = useLibraryResearch();"));
});

// ── fix round 1, review minors 7 and 8 ──────────────────────────────────────

const CONV = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

test("review minor 7: a listed turn keeps its suggested questions, consulted principles and scope, only when stored", () => {
  const rows = [
    {
      id: "r2",
      conversation_id: CONV,
      input: { message: "الثاني", article_id: null, law_slug: null, origin: "research", scope: "principles" },
      output: {
        reply: "ج٢",
        followups: ["ما مدة التقادم في نظام العمل؟", "https://example.com", "ما مدة التقادم في نظام العمل؟"],
        consulted_sources: [
          { sid: "S4", kind: "principle", id: "p4", title: "مبدأ ٤", url: "/laws/principles/p4", text: "نص المبدأ" },
          { sid: "S5", title: "بلا رابط" },
        ],
      },
      citations: [],
      created_at: "2026-12-01T10:01:00Z",
    },
    {
      id: "r1",
      conversation_id: CONV,
      input: { message: "الأول", article_id: null, law_slug: null, origin: "research", scope: "<b>" },
      output: { reply: "ج١", followups: "x", consulted_sources: [] },
      citations: [],
      created_at: "2026-12-01T10:00:00Z",
    },
  ];
  const [conv] = groupLibraryConversations(rows);
  assert.deepEqual(conv.turns[1], {
    question: "الثاني",
    answer: "ج٢",
    citations: [],
    createdAt: "2026-12-01T10:01:00Z",
    followups: ["ما مدة التقادم في نظام العمل؟"],
    consulted: [{ sid: "S4", kind: "principle", id: "p4", title: "مبدأ ٤", url: "/laws/principles/p4" }],
    scope: "principles",
  });
  // Nothing stored (or nothing usable) adds no key: the turn is as before.
  assert.deepEqual(conv.turns[0], { question: "الأول", answer: "ج١", citations: [], createdAt: "2026-12-01T10:00:00Z" });
});

test("review minor 7: restoredTurns brings back the suggested questions, the consulted principles and the scope", () => {
  const toCites = (raw: unknown) => (Array.isArray(raw) ? raw.map((c) => ({ ...(c as object), seen: true })) : []);
  const at = "2026-12-01T10:00:00Z";
  const turns = restoredTurns(
    {
      conversationId: CONV,
      turns: [
        { question: "أ", answer: "ج", citations: [], createdAt: at, followups: ["ما مدة التقادم؟", "<b>"], consulted: [{ sid: "S4" }], scope: "principles" },
        { question: "ب", answer: "ج", citations: [], createdAt: at, scope: "orders" },
        { question: "ج", answer: "ج", citations: [], createdAt: at, followups: [], consulted: [], scope: "everything" },
      ],
      updatedAt: at,
    },
    toCites,
    "h1",
  );
  assert.deepEqual(turns[0].answer, { text: "ج", cites: [], consulted: [{ sid: "S4", seen: true }], followups: ["ما مدة التقادم؟"], refused: false });
  assert.equal(turns[0].scope, "principles");
  assert.equal(turns[1].scope, "orders", "a kind the input once took is shown as asked");
  assert.equal(turns[2].scope, "all", "an unknown scope is «الكل»");
  assert.deepEqual(turns[2].answer, { text: "ج", cites: [], refused: false });
});

test("review minor 7: the studio's list is read again after an answered question and after a restore", () => {
  const hook = read("app/laws/research/_components/useLibraryResearch.ts");
  assert.match(hook, /\n\s+\/\/ [^\n]*\n\s+if \(historyOn && res\.refused !== true\) void refreshSaved\(\);\n\s+\/\/ The citation check is written after the answer/);
  assert.match(hook, /\n    return true;\n  \}, \[historyOn, refreshSaved\]\);\n\n  \/\*\* «بحث جديد»/, "send reads the list with the current options");
  assert.match(hook, /setTurns\(restoredTurns\(c, asCitations, `h\$\{Date\.now\(\)\}`\)\);\n\s+(?:\/\/ [^\n]*\n\s+)?if \(historyOn\) void refreshSaved\(\);\n\s+return true;\n  \}, \[historyOn, refreshSaved\]\);/);
});

test("review minor 8: the day is always Gregorian (ar-SA alone may give Hijri months)", () => {
  const src = read("app/laws/research/_components/researchHistory.ts");
  assert.ok(src.includes('toLocaleDateString("ar-SA-u-ca-gregory", { day: "numeric", month: "short" })'));
  assert.doesNotMatch(src, /toLocaleDateString\("ar-SA",/);
  const iso = "2026-12-01T10:05:00Z";
  const label = conversationLabelAr({ conversationId: "c", turns: [{ question: "أ", answer: "ج", citations: [], createdAt: iso }], updatedAt: iso });
  assert.equal(label.meta, new Date(iso).toLocaleDateString("ar-SA-u-ca-gregory", { day: "numeric", month: "short" }));
});
