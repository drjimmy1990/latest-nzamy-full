/**
 * S5-B10: a screen reader announces a change inside a live region that already
 * exists, so a role="status" element mounts before its message and stays. The
 * .tsx files cannot load under `node --test`, so this reads them.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel: string) => readFileSync(new URL(`../../app/${rel}`, import.meta.url), "utf8");
// l27: the old canvas (CaseGraphView) is deleted; «خريطة القضية» carries its live regions.
const readMap = (f: string) => readFileSync(new URL(`../dashboard/caseMap/${f}`, import.meta.url), "utf8");

test("live regions are mounted before their message", () => {
  const activity = read("dashboard/lawyer/activity/page.tsx");
  assert.doesNotMatch(activity, /\{activeCardLabel\s*&&\s*\([\s\S]{0,900}role="status"/);
  assert.match(activity, /role="status"[^>]*>\{activeCardLabel \?/);

  const panel = read("dashboard/admin/security/LibraryActivityPanel.tsx");
  assert.doesNotMatch(panel, /\{notice && \(\s*<div\s+role="status"/);
  assert.match(panel, /<div role="status"[^>]*>\s*\{notice && \(/);

  const toolbar = readMap("StrategicMapToolbar.tsx");
  assert.doesNotMatch(toolbar, /\{p\.aiNote && \(\s*<span\s+role="status"/);
  assert.match(toolbar, /<span\s+role="status"[\s\S]{0,300}>\s*\{p\.aiNote\}\s*<\/span>/);
});

test("an empty live region stays in the accessibility tree: visually hidden, never display:none", () => {
  const files: [string, string][] = [
    ...["dashboard/lawyer/activity/page.tsx", "dashboard/admin/security/LibraryActivityPanel.tsx"].map((rel): [string, string] => [rel, read(rel)]),
    ...["StrategicMapToolbar.tsx", "StrategicMapCanvas.tsx"].map((f): [string, string] => [f, readMap(f)]),
  ];
  for (const [rel, src] of files) {
    assert.ok(src.includes('role="status"'), `${rel} has a live region`);
    for (const m of src.matchAll(/role="status"[^>]*>/g)) {
      assert.doesNotMatch(m[0], /\bhidden\b|\bcontents\b/, `${rel}: ${m[0]}`);
    }
  }
});
