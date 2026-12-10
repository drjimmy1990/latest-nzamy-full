/**
 * Profile audit 2026-12-10, A-22: a count that could not be read is «—», not 0
 * — the contracts list (versions / pending obligations) and the client file's
 * «طلبات نشطة».
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8").replace(/\r\n/g, "\n");

test("A-22: the contract list marks a count read that failed", () => {
  const shared = read("src/app/api/v1/lawyer/contracts/_shared.ts");
  assert.match(shared, /if \(versions\.error\) \{[\s\S]{0,200}markUnreadable\(out, "versions"\);/);
  assert.match(shared, /if \(obligations\.error\) \{[\s\S]{0,200}markUnreadable\(out, "obligations"\);/);
  assert.match(shared, /export function withUnreadableCounts</);
  const route = read("src/app/api/v1/lawyer/contracts/route.ts");
  assert.equal((route.match(/withUnreadableCounts\(/g) ?? []).length, 2, "list GET and POST");
  assert.match(read("src/app/api/v1/lawyer/contracts/[id]/route.ts"), /withUnreadableCounts\(/);
  const page = read("src/app/dashboard/lawyer/contracts/page.tsx");
  assert.match(page, /unreadableCounts\.includes\("versions"\) \? "النسخ: —" : countPhraseAr\(c\.versionsCount, VERSIONS_FORMS\)/);
  assert.match(page, /unreadableCounts\.includes\("obligations"\)/);
});

test("A-22: the client file says a failed request count instead of 0", () => {
  const route = read("src/app/api/v1/lawyer/clients/[id]/route.ts");
  assert.match(route, /return null;\s*\n\s*\}/, "statsForCard answers null on a failed read");
  assert.match(route, /statsUnreadable: true/);
  const page = read("src/app/dashboard/lawyer/clients/[id]/page.tsx");
  assert.match(page, /value: statsUnreadable \? "—" : client\.activeCount/);
});
