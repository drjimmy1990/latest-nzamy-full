/**
 * thinkingSpace.wiring.test.ts — ENH-15 «مساحة التفكير الحر» board.
 *
 * Client (behaviour, with a fake fetch): never writes a space it has not read;
 * a save carries the version it read; sharing hands back the new version, so
 * the next save is not a false conflict; a colleague's space is only read.
 * Board (source pins): the autosave exists only after a successful read; the
 * read-only view sets the three xyflow flags false and has no autosave; the
 * share switch only when canShare; the canvas wrapper is dir="ltr".
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/dashboard/officeGraph/thinkingSpace.wiring.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { GraphSaveError } from "../../../lib/services/caseGraphAutosave.ts";
import {
  _resetThinkingSpaceClient,
  getOwnSpace,
  getSharedSpace,
  listSharedSpaces,
  saveOwnSpace,
  setSpaceShared,
} from "./thinkingSpaceClient.ts";

const src = (f: string) => {
  const p = join(import.meta.dirname, f);
  return existsSync(p) ? readFileSync(p, "utf8").replace(/\r\n/g, "\n") : "";
};

type Call = { url: string; method: string; body: unknown };
function fakeFetch(answers: Array<{ status: number; json: unknown }>) {
  const calls: Call[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
    const a = answers.shift() ?? { status: 500, json: {} };
    return new Response(JSON.stringify(a.json), { status: a.status, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
  return { impl, calls };
}
const card = { id: "n1", title: "فكرة", text: "", color: "gold", x: 0, y: 0 };

test("a space that was never read is never written", async () => {
  _resetThinkingSpaceClient();
  const f = fakeFetch([]);
  await assert.rejects(saveOwnSpace({ cards: [card] as never, links: [] }, f.impl), (e: unknown) => e instanceof GraphSaveError && e.kind === "fatal");
  assert.equal(f.calls.length, 0);
});

test("a save carries the version it read, and the next one the version it got back", async () => {
  _resetThinkingSpaceClient();
  const f = fakeFetch([
    { status: 200, json: { data: { cards: [], links: [], updatedAt: "v1", sharedWithFirm: false, unavailableCaseCardIds: [], caseTitles: {} }, canShare: true } },
    { status: 200, json: { success: true, updatedAt: "v2" } },
    { status: 200, json: { success: true, updatedAt: "v3" } },
  ]);
  const read = await getOwnSpace(f.impl);
  assert.equal(read.canShare, true);
  await saveOwnSpace({ cards: [card] as never, links: [] }, f.impl);
  await saveOwnSpace({ cards: [], links: [] }, f.impl);
  assert.equal((f.calls[1].body as { baseUpdatedAt: unknown }).baseUpdatedAt, "v1");
  assert.equal((f.calls[2].body as { baseUpdatedAt: unknown }).baseUpdatedAt, "v2");
  assert.equal(f.calls[1].method, "PUT");
});

test("no space yet: the first save is an insert (baseUpdatedAt null)", async () => {
  _resetThinkingSpaceClient();
  const f = fakeFetch([
    { status: 200, json: { data: null, canShare: false } },
    { status: 200, json: { success: true, updatedAt: "v1" } },
  ]);
  const read = await getOwnSpace(f.impl);
  assert.equal(read.space, null);
  await saveOwnSpace({ cards: [card] as never, links: [] }, f.impl);
  assert.equal((f.calls[1].body as { baseUpdatedAt: unknown }).baseUpdatedAt, null);
});

test("sharing hands back the new version: the next save is not a false conflict", async () => {
  _resetThinkingSpaceClient();
  const f = fakeFetch([
    { status: 200, json: { data: { cards: [], links: [], updatedAt: "v1", sharedWithFirm: false, unavailableCaseCardIds: [], caseTitles: {} }, canShare: true } },
    { status: 200, json: { success: true, sharedWithFirm: true, updatedAt: "v2" } },
    { status: 200, json: { success: true, updatedAt: "v3" } },
  ]);
  await getOwnSpace(f.impl);
  assert.equal(await setSpaceShared(true, f.impl), true);
  assert.equal(f.calls[1].method, "PATCH");
  await saveOwnSpace({ cards: [], links: [] }, f.impl);
  assert.equal((f.calls[2].body as { baseUpdatedAt: unknown }).baseUpdatedAt, "v2");
});

test("a 409 is a conflict, unless the server already holds exactly this space", async () => {
  _resetThinkingSpaceClient();
  const space = { cards: [card], links: [] };
  const f = fakeFetch([
    { status: 200, json: { data: { cards: [], links: [], updatedAt: "v1", sharedWithFirm: false, unavailableCaseCardIds: [], caseTitles: {} }, canShare: false } },
    { status: 409, json: { code: "space_conflict", error: "x" } },
    { status: 200, json: { data: { ...space, updatedAt: "v2", sharedWithFirm: false, unavailableCaseCardIds: [], caseTitles: {} }, canShare: false } },
  ]);
  await getOwnSpace(f.impl);
  await saveOwnSpace(space as never, f.impl); // the lost answer: no conflict

  const g = fakeFetch([
    { status: 409, json: { code: "space_conflict", error: "تغيّرت" } },
    { status: 200, json: { data: { cards: [], links: [], updatedAt: "v9", sharedWithFirm: false, unavailableCaseCardIds: [], caseTitles: {} }, canShare: false } },
  ]);
  await assert.rejects(saveOwnSpace(space as never, g.impl), (e: unknown) => e instanceof GraphSaveError && e.kind === "conflict");
});

test("a colleague's space and the shared list are only read", async () => {
  _resetThinkingSpaceClient();
  const f = fakeFetch([
    { status: 200, json: { data: [{ ownerId: "11111111-1111-1111-1111-111111111111", ownerName: "أ", updatedAt: "v" }] } },
    { status: 200, json: { data: { cards: [], links: [], updatedAt: "v", ownerName: "أ", caseTitles: {} } } },
  ]);
  const list = await listSharedSpaces(f.impl);
  assert.equal(list.length, 1);
  const one = await getSharedSpace("11111111-1111-1111-1111-111111111111", f.impl);
  assert.equal(one.ownerName, "أ");
  assert.ok(f.calls.every((c) => c.method === "GET"));
  assert.match(f.calls[1].url, /\/api\/v1\/lawyer\/thinking-space\/shared\/11111111-1111-1111-1111-111111111111$/);
});

const board = src("ThinkingSpace.tsx");

test("the autosave is created only after the read succeeded", () => {
  assert.ok(board.length > 0, "ThinkingSpace.tsx");
  assert.equal((board.match(/new GraphAutosave/g) ?? []).length, 1, "one autosave, in the own space only");
  assert.match(board, /if \(phase !== "ready"\) return;\s*const ctl = new GraphAutosave/);
  assert.match(board, /إعادة المحاولة/);
});

test("a colleague's space is read-only: the three xyflow flags are false and nothing autosaves", () => {
  const start = board.indexOf("function SharedSpaceView(");
  assert.ok(start > 0, "SharedSpaceView exists");
  const end = board.indexOf("\nfunction ", start + 1);
  const view = board.slice(start, end < 0 ? undefined : end);
  assert.match(view, /nodesDraggable=\{false\}/);
  assert.match(view, /nodesConnectable=\{false\}/);
  assert.match(view, /elementsSelectable=\{false\}/);
  assert.doesNotMatch(view, /GraphAutosave|saveOwnSpace|setSpaceShared/);
  assert.match(view, /للاطلاع فقط/);
  assert.match(view, /العودة إلى مساحتي/);
});

test("a colleague's shared space draws its lines: every canvas joins the cards' source dots in Loose mode (final review I1)", () => {
  const canvases = (board.match(/<ReactFlow\b(?!Provider)/g) ?? []).length;
  assert.equal(canvases, 2, "the own board and the read-only view");
  assert.equal((board.match(/connectionMode=\{ConnectionMode\.Loose\}/g) ?? []).length, canvases);
  assert.match(board.slice(board.indexOf("function SharedSpaceView(")), /connectionMode=\{ConnectionMode\.Loose\}/);
});

test("the share switch only when the account can share, with its one-line explanation", () => {
  assert.match(board, /\{canShare && \(/);
  assert.match(board, /مشاركة مع أعضاء المكتب/);
  assert.match(board, /يرى أعضاء المكتب المساحة للاطلاع فقط، ولا تظهر لأي منهم بطاقة قضية لا يملك الوصول إليها ولا ما يتصل بها\./);
});

test("the canvas is LTR inside the RTL page; a case card opens its map; an unavailable case says so", () => {
  assert.match(board, /dir="ltr"/);
  assert.match(board, /caseMapHref\(/);
  assert.match(board, /القضية لم تعد متاحة/);
  assert.match(board, /مساحات مشتركة معي/);
});

test("the office map page renders the space for ?view=space", () => {
  const page = src("OfficeGraphPage.tsx");
  assert.match(page, /view === "map" \? \(?\s*<OfficeGraphView [^>]*\/>\s*\)?\s*:\s*\(?\s*<ThinkingSpace base=\{base\} isDark=\{isDark\} \/>/);
});
