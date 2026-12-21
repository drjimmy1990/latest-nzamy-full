import { test } from "node:test";
import assert from "node:assert/strict";
import { openSealedTexts, sealText, SEALED_TTL_MS } from "./sealedTexts.ts";

const KEY = "test-key-not-a-secret";
const T = { kind: "article" as const, id: "labor__art-80", title: "نظام العمل — المادة ٨٠", url: "/laws/labor#80", text: "نص المادة", status: "active" as const };
const NOW = 1_800_000_000_000;

test("a library text the search showed comes back exactly, to the same user, for a day", () => {
  const token = sealText(T, "u1", KEY, NOW)!;
  assert.deepEqual(openSealedTexts([token], "u1", KEY, NOW + 1000), [T]);
  assert.equal(openSealedTexts([token], "u2", KEY, NOW + 1000), null);
  assert.equal(openSealedTexts([token], "u1", KEY, NOW + SEALED_TTL_MS + 1), null);
});

test("a text changed on the way is refused, and one approved twice is one text", () => {
  const token = sealText(T, "u1", KEY, NOW)!;
  const [payload, mac] = token.split(".");
  const forged = Buffer.from(Buffer.from(payload, "base64url").toString("utf8").replace("نص المادة", "نص مزور")).toString("base64url");
  assert.equal(openSealedTexts([`${forged}.${mac}`], "u1", KEY, NOW), null);
  assert.equal(openSealedTexts(["x"], "u1", KEY, NOW), null);
  assert.equal(openSealedTexts([token, token], "u1", KEY, NOW)!.length, 1);
  assert.deepEqual(openSealedTexts([], "u1", KEY, NOW), []);
});

test("without the server's key nothing is sealed or opened", () => {
  assert.equal(sealText(T, "u1", "", NOW), null);
  assert.equal(openSealedTexts([sealText(T, "u1", KEY, NOW)!], "u1", "", NOW), null);
});
