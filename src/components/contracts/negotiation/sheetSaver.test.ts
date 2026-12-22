/**
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/contracts/negotiation/sheetSaver.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sheetSaver, type SaveReply, type SaveState } from "./sheetSaver.ts";
import { BLANK_SHEET, type Sheet } from "../../../lib/contracts/negotiation.ts";

const named = (party: string): Sheet => ({ ...BLANK_SHEET, party });
/** A server that answers when it is told to. */
function bench(rev = 1) {
  const sent: Array<{ party: string; rev: number; answer: (r: SaveReply) => void; fail: () => void }> = [];
  const states: SaveState[] = [];
  const saver = sheetSaver({
    rev,
    put: (sheet, at) => new Promise((answer, reject) => { sent.push({ party: sheet.party, rev: at, answer, fail: () => reject(new Error("offline")) }); }),
    onState: (s) => states.push(s),
  });
  return { saver, sent, last: () => states.at(-1)! };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

test("one write at a time, each on the version the one before it made, and the sheets between are not sent", async () => {
  const { saver, sent, last } = bench(4);
  for (const p of ["أ", "ب", "ج"]) saver.save(named(p));
  assert.deepEqual(sent.map((s) => [s.party, s.rev]), [["أ", 4]]);
  assert.equal(last().saving, true);
  sent[0].answer({ ok: true, rev: 5 });
  await settle();
  assert.deepEqual(sent.map((s) => [s.party, s.rev]), [["أ", 4], ["ج", 5]]);
  sent[1].answer({ ok: true, rev: 6 });
  await settle();
  assert.deepEqual(last(), { saving: false, problem: null, stale: false });
});

test("a round waits for the last write, and is told when it did not happen", async () => {
  const { saver, sent } = bench();
  assert.equal(await saver.flush(), true, "nothing to save");
  saver.save(named("أ"));
  let done: boolean | null = null;
  const flushed = saver.flush().then((ok) => { done = ok; });
  await settle();
  assert.equal(done, null);
  saver.save(named("ب"));
  sent[0].answer({ ok: true, rev: 2 });
  await settle();
  assert.equal(done, null, "a newer sheet is still to be written");
  sent[1].answer({ ok: false, error: "تعذّر", stale: false });
  await flushed;
  assert.equal(done, false);
});

test("a round writes the sheet even when he changed nothing, so one changed or deleted in another window stops it", async () => {
  const { saver, sent, last } = bench(3);
  const same = saver.save(named("أ"));
  sent[0].answer({ ok: true, rev: 4 });
  assert.equal(await same, true);
  const again = saver.save(named("أ"));
  assert.deepEqual(sent.map((s) => s.rev), [3, 4]);
  sent[1].answer({ ok: false, error: "عُدّلت", stale: true });
  assert.equal(await again, false);
  assert.deepEqual(last(), { saving: false, problem: "عُدّلت", stale: true });
});

test("a write that failed is kept, said, and sent again at his word or with his next press", async () => {
  const { saver, sent, last } = bench();
  saver.save(named("أ"));
  sent[0].fail();
  await settle();
  assert.equal(last().saving, false);
  assert.ok(last().problem);
  assert.equal(sent.length, 1, "it does not press the server by itself");
  const flushed = saver.flush();
  assert.deepEqual(sent.map((s) => [s.party, s.rev]), [["أ", 1], ["أ", 1]]);
  sent[1].answer({ ok: true, rev: 2 });
  assert.equal(await flushed, true);
  assert.equal(last().problem, null);
});

test("a sheet changed in another window is never written over", async () => {
  const { saver, sent, last } = bench();
  saver.save(named("أ"));
  sent[0].answer({ ok: false, error: "عُدّلت", stale: true });
  await settle();
  saver.save(named("ب"));
  assert.equal(await saver.flush(), false);
  assert.equal(sent.length, 1);
  assert.deepEqual(last(), { saving: false, problem: "عُدّلت", stale: true });
});
