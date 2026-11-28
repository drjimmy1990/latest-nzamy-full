/**
 * Batch seo1 (perf): a visitor with no session cookie does not ask the
 * signed-in APIs on page load — the draft cart's GET /api/v1/drafts/cart
 * (asked by the global floating button and the library reader) and the
 * library assistant's GET /api/v1/ai/tool-status (a 401 for a visitor).
 * Both answers are known without the request: the cart is the localStorage
 * one, the tool is not usable.
 *
 * Negative controls (run on the old code): test 1 fails on 4c8b2df5 (the
 * store has no mayHaveSession and always calls fetchCart, so `gets` is 2);
 * tests 3 and 4 fail (no session-cookie check in useDraftCart/useToolUsable).
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/hooks/anonymousCalls.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createDraftCartStore, type DraftCartDeps } from "./draftCartStore.ts";

type Entry = Parameters<DraftCartDeps["putCart"]>[0][number];
const entry = (id: string): Entry => ({
  articleId: id, articleNum: id, articleTitle: `مادة ${id}`, articleText: "نص", lawName: "نظام",
  lawSlug: "law", isArticleAdded: true, isExecRegAdded: false, principles: [], precedents: [],
});
const ids = (cart: Entry[]) => cart.map((e) => e.articleId);
const tick = () => new Promise((r) => setTimeout(r, 0));

function harness(session: boolean | undefined, local: Entry[] = []) {
  let gets = 0;
  let puts = 0;
  let stored = local;
  const store = createDraftCartStore({
    supabaseMode: true,
    ...(session === undefined ? {} : { mayHaveSession: () => session }),
    fetchCart: async () => {
      gets += 1;
      return { ok: true, json: { data: { user_id: "u1", items: [{ payload: entry("server-1") }] } } };
    },
    putCart: async () => { puts += 1; return true; },
    readLocal: () => stored,
    writeLocal: (items) => { stored = items; },
    removeLocal: () => { stored = []; },
  });
  return { store, gets: () => gets, puts: () => puts, stored: () => stored };
}

test("no session cookie: the two subscribers (FAB + reader) send no GET; the cart is localStorage's", async () => {
  const h = harness(false, [entry("local-1")]);
  h.store.subscribe(() => {}); // FloatingButtons
  await h.store.hydrate();
  h.store.subscribe(() => {}); // the reader page
  await h.store.hydrate();
  assert.equal(h.gets(), 0);
  assert.deepEqual(ids(h.store.getSnapshot().cart), ["local-1"]);
  // A visitor's edit stays local: no PUT.
  h.store.setCart((prev) => [...prev, entry("local-2")]);
  await tick();
  assert.equal(h.puts(), 0);
  assert.deepEqual(ids(h.stored()), ["local-1", "local-2"]);
});

test("a session cookie (or no check given) still reads the server cart", async () => {
  for (const session of [true, undefined]) {
    const h = harness(session, [entry("local-1")]);
    h.store.subscribe(() => {});
    await h.store.hydrate();
    assert.equal(h.gets(), 1, `session=${session}`);
    assert.deepEqual(ids(h.store.getSnapshot().cart), ["server-1"]);
  }
});

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const code = (rel: string) => read(rel).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'\\])\/\/.*$/gm, "$1");

test("useDraftCart hands the store the session-cookie check", () => {
  const src = code("./useDraftCart.ts");
  assert.match(src, /import \{ hasSupabaseSessionCookie \} from "@\/app\/laws\/components\/sessionCookie";/);
  assert.match(src, /mayHaveSession: \(\) => hasSupabaseSessionCookie\(typeof document === "undefined" \? "" : document\.cookie\)/);
});

test("useToolUsable answers «not usable» without asking when there is no session cookie", () => {
  const src = code("./useToolUsable.ts");
  const effect = src.slice(src.indexOf("useEffect("), src.indexOf("readToolUsable(tool)"));
  assert.match(effect, /if \(isSupabaseMode && !hasSupabaseSessionCookie\(document\.cookie\)\) \{/);
  assert.match(effect, /setUsable\(false\)/);
});
