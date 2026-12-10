/**
 * Profile audit 2026-12-10 — the lawyer client file (`/clients/[id]`):
 * A-21 an account with no card: notes need a card («أنشئ بطاقة أولاً»), and
 *      its contracts are listed by the account (contracts.client_user_id).
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const page = readFileSync(join(import.meta.dirname, "page.tsx"), "utf8").replace(/\r\n/g, "\n");
const list = readFileSync(join(process.cwd(), "src/app/dashboard/lawyer/_components/contracts/LinkedContractsList.tsx"), "utf8");
const route = readFileSync(join(process.cwd(), "src/app/api/v1/lawyer/contracts/route.ts"), "utf8");

test("A-21: an account with no card is offered a card before notes, and no notes read is made", () => {
  assert.match(page, /if \(clientState === "ready" && client\?\.source === "card"\) loadNotes\(\);/);
  assert.match(page, /\{client\.source === "profile" \? \(/);
  assert.ok(page.includes("أنشئ بطاقة أولاً"));
});

test("A-21: the account's contracts are listed by client_user_id", () => {
  assert.match(page, /client\.source === "profile"\s*\? <LinkedContractsList clientUserId=\{client\.clientUserId \?\? clientId\}/);
  assert.match(list, /clientUserId\?: string;/);
  assert.match(list, /apiGet<ApiListResponse<Contract>>\("\/api\/v1\/lawyer\/contracts", \{ status: "all", limit: 50, clientUserId \}\)/);
  assert.match(route, /const clientUserIdParam = searchParams\.get\("clientUserId"\);/);
  assert.match(route, /if \(clientUserIdParam\) query = query\.eq\("client_user_id", clientUserIdParam\);/);
});
