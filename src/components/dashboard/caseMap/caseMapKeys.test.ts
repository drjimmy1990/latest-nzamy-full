/**
 * caseMapKeys.test.ts — ENH-15 (CP1 review): the case map's keyboard, read on
 * the whole page as the old canvas did (CaseGraphView: window keydown), so the
 * shortcuts work before the board is clicked and after a toolbar button. At
 * page scope it must not steal the page's own keys: Ctrl+C still copies
 * selected page text, Ctrl+V and Delete pass through when the board has
 * nothing to paste or delete, and no key is taken inside a text field.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/dashboard/caseMap/caseMapKeys.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import { boardKey } from "./caseMapKeys.ts";

const key = (code: string, k: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => ({
  code,
  key: k,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});
const div = { tagName: "DIV" };
const input = { tagName: "INPUT" };
const idle = { target: div, active: null, hasSelection: false, hasClipboard: false };
const busy = { target: div, active: null, hasSelection: true, hasClipboard: true };

test("undo / redo anywhere on the page, prevented", () => {
  assert.deepEqual(boardKey(key("KeyZ", "z", { ctrlKey: true }), idle), { action: "undo", prevent: true });
  assert.deepEqual(boardKey(key("KeyZ", "z", { metaKey: true, shiftKey: true }), idle), { action: "redo", prevent: true });
  assert.deepEqual(boardKey(key("KeyY", "y", { ctrlKey: true }), idle), { action: "redo", prevent: true });
});

test("Ctrl+C copies the selected cards but never blocks copying page text", () => {
  assert.deepEqual(boardKey(key("KeyC", "c", { ctrlKey: true }), busy), { action: "copy", prevent: false });
  assert.equal(boardKey(key("KeyC", "c", { ctrlKey: true }), idle), null);
});

test("Ctrl+V and Delete are the board's only when it has something to paste or delete", () => {
  assert.deepEqual(boardKey(key("KeyV", "v", { ctrlKey: true }), busy), { action: "paste", prevent: true });
  assert.equal(boardKey(key("KeyV", "v", { ctrlKey: true }), idle), null);
  assert.deepEqual(boardKey(key("Delete", "Delete"), busy), { action: "delete", prevent: true });
  assert.deepEqual(boardKey(key("Backspace", "Backspace"), busy), { action: "delete", prevent: true });
  assert.equal(boardKey(key("Delete", "Delete"), idle), null);
});

test("Ctrl+G groups, Ctrl+A selects every card, Escape closes and clears (as the old canvas)", () => {
  assert.deepEqual(boardKey(key("KeyG", "g", { ctrlKey: true }), busy), { action: "group", prevent: true });
  assert.deepEqual(boardKey(key("KeyA", "a", { ctrlKey: true }), idle), { action: "selectAll", prevent: true });
  assert.deepEqual(boardKey(key("Escape", "Escape"), idle), { action: "escape", prevent: false });
});

test("nothing is taken inside a text field, or when the field has focus, or once handled", () => {
  assert.equal(boardKey(key("KeyZ", "z", { ctrlKey: true }), { ...busy, target: input }), null);
  assert.equal(boardKey(key("Delete", "Delete"), { ...busy, active: { tagName: "TEXTAREA" } }), null);
  assert.equal(boardKey(key("KeyA", "a", { ctrlKey: true }), { ...busy, target: { tagName: "DIV", isContentEditable: true } }), null);
  assert.equal(boardKey({ ...key("KeyZ", "z", { ctrlKey: true }), defaultPrevented: true }, busy), null);
  assert.equal(boardKey(key("KeyQ", "q", { ctrlKey: true }), busy), null);
});
