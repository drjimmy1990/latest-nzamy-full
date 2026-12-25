/**
 * What a test of the pure view cannot see: the address a memo keeps, and the way in to it.
 *
 * RUN: node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/components/ai/sayegh/staged/staged.wiring.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the memo's address is handed to the router: given its own state back, it would restore the address without the memo", () => {
  const drafter = read("./StagedDrafter.tsx");
  assert.match(drafter, /window\.history\.replaceState\(null, "", `\$\{STAGED_PAGE\}\?c=\$\{ai\.conversationId\}`\)/);
  assert.doesNotMatch(drafter, /replaceState\(window\.history\.state/);
});

test("another memo opened on the page starts it afresh; the memo that begins on it does not", () => {
  const page = read("../../../../app/ai/draft/stages/page.tsx");
  assert.match(page, /const key = pageKey\(own, conversation\);/);
  assert.match(page, /<StagedDrafter key=\{key\}/);
});

test("no screen is open, so nothing can be started, while a stage that ended here has not been read", () => {
  const drafter = read("./StagedDrafter.tsx");
  assert.match(drafter, /const unread = unopened \|\| \(over && readRun !== ai\.runId\);/);
  assert.match(drafter, /const working = ai\.busy \|\| running !== null \|\| unread;/);
  assert.equal((drafter.match(/screen === "/g) ?? []).length, (drafter.match(/\{!working && (?:memo && )?screen === "/g) ?? []).length, "every screen waits");
  assert.match(drafter, /if \(working \|\| memo\?\.running\) return;/);
  assert.match(drafter, /\{unread && problem && <button/, "whatever the refusal said, it can be read again");
});

test("a read that fails while a stage is watched is tried again by itself", () => {
  const drafter = read("./StagedDrafter.tsx");
  assert.match(drafter, /return \(\) => clearTimeout\(timer\);\s*\}, \[running, memo, misses, load\]\);/);
  assert.equal((drafter.match(/missed\(/g) ?? []).length, 2, "a refusal and a lost connection alike");
});

test("a choice is pressed anywhere on it: its radio covers it, and is no 1×1 point under its own label (v14 BT42-01)", () => {
  const parts = read("./StagedParts.tsx");
  assert.match(parts, /choice: \(on: boolean\) => `relative /);
  assert.match(parts, /radio: "absolute inset-0 [^"]*h-full w-full[^"]*opacity-0"/);
  for (const file of ["./StagedCaseScreens.tsx", "./StagedReviewScreens.tsx", "../../memoReview/MemoIntake.tsx", "../../../contracts/steps/draft/StepGenerate.tsx"]) {
    const radios = read(file).match(/<input type="radio"[^\n]*/g) ?? [];
    assert.ok(radios.length > 0, file);
    for (const r of radios) assert.doesNotMatch(r, /sr-only/, file);
  }
});

test("the way in is shown to those the page serves, and the page asks the same question", () => {
  assert.match(read("../../../../app/ai/draft/page.tsx"), /\{v2Shown && !consultantBlocked && \(\s*<Link href=\{STAGED_PAGE\}/);
  assert.match(read("../../../../app/ai/draft/stages/page.tsx"), /sayeghV2StudioShown\(\{ usable, userType: user\.userType, staffRole: user\.staffRole, adminShowAll: showAll \}\)/);
});
