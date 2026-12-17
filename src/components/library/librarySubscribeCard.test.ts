import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const card = readFileSync(new URL("./LibrarySubscribeCard.tsx", import.meta.url), "utf8");
const body = card.slice(card.indexOf("export function LibrarySubscribeCard("), card.indexOf("export function LibraryLockedNote("));

// The hook starts locked on purpose (the menus hide their library links until the server answers),
// so the card must wait for that answer: before it, every visitor read «متاحة للمحامين…».
test("the account-type line never shows before the server answered", () => {
  assert.match(body, /const \{ locked, loading, message: lockMessage \} = useLibraryAccountLocked\(\);/);
  const waits = body.indexOf("if (loading) return null;");
  const line = body.indexOf("if (locked) return <AccountLockedLine");
  assert.ok(waits > 0 && line > waits, "the loading check comes before the locked line");
  // Hooks run on every render: none may sit after the early returns.
  assert.ok(body.lastIndexOf("= use") < waits);
});
