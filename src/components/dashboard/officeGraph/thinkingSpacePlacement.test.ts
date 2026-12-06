/**
 * thinkingSpacePlacement.test.ts — l27 (owner 6 Dec, ENH-15 test note): a card
 * added to «مساحة التفكير الحر» lands at the middle of the screen only when
 * that spot is free; otherwise on the nearest free spot around it, so a note
 * then a case added one after the other never sit on top of each other.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/dashboard/officeGraph/thinkingSpacePlacement.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CARD_GAP,
  NEW_CARD_SIZE,
  boxesOverlap,
  placeNewCard,
  type Box,
} from "./thinkingSpacePlacement.ts";

const W = NEW_CARD_SIZE.width;
const H = NEW_CARD_SIZE.height;
const at = (p: { x: number; y: number }): Box => ({ ...p, width: W, height: H });

test("overlap: touching edges do not overlap, a shared pixel does; the margin widens the test", () => {
  const a: Box = { x: 0, y: 0, width: 100, height: 50 };
  assert.equal(boxesOverlap(a, { x: 100, y: 0, width: 10, height: 10 }), false, "edge to edge");
  assert.equal(boxesOverlap(a, { x: 99, y: 49, width: 10, height: 10 }), true);
  assert.equal(boxesOverlap(a, { x: 105, y: 0, width: 10, height: 10 }), false);
  assert.equal(boxesOverlap(a, { x: 105, y: 0, width: 10, height: 10 }, 6), true, "within the margin");
});

test("an empty board: the new card is centred on the screen's middle", () => {
  const p = placeNewCard({ x: 500, y: 300 }, []);
  assert.deepEqual(p, { x: Math.round(500 - W / 2), y: Math.round(300 - H / 2) });
});

test("a note then a case, the first not moved: the second never overlaps the first", () => {
  const centre = { x: 500, y: 300 };
  const first = placeNewCard(centre, []);
  const second = placeNewCard(centre, [at(first)]);
  assert.notDeepEqual(second, first);
  assert.equal(boxesOverlap(at(second), at(first)), false);
  // It stays next to the first, one card and a gap away — not across the board.
  const dx = Math.abs(second.x - first.x);
  const dy = Math.abs(second.y - first.y);
  assert.ok((dx === 0 && dy === H + CARD_GAP) || (dy === 0 && dx === W + CARD_GAP), `next to it: ${dx}, ${dy}`);
});

test("each further card finds its own free spot; none overlaps another", () => {
  const centre = { x: 0, y: 0 };
  const boxes: Box[] = [];
  for (let i = 0; i < 12; i++) boxes.push(at(placeNewCard(centre, boxes)));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      assert.equal(boxesOverlap(boxes[i], boxes[j]), false, `card ${i} and card ${j}`);
    }
  }
});

test("the nearest free spot comes first; below before above, and the left before the right (RTL)", () => {
  const centre = { x: 0, y: 0 };
  const first = placeNewCard(centre, []);
  const second = placeNewCard(centre, [at(first)]);
  assert.deepEqual(second, { x: first.x, y: first.y + H + CARD_GAP }, "below");
  const third = placeNewCard(centre, [at(first), at(second)]);
  assert.deepEqual(third, { x: first.x, y: first.y - H - CARD_GAP }, "then above");
  const fourth = placeNewCard(centre, [at(first), at(second), at(third)]);
  assert.deepEqual(fourth, { x: first.x - W - CARD_GAP, y: first.y }, "then to the left");
});

test("a card the user moved away frees the middle again", () => {
  const centre = { x: 400, y: 400 };
  const moved = at({ x: 2000, y: 2000 });
  assert.deepEqual(placeNewCard(centre, [moved]), placeNewCard(centre, []));
});

test("a taller existing card (its measured size) is respected", () => {
  const centre = { x: 0, y: 0 };
  const first = placeNewCard(centre, []);
  const tall: Box = { x: first.x, y: first.y, width: W, height: H * 3 };
  const next = placeNewCard(centre, [tall]);
  assert.equal(boxesOverlap(at(next), tall), false);
});

test("the board places a note and a case the same way, reading the cards as drawn (measured size)", () => {
  const board = readFileSync(new URL("./ThinkingSpace.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const place = board.slice(board.indexOf("const placeNew = useCallback("), board.indexOf("const addNode = useCallback("));
  assert.match(place, /rf\.getNodes\(\)/, "the cards at the moment of the click, not a stale list");
  assert.match(place, /n\.measured\?\.width/);
  assert.match(place, /n\.measured\?\.height/);
  assert.match(place, /return placeNewCard\(centre, boxes\);/);
  assert.doesNotMatch(place, /count % 6/, "the old fixed 24px step is gone");
  assert.match(board, /type: "note", position: placeNew\(\),/);
  assert.match(board, /type: "case", position: placeNew\(\),/);
});

test("a board crowded around the middle still gets a spot, offset from the middle (never exactly on it)", () => {
  const centre = { x: 0, y: 0 };
  // Cover a wide area around the middle with one huge box.
  const wall: Box = { x: -5000, y: -5000, width: 10000, height: 10000 };
  const p = placeNewCard(centre, [wall, wall]);
  const origin = placeNewCard(centre, []);
  assert.notDeepEqual(p, origin);
  assert.ok(Number.isInteger(p.x) && Number.isInteger(p.y));
});
