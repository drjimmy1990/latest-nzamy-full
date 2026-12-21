/**
 * filesFacts.test.ts — l27 P0 (owner item ٢, 6 Dec 2026): a drafter run whose
 * facts are only in the attached PDF was searched with «عمالي لائحة دعوى»,
 * found unrelated texts and failed «ungrounded» (runs d0659783, d99bf842).
 * The facts are now read from the files first (one Gemini call on the checks
 * backend) and lead the library search.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/ai/filesFacts.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  FILES_FACTS_INLINE_BYTES,
  FILES_FACTS_MAX,
  FILES_FACTS_PROMPT,
  FILES_FACTS_CONTRACT_PROMPT,
  factsFromReply,
  filesFactsModel,
  filesFactsRequest,
  readFilesFacts,
} from "./filesFacts.ts";
import type { AiFile } from "./aiFiles.ts";

const file = (n: number, mime = "application/pdf", bytes = 10): AiFile => ({
  id: String(n),
  name: `f${n}.pdf`,
  mime,
  bytes,
  pages: 1,
  url: `https://storage.test/f${n}`,
  url_expires_at: "2026-12-06T12:00:00.000Z",
});

const FACTS = "عمل المدعي لدى المدعى عليها من ١٤٤٠هـ براتب ٨٠٠٠ ريال، وفُصل في ١٤٤٦هـ دون إنذار، ولم تُصرف مكافأة نهاية الخدمة.";
const reply = (text: string) => ({ candidates: [{ content: { parts: [{ text }] } }] });

type Seen = { url: string; init?: RequestInit };
function fakeFetch(seen: Seen[], answer: unknown = reply(FACTS), status = 200) {
  return (async (url: string, init?: RequestInit) => {
    seen.push({ url: String(url), init });
    if (String(url).startsWith("https://storage.test/")) return new Response(new Uint8Array([37, 80, 68, 70]), { status: 200 });
    return new Response(JSON.stringify(answer), { status });
  }) as unknown as typeof fetch;
}

const STUDIO = { kind: "studio" as const, apiKey: "test-key" };

test("the request: each file inline in order, the instruction after them, no randomness, no thinking on 2.5 Flash", () => {
  const req = filesFactsRequest([{ mime: "application/pdf", data: "QUJD" }, { mime: "image/png", data: "REVG" }], "gemini-2.5-flash") as {
    contents: Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    generationConfig: Record<string, unknown>;
  };
  const parts = req.contents[0].parts;
  assert.deepEqual(parts[0], { inlineData: { mimeType: "application/pdf", data: "QUJD" } });
  assert.deepEqual(parts[1], { inlineData: { mimeType: "image/png", data: "REVG" } });
  assert.match(String(parts[2].text), /الوقائع/);
  assert.equal(req.generationConfig.temperature, 0);
  assert.deepEqual(req.generationConfig.thinkingConfig, { thinkingBudget: 0 });
  const lite = filesFactsRequest([{ mime: "application/pdf", data: "QUJD" }], "gemini-3.5-flash-lite") as { generationConfig: Record<string, unknown> };
  assert.equal("thinkingConfig" in lite.generationConfig, false);
});

test("20 Dec: what the court applied comes first, so a long case never loses it to the cut", () => {
  const p = FILES_FACTS_PROMPT;
  const law = p.indexOf("الأنظمة واللوائح والقرارات"), what = p.indexOf("موضوع النزاع"), facts = p.indexOf("ثم الوقائع");
  assert.ok(law > 0 && what > law && facts > what, `${law} ${what} ${facts}`);
  assert.match(p, /رقم كل مادة/);
});

test("the reply: the text parts joined and trimmed, cut at the cap; nothing usable → null", () => {
  assert.equal(factsFromReply(reply(`  ${FACTS}  `)), FACTS);
  assert.equal(factsFromReply({ candidates: [{ content: { parts: [{ text: "عمل " }, { text: "المدعي خمس سنوات ثم فُصل دون إنذار." }] } }] }), "عمل المدعي خمس سنوات ثم فُصل دون إنذار.");
  assert.equal(factsFromReply(reply("ن".repeat(FILES_FACTS_MAX + 400)))!.length, FILES_FACTS_MAX);
  for (const bad of [null, {}, { candidates: [] }, reply(""), reply("لا وقائع")]) assert.equal(factsFromReply(bad), null, JSON.stringify(bad));
});

test("readFilesFacts: downloads the PDFs from their signed links and returns the facts", async () => {
  const seen: Seen[] = [];
  const r = await readFilesFacts([file(1), file(2)], { backend: STUDIO, model: "gemini-3.5-flash-lite", fetchImpl: fakeFetch(seen) });
  assert.deepEqual(r, { ok: true, text: FACTS });
  assert.deepEqual(seen.slice(0, 2).map((s) => s.url), ["https://storage.test/f1", "https://storage.test/f2"]);
  const sent = JSON.parse(String(seen[2].init?.body)) as { contents: Array<{ parts: Array<Record<string, unknown>> }> };
  assert.equal(sent.contents[0].parts.filter((p) => "inlineData" in p).length, 2);
  assert.match(seen[2].url, /gemini-3\.5-flash-lite:generateContent$/);
});

test("readFilesFacts: no backend → off, nothing downloaded; a file kind the model does not open is skipped", async () => {
  const seen: Seen[] = [];
  assert.deepEqual(await readFilesFacts([file(1)], { backend: null, model: "m", fetchImpl: fakeFetch(seen) }), { ok: false, code: "off" });
  assert.equal(seen.length, 0);
  const onlyText = await readFilesFacts([file(1, "text/plain")], { backend: STUDIO, model: "m", fetchImpl: fakeFetch(seen) });
  assert.deepEqual(onlyText, { ok: false, code: "no_readable_file" });
  assert.equal(seen.length, 0);
});

test("readFilesFacts: the files are sent up to the inline budget, the rest left out (never refused whole)", async () => {
  const seen: Seen[] = [];
  const big = file(2, "application/pdf", FILES_FACTS_INLINE_BYTES);
  const r = await readFilesFacts([file(1), big, file(3)], { backend: STUDIO, model: "m", fetchImpl: fakeFetch(seen) });
  assert.equal(r.ok, true);
  assert.deepEqual(seen.filter((s) => s.url.startsWith("https://storage.test/")).map((s) => s.url), ["https://storage.test/f1", "https://storage.test/f3"]);
});

test("readFilesFacts: a model or download failure is a short code, never a throw", async () => {
  const failedCall = await readFilesFacts([file(1)], { backend: STUDIO, model: "m", fetchImpl: fakeFetch([], {}, 429) });
  assert.deepEqual(failedCall, { ok: false, code: "http_429" });
  const empty = await readFilesFacts([file(1)], { backend: STUDIO, model: "m", fetchImpl: fakeFetch([], reply("")) });
  assert.deepEqual(empty, { ok: false, code: "empty" });
  const brokenDownload = (async (url: string) =>
    String(url).startsWith("https://storage.test/") ? new Response("gone", { status: 404 }) : new Response("{}")) as unknown as typeof fetch;
  assert.deepEqual(await readFilesFacts([file(1)], { backend: STUDIO, model: "m", fetchImpl: brokenDownload }), { ok: false, code: "download_failed" });
  const throwing = (async () => {
    throw new TypeError("network");
  }) as unknown as typeof fetch;
  assert.deepEqual(await readFilesFacts([file(1)], { backend: STUDIO, model: "m", fetchImpl: throwing }), { ok: false, code: "download_failed" });
});

test("the model: GEMINI_FACTS_MODEL, else the licence check's model, else its default", () => {
  assert.equal(filesFactsModel({ GEMINI_FACTS_MODEL: " gemini-2.5-flash ", GEMINI_LICENCE_MODEL: "x" }), "gemini-2.5-flash");
  assert.equal(filesFactsModel({ GEMINI_LICENCE_MODEL: "gemini-3.5-flash-lite" }), "gemini-3.5-flash-lite");
  assert.equal(filesFactsModel({}), "gemini-3.5-flash-lite");
});

test("21 Dec: a contract is read as a contract — its kind and its legal questions, never as a case file", async () => {
  const seen: Seen[] = [];
  const asked = () => JSON.parse(String(seen.at(-1)!.init!.body)).contents[0].parts.at(-1).text as string;
  const opts = { backend: STUDIO, model: "gemini-2.5-flash", fetchImpl: fakeFetch(seen) };
  await readFilesFacts([file(1)], { ...opts, kind: "contract" });
  assert.equal(asked(), FILES_FACTS_CONTRACT_PROMPT);
  assert.match(FILES_FACTS_CONTRACT_PROMPT, /نوع العقد/);
  assert.doesNotMatch(FILES_FACTS_CONTRACT_PROMPT, /ملف قضية|طبّقها الحكم/);
  await readFilesFacts([file(1)], opts);
  assert.equal(asked(), FILES_FACTS_PROMPT, "the drafter's files are still read as a case");
});
